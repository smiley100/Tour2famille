import type { Amende, Appel, Comptage, Cotisation, Data, Membre, MouvementCaisse, Moyen, Presence, Reglages, Tour } from './types';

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

/** Le motif d'une amende « 2 absences » annulée d'elle-même (permission acceptée après coup, présence corrigée). */
export const MOTIF_CADUQUE = 'La règle ne s’applique plus (permission acceptée ou présence corrigée)';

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
        const toutes = data.amendes.filter((a) => a.type === 'absences' && a.membre_id === m.id && a.tour_id === t.id);
        // celle qui compte : l'amende en cours, sinon la décision « ne pas appliquer » (une annulation automatique ne décide rien)
        const amende = toutes.find((a) => !a.annulee) ?? toutes.find((a) => a.motif_annulation !== MOTIF_CADUQUE) ?? null;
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
 * LES RÈGLES DE COTISATION DE LA FAMILLE
 *
 * 1. Chaque participante cotise pour les deux hôtes : la moitié de la cotisation pour chacune.
 * 2. Ne pas cotiser (ou ne cotiser que pour une hôte) sans raison n'est pas admis : c'est une DETTE envers l'hôte oubliée.
 * 3. Il y a deux raisons admises de ne pas cotiser pour une hôte (« dispense ») :
 *    - la COMPENSATION (réciprocité) : au tour de Fatou & Bineta, Alimatou ne cotise que pour Bineta ; elle doit 1 250 à Fatou.
 *      Si, quand vient le tour d'Alimatou, elle n'a toujours pas payé, Fatou ne cotise pas pour elle : les deux dettes s'annulent.
 *      Si Alimatou a réglé sa dette avant, Fatou cotise normalement.
 *    - l'ARRIVÉE en cours de cycle : une nouvelle venue n'a pas cotisé pour celles qui avaient déjà reçu dans ce cycle ;
 *      à son tour, celles-ci ne cotisent pas pour elle.
 */
export interface Dispense {
  /** Celle qui ne cotise pas (Fatou). */
  membre: string;
  /** L'hôte pour qui elle ne cotise pas (Alimatou). */
  hote: string;
  raison: 'compensation' | 'arrivee';
  /** compensation : le tour où l'hôte n'avait pas cotisé pour elle ; arrivée : le tour où elle avait reçu, avant l'arrivée de l'hôte. */
  tour: Tour;
}

/** Une part de cotisation due à une hôte (dette). */
export interface PartDue {
  tour: Tour;
  membre_id: string;
  hote: string;
  montant: number | null;
}

interface Dette extends PartDue {
  /** Le jour où elle a été réglée plus tard (complément), ou null si elle est encore due. */
  regleeLe: string | null;
}

interface Suivi {
  dispenses: Map<string, Dispense[]>; // clé : tour/membre
  dettes: PartDue[]; // celles qui restent dues aujourd'hui
}

/** Les hôtes pour qui cette cotisation compte (toutes, ou une seule). */
function hotesCouvertes(t: Tour, c: { pour_hote: string | null } | undefined): string[] {
  if (!c) return [];
  const hotes = [t.hote_1, t.hote_2].filter((h): h is string => !!h);
  return c.pour_hote && hotes.includes(c.pour_hote) ? [c.pour_hote] : hotes;
}

/** Le jour où la part de l'hôte h a été versée (le complément pour elle, ou la cotisation elle-même), ou null. */
function verseePourLe(t: Tour, c: Cotisation | undefined, h: string): string | null {
  if (!c || !hotesCouvertes(t, c).includes(h)) return null;
  return (c.complement_pour === h && c.date_complement ? c.date_complement : c.date_paiement) ?? t.date;
}

/** Les hôtes couvertes le jour J : une part versée plus tard (complément, ou toute la cotisation) est une dette réglée après coup. */
function hotesCouvertesJourJ(t: Tour, c: Cotisation | undefined): string[] {
  return hotesCouvertes(t, c).filter((h) => (verseePourLe(t, c, h) ?? '').slice(0, 10) <= t.date);
}

// Calcul refait seulement quand les données changent (les écrans le demandent pour chaque tour)
// (clé : les listes elles-mêmes et leur taille ; les données de l'appli ne sont jamais modifiées sur place)
const cacheSuivi = new WeakMap<object, { empreinte: unknown[]; suivi: Suivi }>();
const empreinte = (d: Data) => [d.tours, d.presences, d.membres, d.reglages, d.tours.length, d.cotisations.length, d.presences.length, d.membres.length];

/** Parcourt tous les tours dans l'ordre : dispenses de chacune, dettes créées, compensations faites. */
export function suiviCotisations(data: Data): Suivi {
  const emp = empreinte(data);
  const deja = cacheSuivi.get(data.cotisations);
  if (deja && deja.empreinte.every((v, i) => v === emp[i])) return deja.suivi;

  const versees = new Map<string, Cotisation>();
  for (const c of data.cotisations) if (c.payee) versees.set(c.tour_id + '/' + c.membre_id, c);
  const parId = new Map(data.membres.map((m) => [m.id, m]));
  const dispensesParTour = new Map<string, Dispense[]>();
  const dettes = new Map<string, Dette[]>(); // clé : débitrice>hôte
  const dernierRecu = new Map<string, Tour>(); // le dernier tour où elle a reçu
  const cyc = cycles(data).parTour;

  for (const t of toursActifs(data)) {
    const cycle = cyc.get(t.id);
    const hotes = [t.hote_1, t.hote_2].filter((h): h is string => !!h);
    const montant = montantCotisation(data, t);
    const part = montant === null ? null : montant / (hotes.length || 1);
    const passe = t.statut === 'termine' || t.statut === 'en_cours';
    for (const p of participants(data, t)) {
      if (estHote(t, p.id)) continue;
      const disp: Dispense[] = [];
      for (const h of hotes) {
        // une dette de h envers elle, encore due ce jour-là
        const dueParH = dettes.get(`${h}>${p.id}`)?.find((d) => d.regleeLe === null || d.regleeLe.slice(0, 10) > t.date);
        const x = dernierRecu.get(p.id);
        const hote = parId.get(h);
        if (dueParH) disp.push({ membre: p.id, hote: h, raison: 'compensation', tour: dueParH.tour });
        else if (x && cyc.get(x.id) === cycle && hote && !membreALaDate(hote, x.date)) disp.push({ membre: p.id, hote: h, raison: 'arrivee', tour: x });
      }
      dispensesParTour.set(t.id + '/' + p.id, disp);
      if (!passe) continue;
      const c = versees.get(t.id + '/' + p.id);
      const couvertes = hotesCouvertes(t, c);
      const jourJ = hotesCouvertesJourJ(t, c);
      for (const h of hotes) {
        const d = disp.find((x) => x.hote === h);
        if (d) {
          // elle ne cotise pas pour h : la dette de h envers elle est compensée (si elle paie quand même, la dette reste)
          if (d.raison === 'compensation' && !couvertes.includes(h)) {
            const l = dettes.get(`${h}>${p.id}`)!;
            l.splice(l.findIndex((x) => x.tour === d.tour), 1);
          }
          continue;
        }
        if (!jourJ.includes(h) && t.statut === 'termine') {
          const k = `${p.id}>${h}`;
          const regleeLe = verseePourLe(t, c, h);
          dettes.set(k, [...(dettes.get(k) ?? []), { tour: t, membre_id: p.id, hote: h, montant: part, regleeLe }]);
        }
      }
    }
    if (passe) for (const h of hotes) dernierRecu.set(h, t);
  }
  const suivi = {
    dispenses: dispensesParTour,
    dettes: [...dettes.values()].flat().filter((d) => d.regleeLe === null).map(({ regleeLe: _, ...d }) => d),
  };
  cacheSuivi.set(data.cotisations, { empreinte: emp, suivi });
  return suivi;
}

/** À ce tour, les hôtes pour qui cette participante ne cotise pas (compensation ou arrivée en cours de cycle). */
export function dispenses(data: Data, tour: Tour, membreId: string): Dispense[] {
  if (estHote(tour, membreId)) return [];
  return suiviCotisations(data).dispenses.get(tour.id + '/' + membreId) ?? [];
}

/** « de Fatou », « d'Oumou » */
const de = (nom: string) => (/^[aeiouyàâéèêëîïôöûüh]/i.test(nom) ? `d'${nom}` : `de ${nom}`);

/** La raison d'une dispense, en une phrase : « Ne cotise pas pour Alimatou : … ». */
export function texteDispense(data: Data, d: Dispense, avecNom = false): string {
  const p = (id: string) => nomMembre(data, id).split(' ')[0];
  const qui = avecNom ? `${p(d.membre)} ne cotise pas` : 'Ne cotise pas';
  return d.raison === 'compensation'
    ? `↔️ ${qui} pour ${p(d.hote)} : ${p(d.hote)} lui doit encore sa part du tour n°${d.tour.numero} (les deux s'annulent)`
    : `🆕 ${qui} pour ${p(d.hote)} : ${p(d.membre)} avait déjà reçu (tour n°${d.tour.numero}) avant l'arrivée ${de(p(d.hote))}`;
}

/** Ce qu'une participante doit donner à ce tour : la moitié pour chaque hôte, sauf celles dont elle est dispensée. */
export function attenduDe(data: Data, tour: Tour, membreId: string): number | null {
  const montant = montantCotisation(data, tour);
  if (montant === null) return null;
  if (estHote(tour, membreId)) return 0;
  const nbHotes = [tour.hote_1, tour.hote_2].filter(Boolean).length || 1;
  return (montant / nbHotes) * (nbHotes - dispenses(data, tour, membreId).length);
}

/** Les hôtes à qui elle doit encore sa part pour ce tour (dette). */
export function partsDues(data: Data, tourId: string, membreId: string): PartDue[] {
  return suiviCotisations(data).dettes.filter((d) => d.tour.id === tourId && d.membre_id === membreId);
}

/**
 * Pour régler une dette : la ligne de cotisation complétée.
 * Si elle avait déjà versé une part le jour J, ce versement reste tel quel ; la part ajoutée est notée à part (complément).
 */
export function rattrapage(data: Data, tour: Tour, membreId: string, moyen: Moyen, maintenant: string): Partial<Cotisation> & { tour_id: string; membre_id: string } {
  const hotes = [tour.hote_1, tour.hote_2].filter((h): h is string => !!h);
  const existante = data.cotisations.find((c) => c.tour_id === tour.id && c.membre_id === membreId && c.payee);
  const deja = hotesCouvertes(tour, existante);
  const dues = partsDues(data, tour.id, membreId).map((d) => d.hote);
  const apres = hotes.filter((h) => deja.includes(h) || dues.includes(h));
  const m = montantCotisation(data, tour);
  const montant = m === null ? null : (m / (hotes.length || 1)) * apres.length;
  const pour_hote = apres.length === hotes.length ? null : (apres[0] ?? null);
  const base = { tour_id: tour.id, membre_id: membreId, payee: true, pour_hote, montant };
  if (!existante) return { ...base, moyen, date_paiement: maintenant, complement: null, complement_pour: null, date_complement: null, moyen_complement: null };
  const complement = montant === null ? null : montant - (existante.montant ?? (m === null ? 0 : m / (hotes.length || 1)));
  return { ...base, moyen: existante.moyen, date_paiement: existante.date_paiement, complement, complement_pour: dues[0] ?? null, date_complement: maintenant, moyen_complement: moyen };
}

/** Les versements d'une cotisation : celui du jour où elle a payé, et le complément éventuel (dette réglée plus tard). */
export function versements(data: Data, c: Cotisation): { jour: string; montant: number; moyen: Moyen }[] {
  const t = data.tours.find((x) => x.id === c.tour_id);
  const total = c.montant ?? montantCotisation(data, t) ?? 0;
  const complement = c.complement && c.date_complement ? c.complement : 0;
  const res = [{ jour: (c.date_paiement ?? '').slice(0, 10), montant: total - complement, moyen: (c.moyen ?? 'especes') as Moyen }];
  if (complement) res.push({ jour: c.date_complement!.slice(0, 10), montant: complement, moyen: (c.moyen_complement ?? 'especes') as Moyen });
  return res;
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
  /** Les dispenses de ce tour (compensation, arrivée en cours de cycle). */
  dispenses: Dispense[];
  /** Les parts encore dues à ce tour (ne cotiser que pour une hôte sans raison = dette). */
  partsManquantes: { membre_id: string; hote: string }[];
  complete: boolean;
}

export function cagnotte(data: Data, tour: Tour): Cagnotte {
  const montant = montantCotisation(data, tour);
  const cotisantes = participants(data, tour).filter((m) => !estHote(tour, m.id));
  const ids = new Set(cotisantes.map((m) => m.id));
  const payeesRows = data.cotisations.filter((c) => c.tour_id === tour.id && c.payee && ids.has(c.membre_id));
  const payees = payeesRows.length;
  const hotes = [tour.hote_1, tour.hote_2].filter((h): h is string => !!h);
  const toutesDispenses = cotisantes.flatMap((m) => dispenses(data, tour, m.id));
  // ce qui manque encore : pour chaque participante, les hôtes ni payées ni dispensées
  const partsManquantes = cotisantes.flatMap((m) => {
    const couvertes = hotesCouvertes(tour, payeesRows.find((c) => c.membre_id === m.id));
    return hotes.filter((h) => !couvertes.includes(h) && !toutesDispenses.some((d) => d.membre === m.id && d.hote === h)).map((h) => ({ membre_id: m.id, hote: h }));
  });
  let prevu: number | null = null;
  let encaisse: number | null = null;
  const parHote: PartHote[] = hotes.map((id) => ({ id, prevu: null, recu: null }));
  if (montant !== null) {
    const part = montant / (hotes.length || 1);
    for (const h of parHote) {
      // prévu pour elle : toutes celles qui ne sont pas dispensées (ne cotiser que pour l'autre est une dette : c'est prévu)
      h.prevu = cotisantes.filter((m) => !toutesDispenses.some((d) => d.membre === m.id && d.hote === h.id)).length * part;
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
    partsManquantes,
    complete: cotisantes.length > 0 && partsManquantes.length === 0,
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
  /** Les hôtes à qui elle doit encore sa part. */
  hotes: string[];
}

/** Cotisations (ou parts) non versées des tours terminés : ce qui reste dû après les compensations. */
export function cotisationsDues(data: Data): CotisationDue[] {
  const parTour = new Map<string, CotisationDue>();
  for (const d of suiviCotisations(data).dettes) {
    const k = d.tour.id + '/' + d.membre_id;
    const x = parTour.get(k) ?? { tour: d.tour, membre_id: d.membre_id, montant: 0, hotes: [] };
    x.montant = x.montant === null || d.montant === null ? null : x.montant + d.montant;
    x.hotes.push(d.hote);
    parTour.set(k, x);
  }
  return [...parTour.values()].sort((a, b) => (a.tour.date === b.tour.date ? b.tour.numero - a.tour.numero : a.tour.date < b.tour.date ? 1 : -1));
}

export function amendesDues(data: Data): Amende[] {
  return data.amendes
    .filter((a) => !a.payee && !a.annulee)
    .sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
}

// ---------------------------------------------------------------------------------------------------------------
// LA CAISSE DE LA FAMILLE
// Les cotisations d'un tour appartiennent aux hôtes. Les amendes, et ce qui est versé en dehors des tours
// (appels à cotiser pour remplir la caisse, dons), appartiennent à la caisse. Les dépenses en sortent.

export interface SoldeCaisse {
  /** Ce qu'il y a dans la caisse. */
  total: number;
  especes: number;
  mobile: number;
  /** D'où ça vient : amendes réglées, entrées (appels, dons…), moins les dépenses. */
  amendes: number;
  entrees: number;
  sorties: number;
}

export function soldeCaisse(data: Data): SoldeCaisse {
  const s: SoldeCaisse = { total: 0, especes: 0, mobile: 0, amendes: 0, entrees: 0, sorties: 0 };
  const ajouter = (montant: number, moyen: Moyen | null | undefined) => {
    s.total += montant;
    if (moyen === 'mobile_money') s.mobile += montant;
    else s.especes += montant;
  };
  for (const a of data.amendes) {
    if (!a.payee || a.annulee || !a.montant) continue;
    s.amendes += a.montant;
    ajouter(a.montant, a.moyen);
  }
  for (const m of data.caisse ?? []) {
    if (m.annulee || !m.montant) continue;
    if (m.sens === 'entree') {
      s.entrees += m.montant;
      ajouter(m.montant, m.moyen);
    } else {
      s.sorties += m.montant;
      ajouter(-m.montant, m.moyen);
    }
  }
  return s;
}

/** Les mouvements de la caisse, du plus récent au plus ancien (amendes réglées comprises), pour l'historique. */
export interface LigneCaisse {
  id: string;
  jour: string;
  montant: number; // négatif pour une dépense
  moyen: Moyen;
  libelle: string;
  membre_id: string | null;
  mouvement?: MouvementCaisse;
  amende?: Amende;
}

export function historiqueCaisse(data: Data): LigneCaisse[] {
  const res: LigneCaisse[] = [];
  for (const a of data.amendes) {
    if (!a.payee || a.annulee || !a.montant) continue;
    res.push({ id: 'a:' + a.id, jour: a.date_paiement ?? '', montant: a.montant, moyen: a.moyen === 'mobile_money' ? 'mobile_money' : 'especes', libelle: 'Amende réglée', membre_id: a.membre_id, amende: a });
  }
  for (const m of data.caisse ?? []) {
    const appel = m.appel_id ? (data.appels ?? []).find((x) => x.id === m.appel_id) : undefined;
    const libelle = m.sens === 'sortie' ? `Dépense : ${m.motif ?? ''}` : appel ? `Appel « ${appel.motif} »` : `Entrée : ${m.motif ?? ''}`;
    res.push({ id: 'c:' + m.id, jour: m.date_paiement ?? '', montant: m.sens === 'sortie' ? -m.montant : m.montant, moyen: m.moyen === 'mobile_money' ? 'mobile_money' : 'especes', libelle, membre_id: m.membre_id, mouvement: m });
  }
  return res.sort((a, b) => (a.jour < b.jour ? 1 : a.jour > b.jour ? -1 : 0));
}

/** Celles qui doivent verser pour un appel : les membres de la famille à la date de l'appel, sauf les dispensées. */
export function concerneesParAppel(data: Data, appel: Appel): Membre[] {
  return trierMembres(data.membres.filter((m) => membreALaDate(m, appel.date) && !(appel.dispensees ?? []).includes(m.id)));
}

/** Son versement pour cet appel (non annulé), s'il existe. */
export function versementAppel(data: Data, appelId: string, membreId: string): MouvementCaisse | undefined {
  return (data.caisse ?? []).find((m) => m.sens === 'entree' && m.appel_id === appelId && m.membre_id === membreId && !m.annulee);
}

export interface SuiviAppel {
  concernees: Membre[];
  versees: Membre[];
  restantes: Membre[];
  dispensees: Membre[];
  recu: number;
  attendu: number;
}

export function suiviAppel(data: Data, appel: Appel): SuiviAppel {
  const concernees = concerneesParAppel(data, appel);
  const versees = concernees.filter((m) => versementAppel(data, appel.id, m.id));
  const restantes = appel.annulee ? [] : concernees.filter((m) => !versementAppel(data, appel.id, m.id));
  const dispensees = trierMembres(data.membres.filter((m) => (appel.dispensees ?? []).includes(m.id)));
  return { concernees, versees, restantes, dispensees, recu: versees.length * appel.montant, attendu: concernees.length * appel.montant };
}

/** Les appels auxquels elle n'a pas encore répondu. */
export function appelsDus(data: Data, membreId: string): Appel[] {
  const m = data.membres.find((x) => x.id === membreId);
  if (!m) return [];
  return (data.appels ?? [])
    .filter((a) => !a.annulee && membreALaDate(m, a.date) && !(a.dispensees ?? []).includes(m.id) && !versementAppel(data, a.id, m.id))
    .sort((a, b) => (a.date < b.date ? 1 : -1));
}

export interface Solde {
  du: number;
  paye: number;
  amendesDues: Amende[];
  cotisationsDues: CotisationDue[];
  appelsDus: Appel[];
  aFixer: number; // éléments dus dont le montant n'est pas encore fixé
}

export function soldeMembre(data: Data, membreId: string, cotDues = cotisationsDues(data)): Solde {
  const am = amendesDues(data).filter((a) => a.membre_id === membreId);
  const cot = cotDues.filter((c) => c.membre_id === membreId);
  let du = 0;
  let aFixer = 0;
  for (const a of am) a.montant === null ? aFixer++ : (du += a.montant);
  for (const c of cot) c.montant === null ? aFixer++ : (du += c.montant);
  const appels = appelsDus(data, membreId);
  for (const a of appels) du += a.montant;
  let paye = 0;
  for (const x of data.caisse ?? []) if (x.sens === 'entree' && x.membre_id === membreId && !x.annulee) paye += x.montant;
  for (const a of data.amendes) if (a.membre_id === membreId && a.payee && !a.annulee) paye += a.montant ?? 0;
  for (const c of data.cotisations) {
    if (c.membre_id !== membreId || !c.payee) continue;
    const t = data.tours.find((x) => x.id === c.tour_id);
    paye += c.montant ?? montantCotisation(data, t) ?? 0;
  }
  return { du, paye, amendesDues: am, cotisationsDues: cot, appelsDus: appels, aFixer };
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
/**
 * Les cycles : un cycle se termine quand toutes celles qui faisaient partie de la famille à la date du tour ont reçu.
 * (Une nouvelle venue ne « rouvre » pas les cycles déjà terminés avant son arrivée.)
 */
export function cycles(data: Data): { parTour: Map<string, number>; cycle: number; recu: Set<string> } {
  const parTour = new Map<string, number>();
  let recu = new Set<string>();
  let cycle = 1;
  for (const t of toursActifs(data)) {
    parTour.set(t.id, cycle);
    for (const h of [t.hote_1, t.hote_2]) if (h) recu.add(h);
    const presentes = data.membres.filter((m) => membreALaDate(m, t.date));
    if (presentes.length > 0 && presentes.every((m) => recu.has(m.id))) {
      cycle++;
      recu = new Set();
    }
  }
  return { parTour, cycle, recu };
}

export function infoCycle(data: Data): InfoCycle {
  const actives = trierMembres(data.membres.filter((m) => m.active));
  const { cycle, recu } = cycles(data);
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

/**
 * Le numéro à afficher pour une membre : celui de son inscription au bureau s'il y en a un
 * (c'est avec lui qu'elle se connecte, il est donc à jour), sinon celui noté dans la liste par le secrétariat.
 */
export function telephoneMembre(data: Data, m: Membre): { numero: string | null; duBureau: boolean } {
  const c = data.comptes.find((x) => x.membre_id === m.id && (x.telephone ?? '').trim());
  if (c) return { numero: c.telephone!.trim(), duBureau: true };
  return { numero: m.telephone?.trim() || null, duBureau: false };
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
  /** Amendes réglées depuis la séance précédente (l'argent gardé par la trésorerie). */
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
  /** Dettes d'anciens tours réglées depuis la séance précédente (l'argent est dans la caisse, il revient aux hôtes de ces tours). */
  rattrapages: (Cotisation & { versementsDuJour: { jour: string; montant: number; moyen: Moyen; pour: string[] }[] })[];
  rattrapagesEspeces: number;
  rattrapagesMobile: number;
  /** Versé à la caisse de la famille en dehors des tours (appels à cotiser, dons) depuis la séance précédente. */
  caisseEspeces: number;
  caisseMobile: number;
  /** Chaque versement compté à cette séance. */
  detail: Encaissement[];
}

/** Un mouvement d'argent reçu par la caisse : une cotisation (ou son complément), ou une amende réglée. */
export interface Encaissement {
  quoi: 'cotisation' | 'amende' | 'caisse';
  /** Le tour de la cotisation, ou de l'amende (null : amende sans tour). */
  tour_id: string | null;
  membre_id: string;
  jour: string;
  montant: number;
  moyen: Moyen;
  /** Pour une cotisation : l'hôte (ou les deux) à qui revient ce versement. */
  pour: string[];
  cotisation?: Cotisation;
  amende?: Amende;
  mouvement?: MouvementCaisse;
}

/** Tout l'argent reçu, versement par versement (une cotisation complétée plus tard compte deux versements). */
export function encaissements(data: Data): Encaissement[] {
  const tours = new Map(data.tours.map((t) => [t.id, t]));
  const res: Encaissement[] = [];
  for (const c of data.cotisations) {
    if (!c.payee || !tours.has(c.tour_id)) continue;
    const t = tours.get(c.tour_id)!;
    const toutes = hotesCouvertes(t, c);
    versements(data, c).forEach((v, i) => {
      // le complément va à l'hôte pour qui il est versé ; le reste, aux autres
      const pour = i === 1 ? [c.complement_pour!] : toutes.filter((h) => !(c.complement && c.date_complement && h === c.complement_pour));
      if (v.montant) res.push({ quoi: 'cotisation', tour_id: c.tour_id, membre_id: c.membre_id, jour: v.jour, montant: v.montant, moyen: v.moyen, pour, cotisation: c });
    });
  }
  for (const a of data.amendes) {
    if (!a.payee || a.annulee || !a.montant) continue;
    res.push({ quoi: 'amende', tour_id: a.tour_id, membre_id: a.membre_id, jour: (a.date_paiement ?? '').slice(0, 10), montant: a.montant, moyen: a.moyen === 'mobile_money' ? 'mobile_money' : 'especes', pour: [], amende: a });
  }
  // ce qui est versé à la caisse en dehors des tours (appels, dons) : dans la main de la trésorière, compté aussi
  for (const m of data.caisse ?? []) {
    if (m.sens !== 'entree' || m.annulee || !m.montant) continue;
    res.push({ quoi: 'caisse', tour_id: null, membre_id: m.membre_id ?? '', jour: (m.date_paiement ?? '').slice(0, 10), montant: m.montant, moyen: m.moyen === 'mobile_money' ? 'mobile_money' : 'especes', pour: [], mouvement: m });
  }
  return res;
}

/**
 * La séance où l'on compte l'argent reçu un jour donné : la première séance (tour non annulé) ce jour-là ou après.
 * Ainsi chaque franc est compté une fois, et une seule : même un transfert reçu un mardi, entre deux tours,
 * est compté à la séance suivante. (null : aucune séance prévue après ce jour, il sera compté plus tard.)
 */
export function seanceDeComptage(data: Data, jour: string): Tour | null {
  return trierTours(data.tours.filter((t) => t.statut !== 'annule')).find((t) => t.date >= jour) ?? null;
}

/** Ce paiement (fait à ce moment-là) est-il déjà dans un comptage enregistré ? Si oui, la séance concernée. */
export function dejaCompte(data: Data, moment: string | null | undefined): Tour | null {
  if (!moment) return null;
  const s = seanceDeComptage(data, moment.slice(0, 10));
  return s && (data.comptages ?? []).some((c) => c.tour_id === s.id && c.created_at >= moment) ? s : null;
}

/** Ce que l'appli attend dans la caisse pour une séance : à comparer avec l'argent réellement compté. */
export function attenduSeance(data: Data, tour: Tour): AttenduSeance {
  const c = cagnotte(data, tour);
  const ordre = trierTours(data.tours.filter((t) => t.statut !== 'annule'));
  const ici = (jour: string) => (ordre.find((t) => t.date >= jour) ?? null)?.id === tour.id;
  const tout = encaissements(data).filter((e) => ici(e.jour));
  const mobile = (e: { moyen: Moyen }) => e.moyen === 'mobile_money';
  const somme = (l: Encaissement[]) => l.reduce((s, e) => s + e.montant, 0);
  // les cotisations de ce tour ; les dettes d'autres tours réglées depuis la séance précédente ; les amendes réglées
  const cot = tout.filter((e) => e.quoi === 'cotisation' && e.tour_id === tour.id);
  const autres = tout.filter((e) => e.quoi === 'cotisation' && e.tour_id !== tour.id);
  const am = tout.filter((e) => e.quoi === 'amende');
  const cai = tout.filter((e) => e.quoi === 'caisse');
  const parCotisation = new Map<string, AttenduSeance['rattrapages'][number]>();
  for (const e of autres) {
    const k = e.cotisation!.tour_id + '/' + e.membre_id;
    const x = parCotisation.get(k) ?? { ...e.cotisation!, versementsDuJour: [] };
    x.versementsDuJour.push({ jour: e.jour, montant: e.montant, moyen: e.moyen, pour: e.pour });
    parCotisation.set(k, x);
  }
  return {
    cotisations: c.montant === null ? c.encaisse : somme(cot),
    amendes: somme(am),
    amendesPayees: am.map((e) => e.amende!),
    prevu: c.prevu,
    especes: somme(tout.filter((e) => !mobile(e))),
    mobile: somme(tout.filter(mobile)),
    cotisationsEspeces: somme(cot.filter((e) => !mobile(e))),
    cotisationsMobile: somme(cot.filter(mobile)),
    amendesEspeces: somme(am.filter((e) => !mobile(e))),
    amendesMobile: somme(am.filter(mobile)),
    rattrapages: [...parCotisation.values()],
    rattrapagesEspeces: somme(autres.filter((e) => !mobile(e))),
    rattrapagesMobile: somme(autres.filter(mobile)),
    caisseEspeces: somme(cai.filter((e) => !mobile(e))),
    caisseMobile: somme(cai.filter(mobile)),
    detail: tout,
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
