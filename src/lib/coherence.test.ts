import { describe, expect, it } from 'vitest';
import { problemes, transitionsInterdites } from './coherence';
import { seed } from '../data/demo';

describe('cohérence des données', () => {
  it('les données de la démonstration respectent toutes les règles', () => {
    expect(problemes(seed())).toEqual([]);
  });

  it('détecte les incohérences', () => {
    const d = seed();
    const t = d.tours.find((x) => x.statut === 'termine')!;
    const bad = {
      ...d,
      membres: [...d.membres, { ...d.membres[0], id: 'mx' }],
      tours: d.tours.map((x) => (x.id === t.id ? { ...x, hote_2: x.hote_1 } : x)),
      amendes: [...d.amendes, { id: 'z', membre_id: 'inconnue', tour_id: null, type: 'autre' as const, montant: 100, motif: '', payee: true, date_paiement: null, annulee: true, motif_annulation: null, saisie_par: null, created_at: '', moyen: null }],
      comptes: d.comptes.map((c) => ({ ...c, est_admin: false })),
    };
    const cles = problemes(bad).map((p) => p.cle.split(':')[0]);
    expect(cles).toEqual(expect.arrayContaining(['membre-double', 'tour-hotes', 'amende-membre', 'amende-payee-annulee', 'admin']));
  });

  it('un tour terminé ne revient pas en arrière', () => {
    const d = seed();
    const t = d.tours.find((x) => x.statut === 'termine')!;
    const apres = { ...d, tours: d.tours.map((x) => (x.id === t.id ? { ...x, statut: 'a_venir' as const } : x)) };
    expect(transitionsInterdites(d, apres)[0]?.message).toMatch(/terminé/);
  });
});
