import type { Amende, Data, Membre, Presence, Reglages, Tour } from './types';

export function minutes(hhmm: string | null | undefined): number {
  if (!hhmm) return 0;
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + (m || 0);
}

/**
 * Amende de retard (règle 4.1) :
 *  - jusqu'à l'heure de début : 0
 *  - après le début et jusqu'à la limite : amende_retard_1
 *  - après la limite : amende_retard_2
 * L'heure de début peut être propre au tour ; l'écart début → limite vient des réglages.
 */
export function amendeRetard(arrivee: string | null, heureDebutTour: string | null, r: Reglages): number {
  if (!arrivee) return 0;
  const debut = minutes(heureDebutTour || r.heure_debut);
  const limite = debut + (minutes(r.heure_limite) - minutes(r.heure_debut));
  const a = minutes(arrivee);
  if (a <= debut) return 0;
  if (a <= limite) return r.amende_retard_1;
  return r.amende_retard_2;
}

export function trierTours(tours: Tour[]): Tour[] {
  return [...tours].sort((a, b) => (a.date === b.date ? a.numero - b.numero : a.date < b.date ? -1 : 1));
}

export function toursActifs(data: Data): Tour[] {
  return trierTours(data.tours.filter((t) => t.statut !== 'annule'));
}

export function toursTermines(data: Data): Tour[] {
  return trierTours(data.tours.filter((t) => t.statut === 'termine'));
}

export function estHote(tour: Tour | null | undefined, membreId: string): boolean {
  return !!tour && (tour.hote_1 === membreId || tour.hote_2 === membreId);
}

export function membreALaDate(m: Membre, date: string): boolean {
  return m.date_entree <= date && (m.date_sortie === null || m.date_sortie > date) && (m.active || m.date_sortie !== null);
}

export function presenceDe(data: Data, tourId: string, membreId: string): Presence | undefined {
  return data.presences.find((p) => p.tour_id === tourId && p.membre_id === membreId);
}

/**
 * Les personnes concernées par un tour.
 * Pour un tour terminé : celles qui ont une ligne de présence (la clôture note absentes celles qui n'étaient pas cochées).
 * Sinon : les membres inscrites à la date du tour.
 */
export function participants(data: Data, tour: Tour): Membre[] {
  const parId = new Map(data.membres.map((m) => [m.id, m]));
  if (tour.statut === 'termine') {
    const ids = new Set(data.presences.filter((p) => p.tour_id === tour.id && p.statut).map((p) => p.membre_id));
    for (const h of [tour.hote_1, tour.hote_2]) if (h) ids.add(h);
    return trierMembres([...ids].map((id) => parId.get(id)).filter((m): m is Membre => !!m));
  }
  const liste = data.membres.filter((m) => membreALaDate(m, tour.date) || estHote(tour, m.id));
  return trierMembres(liste);
}

export function trierMembres(ms: Membre[]): Membre[] {
  return [...ms].sort((a, b) => a.nom.localeCompare(b.nom, 'fr'));
}

export function permissionAcceptee(data: Data, membreId: string, tourId: string): boolean {
  return data.demandes.some(
    (d) => d.membre_id === membreId && d.type === 'permission' && d.statut === 'acceptee' && d.tours.includes(tourId),
  );
}

export function permissionEnAttente(data: Data, membreId: string): boolean {
  return data.demandes.some((d) => d.membre_id === membreId && d.type === 'permission' && d.statut === 'en_attente');
}

export interface CasAbsences {
  membre_id: string;
  tours: Tour[]; // les deux tours manqués
  tour: Tour; // le 2ᵉ tour, auquel l'amende est rattachée
  amende: Amende | null; // amende « absences » déjà enregistrée pour ce cas (éventuellement annulée)
}

export interface AnalyseAbsences {
  cas: CasAbsences[];
  /** Personnes à 1 absence non excusée au dernier tour (risque d'amende au prochain). */
  aRisque: { membre_id: string; tour: Tour }[];
}

/**
 * Règle 4.2 : 2 tours consécutifs manqués sans permission acceptée → amende.
 * Les hôtes sont présentes. Une absence avec permission acceptée ne compte pas et interrompt la série.
 * Une fois le cas atteint, le compteur repart de zéro.
 */
export function analyseAbsences(data: Data, avantTourId?: string): AnalyseAbsences {
  let termines = toursTermines(data);
  if (avantTourId) {
    const cible = data.tours.find((t) => t.id === avantTourId);
    if (cible) termines = termines.filter((t) => t.id !== cible.id && (t.date < cible.date || (t.date === cible.date && t.numero < cible.numero)));
  }
  const presIndex = new Map<string, Presence>();
  for (const p of data.presences) presIndex.set(p.tour_id + '/' + p.membre_id, p);

  const cas: CasAbsences[] = [];
  const aRisque: AnalyseAbsences['aRisque'] = [];

  for (const m of data.membres) {
    let serie: Tour[] = [];
    for (const t of termines) {
      const p = presIndex.get(t.id + '/' + m.id);
      const hote = estHote(t, m.id);
      if (!p && !hote) continue; // pas concernée par ce tour
      if (hote || p?.statut === 'presente') {
        serie = [];
        continue;
      }
      if (p?.statut !== 'absente') continue;
      if (permissionAcceptee(data, m.id, t.id)) {
        serie = [];
        continue;
      }
      serie.push(t);
      if (serie.length === 2) {
        const amende = data.amendes.find((a) => a.type === 'absences' && a.membre_id === m.id && a.tour_id === t.id) ?? null;
        cas.push({ membre_id: m.id, tours: serie, tour: t, amende });
        serie = [];
      }
    }
    if (serie.length === 1 && m.active) aRisque.push({ membre_id: m.id, tour: serie[0] });
  }
  return { cas, aRisque };
}

/** Le nombre d'absences non excusées « en cours » avant un tour donné (0 ou 1). */
export function serieAvant(data: Data, membreId: string, tourId: string): number {
  const { aRisque } = analyseAbsences(data, tourId);
  return aRisque.some((r) => r.membre_id === membreId) ? 1 : 0;
}

export function montantCotisation(data: Data, tour: Tour | null | undefined): number | null {
  if (!tour) return data.reglages.montant_cotisation;
  return tour.montant_cotisation_applique ?? data.reglages.montant_cotisation;
}

export interface Cagnotte {
  montant: number | null; // par personne
  cotisantes: Membre[];
  payees: number; // nombre de personnes ayant cotisé
  prevu: number | null;
  encaisse: number | null;
  manque: number | null;
  partHote: number | null; // part prévue de chaque hôte
  partEncaissee: number | null; // ce que chaque hôte reçoit avec l'argent réellement versé
  complete: boolean;
}

export function cagnotte(data: Data, tour: Tour): Cagnotte {
  const montant = montantCotisation(data, tour);
  const cotisantes = participants(data, tour).filter((m) => !estHote(tour, m.id));
  const payeesRows = data.cotisations.filter((c) => c.tour_id === tour.id && c.payee && cotisantes.some((m) => m.id === c.membre_id));
  const payees = payeesRows.length;
  const prevu = montant === null ? null : montant * cotisantes.length;
  const encaisse = montant === null ? null : payeesRows.reduce((s, c) => s + (c.montant ?? montant), 0);
  const manque = prevu === null || encaisse === null ? null : Math.max(0, prevu - encaisse);
  const nbHotes = [tour.hote_1, tour.hote_2].filter(Boolean).length || 2;
  return {
    montant,
    cotisantes,
    payees,
    prevu,
    encaisse,
    manque,
    partHote: prevu === null ? null : Math.round(prevu / nbHotes),
    partEncaissee: encaisse === null ? null : Math.floor(encaisse / nbHotes),
    complete: cotisantes.length > 0 && payees === cotisantes.length,
  };
}

export function aCotise(data: Data, tourId: string, membreId: string): boolean {
  return data.cotisations.some((c) => c.tour_id === tourId && c.membre_id === membreId && c.payee);
}

export interface CotisationDue {
  tour: Tour;
  membre_id: string;
  montant: number | null;
}

/** Cotisations non versées des tours terminés. */
export function cotisationsDues(data: Data): CotisationDue[] {
  const res: CotisationDue[] = [];
  for (const t of toursTermines(data).reverse()) {
    const montant = montantCotisation(data, t);
    for (const m of participants(data, t)) {
      if (estHote(t, m.id)) continue;
      if (!aCotise(data, t.id, m.id)) res.push({ tour: t, membre_id: m.id, montant });
    }
  }
  return res;
}

export function amendesDues(data: Data): Amende[] {
  return data.amendes
    .filter((a) => !a.payee && !a.annulee)
    .sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
}

export interface Solde {
  du: number;
  paye: number;
  amendesDues: Amende[];
  cotisationsDues: CotisationDue[];
  aFixer: number; // éléments dus dont le montant n'est pas encore fixé
}

export function soldeMembre(data: Data, membreId: string, cotDues = cotisationsDues(data)): Solde {
  const am = amendesDues(data).filter((a) => a.membre_id === membreId);
  const cot = cotDues.filter((c) => c.membre_id === membreId);
  let du = 0;
  let aFixer = 0;
  for (const a of am) a.montant === null ? aFixer++ : (du += a.montant);
  for (const c of cot) c.montant === null ? aFixer++ : (du += c.montant);
  let paye = 0;
  for (const a of data.amendes) if (a.membre_id === membreId && a.payee && !a.annulee) paye += a.montant ?? 0;
  for (const c of data.cotisations) {
    if (c.membre_id !== membreId || !c.payee) continue;
    const t = data.tours.find((x) => x.id === c.tour_id);
    paye += c.montant ?? montantCotisation(data, t) ?? 0;
  }
  return { du, paye, amendesDues: am, cotisationsDues: cot, aFixer };
}

export function prochainTour(data: Data): Tour | null {
  const t = trierTours(data.tours.filter((x) => x.statut === 'a_venir' || x.statut === 'en_cours'));
  return t.find((x) => x.statut === 'en_cours') ?? t[0] ?? null;
}

export function dernierTourTermine(data: Data): Tour | null {
  const t = toursTermines(data);
  return t[t.length - 1] ?? null;
}

export interface InfoCycle {
  cycle: number;
  eligibles: Membre[];
  actives: Membre[];
}

/** Règle 4.5 : tirage parmi les membres actives qui n'ont pas encore reçu dans le cycle en cours. */
export function infoCycle(data: Data): InfoCycle {
  const actives = trierMembres(data.membres.filter((m) => m.active));
  let recu = new Set<string>();
  let cycle = 1;
  for (const t of toursActifs(data)) {
    for (const h of [t.hote_1, t.hote_2]) if (h) recu.add(h);
    if (actives.length > 0 && actives.every((m) => recu.has(m.id))) {
      cycle++;
      recu = new Set();
    }
  }
  return { cycle, actives, eligibles: actives.filter((m) => !recu.has(m.id)) };
}

export function tirerBinome(info: InfoCycle, rand: () => number = Math.random): [Membre, Membre] | null {
  const pick = (liste: Membre[], sauf?: Membre) => {
    const l = liste.filter((m) => m.id !== sauf?.id);
    return l[Math.floor(rand() * l.length)];
  };
  if (info.actives.length < 2) return null;
  if (info.eligibles.length >= 2) {
    const a = pick(info.eligibles);
    return [a, pick(info.eligibles, a)];
  }
  if (info.eligibles.length === 1) {
    const a = info.eligibles[0];
    return [a, pick(info.actives, a)];
  }
  const a = pick(info.actives);
  return [a, pick(info.actives, a)];
}

export function nomMembre(data: Data, id: string | null | undefined): string {
  if (!id) return '?';
  return data.membres.find((m) => m.id === id)?.nom ?? 'Inconnue';
}

export function nomCompte(data: Data, id: string | null | undefined): string {
  if (!id) return '';
  const c = data.comptes.find((x) => x.id === id);
  if (!c) return '';
  return c.membre_id ? nomMembre(data, c.membre_id) : c.nom;
}

export function anneesDisponibles(data: Data): number[] {
  const s = new Set(data.tours.map((t) => Number(t.date.slice(0, 4))));
  return [...s].sort((a, b) => b - a);
}

export interface AttenduSeance {
  /** Cotisations cochées « payé » pour ce tour (l'argent remis aux hôtes). */
  cotisations: number | null;
  /** Amendes marquées réglées le jour du tour (l'argent gardé par la trésorerie). */
  amendes: number;
  amendesPayees: Amende[];
  /** Ce qu'on aurait si tout le monde avait cotisé. */
  prevu: number | null;
}

/** Ce que l'appli attend dans la caisse pour une séance : à comparer avec l'argent réellement compté. */
export function attenduSeance(data: Data, tour: Tour): AttenduSeance {
  const c = cagnotte(data, tour);
  const amendesPayees = data.amendes.filter((a) => a.payee && !a.annulee && (a.date_paiement ?? '').startsWith(tour.date));
  return { cotisations: c.encaisse, amendes: amendesPayees.reduce((s, a) => s + (a.montant ?? 0), 0), amendesPayees, prevu: c.prevu };
}

/** Écart entre l'argent compté et l'argent attendu : négatif = il manque de l'argent, positif = il y en a trop. */
export function ecartComptage(attendu: number, compte: number): { ecart: number; verdict: 'ok' | 'manque' | 'surplus' } {
  const ecart = Math.round(compte - attendu);
  return { ecart, verdict: ecart === 0 ? 'ok' : ecart < 0 ? 'manque' : 'surplus' };
}
