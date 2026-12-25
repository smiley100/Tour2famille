import type { Amende, Comptage, Data, Membre, Presence, Reglages, Tour } from './types';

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
    // celles qui ont cotisé en font partie aussi (même si leur présence n'a pas été notée)
    for (const c of data.cotisations) if (c.tour_id === tour.id && c.payee) ids.add(c.membre_id);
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

/**
 * RÉCIPROCITÉ (règle de la famille) :
 * si, au tour de Fatou & Bineta, Alimatou ne cotise que pour Bineta, alors au prochain tour où Alimatou reçoit,
 * Fatou ne cotise pas pour Alimatou (seulement pour l'autre hôte). Cette dispense ne sert qu'une fois :
 * au prochain tour d'Alimatou où Fatou participe, quoi que Fatou fasse.
 * Ne pas cotiser pour une hôte n'est pas une dette : c'est cette réciprocité qui « règle » l'affaire.
 */
export interface Reciprocite {
  /** Celle qui n'a pas cotisé pour l'autre (Alimatou). */
  de: string;
  /** Celle pour qui elle n'a pas cotisé (Fatou) : elle sera dispensée au prochain tour de `de`. */
  pour: string;
  /** Le tour où c'est arrivé. */
  tour: Tour;
}

const cleReci = (de: string, pour: string) => `${de}>${pour}`;
const autreHote = (t: Tour, h: string) => (t.hote_1 === h ? t.hote_2 : t.hote_1);

/** L'hôte pour qui elle n'a PAS cotisé à ce tour (elle n'a payé que l'autre), ou null. */
function hoteSautee(pourHote: string | null | undefined, t: Tour): string | null {
  if (!pourHote || !t.hote_1 || !t.hote_2 || !estHote(t, pourHote)) return null;
  return autreHote(t, pourHote);
}

// Calcul refait seulement quand les données changent (les écrans le demandent pour chaque tour)
// (clé : les listes elles-mêmes et leur taille ; les données de l'appli ne sont jamais modifiées sur place)
const cacheReci = new WeakMap<object, { empreinte: unknown[]; tours: Tour[]; etapes: Map<string, Reciprocite>[] }>();
const empreinteReci = (d: Data) => [d.tours, d.presences, d.membres, d.tours.length, d.cotisations.length, d.presences.length, d.membres.length];

/** Les réciprocités encore « à venir » avant un tour donné (ou maintenant, sans tour). */
export function reciprocites(data: Data, avant?: Tour): Map<string, Reciprocite> {
  const emp = empreinteReci(data);
  let c = cacheReci.get(data.cotisations);
  if (!c || c.empreinte.some((v, i) => v !== emp[i])) {
    // etapes[i] = les réciprocités en cours juste AVANT le tour tours[i] ; la dernière = maintenant
    const tours = trierTours(data.tours.filter((t) => t.statut === 'termine' || t.statut === 'en_cours'));
    const pourHote = new Map<string, string | null>();
    for (const x of data.cotisations) if (x.payee) pourHote.set(x.tour_id + '/' + x.membre_id, x.pour_hote ?? null);
    const enCours = new Map<string, Reciprocite>();
    const etapes: Map<string, Reciprocite>[] = [];
    for (const t of tours) {
      etapes.push(new Map(enCours));
      if (!t.hote_1 || !t.hote_2) continue;
      for (const p of participants(data, t)) {
        if (estHote(t, p.id)) continue;
        const sautee = hoteSautee(pourHote.get(t.id + '/' + p.id), t);
        for (const h of [t.hote_1, t.hote_2]) {
          // p était dispensée pour h à ce tour : la réciprocité est faite (elle ne sert qu'une fois)
          if (enCours.delete(cleReci(h, p.id))) continue;
          if (sautee === h) enCours.set(cleReci(p.id, h), { de: p.id, pour: h, tour: t });
        }
      }
    }
    etapes.push(enCours);
    c = { empreinte: emp, tours, etapes };
    cacheReci.set(data.cotisations, c);
  }
  if (!avant) return c.etapes[c.etapes.length - 1];
  const i = c.tours.findIndex((t) => t.id === avant.id || t.date > avant.date || (t.date === avant.date && t.numero >= avant.numero));
  return c.etapes[i < 0 ? c.etapes.length - 1 : i];
}

/** À ce tour, les hôtes pour qui cette participante ne cotise pas (réciprocité), avec le tour d'origine. */
export function dispenses(data: Data, tour: Tour, membreId: string, reci = reciprocites(data, tour)): Reciprocite[] {
  if (estHote(tour, membreId)) return [];
  return [tour.hote_1, tour.hote_2].flatMap((h) => {
    const r = h ? reci.get(cleReci(h, membreId)) : undefined;
    return r ? [r] : [];
  });
}

/** Ce qu'une participante doit donner à ce tour : la moitié pour chaque hôte, sauf celles dont elle est dispensée. */
export function attenduDe(data: Data, tour: Tour, membreId: string, reci = reciprocites(data, tour)): number | null {
  const montant = montantCotisation(data, tour);
  if (montant === null) return null;
  if (estHote(tour, membreId)) return 0;
  const nbHotes = [tour.hote_1, tour.hote_2].filter(Boolean).length || 1;
  return (montant / nbHotes) * (nbHotes - dispenses(data, tour, membreId, reci).length);
}

/** La part de chaque hôte dans une cotisation versée. */
export function partsCotisation(tour: Tour, c: { montant: number | null; pour_hote: string | null }, montantDefaut: number | null): Map<string, number> {
  const parts = new Map<string, number>();
  const montant = c.montant ?? montantDefaut;
  if (montant === null) return parts;
  const hotes = [tour.hote_1, tour.hote_2].filter((h): h is string => !!h);
  if (c.pour_hote && hotes.includes(c.pour_hote)) parts.set(c.pour_hote, montant);
  else for (const h of hotes) parts.set(h, montant / hotes.length);
  return parts;
}

export interface PartHote {
  id: string;
  /** Ce qu'elle reçoit si tout le monde verse ce qu'elle doit. */
  prevu: number | null;
  /** Ce qu'elle reçoit avec l'argent réellement versé (à lui remettre). */
  recu: number | null;
}

export interface Cagnotte {
  montant: number | null; // par personne (moitié pour chaque hôte)
  cotisantes: Membre[];
  payees: number; // nombre de personnes ayant cotisé
  prevu: number | null;
  encaisse: number | null;
  manque: number | null;
  /** Chaque hôte : ce qui est prévu pour elle, ce qu'elle reçoit. */
  parHote: PartHote[];
  /** Les deux hôtes reçoivent-elles la même chose ? (sinon, à cause d'une réciprocité ou d'une cotisation pour une seule) */
  egal: boolean;
  /** Les dispenses de ce tour (réciprocité). */
  dispenses: Reciprocite[];
  complete: boolean;
}

export function cagnotte(data: Data, tour: Tour): Cagnotte {
  const montant = montantCotisation(data, tour);
  const reci = reciprocites(data, tour);
  const cotisantes = participants(data, tour).filter((m) => !estHote(tour, m.id));
  const ids = new Set(cotisantes.map((m) => m.id));
  const payeesRows = data.cotisations.filter((c) => c.tour_id === tour.id && c.payee && ids.has(c.membre_id));
  const payees = payeesRows.length;
  const hotes = [tour.hote_1, tour.hote_2].filter((h): h is string => !!h);
  const toutesDispenses = cotisantes.flatMap((m) => dispenses(data, tour, m.id, reci));
  let prevu: number | null = null;
  let encaisse: number | null = null;
  const parHote: PartHote[] = hotes.map((id) => ({ id, prevu: null, recu: null }));
  if (montant !== null) {
    const part = montant / (hotes.length || 1);
    for (const h of parHote) {
      // prévu pour elle : celles qui ne sont pas dispensées (réciprocité) et qui n'ont pas choisi de cotiser seulement pour l'autre
      const seulementAutre = new Set(payeesRows.filter((c) => c.pour_hote && c.pour_hote !== h.id).map((c) => c.membre_id));
      h.prevu = cotisantes.filter((m) => !toutesDispenses.some((d) => d.pour === m.id && d.de === h.id) && !seulementAutre.has(m.id)).length * part;
      h.recu = 0;
    }
    for (const c of payeesRows) for (const [h, v] of partsCotisation(tour, c, montant)) {
      const x = parHote.find((p) => p.id === h);
      if (x) x.recu = (x.recu ?? 0) + v;
    }
    prevu = parHote.reduce((s, h) => s + (h.prevu ?? 0), 0);
    encaisse = payeesRows.reduce((s, c) => s + (c.montant ?? montant), 0);
  }
  const manque = prevu === null || encaisse === null ? null : Math.max(0, prevu - encaisse);
  return {
    montant,
    cotisantes,
    payees,
    prevu,
    encaisse,
    manque,
    parHote,
    egal: parHote.every((h) => h.prevu === parHote[0]?.prevu && h.recu === parHote[0]?.recu),
    dispenses: toutesDispenses,
    complete: cotisantes.length > 0 && cotisantes.every((m) => payeesRows.some((c) => c.membre_id === m.id) || attenduDe(data, tour, m.id, reci) === 0),
  };
}

/** « 5 000 pour chaque hôte » ou « Fatou 5 000 · Bineta 3 750 » (montants affichés par l'appelante). */
export function partsTexte(data: Data, c: Cagnotte, quoi: 'prevu' | 'recu', fmt: (n: number | null) => string): string {
  if (c.parHote.length === 0) return fmt(null);
  if (c.parHote.every((h) => h[quoi] === c.parHote[0][quoi])) return `${fmt(c.parHote[0][quoi])} pour chaque hôte`;
  return c.parHote.map((h) => `${nomMembre(data, h.id).split(' ')[0]} ${fmt(h[quoi])}`).join(' · ');
}

export function aCotise(data: Data, tourId: string, membreId: string): boolean {
  return data.cotisations.some((c) => c.tour_id === tourId && c.membre_id === membreId && c.payee);
}

export interface CotisationDue {
  tour: Tour;
  membre_id: string;
  montant: number | null;
}

/** Cotisations non versées des tours terminés (ce qu'elle devait, réciprocité comprise). */
export function cotisationsDues(data: Data): CotisationDue[] {
  const res: CotisationDue[] = [];
  for (const t of toursTermines(data).reverse()) {
    const reci = reciprocites(data, t);
    for (const m of participants(data, t)) {
      if (estHote(t, m.id) || aCotise(data, t.id, m.id)) continue;
      const montant = attenduDe(data, t, m.id, reci);
      if (montant !== 0) res.push({ tour: t, membre_id: m.id, montant });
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
  /** Ce qui doit être en main (billets) : cotisations et amendes en espèces. */
  especes: number;
  /** Ce qui doit être arrivé par transfert (Wave, Orange Money…). */
  mobile: number;
  cotisationsEspeces: number;
  cotisationsMobile: number;
  amendesEspeces: number;
  amendesMobile: number;
}

/** Ce que l'appli attend dans la caisse pour une séance : à comparer avec l'argent réellement compté. */
export function attenduSeance(data: Data, tour: Tour): AttenduSeance {
  const c = cagnotte(data, tour);
  const ids = new Set(c.cotisantes.map((m) => m.id));
  const cot = data.cotisations.filter((x) => x.tour_id === tour.id && x.payee && ids.has(x.membre_id));
  const somme = (l: { montant: number | null }[]) => l.reduce((s, x) => s + (x.montant ?? c.montant ?? 0), 0);
  const mobile = <T extends { moyen?: string | null }>(x: T) => x.moyen === 'mobile_money';
  const amendesPayees = data.amendes.filter((a) => a.payee && !a.annulee && (a.date_paiement ?? '').startsWith(tour.date));
  const cotisationsMobile = c.montant === null ? 0 : somme(cot.filter(mobile));
  const cotisationsEspeces = c.montant === null ? 0 : somme(cot.filter((x) => !mobile(x)));
  const amendesMobile = amendesPayees.filter(mobile).reduce((s, a) => s + (a.montant ?? 0), 0);
  const amendesEspeces = amendesPayees.filter((a) => !mobile(a)).reduce((s, a) => s + (a.montant ?? 0), 0);
  return {
    cotisations: c.encaisse,
    amendes: amendesMobile + amendesEspeces,
    amendesPayees,
    prevu: c.prevu,
    especes: cotisationsEspeces + amendesEspeces,
    mobile: cotisationsMobile + amendesMobile,
    cotisationsEspeces,
    cotisationsMobile,
    amendesEspeces,
    amendesMobile,
  };
}

/** Le jour J : la séance et la caisse ne s'ouvrent pas avant la date du tour. */
export function caisseOuverte(tour: Tour, aujourdhui: string): boolean {
  return tour.date <= aujourdhui;
}

/** Les totaux d'un comptage (les anciens n'ont pas la séparation espèces / mobile money). */
export function totauxComptage(c: Comptage): { attendu: number; compte: number } {
  if (c.montant_especes_compte !== null && c.montant_especes_compte !== undefined) {
    return {
      attendu: (c.montant_especes_attendu ?? 0) + (c.montant_mobile_attendu ?? 0),
      compte: (c.montant_especes_compte ?? 0) + (c.montant_mobile_compte ?? 0),
    };
  }
  return { attendu: (c.montant_cotisations_attendu ?? 0) + (c.montant_amendes_attendu ?? 0), compte: (c.montant_cotisations_compte ?? 0) + (c.montant_amendes_compte ?? 0) };
}

/** Écart entre l'argent compté et l'argent attendu : négatif = il manque de l'argent, positif = il y en a trop. */
export function ecartComptage(attendu: number, compte: number): { ecart: number; verdict: 'ok' | 'manque' | 'surplus' } {
  const ecart = Math.round(compte - attendu);
  return { ecart, verdict: ecart === 0 ? 'ok' : ecart < 0 ? 'manque' : 'surplus' };
}
