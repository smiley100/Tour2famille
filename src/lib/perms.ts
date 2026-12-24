import type { Compte, Op, Poste } from './types';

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
    case 'annonces':
      return d.communication ? null : refus('communication');
    case 'comptes': {
      const row = op.kind === 'update' ? { ...op.patch, id: op.key.id } : op.row;
      if (row.id !== c.id) return "Seule l'administratrice peut modifier les comptes des autres.";
      if ('poste' in row || 'poste_valide' in row || 'est_admin' in row) {
        if (op.kind !== 'insert' || row.poste || row.poste_valide || row.est_admin)
          return "Seule l'administratrice valide les postes du bureau.";
      }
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
