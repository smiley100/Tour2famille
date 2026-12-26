import type { Compte, Data, Membre } from './types';

/**
 * QUI EST-ON SUR CE TÉLÉPHONE ?
 *
 * Deux choses sont retenues sur le téléphone :
 * - le nom touché dans la liste (« Qui es-tu ? »), sans aucun droit : `moiId` (ou 'visiteuse') ;
 * - le compte du bureau connecté (numéro + code secret) : `compteId`.
 *
 * La règle : connectée au bureau, on est CE compte et seulement lui. Son nom est celui auquel le compte est relié
 * (ou le nom du compte, s'il n'est relié à aucun nom). Le nom touché avant sur ce téléphone ne compte plus :
 * ce peut être celui d'une autre personne. Les droits ne dépendent que du compte, jamais du nom touché.
 */
export interface Identite {
  /** Le compte du bureau connecté (null : simple membre). */
  compte: Compte | null;
  /** La personne de la liste que l'on est (null : pas encore choisie, ou compte pas relié). */
  membre: Membre | null;
  /** Le nom à afficher (null : il faut choisir son nom). */
  nom: string | null;
  /** Compte connecté pas encore relié à un nom de la liste : à relier. */
  aRelier: boolean;
  /** « Je regarde seulement » */
  visiteuse: boolean;
  /** Personne n'est choisie et aucun compte : on montre l'écran « Qui es-tu ? ». */
  demanderNom: boolean;
}

export function identite(data: Data, compteId: string | null, moiId: string | null): Identite {
  const compte = (compteId && data.comptes.find((c) => c.id === compteId)) || null;
  const idMembre = compte ? compte.membre_id : moiId === 'visiteuse' ? null : moiId;
  const membre = (idMembre && data.membres.find((m) => m.id === idMembre)) || null;
  return {
    compte,
    membre,
    nom: membre?.nom ?? compte?.nom ?? null,
    aRelier: !!compte && !membre,
    visiteuse: !compte && moiId === 'visiteuse',
    demanderNom: !compte && !moiId,
  };
}

/** Ce qui se passe quand on touche un nom (« Ce n'est pas moi », « Choisir mon nom », « Qui es-tu ? »). */
export type ChoixNom =
  /** Sans compte du bureau : le téléphone retient ce nom, rien n'est écrit. */
  | { action: 'retenir'; membreId: string }
  /** Compte du bureau pas encore relié : on demande confirmation, puis on relie le compte à ce nom. */
  | { action: 'relier'; membreId: string }
  /** Compte du bureau relié à une autre : c'est une autre personne qui utilise ce téléphone. On déconnecte le bureau. */
  | { action: 'quitter'; membreId: string }
  /** Rien à faire (c'est déjà elle). */
  | { action: 'rien' }
  /** Impossible : on explique pourquoi. */
  | { action: 'refus'; message: string };

export function choisirNom(data: Data, compteId: string | null, membreId: string): ChoixNom {
  const membre = data.membres.find((m) => m.id === membreId);
  if (!membre || !membre.active) return { action: 'refus', message: 'Ce nom ne fait pas partie de la famille.' };
  const compte = compteId ? data.comptes.find((c) => c.id === compteId) : undefined;
  if (!compte) return { action: 'retenir', membreId };
  if (compte.membre_id === membreId) return { action: 'rien' };
  if (compte.membre_id) return { action: 'quitter', membreId };
  const autre = data.comptes.find((c) => c.id !== compte.id && c.membre_id === membreId);
  if (autre) return { action: 'refus', message: `${membre.nom} a déjà son propre compte au bureau. Choisis ton propre nom.` };
  return { action: 'relier', membreId };
}

/** Après la connexion au bureau : le nom que ce téléphone retient désormais (celui du compte, ou aucun). */
export function nomApresConnexion(data: Data, compteId: string): string | null {
  return data.comptes.find((c) => c.id === compteId)?.membre_id ?? null;
}

/** Les noms qu'une personne peut choisir pour relier son compte (actives, sans compte, ou déjà le sien). */
export function nomsReliables(data: Data, compteId: string | null): Set<string> {
  return new Set(data.membres.filter((m) => m.active && !data.comptes.some((c) => c.membre_id === m.id && c.id !== compteId)).map((m) => m.id));
}
