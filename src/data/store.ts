import { useSyncExternalStore } from 'react';
import { applyOp } from './apply';
import { BackendError, type Backend } from './backend';
import { toast } from './toast';
import { peutEcrire } from '../lib/perms';
import { EMPTY_DATA, type Compte, type Data, type Op } from '../lib/types';
import { uuid } from '../lib/format';

/**
 * Le magasin de données de l'application.
 *  - La base hébergée (Supabase) fait foi. Une copie des dernières données connues est gardée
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
};
const listeners = new Set<() => void>();
let flushing = false;
let retryTimer: ReturnType<typeof setTimeout> | null = null;
let refreshTimer: ReturnType<typeof setTimeout> | null = null;
let unsubscribe: (() => void) | null = null;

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
  for (const q of queue) {
    try {
      data = applyOp(data, q.op, ctx());
    } catch {
      /* une écriture locale invalide ne doit pas bloquer l'affichage */
    }
  }
  const me = data.comptes.find((c) => c.id === state.compteId) ?? null;
  set({ data, me, pending: queue.length, ...extra });
}

function saveQueue() {
  try {
    localStorage.setItem(key('outbox'), JSON.stringify(queue));
  } catch {
    /* stockage plein : la file reste en mémoire */
  }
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
  state = { ...state, compteId };
  try {
    queue = JSON.parse(localStorage.getItem(key('outbox')) || '[]');
    const snap = JSON.parse(localStorage.getItem(key('snapshot')) || 'null');
    if (snap?.data) {
      server = { ...EMPTY_DATA, ...snap.data };
      recompute({ ready: true, lastSync: snap.at });
    }
  } catch {
    queue = [];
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
  state = { ...state, compteId: id };
  recompute();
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
  try {
    server = await backend.loadAll();
    saveSnapshot();
    recompute({ ready: true, online: true, lastSync: new Date().toISOString(), loadError: null });
  } catch (e) {
    recompute({ ready: true, online: false, loadError: state.ready ? null : (e as Error).message });
  }
}

/**
 * Enregistre une écriture. Renvoie false (et affiche pourquoi) si la personne n'a pas le droit.
 */
export function mutate(op: Op | Op[], opts: { skipCheck?: boolean; message?: string } = {}): boolean {
  const ops = Array.isArray(op) ? op : [op];
  if (!opts.skipCheck) {
    for (const o of ops) {
      const refus = peutEcrire(state.me, o);
      if (refus) {
        toast(refus, 'error');
        return false;
      }
    }
  }
  for (const o of ops) queue.push({ id: uuid(), op: o, at: new Date().toISOString() });
  saveQueue();
  recompute();
  if (opts.message) toast(opts.message, 'success');
  void flush();
  return true;
}

async function flush() {
  if (!backend || flushing) return;
  flushing = true;
  let wrote = false;
  try {
    while (queue.length > 0) {
      const q = queue[0];
      try {
        await backend.run(q.op);
        wrote = true;
        queue.shift();
        saveQueue();
        set({ pending: queue.length, online: true });
      } catch (e) {
        if (e instanceof BackendError && e.permanent) {
          queue.shift();
          saveQueue();
          recompute();
          toast(`Modification refusée : ${e.message}`, 'error');
          continue;
        }
        set({ online: false });
        if (retryTimer) clearTimeout(retryTimer);
        retryTimer = setTimeout(() => void flush(), 8000);
        return;
      }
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
