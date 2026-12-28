import { beforeAll, describe, expect, it, vi } from 'vitest';
import { applyOp } from './apply';
import type { Backend } from './backend';
import { DEFAULT_REGLAGES, EMPTY_DATA, type Data, type Op } from '../lib/types';

/**
 * La file d'envoi de l'appli, avec un faux serveur dont on tient les réponses : une écriture acceptée ne doit
 * jamais disparaître de l'écran, même si un rechargement parti AVANT son acceptation revient APRÈS
 * (un réseau lent en séance), ni quand on touche autre chose juste après.
 */

// le minimum du navigateur dont la file a besoin
const memoire = new Map<string, string>();
beforeAll(() => {
  vi.stubGlobal('localStorage', { getItem: (k: string) => memoire.get(k) ?? null, setItem: (k: string, v: string) => memoire.set(k, v), removeItem: (k: string) => memoire.delete(k) });
  vi.stubGlobal('window', { addEventListener: () => {}, removeEventListener: () => {} });
  vi.stubGlobal('document', { addEventListener: () => {}, visibilityState: 'visible' });
});

function fauxServeur(depart: Data) {
  let donnees = depart;
  const enAttente: (() => void)[] = [];
  const recus: Op[] = [];
  const b: Backend = {
    mode: 'sheets',
    // la réponse est celle du moment où la demande part ; elle n'arrive que quand on la libère
    loadAll: () => {
      const instantane = structuredClone(donnees);
      return new Promise((ok) => enAttente.push(() => ok(instantane)));
    },
    run: async () => {},
    runBatch: async (ops: Op[]) => {
      recus.push(...structuredClone(ops));
      for (const op of ops) donnees = applyOp(donnees, op, { compteId: 'c-tres', now: new Date().toISOString() });
      return ops.map(() => null);
    },
    subscribe: () => () => {},
    loadJournal: async () => [],
  };
  return { b, liberer: () => enAttente.splice(0).forEach((f) => f()), donnees: () => donnees, recus };
}

const pause = (ms = 0) => new Promise((r) => setTimeout(r, ms));

describe('la file d’envoi : une écriture acceptée reste à l’écran', () => {
  it('appel créé, envoyé, puis versement noté avant le rechargement ; et un rechargement parti trop tôt', async () => {
    const { startStore, mutate, getState, refresh } = await import('./store');
    const depart: Data = {
      ...EMPTY_DATA,
      membres: ['a', 'b', 'e'].map((id) => ({ id, nom: id.toUpperCase(), telephone: null, couleur: '#fff', active: true, date_entree: '2026-01-01', date_sortie: null, created_at: '' })),
      comptes: [{ id: 'c-tres', nom: 'E', telephone: null, membre_id: 'e', poste: 'tresorerie', poste_demande: null, poste_valide: true, rang: 'titulaire', est_admin: false, created_at: '' } as never],
      reglages: { ...DEFAULT_REGLAGES },
    };
    const s = fauxServeur(depart);
    const demarre = startStore(s.b, 'c-tres');
    s.liberer();
    await demarre;
    expect(getState().ready).toBe(true);

    // un rechargement part maintenant (il ne verra pas l'appel)…
    const tot = refresh();
    // … l'appel est créé et accepté par le serveur
    expect(mutate({ kind: 'insert', table: 'appels', row: { id: 'ap', motif: 'Mariage', montant: 1000, date: new Date().toISOString().slice(0, 10) } })).toBe(true);
    await pause();
    expect(s.donnees().appels.map((a) => a.id)).toEqual(['ap']);
    expect(getState().pending).toBe(0);
    // le rechargement parti trop tôt revient, sans l'appel : l'appel reste à l'écran
    s.liberer();
    await tot;
    expect(getState().data.appels.map((a) => a.id)).toEqual(['ap']);

    // on note un versement tout de suite : l'appel ne disparaît pas, et le versement est vérifié avec l'appel
    expect(mutate({ kind: 'insert', table: 'caisse', row: { id: 'v', sens: 'entree', montant: 1000, motif: null, membre_id: 'a', appel_id: 'ap', moyen: 'especes', date_paiement: new Date().toISOString() } })).toBe(true);
    expect(getState().data.appels.map((a) => a.id)).toEqual(['ap']);
    expect(getState().data.caisse.map((x) => x.id)).toEqual(['v']);
    await pause();
    expect(s.donnees().caisse.map((x) => x.id)).toEqual(['v']);

    // un rechargement parti après : tout vient du serveur, rien en double
    const apres = refresh();
    s.liberer();
    await apres;
    expect(getState().data.appels.map((a) => a.id)).toEqual(['ap']);
    expect(getState().data.caisse.map((x) => x.id)).toEqual(['v']);
    expect(getState().data).toEqual({ ...EMPTY_DATA, ...s.donnees() });

    // chaque modification part avec ce que l'écran montrait (deux du bureau en même temps : voir concurrence.ts)
    expect(mutate({ kind: 'update', table: 'appels', key: { id: 'ap' }, patch: { dispensees: ['b'] } })).toBe(true);
    await pause();
    expect(s.recus.at(-1)).toMatchObject({ kind: 'update', table: 'appels', attendu: { dispensees: [], annulee: false } });
    // deux gestes de suite : le second part avec ce que l'écran montrait après le premier
    expect(mutate([{ kind: 'update', table: 'appels', key: { id: 'ap' }, patch: { dispensees: [] } }, { kind: 'update', table: 'appels', key: { id: 'ap' }, patch: { dispensees: ['b'] } }])).toBe(true);
    await pause();
    expect(s.recus.slice(-2).map((o) => (o as unknown as { attendu: { dispensees: string[] } }).attendu.dispensees)).toEqual([['b'], []]);
  });
});
