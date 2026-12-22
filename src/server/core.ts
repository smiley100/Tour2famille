/**
 * Le « gardien » du classeur : toutes les demandes des téléphones passent par ici.
 * Il tourne dans le script Google (Apps Script), sans dépendre de Google : le stockage
 * lui est fourni de l'extérieur, ce qui permet aussi de le tester sur un ordinateur.
 */
import { applyOp } from '../data/apply';
import { uuid } from '../lib/base';
import { peutEcrire } from '../lib/perms';
import { POSTES, TABLE_KEYS, type Compte, type Data, type JournalEntry, type Poste, type TableName } from '../lib/types';
import { cleDe, nettoyerOp } from './schema';

type Row = Record<string, unknown>;

export interface CodeSecret {
  compte_id: string;
  telephone: string;
  sel: string;
  hash: string;
  created_at: string;
}

export interface Stockage {
  lire(): Data;
  /** Ajoute ou remplace des lignes (selon leur clé). */
  ecrire(table: TableName, lignes: Row[]): void;
  lireCodes(): CodeSecret[];
  ecrireCode(c: CodeSecret): void;
  journaliser(entrees: Omit<JournalEntry, 'id'>[]): void;
  lireJournal(tout: boolean): JournalEntry[];
  version(): string;
  nouvelleVersion(): string;
  propriete(nom: 'CODE_FAMILLE' | 'SECRET'): string;
  sha256(s: string): string;
  hmac(s: string, cle: string): string;
  echecs(cle: string): number;
  noterEchec(cle: string): void;
  effacerEchecs(cle: string): void;
  verrou<T>(fn: () => T): T;
  maintenant(): string;
}

export type Reponse = { ok: true; [k: string]: unknown } | { ok: false; erreur: string; message: string };

const DUREE_SESSION = 2 * 365 * 24 * 3600 * 1000; // 2 ans : on ne redemande pas le code à chaque fois
const MAX_ECHECS = 5;
const MAX_OPS = 50;

const err = (erreur: string, message: string): Reponse => ({ ok: false, erreur, message });

/** Garde les 9 derniers chiffres : « +221 77 123 45 67 », « 0022177… » et « 771234567 » sont le même numéro. */
export function normaliserTel(t: unknown): string {
  const d = String(t ?? '').replace(/\D/g, '');
  return d.length > 9 ? d.slice(-9) : d;
}

function normaliserCode(c: unknown): string {
  return String(c ?? '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
}

function egal(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let x = 0;
  for (let i = 0; i < a.length; i++) x |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return x === 0;
}

export function creerJeton(st: Stockage, compteId: string, maintenant = Date.now()): string {
  const exp = String(maintenant + DUREE_SESSION);
  return `${compteId}.${exp}.${st.hmac(compteId + '.' + exp, st.propriete('SECRET'))}`;
}

export function lireJeton(st: Stockage, jeton: unknown): string | null {
  if (typeof jeton !== 'string') return null;
  const [id, exp, sig] = jeton.split('.');
  if (!id || !exp || !sig) return null;
  if (!egal(sig, st.hmac(id + '.' + exp, st.propriete('SECRET')))) return null;
  if (Number(exp) < Date.now()) return null;
  return id;
}

function hashPin(st: Stockage, sel: string, pin: string): string {
  return st.sha256(sel + ':' + pin);
}

const pinValide = (p: unknown) => typeof p === 'string' && /^\d{4}$/.test(p);

/** Les lignes qui ont changé entre deux états, pour les écrire et les noter au journal. */
function differences(avant: Data, apres: Data) {
  const res: { table: TableName; avant: Row | null; apres: Row }[] = [];
  for (const table of Object.keys(TABLE_KEYS) as TableName[]) {
    if (table === 'reglages') {
      if (JSON.stringify(avant.reglages) !== JSON.stringify(apres.reglages)) {
        res.push({ table, avant: avant.reglages as unknown as Row, apres: apres.reglages as unknown as Row });
      }
      continue;
    }
    const idx = new Map<string, string>();
    const objs = new Map<string, Row>();
    for (const r of avant[table] as unknown as Row[]) {
      const k = cleDe(table, r);
      idx.set(k, JSON.stringify(r));
      objs.set(k, r);
    }
    for (const r of apres[table] as unknown as Row[]) {
      const k = cleDe(table, r);
      const j = JSON.stringify(r);
      if (idx.get(k) !== j) res.push({ table, avant: objs.get(k) ?? null, apres: r });
    }
  }
  return res;
}

function nomAuteur(data: Data, c: Compte | null): string {
  if (!c) return 'Système';
  const m = c.membre_id ? data.membres.find((x) => x.id === c.membre_id) : null;
  return m?.nom ?? c.nom;
}

/** Enregistre les changements (sans jamais rien supprimer) et les note au journal. */
function enregistrer(st: Stockage, avant: Data, apres: Data, auteur: Compte | null): number {
  const diff = differences(avant, apres);
  if (diff.length === 0) return 0;
  const parTable = new Map<TableName, Row[]>();
  for (const d of diff) parTable.set(d.table, [...(parTable.get(d.table) ?? []), d.apres]);
  for (const [t, lignes] of parTable) st.ecrire(t, lignes);
  const now = st.maintenant();
  const nom = nomAuteur(apres, auteur);
  st.journaliser(
    diff.map((d) => ({
      created_at: now,
      auteur_id: auteur?.id ?? null,
      auteur_nom: nom,
      action: d.avant ? 'update' : 'insert',
      table_nom: d.table,
      ligne_id: cleDe(d.table, d.apres),
      ancienne: d.avant,
      nouvelle: d.apres,
    })),
  );
  st.nouvelleVersion();
  return diff.length;
}

export function traiter(req: unknown, st: Stockage): Reponse {
  try {
    if (!req || typeof req !== 'object') return err('requete', 'Demande invalide.');
    const r = req as Row;
    if (r.action === 'ping') return { ok: true, app: 'tour-de-famille' };
    const attendu = normaliserCode(st.propriete('CODE_FAMILLE'));
    if (!attendu || !egal(normaliserCode(r.code), attendu)) return err('code', 'Le code de la famille est incorrect.');

    switch (r.action) {
      case 'version':
        return { ok: true, version: st.version() };
      case 'charger':
        return { ok: true, version: st.version(), data: st.lire() };
      case 'journal':
        return { ok: true, journal: st.lireJournal(r.tout === true) };
      case 'connexion':
        return connexion(st, r);
      case 'inscription':
        return st.verrou(() => inscription(st, r));
      case 'pin':
        return st.verrou(() => changerPin(st, r));
      case 'ecrire':
        return st.verrou(() => ecrire(st, r));
      default:
        return err('requete', 'Action inconnue.');
    }
  } catch (e) {
    return err('serveur', 'Erreur du serveur : ' + ((e as Error)?.message ?? String(e)));
  }
}

function connexion(st: Stockage, r: Row): Reponse {
  const tel = normaliserTel(r.telephone);
  const cle = 'tel:' + tel;
  if (st.echecs(cle) >= MAX_ECHECS) return err('bloque', 'Trop d’essais. Attends 15 minutes ou appelle l’administratrice.');
  const code = st.lireCodes().find((c) => c.telephone === tel);
  if (!code || !pinValide(r.pin) || !egal(code.hash, hashPin(st, code.sel, r.pin as string))) {
    st.noterEchec(cle);
    return err('identifiants', 'Numéro ou code secret incorrect.');
  }
  st.effacerEchecs(cle);
  return { ok: true, compteId: code.compte_id, jeton: creerJeton(st, code.compte_id) };
}

function inscription(st: Stockage, r: Row): Reponse {
  const tel = normaliserTel(r.telephone);
  if (tel.length < 7) return err('donnees', 'Numéro de téléphone invalide.');
  if (!pinValide(r.pin)) return err('donnees', 'Le code secret doit avoir 4 chiffres.');
  const poste = (r.poste_demande ?? null) as Poste | null;
  if (poste !== null && !POSTES.includes(poste)) return err('donnees', 'Poste inconnu.');
  const data = st.lire();
  const membre = typeof r.membre_id === 'string' ? data.membres.find((m) => m.id === r.membre_id) : undefined;
  const nom = (membre?.nom ?? String(r.nom ?? '')).trim().slice(0, 100);
  if (!nom) return err('donnees', 'Indique ton nom.');
  if (st.lireCodes().some((c) => c.telephone === tel)) return err('existe', 'Ce numéro a déjà un compte : utilise « J’ai déjà mon code ».');
  if (membre && data.comptes.some((c) => c.membre_id === membre.id)) return err('existe', `${membre.nom} a déjà un compte au bureau.`);

  const id = uuid();
  const now = st.maintenant();
  const compte: Compte = {
    id,
    membre_id: membre?.id ?? null,
    nom,
    telephone: String(r.telephone ?? '').trim().slice(0, 30),
    email: null,
    poste_demande: poste,
    poste: null,
    poste_valide: false,
    est_admin: !data.comptes.some((c) => c.est_admin), // le tout premier compte est l'administratrice
    created_at: now,
  };
  const sel = uuid();
  st.ecrireCode({ compte_id: id, telephone: tel, sel, hash: hashPin(st, sel, r.pin as string), created_at: now });
  enregistrer(st, data, { ...data, comptes: [...data.comptes, compte] }, compte);
  return { ok: true, compteId: id, jeton: creerJeton(st, id), admin: compte.est_admin };
}

function changerPin(st: Stockage, r: Row): Reponse {
  const auteurId = lireJeton(st, r.jeton);
  if (!auteurId) return err('session', 'Reconnecte-toi au bureau.');
  const data = st.lire();
  const auteur = data.comptes.find((c) => c.id === auteurId);
  const cible = String(r.compte_id ?? auteurId);
  if (!auteur || (cible !== auteurId && !auteur.est_admin)) return err('droits', "Seule l'administratrice peut changer le code d'une autre personne.");
  if (!pinValide(r.pin)) return err('donnees', 'Le code secret doit avoir 4 chiffres.');
  const code = st.lireCodes().find((c) => c.compte_id === cible);
  const compte = data.comptes.find((c) => c.id === cible);
  if (!compte) return err('donnees', 'Compte introuvable.');
  const sel = uuid();
  st.ecrireCode({
    compte_id: cible,
    telephone: code?.telephone ?? normaliserTel(compte.telephone),
    sel,
    hash: hashPin(st, sel, r.pin as string),
    created_at: st.maintenant(),
  });
  st.effacerEchecs('tel:' + (code?.telephone ?? ''));
  st.journaliser([
    { created_at: st.maintenant(), auteur_id: auteurId, auteur_nom: nomAuteur(data, auteur), action: 'code secret changé', table_nom: 'comptes', ligne_id: cible, ancienne: null, nouvelle: null },
  ]);
  return { ok: true };
}

function ecrire(st: Stockage, r: Row): Reponse {
  const compteId = lireJeton(st, r.jeton);
  if (!compteId) return err('session', 'Reconnecte-toi au bureau (onglet Famille).');
  const avant = st.lire();
  const compte = avant.comptes.find((c) => c.id === compteId) ?? null;
  if (!compte) return err('session', 'Compte introuvable. Reconnecte-toi au bureau.');
  const ops = Array.isArray(r.ops) ? r.ops.slice(0, MAX_OPS) : [];
  let data = avant;
  const resultats: (string | null)[] = [];
  const ctx = { compteId, now: st.maintenant() };
  for (const brut of ops) {
    const op = nettoyerOp(brut);
    if (typeof op === 'string') {
      resultats.push(op);
      continue;
    }
    const refus = peutEcrire(compte, op);
    if (refus) {
      resultats.push(refus);
      continue;
    }
    // Une personne ne change pas elle-même son numéro de connexion
    if (op.kind === 'update' && op.table === 'comptes' && !compte.est_admin) delete op.patch.telephone;
    data = applyOp(data, op, ctx);
    resultats.push(null);
  }
  enregistrer(st, avant, data, compte);
  // Numéro de connexion changé par l'administratrice
  for (const c of data.comptes) {
    const a = avant.comptes.find((x) => x.id === c.id);
    if (a && a.telephone !== c.telephone && c.telephone) {
      const code = st.lireCodes().find((x) => x.compte_id === c.id);
      if (code) st.ecrireCode({ ...code, telephone: normaliserTel(c.telephone) });
    }
  }
  return { ok: true, resultats, version: st.version() };
}
