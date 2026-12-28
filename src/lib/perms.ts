import { posteComplet, type Compte, type Cotisation, type Data, type Op, type Poste } from './types';
import { dejaCompte, versements } from './rules';

export interface Droits {
  admin: boolean;
  presidence: boolean;
  secretariat: boolean;
  tresorerie: boolean;
  ambiance: boolean;
  communication: boolean;
  /** Fait partie du bureau (poste validé) ou administratrice. */
  bureau: boolean;
}

export function droits(c: Compte | null): Droits {
  const admin = !!c?.est_admin;
  const has = (p: Poste) => admin || (!!c && c.poste === p && c.poste_valide);
  const d = {
    admin,
    presidence: has('presidence'),
    secretariat: has('secretariat'),
    tresorerie: has('tresorerie'),
    ambiance: has('ambiance'),
    communication: has('communication'),
  };
  return { ...d, bureau: Object.values(d).some(Boolean) };
}

const CHAMPS_PRESIDENCE = ['numero', 'date', 'heure_debut', 'lieu', 'hote_1', 'hote_2', 'statut', 'motif_annulation', 'montant_cotisation_applique'];

/**
 * Vérification locale de la matrice des droits (7.2), utilisée par le mode démo
 * et pour éviter d'envoyer des écritures vouées à l'échec. Le serveur (RLS) refait la même vérification.
 */
export function peutEcrire(c: Compte | null, op: Op): string | null {
  const d = droits(c);
  if (!c) return 'Connectez-vous pour modifier.';
  // un comptage de la caisse ne se corrige pas, même par l'administratrice : on en refait un nouveau
  if (op.kind !== 'rpc' && op.table === 'comptages' && op.kind !== 'insert') return 'Un comptage ne se modifie pas : refais un nouveau comptage.';
  if (d.admin) return null;
  const refus = (poste: string) => `Seule la ${poste} peut faire cette modification.`;
  if (op.kind === 'rpc') return d.presidence || d.secretariat || d.tresorerie ? null : refus('présidence, le secrétariat ou la trésorerie');
  switch (op.table) {
    case 'membres':
      return d.secretariat ? null : refus('secrétariat');
    case 'presences':
      return d.secretariat ? null : refus('secrétariat');
    case 'cotisations':
    case 'amendes':
    case 'demandes':
    case 'reglages':
      return d.tresorerie ? null : refus('trésorerie');
    case 'comptages':
    case 'caisse':
    case 'appels':
      return d.tresorerie ? null : refus('trésorerie');
    case 'annonces':
      return d.communication ? null : refus('communication');
    case 'comptes': {
      const row = op.kind === 'update' ? { ...op.patch, id: op.key.id } : op.row;
      if (row.id !== c.id) return "Seule l'administratrice peut modifier les comptes des autres.";
      if ('poste' in row || 'poste_valide' in row || 'est_admin' in row || 'rang' in row) return "Seule l'administratrice valide les postes du bureau.";
      // sur son propre compte : seulement demander un poste et relier son nom (le numéro est celui de l'inscription)
      if (op.kind !== 'update' || Object.keys(op.patch).some((k) => k !== 'poste_demande' && k !== 'membre_id'))
        return 'Seule l’administratrice peut modifier ce compte (ton numéro est celui de ton inscription).';
      return null;
    }
    case 'tours': {
      if (op.kind !== 'update') return d.presidence ? null : refus('présidence');
      const champs = Object.keys(op.patch);
      if (champs.some((k) => CHAMPS_PRESIDENCE.includes(k)) && !d.presidence) return refus('présidence');
      if (champs.includes('programme_ambiance') && !d.ambiance) return refus("équipe d'ambiance");
      if (champs.includes('compte_rendu') && !d.secretariat) return refus('secrétariat');
      return null;
    }
  }
  return null;
}

/**
 * Pas de juge et partie (on parle d'argent) : une personne du bureau n'annule pas sa propre amende,
 * ne décide pas de sa propre demande et ne se rattache pas au nom d'une autre. Seule l'administratrice le peut.
 * `data` est l'état juste avant l'écriture.
 */
export function conflitInteret(data: Data, c: Compte | null, op: Op): string | null {
  const place = placeOccupee(data, op);
  if (place) return place;
  // un nom de la famille n'est relié qu'à un seul compte du bureau (vrai aussi pour l'administratrice)
  if (op.kind === 'update' && op.table === 'comptes' && op.patch.membre_id && data.comptes.some((x) => x.id !== op.key.id && x.membre_id === op.patch.membre_id))
    return 'Ce nom est déjà relié à un autre compte du bureau.';
  if (!c || c.est_admin || op.kind === 'rpc') return null;
  const verrou = paiementVerrouille(data, op);
  if (verrou) return verrou;
  const moi = c.membre_id;
  const ligne = (table: 'amendes' | 'demandes', id: unknown) => (data[table] as { id: string; membre_id: string }[]).find((x) => x.id === id);
  if (op.table === 'amendes') {
    const cible = op.kind === 'update' ? ligne('amendes', op.key.id)?.membre_id : (op.row.membre_id as string);
    const touche = op.kind === 'update' ? 'annulee' in op.patch || 'montant' in op.patch : op.row.annulee === true;
    if (moi && cible === moi && touche) return 'Tu ne peux pas annuler ou changer ta propre amende : demande à l’administratrice.';
  }
  if (op.table === 'caisse') {
    const x = op.kind === 'update' ? data.caisse.find((y) => y.id === op.key.id) : undefined;
    const cible = op.kind === 'update' ? x?.membre_id : (op.row.membre_id as string | null);
    if (moi && cible === moi) {
      if (op.kind === 'update') return 'Tu ne peux pas annuler un mouvement de la caisse qui te concerne : demande à l’administratrice.';
      if (op.row.sens === 'sortie') return 'Une dépense de la caisse à ton nom : l’administratrice s’en charge.';
    }
  }
  if (op.table === 'appels' && op.kind === 'update' && 'dispensees' in op.patch && moi) {
    const avant = data.appels.find((y) => y.id === op.key.id)?.dispensees ?? [];
    const apres = Array.isArray(op.patch.dispensees) ? (op.patch.dispensees as string[]) : [];
    if (avant.includes(moi) !== apres.includes(moi)) return 'Tu ne peux pas te dispenser toi-même d’un appel à cotiser : demande à l’administratrice.';
  }
  if (op.table === 'demandes') {
    const cible = op.kind === 'update' ? ligne('demandes', op.key.id)?.membre_id : (op.row.membre_id as string);
    const decide = op.kind === 'update' ? 'statut' in op.patch : !!op.row.statut && op.row.statut !== 'en_attente';
    if (moi && cible === moi && decide) return 'Tu ne peux pas décider de ta propre demande : l’administratrice s’en charge.';
  }
  if (op.table === 'comptes' && op.kind === 'update' && 'poste_demande' in op.patch) {
    const actuel = data.comptes.find((x) => x.id === op.key.id);
    if (actuel && (actuel.poste_demande || actuel.poste_valide) && op.patch.poste_demande !== actuel.poste_demande)
      return 'Tu as déjà demandé ton poste : seule l’administratrice peut le changer.';
  }
  if (op.table === 'comptes' && op.kind === 'update' && 'membre_id' in op.patch) {
    const actuel = data.comptes.find((x) => x.id === op.key.id);
    if (actuel?.membre_id && op.patch.membre_id !== actuel.membre_id) return 'Ton compte est déjà relié à ton nom : seule l’administratrice peut le changer.';
  }
  return null;
}

/** Deux places par poste : une titulaire, une remplaçante. Vrai aussi pour l'administratrice. */
/**
 * Un paiement déjà compté (comptage de la séance enregistré) ne se retire plus et ne change plus,
 * sauf par l'administratrice (tout est noté au journal). Ajouter un complément reste possible.
 */
function paiementVerrouille(data: Data, op: Op): string | null {
  if (op.kind === 'rpc' || (op.table !== 'amendes' && op.table !== 'cotisations' && op.table !== 'caisse')) return null;
  const msg = (s: { numero: number; date: string }) =>
    `Ce paiement est déjà dans le comptage de la séance n°${s.numero} (${s.date.split('-').reverse().join('/')}) : seule l’administratrice peut le retirer ou le changer.`;
  if (op.table === 'caisse') {
    // une entrée comptée ne s'annule plus (une sortie n'est pas dans le comptage d'une séance)
    if (op.kind !== 'update') return null;
    const x = data.caisse.find((y) => y.id === op.key.id);
    if (!x || x.sens !== 'entree' || x.annulee || !op.patch.annulee) return null;
    const s = dejaCompte(data, x.date_paiement);
    return s ? msg(s) : null;
  }
  if (op.table === 'amendes') {
    if (op.kind !== 'update') return null;
    const a = data.amendes.find((x) => x.id === op.key.id);
    if (!a?.payee) return null;
    const touche = (op.patch.payee !== undefined && !op.patch.payee) || ['montant', 'moyen', 'date_paiement', 'annulee', 'membre_id'].some((k) => k in op.patch && (op.patch as Record<string, unknown>)[k] !== (a as unknown as Record<string, unknown>)[k]);
    const s = touche ? dejaCompte(data, a.date_paiement) : null;
    return s ? msg(s) : null;
  }
  const cle = op.kind === 'update' ? op.key : op.kind === 'insert' || op.kind === 'upsert' ? op.row : null;
  if (!cle) return null;
  const avant = data.cotisations.find((x) => x.tour_id === cle.tour_id && x.membre_id === cle.membre_id);
  if (!avant?.payee) return null;
  const apres = { ...avant, ...(op.kind === 'update' ? op.patch : op.row) } as Cotisation;
  // chaque versement déjà compté doit se retrouver tel quel après la modification
  const apresV = apres.payee ? versements(data, apres) : [];
  for (const [v, moment] of versements(data, avant).map((v, i) => [v, i === 0 ? avant.date_paiement : avant.date_complement] as const)) {
    const s = dejaCompte(data, moment);
    if (s && !apresV.some((w) => w.jour === v.jour && w.montant === v.montant && w.moyen === v.moyen)) return msg(s);
  }
  return null;
}

export function placeOccupee(data: Data, op: Op): string | null {
  if (op.kind !== 'update' || op.table !== 'comptes') return null;
  const avant = data.comptes.find((x) => x.id === op.key.id);
  if (!avant) return null;
  const apres = { ...avant, ...op.patch } as Compte;
  if (!apres.poste || !apres.poste_valide) return null;
  const rang = apres.rang ?? 'titulaire';
  const autre = data.comptes.find((x) => x.id !== apres.id && x.poste === apres.poste && x.poste_valide && (x.rang ?? 'titulaire') === rang);
  if (!autre) return null;
  const nom = (autre.membre_id && data.membres.find((m) => m.id === autre.membre_id)?.nom) || autre.nom;
  return `${nom} occupe déjà cette place (${posteComplet(apres.poste, rang)}). Retire-lui d'abord ce poste.`;
}

/** Qui peut changer quelle photo. */
export function peutChangerPhoto(c: Compte | null, cle: string): string | null {
  if (!c) return 'Connecte-toi au bureau pour changer la photo.';
  if (cle.startsWith('membre:')) {
    return c.est_admin ? null : 'Seule l’administratrice valide les photos des membres.';
  }
  if (cle === 'famille') {
    if (c.est_admin || (c.poste_valide && (c.poste === 'communication' || c.poste === 'presidence'))) return null;
    return 'Seules la communication, la présidence et l’administratrice changent la photo de famille.';
  }
  return 'Photo inconnue.';
}

/** Une photo proposée par un membre attend la validation de l'administratrice (dates des dernières versions). */
export function photoEnAttente(meta: Record<string, string>, membreId: string): boolean {
  const p = meta['proposition:' + membreId];
  if (!p) return false;
  const fait = [meta['membre:' + membreId], meta['refus:' + membreId]].filter(Boolean).sort().at(-1) ?? '';
  return p > fait;
}
