/**
 * Le « gardien » du classeur : toutes les demandes des téléphones passent par ici.
 * Il tourne dans le script Google (Apps Script), sans dépendre de Google : le stockage
 * lui est fourni de l'extérieur, ce qui permet aussi de le tester sur un ordinateur.
 */
import { applyOp } from '../data/apply';
import { uuid } from '../lib/base';
import { conflitInteret, peutChangerPhoto, peutEcrire, photoEnAttente } from '../lib/perms';
import { cassePar } from '../lib/coherence';
import { conflitConcurrent } from '../lib/concurrence';
import { POSTES, TABLE_KEYS, type Compte, type Data, type JournalEntry, type Poste, type TableName } from '../lib/types';
import { cleDe, nettoyerOp } from './schema';

type Row = Record<string, unknown>;

export interface CodeSecret {
  compte_id: string;
  telephone: string;
  sel: string;
  hash: string;
  created_at: string;
  /** Double vérification (facultative) : e-mail qui reçoit un code à chaque connexion, question secrète et empreinte de la réponse. */
  email?: string;
  question?: string;
  reponse?: string;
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
  /** duree en secondes (15 min par défaut, 6 h au plus avec Google). */
  noterEchec(cle: string, duree?: number): void;
  effacerEchecs(cle: string): void;
  verrou<T>(fn: () => T): T;
  maintenant(): string;
  /** Mémoire de courte durée (codes reçus par e-mail). */
  cacheLire(cle: string): string | null;
  cacheEcrire(cle: string, valeur: string, secondes: number): void;
  cacheEffacer(cle: string): void;
  /** Un nombre au hasard, imprévisible (pour les codes envoyés par e-mail). */
  hasard(): string;
  envoyerMail(a: string, sujet: string, texte: string): void;
  /** Photos : date de la dernière version de chacune (clé → date). */
  lirePhotos(): Record<string, string>;
  lirePhoto(cle: string): string | null;
  ecrirePhoto(cle: string, donnees: string, maj: string, auteur: string): void;
}

export type Reponse = { ok: true; [k: string]: unknown } | { ok: false; erreur: string; message: string };

const DUREE_SESSION = 2 * 365 * 24 * 3600 * 1000; // 2 ans : on ne redemande pas le code à chaque fois
/** Avec la double vérification, la session ne dure qu'une journée de séance : tout est redemandé à chaque connexion. */
export const DUREE_SESSION_PROTEGEE = 8 * 3600 * 1000;
const DUREE_CODE_MAIL = 600; // secondes
const MAX_ECHECS = 5;
/** Au-delà, le numéro est bloqué 6 h : avec 4 chiffres, il faudrait des mois pour deviner un code. */
const MAX_ECHECS_JOUR = 15;
const DUREE_BLOCAGE = 6 * 3600;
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

export function creerJeton(st: Stockage, compteId: string, maintenant = Date.now(), duree = DUREE_SESSION): string {
  const exp = String(maintenant + duree);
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
    // Le téléphone envoie l'empreinte du code (jamais le code lui-même) ; le code tel quel n'est accepté que
    // des anciennes versions de l'appli, le temps qu'elles se mettent à jour.
    const attendu = normaliserCode(st.propriete('CODE_FAMILLE'));
    const bon = typeof r.empreinte === 'string' ? egal(r.empreinte.toLowerCase(), st.sha256('tour-de-famille:' + attendu)) : egal(normaliserCode(r.code), attendu);
    if (!attendu || !bon) return err('code', 'Le code de la famille est incorrect.');

    switch (r.action) {
      case 'version':
        return { ok: true, version: st.version() };
      case 'charger':
        return { ok: true, version: st.version(), data: st.lire(), photos: st.lirePhotos() };
      case 'photo':
        return { ok: true, donnees: typeof r.cle === 'string' ? st.lirePhoto(r.cle) : null };
      case 'photos': {
        const cles = Array.isArray(r.cles) ? r.cles.filter((c): c is string => typeof c === 'string').slice(0, 40) : [];
        return { ok: true, photos: Object.fromEntries(cles.map((c) => [c, st.lirePhoto(c)])) };
      }
      case 'photo_proposer':
        return st.verrou(() => proposerPhoto(st, r));
      case 'photo_decider':
        return st.verrou(() => deciderPhoto(st, r));
      case 'photo_envoyer':
        return st.verrou(() => envoyerPhoto(st, r));
      case 'journal': {
        // le journal (qui a fait quoi) n'est lu que par l'administratrice
        const id = lireJeton(st, r.jeton);
        if (!id) return err('session', 'Connecte-toi au bureau pour lire le journal.');
        if (!st.lire().comptes.some((c) => c.id === id && c.est_admin)) return err('droits', "Seule l'administratrice peut lire le journal.");
        return { ok: true, journal: st.lireJournal(r.tout === true) };
      }
      case 'connexion':
        return connexion(st, r);
      case 'inscription':
        return st.verrou(() => inscription(st, r));
      case 'pin':
        return st.verrou(() => changerPin(st, r));
      case 'verification':
        return verification(st, r);
      case 'securite':
        return st.verrou(() => securite(st, r));
      case 'ecrire':
        return st.verrou(() => ecrire(st, r));
      default:
        return err('requete', 'Action inconnue.');
    }
  } catch (e) {
    // le détail reste côté Google (journal d'exécution) : on ne le montre pas au public
    console.error(e);
    return err('serveur', 'Le serveur a eu un problème. Réessaie dans un instant.');
  }
}

function connexion(st: Stockage, r: Row): Reponse {
  const tel = normaliserTel(r.telephone);
  const cle = 'tel:' + tel;
  if (st.echecs('jour:' + cle) >= MAX_ECHECS_JOUR) return err('bloque', 'Trop d’essais : ce numéro est bloqué pour 6 heures. Appelle l’administratrice.');
  if (st.echecs(cle) >= MAX_ECHECS) return err('bloque', 'Trop d’essais. Attends 15 minutes ou appelle l’administratrice.');
  const code = st.lireCodes().find((c) => c.telephone === tel);
  if (!code || !pinValide(r.pin) || !egal(code.hash, hashPin(st, code.sel, r.pin as string))) {
    st.noterEchec(cle);
    st.noterEchec('jour:' + cle, DUREE_BLOCAGE);
    if (code && st.echecs('jour:' + cle) === MAX_ECHECS_JOUR) {
      st.journaliser([{ created_at: st.maintenant(), auteur_id: null, auteur_nom: 'Système', action: 'numéro bloqué 6 h (code secret)', table_nom: 'comptes', ligne_id: code.compte_id, ancienne: null, nouvelle: null }]);
    }
    return err('identifiants', 'Numéro ou code secret incorrect.');
  }
  st.effacerEchecs(cle);
  st.effacerEchecs('jour:' + cle);
  if (code.email) {
    // Double vérification : on envoie un code par e-mail et on demande la réponse à la question secrète.
    envoyerCode(st, 'connexion:' + code.compte_id, code.email, code.sel, 'Ton code de connexion');
    const exp = String(Date.now() + DUREE_CODE_MAIL * 1000);
    const defi = `${code.compte_id}.${exp}.${st.hmac('defi.' + code.compte_id + '.' + exp, st.propriete('SECRET'))}`;
    return { ok: true, etape: 'verification', defi, question: code.question ?? '', email: masquer(code.email) };
  }
  return { ok: true, compteId: code.compte_id, jeton: creerJeton(st, code.compte_id) };
}

/**
 * Depuis le classeur seulement (sa propriétaire) : effacer les blocages « trop d'essais » de tous les comptes.
 */
export function debloquerConnexions(st: Stockage): number {
  const codes = st.lireCodes();
  for (const c of codes) {
    for (const k of ['tel:' + c.telephone, 'jour:tel:' + c.telephone, 'verif:' + c.compte_id, 'mail:' + c.compte_id]) st.effacerEchecs(k);
  }
  return codes.length;
}

/** Depuis le classeur seulement : donner un nouveau code à 4 chiffres à un compte (code oublié). */
export function nouveauCodeSecretDepuisClasseur(st: Stockage, telephone: unknown, pin: unknown): Reponse {
  const tel = normaliserTel(telephone);
  const code = st.lireCodes().find((c) => c.telephone === tel);
  if (!code) return err('donnees', 'Aucun compte du bureau avec ce numéro.');
  if (!pinValide(pin)) return err('donnees', 'Le code secret doit avoir 4 chiffres.');
  st.ecrireCode({ ...code, hash: hashPin(st, code.sel, pin as string), created_at: st.maintenant() });
  debloquerConnexions(st);
  const data = st.lire();
  const compte = data.comptes.find((c) => c.id === code.compte_id) ?? null;
  st.journaliser([
    { created_at: st.maintenant(), auteur_id: null, auteur_nom: 'Classeur (propriétaire)', action: 'code secret changé', table_nom: 'comptes', ligne_id: code.compte_id, ancienne: null, nouvelle: null },
  ]);
  return { ok: true, nom: compte ? nomAuteur(data, compte) : '' };
}

/** « aicha@gmail.com » → « ai•••@gmail.com » */
export function masquer(email: string): string {
  const [u, d] = email.split('@');
  return (u.length <= 2 ? u[0] ?? '' : u.slice(0, 2)) + '•••@' + (d ?? '');
}

/** Réponse à la question secrète : sans accents, sans majuscules, espaces simplifiés. « Thiès » = « thies ». */
export function normaliserReponse(r: unknown): string {
  let s = String(r ?? '').toLowerCase();
  try {
    s = s.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  } catch {
    /* sans normalize : on garde tel quel */
  }
  return s.replace(/[^a-z0-9]+/g, ' ').trim();
}

const hashReponse = (st: Stockage, sel: string, rep: unknown) => st.sha256(sel + ':reponse:' + normaliserReponse(rep));

function envoyerCode(st: Stockage, cle: string, email: string, sel: string, objet: string, extra: Row = {}) {
  const n = parseInt(st.sha256(st.hasard()).slice(0, 12), 16) % 1000000;
  const otp = String(n).padStart(6, '0');
  st.cacheEcrire('otp:' + cle, JSON.stringify({ hash: st.sha256(sel + ':otp:' + otp), ...extra }), DUREE_CODE_MAIL);
  st.envoyerMail(
    email,
    `🌺 Tour de famille : ${otp}`,
    `${objet} : ${otp}\n\nIl est valable 10 minutes.\n\nSi ce n’est pas toi qui essaies de te connecter, change ton code secret dans l’application (onglet Famille) : quelqu’un connaît ton numéro et ton code à 4 chiffres.`,
  );
}

function lireCodeMail(st: Stockage, cle: string): Row | null {
  const v = st.cacheLire('otp:' + cle);
  if (!v) return null;
  try {
    return JSON.parse(v) as Row;
  } catch {
    return null;
  }
}

const otpValide = (o: unknown) => typeof o === 'string' && /^\d{6}$/.test(o.trim());

/** Deuxième étape de la connexion : code reçu par e-mail + réponse à la question secrète. */
function verification(st: Stockage, r: Row): Reponse {
  const [id, exp, sig] = String(r.defi ?? '').split('.');
  if (!id || !exp || !sig || !egal(sig, st.hmac('defi.' + id + '.' + exp, st.propriete('SECRET'))) || Number(exp) < Date.now()) {
    return err('expire', 'Le code a expiré. Recommence la connexion.');
  }
  const cle = 'verif:' + id;
  if (st.echecs(cle) >= MAX_ECHECS) return err('bloque', 'Trop d’essais. Attends 15 minutes et recommence la connexion.');
  const code = st.lireCodes().find((c) => c.compte_id === id);
  const attendu = lireCodeMail(st, 'connexion:' + id);
  if (!code || !attendu) return err('expire', 'Le code a expiré. Recommence la connexion.');
  const bonCode = otpValide(r.otp) && egal(String(attendu.hash), st.sha256(code.sel + ':otp:' + String(r.otp).trim()));
  const bonneReponse = !!code.reponse && egal(code.reponse, hashReponse(st, code.sel, r.reponse));
  if (!bonCode || !bonneReponse) {
    st.noterEchec(cle);
    if (st.echecs(cle) >= MAX_ECHECS) st.cacheEffacer('otp:connexion:' + id);
    return err('identifiants', !bonCode ? 'Le code reçu par e-mail est incorrect.' : 'La réponse à ta question secrète est incorrecte.');
  }
  st.effacerEchecs(cle);
  st.cacheEffacer('otp:connexion:' + id);
  return { ok: true, compteId: id, jeton: creerJeton(st, id, Date.now(), DUREE_SESSION_PROTEGEE) };
}

/** Activer la double vérification sur son propre compte (la désactiver se fait depuis le classeur, par sa propriétaire). */
function securite(st: Stockage, r: Row): Reponse {
  const id = lireJeton(st, r.jeton);
  if (!id) return err('session', 'Reconnecte-toi au bureau.');
  const code = st.lireCodes().find((c) => c.compte_id === id);
  if (!code) return err('donnees', 'Compte introuvable.');
  const active = !!code.email;
  if (r.etape === 'etat') return { ok: true, active, email: active ? masquer(code.email!) : null, question: code.question ?? null };
  if (!st.lire().comptes.some((c) => c.id === id && c.est_admin)) return err('droits', "La double vérification est réservée à l'administratrice.");
  if (active) return err('deja', 'La double vérification est déjà active. Pour la changer, désactive-la d’abord depuis le classeur Google (menu 🌺 Tour de famille).');
  if (r.etape === 'envoyer') {
    const email = String(r.email ?? '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 200) return err('donnees', 'Adresse e-mail invalide.');
    const cle = 'mail:' + id;
    if (st.echecs(cle) >= MAX_ECHECS) return err('bloque', 'Trop d’envois. Attends 15 minutes.');
    st.noterEchec(cle);
    envoyerCode(st, 'activation:' + id, email, code.sel, 'Ton code pour activer la double vérification', { email });
    return { ok: true, email: masquer(email) };
  }
  if (r.etape === 'confirmer') {
    const question = String(r.question ?? '').trim().slice(0, 200);
    if (question.length < 5) return err('donnees', 'Écris ta question secrète.');
    if (normaliserReponse(r.reponse).length < 2) return err('donnees', 'Écris la réponse à ta question.');
    const cle = 'verif:' + id;
    if (st.echecs(cle) >= MAX_ECHECS) return err('bloque', 'Trop d’essais. Attends 15 minutes.');
    const attendu = lireCodeMail(st, 'activation:' + id);
    if (!attendu) return err('expire', 'Le code a expiré. Demande un nouveau code.');
    if (!otpValide(r.otp) || !egal(String(attendu.hash), st.sha256(code.sel + ':otp:' + String(r.otp).trim()))) {
      st.noterEchec(cle);
      return err('identifiants', 'Le code reçu par e-mail est incorrect.');
    }
    st.cacheEffacer('otp:activation:' + id);
    st.effacerEchecs(cle);
    st.ecrireCode({ ...code, email: String(attendu.email), question, reponse: hashReponse(st, code.sel, r.reponse) });
    const data = st.lire();
    const compte = data.comptes.find((c) => c.id === id) ?? null;
    st.journaliser([
      { created_at: st.maintenant(), auteur_id: id, auteur_nom: nomAuteur(data, compte), action: 'double vérification activée', table_nom: 'comptes', ligne_id: id, ancienne: null, nouvelle: null },
    ]);
    // La session actuelle devient une session courte, comme après une connexion complète.
    return { ok: true, jeton: creerJeton(st, id, Date.now(), DUREE_SESSION_PROTEGEE) };
  }
  return err('requete', 'Étape inconnue.');
}

function inscription(st: Stockage, r: Row): Reponse {
  const tel = normaliserTel(r.telephone);
  if (tel.length < 7) return err('donnees', 'Numéro de téléphone invalide.');
  if (!pinValide(r.pin)) return err('donnees', 'Le code secret doit avoir 4 chiffres.');
  const poste = (r.poste_demande ?? null) as Poste | null;
  if (poste !== null && !POSTES.includes(poste)) return err('donnees', 'Poste inconnu.');
  const data = st.lire();
  const membre = typeof r.membre_id === 'string' ? data.membres.find((m) => m.id === r.membre_id && m.active) : undefined;
  if (r.membre_id && !membre) return err('donnees', 'Ce nom ne fait pas partie de la famille.');
  // dès que la liste de la famille existe, on s'inscrit avec son nom de la liste (seule la toute première, avant la liste, tape son nom)
  if (!membre && data.membres.some((m) => m.active)) return err('donnees', 'Choisis ton nom dans la liste de la famille.');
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
    rang: null,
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
    ...code,
    compte_id: cible,
    telephone: code?.telephone ?? normaliserTel(compte.telephone),
    sel: code?.sel ?? sel,
    hash: hashPin(st, code?.sel ?? sel, r.pin as string),
    created_at: st.maintenant(),
  });
  st.effacerEchecs('tel:' + (code?.telephone ?? ''));
  st.effacerEchecs('jour:tel:' + (code?.telephone ?? ''));
  st.journaliser([
    { created_at: st.maintenant(), auteur_id: auteurId, auteur_nom: nomAuteur(data, auteur), action: 'code secret changé', table_nom: 'comptes', ligne_id: cible, ancienne: null, nouvelle: null },
  ]);
  return { ok: true };
}

export const PHOTO_MAX = 600000; // caractères (environ 450 Ko d'image)
const PHOTO_FORMAT = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+=*$/;

export const PORTRAIT_MAX = 150000;

/** Une date strictement après les versions déjà enregistrées (deux envois dans la même milliseconde restent dans l'ordre). */
function horodater(st: Stockage, cles: string[]): string {
  const meta = st.lirePhotos();
  const der = cles.map((c) => meta[c]).filter(Boolean).sort().at(-1);
  const t = st.maintenant();
  return der && t <= der ? new Date(Date.parse(der) + 1).toISOString() : t;
}

/** Un membre (sans compte) propose sa photo ; elle n'apparaît qu'après la validation de l'administratrice. */
function proposerPhoto(st: Stockage, r: Row): Reponse {
  const data = st.lire();
  const membre = data.membres.find((m) => m.id === r.membre_id && m.active);
  if (!membre) return err('donnees', 'Choisis d’abord ton nom.');
  const donnees = String(r.donnees ?? '');
  if (donnees.length > PORTRAIT_MAX) return err('donnees', 'La photo est trop lourde.');
  if (!PHOTO_FORMAT.test(donnees)) return err('donnees', 'Ce fichier n’est pas une photo.');
  const cle = 'proposition:' + membre.id;
  if (st.echecs(cle) >= MAX_ECHECS) return err('bloque', 'Trop d’envois. Attends 15 minutes.');
  st.noterEchec(cle);
  const maj = horodater(st, [cle, 'membre:' + membre.id, 'refus:' + membre.id]);
  st.ecrirePhoto(cle, donnees, maj, membre.nom);
  st.journaliser([{ created_at: maj, auteur_id: null, auteur_nom: membre.nom, action: 'photo proposée', table_nom: 'photos', ligne_id: membre.id, ancienne: null, nouvelle: null }]);
  st.nouvelleVersion();
  return { ok: true, maj };
}

function deciderPhoto(st: Stockage, r: Row): Reponse {
  const id = lireJeton(st, r.jeton);
  if (!id) return err('session', 'Reconnecte-toi au bureau (onglet Famille).');
  const data = st.lire();
  const compte = data.comptes.find((c) => c.id === id) ?? null;
  const membreId = String(r.membre_id ?? '');
  const refus = peutChangerPhoto(compte, 'membre:' + membreId);
  if (refus) return err('droits', refus);
  if (!photoEnAttente(st.lirePhotos(), membreId)) return err('donnees', 'Aucune photo en attente pour ce membre.');
  const maj = horodater(st, ['proposition:' + membreId, 'membre:' + membreId, 'refus:' + membreId]);
  const nom = nomAuteur(data, compte);
  if (r.accepter === true) {
    const donnees = st.lirePhoto('proposition:' + membreId);
    if (!donnees) return err('donnees', 'Photo introuvable.');
    st.ecrirePhoto('membre:' + membreId, donnees, maj, nom);
  } else {
    st.ecrirePhoto('refus:' + membreId, '-', maj, nom);
  }
  st.journaliser([
    { created_at: maj, auteur_id: id, auteur_nom: nom, action: r.accepter === true ? 'photo validée' : 'photo refusée', table_nom: 'photos', ligne_id: membreId, ancienne: null, nouvelle: null },
  ]);
  st.nouvelleVersion();
  return { ok: true };
}

function envoyerPhoto(st: Stockage, r: Row): Reponse {
  const id = lireJeton(st, r.jeton);
  if (!id) return err('session', 'Reconnecte-toi au bureau (onglet Famille).');
  const data = st.lire();
  const compte = data.comptes.find((c) => c.id === id) ?? null;
  const cle = String(r.cle ?? '');
  const refus = peutChangerPhoto(compte, cle);
  if (refus) return err('droits', refus);
  const donnees = String(r.donnees ?? '');
  if (donnees.length > PHOTO_MAX) return err('donnees', 'La photo est trop lourde.');
  if (!PHOTO_FORMAT.test(donnees)) return err('donnees', 'Ce fichier n’est pas une photo.');
  const maj = st.maintenant();
  const nom = nomAuteur(data, compte);
  st.ecrirePhoto(cle, donnees, maj, nom);
  st.journaliser([{ created_at: maj, auteur_id: id, auteur_nom: nom, action: 'photo changée', table_nom: 'photos', ligne_id: cle, ancienne: null, nouvelle: null }]);
  st.nouvelleVersion();
  return { ok: true, maj };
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
  // qui a modifié cette ligne en dernier (lu dans le journal seulement en cas de conflit, c'est rare)
  let journal: JournalEntry[] | null = null;
  const dernierAuteur = (table: TableName, ligne: Row): string | null => {
    journal ??= st.lireJournal(false);
    const id = cleDe(table, ligne);
    let e: JournalEntry | undefined;
    for (const x of journal) if (x.table_nom === table && x.ligne_id === id && (!e || x.created_at >= e.created_at)) e = x;
    if (!e) return null;
    return e.auteur_id === compteId ? 'toi-même (depuis un autre téléphone)' : (e.auteur_nom ?? null);
  };
  for (const brut of ops) {
    const op = nettoyerOp(brut);
    if (typeof op === 'string') {
      resultats.push(op);
      continue;
    }
    const refus = peutEcrire(compte, op) ?? conflitInteret(data, compte, op) ?? conflitConcurrent(data, op, dernierAuteur);
    if (refus) {
      resultats.push(refus);
      continue;
    }
    // Une personne ne change pas elle-même son numéro de connexion
    if (op.kind === 'update' && op.table === 'comptes' && !compte.est_admin) delete op.patch.telephone;
    const suivant = applyOp(data, op, ctx);
    // Les règles de cohérence (coherence.ts) : rien ne doit les casser, quel que soit le chemin
    const casse = cassePar(data, suivant, ctx.now.slice(0, 10)); // date du serveur, heure du Sénégal (UTC)
    if (casse) {
      resultats.push(casse);
      continue;
    }
    data = suivant;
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
