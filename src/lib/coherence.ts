import { estHote, membreALaDate } from './rules';
import type { Data, Op, StatutTour, Tour } from './types';

/**
 * Les règles qui doivent TOUJOURS être vraies dans les données, quel que soit le chemin pris pour les modifier.
 * Le gardien (serveur) refuse toute écriture qui en casserait une ; l'appli fait la même vérification avant d'envoyer.
 * Le test « invariants » joue des milliers d'écritures au hasard et vérifie qu'aucune ne passe.
 *
 * Chaque problème a une clé stable (pour comparer avant / après) et un message lisible.
 */
export interface Probleme {
  cle: string;
  message: string;
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
/** Un moment (date et heure ISO) : « 2027-01-10T13:05:00.000Z ». */
const MOMENT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;

export function problemes(d: Data): Probleme[] {
  const res: Probleme[] = [];
  const p = (cle: string, message: string) => res.push({ cle, message });
  const membres = new Map(d.membres.map((m) => [m.id, m]));
  const tours = new Map(d.tours.map((t) => [t.id, t]));
  const nomMembre = (id: string | null) => (id && membres.get(id)?.nom) || 'cette personne';

  // --- Membres
  const noms = new Map<string, string>();
  for (const m of d.membres) {
    if (!m.nom?.trim()) p(`membre-nom:${m.id}`, 'Chaque membre doit avoir un nom.');
    const n = String(m.nom ?? '')
      .trim()
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
    if (m.active && noms.has(n)) p(`membre-double:${n}`, `Il y a déjà une membre qui s'appelle ${m.nom} : ajoute un nom de famille ou un surnom pour les distinguer.`);
    if (m.active) noms.set(n, m.id);
    if (m.active && m.date_sortie) p(`membre-sortie:${m.id}`, `${m.nom} est active mais a une date de sortie.`);
    if (!DATE.test(m.date_entree ?? '')) p(`membre-entree:${m.id}`, `La date d'arrivée de ${m.nom} est invalide.`);
    else if (m.date_sortie && m.date_sortie < m.date_entree) p(`membre-entree:${m.id}`, `${m.nom} ne peut pas partir avant d'être arrivée.`);
  }

  // --- Comptes du bureau
  if (d.comptes.length > 0 && !d.comptes.some((c) => c.est_admin)) p('admin', 'Il faut toujours une administratrice.');
  const relies = new Map<string, string>();
  const places = new Map<string, string>();
  for (const c of d.comptes) {
    if (c.membre_id) {
      if (relies.has(c.membre_id)) p(`compte-nom:${c.membre_id}`, `${nomMembre(c.membre_id)} est reliée à deux comptes du bureau.`);
      relies.set(c.membre_id, c.id);
      if (!membres.has(c.membre_id)) p(`compte-membre:${c.id}`, 'Un compte est relié à un nom qui n’existe pas.');
    }
    if (c.poste_valide && !c.poste) p(`compte-poste:${c.id}`, 'Un poste validé doit être un vrai poste.');
    // une responsable est une personne de la liste : sinon la règle « personne ne juge son propre cas » ne la verrait pas
    if (c.poste_valide && !c.membre_id) p(`compte-relie:${c.id}`, `Relie d'abord le compte « ${c.nom} » à un nom de la liste de la famille, puis valide son poste.`);
    const m = c.membre_id ? d.membres.find((x) => x.id === c.membre_id) : undefined;
    if (m && !m.active && (c.poste_valide || c.est_admin))
      p(`compte-inactive:${c.id}`, c.est_admin ? `${m.nom} est administratrice : nomme d'abord une autre administratrice et retire-lui ce rôle.` : `${m.nom} a un poste au bureau : retire-le d'abord (« Voir tous les comptes »).`);
    if (c.poste && c.poste_valide) {
      const k = `${c.poste}/${c.rang ?? 'titulaire'}`;
      if (places.has(k)) p(`place:${k}`, 'Deux personnes occupent la même place au bureau.');
      places.set(k, c.id);
    }
  }

  // --- Tours
  const numeros = new Map<number, string>();
  for (const t of d.tours) {
    if (!DATE.test(t.date ?? '')) p(`tour-date:${t.id}`, `La date du tour n°${t.numero} est invalide.`);
    if (t.hote_1 && t.hote_1 === t.hote_2) p(`tour-hotes:${t.id}`, `Les deux hôtes du tour n°${t.numero} sont la même personne.`);
    for (const h of [t.hote_1, t.hote_2]) if (h && !membres.has(h)) p(`tour-hote:${t.id}:${h}`, `Un hôte du tour n°${t.numero} n'est pas dans la liste de la famille.`);
    if (t.statut !== 'annule') {
      if (numeros.has(t.numero)) p(`tour-numero:${t.numero}`, `Il y a déjà un tour n°${t.numero}.`);
      numeros.set(t.numero, t.id);
    }
  }

  // --- Présences
  for (const x of d.presences) {
    const t = tours.get(x.tour_id);
    if (!t) p(`presence-tour:${x.tour_id}/${x.membre_id}`, 'Une présence est notée pour un tour qui n’existe pas.');
    if (!membres.has(x.membre_id)) p(`presence-membre:${x.tour_id}/${x.membre_id}`, 'Une présence est notée pour une personne qui n’existe pas.');
    if (x.statut === 'presente' && x.heure_arrivee && !/^([01]\d|2[0-3]):[0-5]\d/.test(x.heure_arrivee)) p(`presence-heure:${x.tour_id}/${x.membre_id}`, 'Heure d’arrivée invalide.');
  }

  // --- Cotisations
  for (const c of d.cotisations) {
    const t = tours.get(c.tour_id);
    if (!t) p(`cot-tour:${c.tour_id}/${c.membre_id}`, 'Une cotisation est notée pour un tour qui n’existe pas.');
    if (!membres.has(c.membre_id)) p(`cot-membre:${c.tour_id}/${c.membre_id}`, 'Une cotisation est notée pour une personne qui n’existe pas.');
    // sans date, on ne saurait pas à quelle séance compter cet argent
    if (c.payee && !MOMENT.test(c.date_paiement ?? '')) p(`cot-date:${c.tour_id}/${c.membre_id}`, 'Une cotisation versée doit avoir sa date de paiement.');
    if (c.payee && c.date_complement && c.date_complement < (c.date_paiement ?? '')) p(`cot-date-complement:${c.tour_id}/${c.membre_id}`, 'Le complément ne peut pas être versé avant la cotisation.');
  }

  // --- Amendes
  const actives = new Map<string, string>();
  for (const a of d.amendes) {
    if (!membres.has(a.membre_id)) p(`amende-membre:${a.id}`, 'Une amende est notée pour une personne qui n’existe pas.');
    if (a.tour_id && !tours.has(a.tour_id)) p(`amende-tour:${a.id}`, 'Une amende est rattachée à un tour qui n’existe pas.');
    if (a.payee && a.annulee) p(`amende-payee-annulee:${a.id}`, 'Une amende payée ne peut pas être annulée : rembourse-la d’abord (retire le paiement).');
    if (a.payee && a.montant === null) p(`amende-sans-montant:${a.id}`, 'On ne peut pas encaisser une amende dont le montant n’est pas fixé.');
    if (a.payee && !MOMENT.test(a.date_paiement ?? '')) p(`amende-date:${a.id}`, 'Une amende payée doit avoir sa date de paiement.');
    if (a.montant !== null && !(Number.isFinite(a.montant) && a.montant > 0)) p(`amende-montant:${a.id}`, 'Le montant d’une amende doit être un nombre positif.');
    if (!a.annulee && a.tour_id && (a.type === 'retard' || a.type === 'absences')) {
      const k = `${a.type}/${a.tour_id}/${a.membre_id}`;
      if (actives.has(k)) p(`amende-double:${k}`, `${nomMembre(a.membre_id)} a déjà une amende ${a.type === 'retard' ? 'de retard' : "d'absences"} pour ce tour.`);
      actives.set(k, a.id);
    }
  }

  // --- Demandes
  for (const x of d.demandes) {
    if (!membres.has(x.membre_id)) p(`demande-membre:${x.id}`, 'Une demande est faite au nom d’une personne qui n’existe pas.');
    for (const t of x.tours) if (!tours.has(t)) p(`demande-tour:${x.id}:${t}`, 'Une demande porte sur un tour qui n’existe pas.');
  }

  // --- Comptages
  for (const c of d.comptages ?? []) if (!tours.has(c.tour_id)) p(`comptage-tour:${c.id}`, 'Un comptage est rattaché à un tour qui n’existe pas.');

  // --- Réglages
  const r = d.reglages;
  if (r.heure_limite <= r.heure_debut) p('reglages-heures', 'L’heure limite doit être après l’heure de début.');
  if (r.amende_retard_2 < r.amende_retard_1) p('reglages-retard', 'L’amende après l’heure limite doit être au moins égale à la première.');
  // la cotisation est partagée à parts égales entre les deux hôtes
  if (r.montant_cotisation !== null && r.montant_cotisation % 2 !== 0) p('reglages-pair', 'La cotisation est partagée en deux parts égales entre les hôtes : choisis un montant pair (par ex. 2 500 ou 3 000).');

  return res;
}

const SUITE: Record<StatutTour, StatutTour[]> = {
  a_venir: ['a_venir', 'en_cours', 'termine', 'annule'],
  en_cours: ['en_cours', 'termine', 'annule'],
  termine: ['termine'],
  annule: ['annule'],
};

/**
 * Les changements interdits d'un état à l'autre (et pas seulement l'état final) :
 * un tour terminé ou annulé ne revient pas en arrière, une amende payée ne change pas de montant,
 * une membre qui reçoit un tour à venir ne quitte pas la tontine sans qu'on change d'abord les hôtes.
 */
export function transitionsInterdites(avant: Data, apres: Data, aujourdhui?: string): Probleme[] {
  const res: Probleme[] = [];
  const toursAvant = new Map(avant.tours.map((t) => [t.id, t]));
  // Le jour J : rien ne se coche ni ne s'encaisse avant la date du tour
  const avantJourJ = (t: Tour) => !!aujourdhui && t.date > aujourdhui;
  const jourJ = (t: Tour) => ({ cle: `jour-j:${t.id}`, message: `La séance et la caisse du tour n°${t.numero} s'ouvrent le jour du tour (${t.date.split('-').reverse().join('/')}).` });
  for (const t of apres.tours) {
    const a = toursAvant.get(t.id);
    if (a && a.statut === 'a_venir' && t.statut !== 'a_venir' && t.statut !== 'annule' && avantJourJ(t)) res.push(jourJ(t));
    if (a && !SUITE[a.statut].includes(t.statut)) {
      res.push({
        cle: `tour-statut:${t.id}`,
        message:
          a.statut === 'termine'
            ? `Le tour n°${t.numero} est terminé : il ne peut plus changer d'état. Les corrections se font sur les présences et la caisse.`
            : a.statut === 'annule'
              ? `Le tour n°${t.numero} est annulé : il ne peut pas reprendre. Programme un nouveau tour.`
              : `Le tour n°${t.numero} ne peut pas passer de « ${a.statut} » à « ${t.statut} ».`,
      });
    }
    if (a && (a.hote_1 !== t.hote_1 || a.hote_2 !== t.hote_2))
      for (const h of [t.hote_1, t.hote_2])
        if (h && apres.presences.some((p) => p.tour_id === t.id && p.membre_id === h && p.statut === 'absente'))
          res.push({ cle: `hote-absente:${t.id}`, message: `${apres.membres.find((m) => m.id === h)?.nom ?? 'Cette personne'} est notée absente au tour n°${t.numero} : elle ne peut pas en être l'hôte.` });
    if (a && a.statut === 'termine' && (a.hote_1 !== t.hote_1 || a.hote_2 !== t.hote_2)) {
      res.push({ cle: `tour-hotes-fige:${t.id}`, message: `Le tour n°${t.numero} est terminé : ses hôtes ne changent plus.` });
    }
  }
  const amendesAvant = new Map(avant.amendes.map((x) => [x.id, x]));
  for (const x of apres.amendes) {
    const a = amendesAvant.get(x.id);
    if (a?.payee && x.payee && a.montant !== x.montant) res.push({ cle: `amende-montant:${x.id}`, message: 'Cette amende est déjà payée : son montant ne change plus.' });
    if (a && a.membre_id !== x.membre_id) res.push({ cle: `amende-personne:${x.id}`, message: 'Une amende ne change pas de personne : annule-la et crée la bonne.' });
  }
  const membresAvant = new Map(avant.membres.map((m) => [m.id, m]));
  for (const m of apres.membres) {
    const a = membresAvant.get(m.id);
    if (a?.active && !m.active) {
      const t = apres.tours.find((x) => (x.statut === 'a_venir' || x.statut === 'en_cours') && estHote(x, m.id));
      if (t) res.push({ cle: `membre-hote:${m.id}`, message: `${m.nom} reçoit le tour n°${t.numero} : change d'abord les hôtes de ce tour.` });
    }
  }
  // Ce qu'on note sur un tour (et pas ce qui y était déjà quand on l'a annulé ou qu'on a changé les hôtes)
  const toursApres = new Map(apres.tours.map((t) => [t.id, t]));
  const nom = (id: string) => apres.membres.find((m) => m.id === id)?.nom ?? 'cette personne';
  const presAvant = new Map(avant.presences.map((x) => [`${x.tour_id}/${x.membre_id}`, JSON.stringify(x)]));
  for (const x of apres.presences) {
    if (presAvant.get(`${x.tour_id}/${x.membre_id}`) === JSON.stringify(x)) continue;
    const t = toursApres.get(x.tour_id);
    if (!t) continue;
    if (avantJourJ(t)) res.push(jourJ(t));
    if (t.statut === 'annule') res.push({ cle: `presence-annule:${t.id}`, message: `Le tour n°${t.numero} est annulé : on n'y note plus de présence.` });
    if (x.statut === 'absente' && estHote(t, x.membre_id)) res.push({ cle: `presence-hote:${t.id}`, message: `${nom(x.membre_id)} reçoit ce tour : elle ne peut pas être notée absente.` });
  }
  const cotAvant = new Map(avant.cotisations.map((x) => [`${x.tour_id}/${x.membre_id}`, JSON.stringify(x)]));
  for (const x of apres.cotisations) {
    if (cotAvant.get(`${x.tour_id}/${x.membre_id}`) === JSON.stringify(x) || !x.payee) continue;
    const t = toursApres.get(x.tour_id);
    if (!t) continue;
    if (t.statut === 'annule') res.push({ cle: `cot-annule:${t.id}`, message: `Le tour n°${t.numero} est annulé : on n'y encaisse plus de cotisation.` });
    if (avantJourJ(t)) res.push(jourJ(t));
    if (x.pour_hote && !estHote(t, x.pour_hote)) res.push({ cle: `cot-pour:${t.id}`, message: `${nom(x.pour_hote)} ne reçoit pas le tour n°${t.numero} : on ne peut pas cotiser « seulement pour elle ».` });
    // le montant versé correspond à ce qui est dû : la cotisation entière (les deux hôtes) ou la moitié (une seule)
    const m = t.montant_cotisation_applique ?? apres.reglages.montant_cotisation;
    const nb = [t.hote_1, t.hote_2].filter(Boolean).length || 1;
    const attendu = m === null ? null : x.pour_hote ? m / nb : m;
    if (attendu !== null && x.montant !== null && x.montant !== attendu)
      res.push({ cle: `cot-montant:${t.id}`, message: `La cotisation du tour n°${t.numero} est de ${m} FCFA (${m! / nb} pour chaque hôte) : ${x.montant} ne correspond pas.` });
    if (x.moyen && x.moyen !== 'especes' && x.moyen !== 'mobile_money') res.push({ cle: `cot-moyen:${t.id}`, message: 'Moyen de paiement inconnu.' });
    if (estHote(t, x.membre_id)) res.push({ cle: `cot-hote:${t.id}`, message: `${nom(x.membre_id)} reçoit ce tour : elle ne cotise pas, elle reçoit.` });
    // l'argent d'une personne qui n'était pas de la famille à la date du tour ne serait compté nulle part
    const qui = apres.membres.find((m) => m.id === x.membre_id);
    const notee = apres.presences.some((p) => p.tour_id === t.id && p.membre_id === x.membre_id && p.statut);
    if (qui && !membreALaDate(qui, t.date) && !notee)
      res.push({ cle: `cot-hors:${t.id}`, message: `${qui.nom} ne faisait pas partie de la famille le jour du tour n°${t.numero} : elle n'y cotise pas.` });
    // une dette réglée plus tard (complément) : la part d'une hôte, qui complète la cotisation
    if (x.complement !== null && x.complement !== undefined) {
      const ok = !!x.complement_pour && estHote(t, x.complement_pour) && !!x.date_complement && !x.pour_hote && (m === null || x.complement === m / nb);
      if (!ok) res.push({ cle: `cot-complement:${t.id}`, message: `Le complément de cotisation du tour n°${t.numero} doit être la part d'une hôte (${m === null ? '' : m / nb + ' FCFA'}), qui complète la cotisation.` });
      if (x.moyen_complement && x.moyen_complement !== 'especes' && x.moyen_complement !== 'mobile_money') res.push({ cle: `cot-moyen:${t.id}`, message: 'Moyen de paiement inconnu.' });
    }
  }

  const comptesAvant = new Map(avant.comptes.map((c) => [c.id, c]));
  for (const c of apres.comptes) {
    const a = comptesAvant.get(c.id);
    if (a?.est_admin && !c.est_admin && !apres.comptes.some((x) => x.est_admin)) res.push({ cle: 'admin-derniere', message: 'Il faut toujours une administratrice.' });
  }
  return res;
}

/**
 * Ce que cette écriture casserait : les problèmes qui n'existaient pas avant, et les changements interdits.
 * Les problèmes déjà présents (données anciennes) ne bloquent pas les autres écritures.
 */
export function cassePar(avant: Data, apres: Data, aujourdhui?: string): string | null {
  const deja = new Set(problemes(avant).map((x) => x.cle));
  const nouveau = problemes(apres).find((x) => !deja.has(x.cle));
  if (nouveau) return nouveau.message;
  return transitionsInterdites(avant, apres, aujourdhui)[0]?.message ?? null;
}

/** Pour les tests : l'écriture `op` passe-t-elle, et sinon pourquoi. */
export type Verdict = { ok: true } | { ok: false; raison: string; op: Op };
