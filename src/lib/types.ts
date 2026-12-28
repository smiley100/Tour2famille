export type Poste = 'presidence' | 'secretariat' | 'tresorerie' | 'ambiance' | 'communication';

export const POSTES: Poste[] = ['presidence', 'secretariat', 'tresorerie', 'ambiance', 'communication'];

export const POSTE_LABEL: Record<Poste, string> = {
  presidence: 'Présidence',
  secretariat: 'Secrétariat',
  tresorerie: 'Trésorerie',
  ambiance: 'Ambiance',
  communication: 'Communication',
};

/** Chaque poste a deux places : la titulaire et sa remplaçante (pour la présidence : présidente et vice-présidente). */
export type Rang = 'titulaire' | 'adjoint';
export const RANGS: Rang[] = ['titulaire', 'adjoint'];

export function rangLabel(poste: Poste, rang: Rang | null | undefined): string {
  const r = rang ?? 'titulaire';
  if (poste === 'presidence') return r === 'titulaire' ? 'Présidente' : 'Vice-présidente';
  return r === 'titulaire' ? 'Titulaire' : 'Remplaçante';
}

/** « Trésorerie (remplaçante) », « Vice-présidente » */
export function posteComplet(poste: Poste, rang: Rang | null | undefined): string {
  if (poste === 'presidence') return rangLabel(poste, rang);
  return `${POSTE_LABEL[poste]} (${rangLabel(poste, rang).toLowerCase()})`;
}

export const POSTE_ICON: Record<Poste, string> = {
  presidence: '👑',
  secretariat: '📝',
  tresorerie: '💰',
  ambiance: '🎶',
  communication: '📣',
};

export const POSTE_ROLE: Record<Poste, string> = {
  presidence: 'Programme les tours et tire au sort les binômes',
  secretariat: 'Liste des membres, présences et comptes rendus',
  tresorerie: 'Cotisations, amendes et demandes de permission',
  ambiance: 'Programme de chaque tour : repas, thème, animation',
  communication: 'Annonces pour toute la famille',
};

export interface Membre {
  id: string;
  nom: string;
  telephone: string | null;
  couleur: string;
  active: boolean;
  date_entree: string; // AAAA-MM-JJ
  date_sortie: string | null;
  created_at: string;
}

export interface Compte {
  id: string; // = utilisateur authentifié
  membre_id: string | null;
  nom: string;
  telephone: string | null;
  email: string | null;
  poste_demande: Poste | null;
  poste: Poste | null;
  poste_valide: boolean;
  /** Titulaire ou remplaçante du poste (vide = titulaire, pour les comptes d'avant). */
  rang: Rang | null;
  est_admin: boolean;
  created_at: string;
}

export type StatutTour = 'a_venir' | 'en_cours' | 'termine' | 'annule';

export interface Tour {
  id: string;
  numero: number;
  date: string; // AAAA-MM-JJ
  heure_debut: string; // HH:MM
  lieu: string | null;
  hote_1: string | null;
  hote_2: string | null;
  statut: StatutTour;
  programme_ambiance: string | null;
  compte_rendu: string | null;
  montant_cotisation_applique: number | null;
  motif_annulation: string | null;
  created_at: string;
}

export type StatutPresence = 'presente' | 'absente' | null;

export interface Presence {
  tour_id: string;
  membre_id: string;
  statut: StatutPresence;
  heure_arrivee: string | null; // HH:MM
  updated_at: string;
}

/** Comment l'argent a été donné : en main (billets) ou par transfert (Wave, Orange Money…). */
export type Moyen = 'especes' | 'mobile_money';
export const MOYEN_LABEL: Record<Moyen, string> = { especes: '💵 Espèces', mobile_money: '📱 Mobile money' };

export interface Cotisation {
  tour_id: string;
  membre_id: string;
  /** Ce qu'elle a donné en tout pour ce tour (la moitié va à chaque hôte, sauf si `pour_hote`). */
  montant: number | null;
  payee: boolean;
  date_paiement: string | null;
  saisie_par: string | null;
  /** null : pour les deux hôtes ; sinon, l'unique hôte pour qui elle a cotisé. */
  pour_hote: string | null;
  moyen: Moyen | null;
  /** Dette réglée plus tard : la part ajoutée, quand et comment (le versement du jour J reste intact). */
  complement: number | null;
  /** L'hôte pour qui le complément a été versé. */
  complement_pour: string | null;
  date_complement: string | null;
  moyen_complement: Moyen | null;
}

export type TypeAmende = 'retard' | 'absences' | 'autre';

export interface Amende {
  id: string;
  membre_id: string;
  tour_id: string | null;
  type: TypeAmende;
  montant: number | null;
  motif: string;
  payee: boolean;
  date_paiement: string | null;
  annulee: boolean;
  motif_annulation: string | null;
  saisie_par: string | null;
  created_at: string;
  moyen: Moyen | null;
}

export type StatutDemande = 'en_attente' | 'acceptee' | 'refusee';

export interface Demande {
  id: string;
  membre_id: string;
  type: 'permission' | 'autre';
  tours: string[];
  motif: string;
  statut: StatutDemande;
  decidee_par: string | null;
  date_decision: string | null;
  commentaire: string | null;
  created_at: string;
}

export interface Annonce {
  id: string;
  texte: string;
  auteur: string | null;
  archivee: boolean;
  created_at: string;
}

export interface Reglages {
  id: number;
  heure_debut: string; // HH:MM
  heure_limite: string; // HH:MM
  amende_retard_1: number;
  amende_retard_2: number;
  montant_cotisation: number | null;
  amende_absences: number | null;
}

export interface JournalEntry {
  id: number;
  auteur_id: string | null;
  auteur_nom: string | null;
  action: string;
  table_nom: string;
  ligne_id: string | null;
  ancienne: Record<string, unknown> | null;
  nouvelle: Record<string, unknown> | null;
  created_at: string;
}

/** Le comptage de l'argent à la fin d'une séance : ce que l'appli attend, ce que la trésorerie a compté. */
export interface Comptage {
  id: string;
  tour_id: string;
  montant_cotisations_attendu: number;
  montant_cotisations_compte: number | null;
  montant_amendes_attendu: number;
  montant_amendes_compte: number | null;
  /** Depuis la séparation espèces / mobile money (les anciens comptages ne les ont pas). */
  montant_especes_attendu: number | null;
  montant_especes_compte: number | null;
  montant_mobile_attendu: number | null;
  montant_mobile_compte: number | null;
  commentaire: string | null;
  saisie_par: string | null;
  created_at: string;
}

/**
 * La caisse de la famille : un mouvement d'argent qui n'est ni une cotisation de tour (elles vont aux hôtes) ni une amende.
 * Entrée : versement pour un appel à cotiser, don, autre rentrée. Sortie : une dépense faite avec l'argent de la caisse.
 * Rien ne s'efface : une erreur s'annule (avec le motif) et on refait le bon mouvement.
 */
export interface MouvementCaisse {
  id: string;
  sens: 'entree' | 'sortie';
  montant: number;
  motif: string | null;
  /** Qui a versé (entrée) ou qui a reçu l'argent (sortie) ; facultatif pour une sortie. */
  membre_id: string | null;
  /** L'appel à cotiser auquel ce versement répond. */
  appel_id: string | null;
  moyen: Moyen | null;
  /** Le moment où l'argent est entré ou sorti. */
  date_paiement: string | null;
  annulee: boolean;
  motif_annulation: string | null;
  saisie_par: string | null;
  created_at: string;
}

/** « On demande à tout le monde de cotiser X pour la caisse » : chaque membre de la famille à cette date doit le montant. */
export interface Appel {
  id: string;
  motif: string;
  /** Par personne. */
  montant: number;
  /** Concerne les membres de la famille à cette date. */
  date: string;
  /** Celles qui en sont dispensées (décision de la trésorerie). */
  dispensees: string[];
  annulee: boolean;
  motif_annulation: string | null;
  saisie_par: string | null;
  created_at: string;
}

export interface Data {
  membres: Membre[];
  comptes: Compte[];
  tours: Tour[];
  presences: Presence[];
  cotisations: Cotisation[];
  amendes: Amende[];
  demandes: Demande[];
  annonces: Annonce[];
  comptages: Comptage[];
  caisse: MouvementCaisse[];
  appels: Appel[];
  reglages: Reglages;
}

export type TableName = keyof Data;

export const DEFAULT_REGLAGES: Reglages = {
  id: 1,
  heure_debut: '13:00',
  heure_limite: '13:30',
  amende_retard_1: 250,
  amende_retard_2: 500,
  montant_cotisation: null,
  amende_absences: null,
};

export const EMPTY_DATA: Data = {
  membres: [],
  comptes: [],
  tours: [],
  presences: [],
  cotisations: [],
  amendes: [],
  demandes: [],
  annonces: [],
  comptages: [],
  caisse: [],
  appels: [],
  reglages: DEFAULT_REGLAGES,
};

/** Clé primaire de chaque table (les présences et cotisations ont une clé composée). */
export const TABLE_KEYS: Record<TableName, string[]> = {
  membres: ['id'],
  comptes: ['id'],
  tours: ['id'],
  presences: ['tour_id', 'membre_id'],
  cotisations: ['tour_id', 'membre_id'],
  amendes: ['id'],
  demandes: ['id'],
  annonces: ['id'],
  comptages: ['id'],
  caisse: ['id'],
  appels: ['id'],
  reglages: ['id'],
};

/**
 * Une écriture : appliquée tout de suite à l'écran, puis envoyée au serveur (file d'attente hors ligne).
 * `attendu` : ce que le téléphone voyait de la ligne (voir concurrence.ts) ; null = elle n'existait pas pour lui.
 */
export type Op =
  | { kind: 'insert'; table: TableName; row: Record<string, unknown>; attendu?: Record<string, unknown> | null }
  | { kind: 'update'; table: TableName; key: Record<string, unknown>; patch: Record<string, unknown>; attendu?: Record<string, unknown> | null }
  | { kind: 'upsert'; table: TableName; row: Record<string, unknown>; attendu?: Record<string, unknown> | null }
  | { kind: 'rpc'; fn: 'commencer_seance' | 'terminer_tour'; args: { p_tour: string } };
