import { TABLE_KEYS, type Op, type Reglages, type TableName } from '../lib/types';

/**
 * Colonnes de chaque feuille du classeur Google, dans l'ordre.
 * Types : s = texte, n = nombre, b = oui/non, j = liste (JSON).
 * Le serveur ne garde que ces colonnes : impossible d'ajouter n'importe quoi.
 */
export type TypeCol = 's' | 'n' | 'b' | 'j';

export const SCHEMA: Record<TableName, [string, TypeCol][]> = {
  membres: [['id', 's'], ['nom', 's'], ['telephone', 's'], ['couleur', 's'], ['active', 'b'], ['date_entree', 's'], ['date_sortie', 's'], ['created_at', 's']],
  comptes: [['id', 's'], ['membre_id', 's'], ['nom', 's'], ['telephone', 's'], ['email', 's'], ['poste_demande', 's'], ['poste', 's'], ['poste_valide', 'b'], ['est_admin', 'b'], ['created_at', 's'], ['rang', 's']],
  tours: [
    ['id', 's'], ['numero', 'n'], ['date', 's'], ['heure_debut', 's'], ['lieu', 's'], ['hote_1', 's'], ['hote_2', 's'], ['statut', 's'],
    ['programme_ambiance', 's'], ['compte_rendu', 's'], ['montant_cotisation_applique', 'n'], ['motif_annulation', 's'], ['created_at', 's'],
  ],
  presences: [['tour_id', 's'], ['membre_id', 's'], ['statut', 's'], ['heure_arrivee', 's'], ['updated_at', 's']],
  cotisations: [['tour_id', 's'], ['membre_id', 's'], ['montant', 'n'], ['payee', 'b'], ['date_paiement', 's'], ['saisie_par', 's'], ['pour_hote', 's'], ['moyen', 's'],
    ['complement', 'n'], ['complement_pour', 's'], ['date_complement', 's'], ['moyen_complement', 's'],
  ],
  amendes: [
    ['id', 's'], ['membre_id', 's'], ['tour_id', 's'], ['type', 's'], ['montant', 'n'], ['motif', 's'], ['payee', 'b'], ['date_paiement', 's'],
    ['annulee', 'b'], ['motif_annulation', 's'], ['saisie_par', 's'], ['created_at', 's'], ['moyen', 's'],
  ],
  demandes: [
    ['id', 's'], ['membre_id', 's'], ['type', 's'], ['tours', 'j'], ['motif', 's'], ['statut', 's'], ['decidee_par', 's'], ['date_decision', 's'],
    ['commentaire', 's'], ['created_at', 's'],
  ],
  annonces: [['id', 's'], ['texte', 's'], ['auteur', 's'], ['archivee', 'b'], ['created_at', 's']],
  comptages: [
    ['id', 's'], ['tour_id', 's'], ['montant_cotisations_attendu', 'n'], ['montant_cotisations_compte', 'n'], ['montant_amendes_attendu', 'n'],
    ['montant_amendes_compte', 'n'], ['commentaire', 's'], ['saisie_par', 's'], ['created_at', 's'],
    ['montant_especes_attendu', 'n'], ['montant_especes_compte', 'n'], ['montant_mobile_attendu', 'n'], ['montant_mobile_compte', 'n'],
  ],
  caisse: [
    ['id', 's'], ['sens', 's'], ['montant', 'n'], ['motif', 's'], ['membre_id', 's'], ['appel_id', 's'], ['moyen', 's'], ['date_paiement', 's'],
    ['annulee', 'b'], ['motif_annulation', 's'], ['saisie_par', 's'], ['created_at', 's'],
  ],
  appels: [['id', 's'], ['motif', 's'], ['montant', 'n'], ['date', 's'], ['dispensees', 'j'], ['annulee', 'b'], ['motif_annulation', 's'], ['saisie_par', 's'], ['created_at', 's']],
  reglages: [['id', 'n'], ['heure_debut', 's'], ['heure_limite', 's'], ['amende_retard_1', 'n'], ['amende_retard_2', 'n'], ['montant_cotisation', 'n'], ['amende_absences', 'n']],
};

export const JOURNAL_COLS = ['id', 'created_at', 'auteur_id', 'auteur_nom', 'action', 'table_nom', 'ligne_id', 'ancienne', 'nouvelle'];
/** Photos découpées en morceaux (une cellule Google Sheets contient au plus 50 000 caractères). Rien n'est effacé : la dernière version fait foi. */
export const PHOTOS_COLS = ['cle', 'maj', 'partie', 'total', 'donnees', 'auteur'];
export const CODES_COLS = ['compte_id', 'telephone', 'sel', 'hash', 'created_at', 'email', 'question', 'reponse'];

const ENUMS: Record<string, (string | null)[]> = {
  'presences.statut': ['presente', 'absente', null],
  'cotisations.moyen': ['especes', 'mobile_money', null],
  'cotisations.moyen_complement': ['especes', 'mobile_money', null],
  'amendes.moyen': ['especes', 'mobile_money', null],
  'caisse.moyen': ['especes', 'mobile_money', null],
  'caisse.sens': ['entree', 'sortie'],
  'tours.statut': ['a_venir', 'en_cours', 'termine', 'annule'],
  'amendes.type': ['retard', 'absences', 'autre'],
  'demandes.type': ['permission', 'autre'],
  'demandes.statut': ['en_attente', 'acceptee', 'refusee'],
  'comptes.poste': ['presidence', 'secretariat', 'tresorerie', 'ambiance', 'communication', null],
  'comptes.rang': ['titulaire', 'adjoint', null],
  'comptes.poste_demande': ['presidence', 'secretariat', 'tresorerie', 'ambiance', 'communication', null],
};

/** Colonnes remplies uniquement par le serveur (qui a saisi, qui a décidé). */
const SERVEUR_SEUL = ['saisie_par', 'decidee_par', 'date_decision'];

/** Heures « HH:MM ». */
const HEURES = ['heure_debut', 'heure_limite', 'heure_arrivee'];

const OBLIGATOIRES: Partial<Record<TableName, string[]>> = {
  membres: ['nom'],
  tours: ['numero', 'date'],
  amendes: ['membre_id', 'type'],
  demandes: ['membre_id'],
  annonces: ['texte'],
  comptages: ['tour_id', 'montant_especes_compte', 'montant_mobile_compte'],
  caisse: ['sens', 'montant', 'moyen', 'date_paiement'],
  appels: ['motif', 'montant', 'date'],
};

type Row = Record<string, unknown>;

/** Convertit une valeur brute (cellule ou envoi du téléphone) dans le bon type. */
export function convertir(v: unknown, t: TypeCol): unknown {
  if (t === 'b') return v === true || v === 'oui' || v === 'TRUE' || v === 'true' || v === 1;
  if (t === 'j') {
    let x = v;
    if (typeof x === 'string') {
      try {
        x = x ? JSON.parse(x) : [];
      } catch {
        x = [];
      }
    }
    return Array.isArray(x) ? x.filter((e) => typeof e === 'string') : [];
  }
  if (v === null || v === undefined || v === '') return null;
  if (t === 'n') {
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }
  if (v instanceof Date) return v.toISOString();
  return String(v).slice(0, 5000);
}

export function ligneDepuisCellules(table: TableName, cellules: unknown[]): Row {
  const row: Row = {};
  SCHEMA[table].forEach(([c, t], i) => (row[c] = convertir(cellules[i], t)));
  return row;
}

export function cellulesDepuisLigne(table: TableName, row: Row): unknown[] {
  return SCHEMA[table].map(([c, t]) => versCellule(row[c], t));
}

export function versCellule(v: unknown, t: TypeCol): unknown {
  if (v === null || v === undefined) return '';
  if (t === 'b') return v ? 'oui' : 'non';
  if (t === 'n') return typeof v === 'number' ? v : Number(v);
  if (t === 'j') return "'" + JSON.stringify(v);
  // l'apostrophe force le texte : pas de conversion en date ni de formule (« +221… », « =… »)
  return "'" + String(v);
}

export function cleDe(table: TableName, row: Row): string {
  return TABLE_KEYS[table].map((k) => String(row[k] ?? '')).join('/');
}

function nettoyerChamps(table: TableName, src: unknown, partiel: boolean): Row | string {
  if (!src || typeof src !== 'object' || Array.isArray(src)) return 'Données invalides.';
  const cols = new Map(SCHEMA[table]);
  const out: Row = {};
  for (const [k, v] of Object.entries(src as Row)) {
    const t = cols.get(k);
    if (!t || SERVEUR_SEUL.includes(k)) continue;
    const val = convertir(v, t);
    if (t === 'n' && val !== null && (k.startsWith('montant') || k.startsWith('amende_'))) {
      const n = val as number;
      if (n < 0 || n > 10_000_000 || !Number.isInteger(n)) return `Montant invalide pour ${k} : un nombre entier de FCFA, positif.`;
    }
    const e = ENUMS[`${table}.${k}`];
    if (e && !e.includes(val as string | null)) return `Valeur non autorisée pour ${k}.`;
    if (HEURES.includes(k) && val !== null && !/^([01]\d|2[0-3]):[0-5]\d/.test(String(val))) return `Heure invalide pour ${k}.`;
    out[k] = val;
  }
  for (const k of OBLIGATOIRES[table] ?? []) {
    // à la création : obligatoire ; en modification : on ne peut pas le vider
    if (partiel ? k in out && (out[k] === null || out[k] === '') : out[k] === null || out[k] === undefined || out[k] === '') return `Il manque : ${k}.`;
  }
  return out;
}

/** Vérifie et nettoie une écriture envoyée par un téléphone. Renvoie un message d'erreur si elle est invalide. */
export function nettoyerOp(op: unknown): Op | string {
  if (!op || typeof op !== 'object') return 'Écriture invalide.';
  const o = op as Row;
  if (o.kind === 'rpc') {
    const args = o.args as Row | undefined;
    if ((o.fn !== 'commencer_seance' && o.fn !== 'terminer_tour') || typeof args?.p_tour !== 'string') return 'Action inconnue.';
    return { kind: 'rpc', fn: o.fn, args: { p_tour: args.p_tour } };
  }
  const table = o.table as TableName;
  if (!(table in SCHEMA)) return 'Table inconnue.';
  const cles = TABLE_KEYS[table];
  if (o.kind === 'insert' || o.kind === 'upsert') {
    if (table === 'comptes') return 'Les comptes se créent par l’inscription au bureau.';
    const row = nettoyerChamps(table, o.row, o.kind === 'upsert');
    if (typeof row === 'string') return row;
    if (table === 'reglages') row.id = 1;
    if (cles.some((k) => row[k] === null || row[k] === undefined || row[k] === '')) return 'Identifiant manquant.';
    return avecAttenduNettoye({ kind: o.kind, table, row }, o.attendu);
  }
  if (o.kind === 'update') {
    const key = o.key as Row | undefined;
    if (!key || cles.some((k) => typeof key[k] !== 'string' && typeof key[k] !== 'number')) return 'Identifiant manquant.';
    const patch = nettoyerChamps(table, o.patch, true);
    if (typeof patch === 'string') return patch;
    for (const k of cles) delete patch[k];
    const k2: Row = {};
    for (const k of cles) k2[k] = table === 'reglages' ? 1 : key[k];
    return avecAttenduNettoye({ kind: 'update', table, key: k2, patch }, o.attendu);
  }
  return 'Écriture invalide.';
}

/** « Ce que le téléphone voyait » : seulement des colonnes connues, aux mêmes types que le classeur (sans les refuser). */
function avecAttenduNettoye(op: Op, brut: unknown): Op {
  if (op.kind === 'rpc' || brut === undefined) return op;
  if (brut === null) return { ...op, attendu: null };
  if (typeof brut !== 'object' || Array.isArray(brut)) return op;
  const cols = new Map(SCHEMA[op.table]);
  const attendu: Row = {};
  for (const [k, v] of Object.entries(brut as Row)) {
    if (k === '_dernier') attendu[k] = typeof v === 'string' ? v : null;
    const t = cols.get(k);
    if (t) attendu[k] = convertir(v, t);
  }
  return { ...op, attendu };
}

/** Réglages lus dans la feuille, avec les valeurs par défaut du cahier des charges. Les montants vides restent « à fixer ». */
export function reglagesDepuis(o: Row | undefined): Reglages {
  const x = o ?? {};
  const n = (v: unknown, d: number | null) => (typeof v === 'number' ? v : d);
  return {
    id: 1,
    heure_debut: typeof x.heure_debut === 'string' && x.heure_debut ? x.heure_debut.slice(0, 5) : '13:00',
    heure_limite: typeof x.heure_limite === 'string' && x.heure_limite ? x.heure_limite.slice(0, 5) : '13:30',
    amende_retard_1: n(x.amende_retard_1, 250) as number,
    amende_retard_2: n(x.amende_retard_2, 500) as number,
    montant_cotisation: n(x.montant_cotisation, null),
    amende_absences: n(x.amende_absences, null),
  };
}
