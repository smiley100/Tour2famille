import { useSyncExternalStore } from 'react';
import { applyOp } from './apply';
import { BackendError, type Backend } from './backend';
import { toast } from './toast';
import { conflitInteret, peutEcrire } from '../lib/perms';
import { cassePar } from '../lib/coherence';
import { avecAttendu } from '../lib/concurrence';
import { EMPTY_DATA, type Compte, type Data, type Op } from '../lib/types';
import { aujourdhui, uuid } from '../lib/format';
import { majPhotos } from './photos';

/**
 * Le magasin de données de l'application.
 *  - Le classeur Google (via son script « gardien ») fait foi. Une copie des dernières données connues est gardée
 *    sur le téléphone uniquement pour l'affichage hors connexion.
 *  - Chaque écriture est appliquée tout de suite à l'écran, mise dans une file d'attente
 *    (conservée sur le téléphone) puis envoyée au serveur dès que le réseau est là. Rien ne se perd.
 */

export interface StoreState {
  ready: boolean;
  data: Data;
  compteId: string | null;
  me: Compte | null;
  online: boolean;
  pending: number;
  lastSync: string | null;
  loadError: string | null;
  /** Raison technique de l'échec de chargement (« code » : code de la famille refusé). */
  loadRaison: string | null;
  /** La personne qui utilise ce téléphone (choisie dans la liste, sans compte). */
  moiId: string | null;
  /** Les écritures attendent une reconnexion au bureau. */
  sessionExpiree: boolean;
  /** Les modifications refusées par le serveur après coup (hors ligne) : affichées jusqu'à ce qu'on les lise. */
  refus: { id: string; message: string; at: string }[];
}

interface Queued {
  id: string;
  op: Op;
  at: string;
}

let backend: Backend | null = null;
let server: Data = EMPTY_DATA;
let queue: Queued[] = [];
let state: StoreState = {
  ready: false,
  data: EMPTY_DATA,
  compteId: null,
  me: null,
  online: typeof navigator === 'undefined' ? true : navigator.onLine,
  pending: 0,
  lastSync: null,
  loadError: null,
  loadRaison: null,
  moiId: typeof localStorage === 'undefined' ? null : localStorage.getItem('tdf-moi'),
  sessionExpiree: false,
  refus: [],
};
const listeners = new Set<() => void>();
let flushing = false;
let retryTimer: ReturnType<typeof setTimeout> | null = null;
let refreshTimer: ReturnType<typeof setTimeout> | null = null;
let unsubscribe: (() => void) | null = null;
/**
 * Les écritures que le serveur vient d'accepter, pas encore dans notre copie de ses données : on les garde
 * par-dessus jusqu'au premier rechargement commencé APRÈS leur acceptation. Sans cela, une écriture envoyée
 * disparaissait de l'écran le temps du rechargement (un appel à cotiser à peine créé, une présence en séance…).
 * Les rejouer sur des données qui les contiennent déjà ne change rien (insertion déjà là, mise à jour identique).
 */
let confirmees: { op: Op; n: number }[] = [];
let numeroEcriture = 0;

const key = (k: string) => `tdf-${k}-${backend?.mode ?? 'x'}`;

function set(patch: Partial<StoreState>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}

function ctx() {
  return { compteId: state.compteId, now: new Date().toISOString() };
}

function recompute(extra: Partial<StoreState> = {}) {
  let data = server;
  for (const q of [...confirmees, ...queue]) {
    try {
      data = applyOp(data, q.op, ctx());
    } catch {
      /* une écriture locale invalide ne doit pas bloquer l'affichage */
    }
  }
  const me = data.comptes.find((c) => c.id === state.compteId) ?? null;
  set({ data, me, pending: queue.length, ...extra });
}

let avertiStockage = false;
function saveQueue() {
  try {
    localStorage.setItem(key('outbox'), JSON.stringify(queue));
    avertiStockage = false;
  } catch {
    // Mémoire du téléphone pleine : la file reste en mémoire, mais serait perdue si on ferme l'appli. On le dit.
    if (!avertiStockage) toast('La mémoire du téléphone est pleine : garde l’appli ouverte avec du réseau le temps que tes modifications partent.', 'error', undefined, 9000);
    avertiStockage = true;
  }
}

/** Une modification refusée par le serveur : on la garde visible (bandeau), pas seulement un message qui passe. */
function noterRefus(message: string) {
  const refus = [{ id: uuid(), message, at: new Date().toISOString() }, ...state.refus].slice(0, 20);
  try {
    localStorage.setItem(key('refus'), JSON.stringify(refus));
  } catch {
    /* le bandeau reste affiché jusqu'à la fermeture */
  }
  set({ refus });
}

export function effacerRefus() {
  localStorage.removeItem(key('refus'));
  set({ refus: [] });
}

function saveSnapshot() {
  try {
    localStorage.setItem(key('snapshot'), JSON.stringify({ at: new Date().toISOString(), data: server }));
  } catch {
    /* ignore */
  }
}

export async function startStore(b: Backend, compteId: string | null) {
  if (unsubscribe) unsubscribe();
  backend = b;
  confirmees = [];
  state = { ...state, compteId };
  // Les modifications pas encore envoyées : on ne les jette JAMAIS sans le dire.
  const brut = localStorage.getItem(key('outbox'));
  try {
    const q = JSON.parse(brut || '[]');
    if (!Array.isArray(q)) throw new Error('file illisible');
    queue = q.filter((x) => x && typeof x === 'object' && x.op);
  } catch {
    queue = [];
    if (brut) {
      localStorage.setItem(key('outbox-illisible-' + Date.now()), brut);
      toast('Des modifications enregistrées sur ce téléphone n’ont pas pu être relues. Elles sont gardées de côté : préviens l’administratrice.', 'error', undefined, 12000);
    }
  }
  try {
    const r = JSON.parse(localStorage.getItem(key('refus')) || '[]');
    if (Array.isArray(r)) state = { ...state, refus: r };
  } catch {
    /* bandeau des refus illisible : on repart sans */
  }
  try {
    const snap = JSON.parse(localStorage.getItem(key('snapshot')) || 'null');
    if (snap?.data) {
      server = { ...EMPTY_DATA, ...snap.data };
      recompute({ ready: true, lastSync: snap.at });
    }
  } catch {
    /* copie locale abîmée : on recharge tout depuis le serveur, rien n'est perdu */
  }
  unsubscribe = b.subscribe(() => scheduleRefresh(250));
  window.addEventListener('online', onOnline);
  window.addEventListener('offline', () => set({ online: false }));
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      scheduleRefresh(50);
      void flush();
    }
  });
  await refresh();
  void flush();
}

export function setCompteId(id: string | null) {
  state = { ...state, compteId: id, sessionExpiree: false };
  recompute();
  if (id) void flush();
}

/** « Qui es-tu ? » : retenu sur ce téléphone seulement. 'visiteuse' = ne pas redemander. */
export function setMoi(id: string | null) {
  if (id) localStorage.setItem('tdf-moi', id);
  else localStorage.removeItem('tdf-moi');
  set({ moiId: id });
}

function onOnline() {
  set({ online: true });
  void flush();
  scheduleRefresh(100);
}

function scheduleRefresh(ms: number) {
  if (refreshTimer) clearTimeout(refreshTimer);
  refreshTimer = setTimeout(() => void refresh(), ms);
}

export async function refresh() {
  if (!backend) return;
  const avant = numeroEcriture; // ce qui a été accepté jusqu'ici sera dans ce que le serveur renvoie
  try {
    server = await backend.loadAll();
    confirmees = confirmees.filter((c) => c.n > avant);
    if (backend.photosMeta) majPhotos(backend.photosMeta());
    saveSnapshot();
    recompute({ ready: true, online: true, lastSync: new Date().toISOString(), loadError: null, loadRaison: null });
  } catch (e) {
    const raison = (e as { raison?: string }).raison ?? null;
    const dejaPret = state.ready && raison !== 'code';
    recompute({ ready: dejaPret, online: raison === 'reseau' ? false : state.online, loadError: dejaPret ? null : (e as Error).message, loadRaison: raison });
  }
}

/**
 * Enregistre une écriture. Renvoie false (et affiche pourquoi) si la personne n'a pas le droit.
 */
export function mutate(op: Op | Op[], opts: { skipCheck?: boolean; message?: string } = {}): boolean {
  const ops = Array.isArray(op) ? op : [op];
  if (!opts.skipCheck) {
    let d = state.data;
    const ctx = { compteId: state.me?.id ?? null, now: new Date().toISOString() };
    for (const o of ops) {
      const refus = peutEcrire(state.me, o) ?? conflitInteret(d, state.me, o);
      if (refus) {
        toast(refus, 'error');
        return false;
      }
      const suivant = applyOp(d, o, ctx);
      const casse = cassePar(d, suivant, aujourdhui());
      if (casse) {
        toast(casse, 'error');
        return false;
      }
      d = suivant;
    }
  }
  // chaque écriture emporte ce que l'écran montrait (voir concurrence.ts) : rien n'écrase ce qu'une autre a fait entre-temps
  let vu = state.data;
  const ctxVu = { compteId: state.me?.id ?? null, now: new Date().toISOString() };
  for (const o of ops) {
    queue.push({ id: uuid(), op: avecAttendu(vu, o), at: new Date().toISOString() });
    vu = applyOp(vu, o, ctxVu);
  }
  saveQueue();
  recompute();
  if (opts.message) toast(opts.message, 'success');
  void flush();
  return true;
}

async function flush() {
  if (!backend || flushing || state.sessionExpiree) return;
  flushing = true;
  let wrote = false; // écrit ou refusé : dans les deux cas, on recharge pour montrer ce qui est vraiment noté
  try {
    while (queue.length > 0) {
      const lot = backend.runBatch ? queue.slice(0, 25) : queue.slice(0, 1);
      let resultats: (string | null)[];
      try {
        if (backend.runBatch) {
          resultats = await backend.runBatch(lot.map((q) => q.op));
          // Une réponse incomplète : on ne retire rien de la file (sinon des modifications disparaîtraient)
          if (!Array.isArray(resultats) || resultats.length !== lot.length) throw new Error('réponse incomplète du serveur');
        }
        else {
          try {
            await backend.run(lot[0].op);
            resultats = [null];
          } catch (e) {
            if (e instanceof BackendError && e.permanent) resultats = [e.message];
            else throw e;
          }
        }
      } catch (e) {
        if ((e as { raison?: string }).raison === 'session') {
          set({ sessionExpiree: true });
          toast('Reconnecte-toi au bureau (onglet Famille) : tes modifications sont gardées en attendant.', 'error');
          return;
        }
        set({ online: false });
        if (retryTimer) clearTimeout(retryTimer);
        retryTimer = setTimeout(() => void flush(), 8000);
        return;
      }
      const envoyes = new Set(lot.map((q) => q.id));
      queue = queue.filter((q) => !envoyes.has(q.id));
      saveQueue();
      resultats.forEach((r, i) => {
        if (!r) confirmees.push({ op: lot[i].op, n: ++numeroEcriture });
        wrote = true;
        if (r) {
          toast(`Modification refusée : ${r}`, 'error');
          noterRefus(r);
        }
      });
      recompute({ online: true });
    }
  } finally {
    flushing = false;
  }
  if (wrote) scheduleRefresh(300);
}

export async function loadJournal(tout = false) {
  if (!backend) return [];
  return backend.loadJournal(tout);
}

export function backendActuel() {
  return backend;
}

export function backendMode() {
  return backend?.mode ?? 'demo';
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

export function getState() {
  return state;
}

export function useStore(): StoreState {
  return useSyncExternalStore(subscribe, getState);
}
