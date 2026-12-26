import { useStore } from './store';
import { droits } from '../lib/perms';
import { POSTES, type Data, type Poste, type Rang, type Tour } from '../lib/types';
import { nomMembre } from '../lib/rules';
import { prenom } from '../lib/format';

export function useApp() {
  const s = useStore();
  const d = droits(s.me);
  // Connectée au bureau : on est ce compte, et seulement lui. Son nom est celui auquel le compte est relié ;
  // jamais le nom touché auparavant sur ce téléphone (« Qui es-tu ? »), qui peut être celui d'une autre.
  const moiId = s.me ? s.me.membre_id : s.moiId;
  const moi = moiId ? (s.data.membres.find((m) => m.id === moiId) ?? null) : null;
  return { ...s, droits: d, moi };
}

export interface Responsable {
  compteId: string;
  nom: string;
  telephone: string | null;
  rang: Rang;
}

export function bureau(data: Data): Record<Poste, Responsable[]> & { admin: Responsable[] } {
  const res = Object.fromEntries(POSTES.map((p) => [p, [] as Responsable[]])) as Record<Poste, Responsable[]> & { admin: Responsable[] };
  res.admin = [];
  for (const c of data.comptes) {
    const m = c.membre_id ? data.membres.find((x) => x.id === c.membre_id) : null;
    const r: Responsable = { compteId: c.id, nom: m?.nom ?? c.nom, telephone: c.telephone || m?.telephone || null, rang: c.rang ?? 'titulaire' };
    if (c.poste && c.poste_valide) res[c.poste].push(r);
    if (c.est_admin) res.admin.push(r);
  }
  for (const p of POSTES) res[p].sort((a, b) => (a.rang === b.rang ? 0 : a.rang === 'titulaire' ? -1 : 1));
  return res;
}

/** « Awa & Fatou » */
export function binome(data: Data, t: Tour | null | undefined, court = true): string {
  if (!t) return '';
  const n = [t.hote_1, t.hote_2].filter(Boolean).map((id) => (court ? prenom(nomMembre(data, id)) : nomMembre(data, id)));
  return n.length ? n.join(' & ') : 'binôme à tirer';
}
