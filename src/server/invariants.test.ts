import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { traiter, type Reponse } from './core';
import { etatVide, stockageMemoire } from './memoire';
import { nettoyerOp } from './schema';
import { cassePar, problemes } from '../lib/coherence';
import { conflitInteret, droits, peutEcrire } from '../lib/perms';
import { applyOp } from '../data/apply';
import type { Compte, Data, Op, TableName } from '../lib/types';

// Les dates des tours de test sont en 2027 : on se place au milieu de la saison (le temps continue de passer)
beforeAll(() => {
  vi.useFakeTimers({ toFake: ['Date'], shouldAdvanceTime: true });
  vi.setSystemTime(new Date('2027-02-20T12:00:00Z'));
});
afterAll(() => vi.useRealTimers());

/**
 * Test « au hasard » : des milliers d'écritures, bonnes ou mauvaises, par toutes les personnes du bureau.
 * Après chacune, on vérifie que :
 *  1. les règles de cohérence (coherence.ts) tiennent toujours ;
 *  2. rien n'est effacé (aucune ligne ne disparaît) ;
 *  3. personne n'écrit hors de ses droits ;
 *  4. l'appli et le serveur donnent le même verdict (pas de refus « surprise » après coup) ;
 *  5. chaque écriture acceptée est notée au journal.
 * Le hasard est « graine fixe » : un échec se rejoue à l'identique.
 */

function hasard(graine: number) {
  let s = graine >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const CODE = 'TEST-1234';
const TABLES_ECRITES: TableName[] = ['membres', 'comptes', 'tours', 'presences', 'cotisations', 'amendes', 'demandes', 'annonces', 'comptages', 'caisse', 'appels', 'reglages'];

function scenario(graine: number, pas: number) {
  const r = hasard(graine);
  const pick = <T,>(l: T[]): T => l[Math.floor(r() * l.length)];
  const etat = etatVide(CODE);
  const st = stockageMemoire(etat);
  const appel = (req: Record<string, unknown>) => traiter({ code: CODE, ...req }, st) as Reponse & Record<string, any>;

  // La famille et le bureau
  for (let i = 1; i <= 8; i++)
    etat.data.membres.push({ id: `m${i}`, nom: `Membre ${i}`, telephone: null, couleur: '#fff', active: true, date_entree: '2026-01-01', date_sortie: null, created_at: '' });
  const jetons: Record<string, string> = {};
  const tel = (i: number) => `77${String(1000000 + i).slice(-7)}`;
  const admin = appel({ action: 'inscription', membre_id: 'm1', telephone: tel(1), pin: '1234' });
  jetons[admin.compteId] = admin.jeton;
  const postes = ['presidence', 'secretariat', 'tresorerie', 'ambiance', 'communication', null] as const;
  postes.forEach((p, i) => {
    const c = appel({ action: 'inscription', membre_id: `m${i + 2}`, telephone: tel(i + 2), pin: '1234', poste_demande: p });
    jetons[c.compteId] = c.jeton;
    if (p) appel({ action: 'ecrire', jeton: admin.jeton, ops: [{ kind: 'update', table: 'comptes', key: { id: c.compteId }, patch: { poste: p, poste_valide: true, rang: 'titulaire' } }] });
  });
  const comptes = () => etat.data.comptes;

  // Des valeurs « au bord » : bonnes, fausses, absurdes
  const ids = (t: 'membres' | 'tours' | 'amendes' | 'demandes') => [...etat.data[t].map((x) => x.id), 'inconnu'];
  const montant = () => pick([0, 250, 500, 2500, 3000, -500, 2500.5, null, 1e12]);
  const heure = () => pick(['12:55', '13:00', '13:20', '13:31', '14:10', '25:99', null]);
  const date = () => pick(['2027-01-10', '2027-02-14', '2027-03-14', '2026-12-01', 'demain', '']);
  const statutTour = () => pick(['a_venir', 'en_cours', 'termine', 'annule', 'fini']);

  function opAuHasard(): unknown {
    const table = pick(TABLES_ECRITES);
    const m = () => pick(ids('membres'));
    const t = () => pick(ids('tours'));
    if (r() < 0.08) return { kind: 'rpc', fn: pick(['commencer_seance', 'terminer_tour', 'supprimer']), args: { p_tour: t() } };
    switch (table) {
      case 'membres':
        return r() < 0.4
          ? { kind: 'insert', table, row: { id: `n${Math.floor(r() * 1e6)}`, nom: pick(['Awa', 'Membre 3', 'Fatou', '', 'Khady']), active: true, date_entree: '2026-06-01' } }
          : { kind: 'update', table, key: { id: m() }, patch: pick([{ active: false, date_sortie: '2027-01-01' }, { active: true, date_sortie: null }, { nom: pick(['Awa', 'Membre 4', '']) }]) };
      case 'comptes': {
        const c = pick(comptes());
        return {
          kind: 'update',
          table,
          key: { id: c?.id ?? 'x' },
          patch: pick([
            { membre_id: m() },
            { poste_demande: pick(['tresorerie', 'presidence', null]) },
            { poste: pick(['tresorerie', 'presidence', null]), poste_valide: r() < 0.7, rang: pick(['titulaire', 'adjoint', null]) },
            { est_admin: r() < 0.5 },
            { telephone: '770000000' },
          ]),
        };
      }
      case 'tours':
        return r() < 0.35
          ? { kind: 'insert', table, row: { id: `t${Math.floor(r() * 1e6)}`, numero: pick([1, 2, 3]), date: date(), heure_debut: '13:00', hote_1: m(), hote_2: m(), statut: 'a_venir' } }
          : { kind: 'update', table, key: { id: t() }, patch: pick([{ statut: statutTour() }, { date: date() }, { hote_1: m(), hote_2: m() }, { compte_rendu: 'ok' }, { programme_ambiance: 'sabar' }]) };
      case 'presences':
        return { kind: 'upsert', table, row: { tour_id: t(), membre_id: m(), statut: pick(['presente', 'absente', null, 'peut-etre']), heure_arrivee: heure() } };
      case 'cotisations': {
        // parfois : une dette réglée plus tard (complément), valide ou pas
        const complement = r() < 0.25 ? { complement: pick([1250, 2500, -5]), complement_pour: m(), date_complement: '2027-02-01T10:00:00.000Z', moyen_complement: pick(['especes', 'mobile_money', 'cheque']) } : {};
        return {
          kind: 'upsert',
          table,
          row: { tour_id: t(), membre_id: m(), montant: pick([2500, 1250, montant()]), payee: r() < 0.7, pour_hote: pick([null, null, m()]), moyen: pick(['especes', 'mobile_money', null, 'cheque']), date_paiement: '2027-01-10T14:00:00.000Z', ...complement },
        };
      }
      case 'amendes':
        return r() < 0.4
          ? { kind: 'insert', table, row: { id: `a${Math.floor(r() * 1e6)}`, membre_id: m(), tour_id: pick([...ids('tours'), null]), type: pick(['retard', 'absences', 'autre']), montant: montant(), motif: 'x' } }
          : {
              kind: 'update',
              table,
              key: { id: pick(ids('amendes')) },
              patch: pick([{ payee: true, date_paiement: '2027-01-10T15:00:00.000Z' }, { payee: false }, { annulee: true, motif_annulation: 'erreur' }, { annulee: false }, { montant: montant() }, { membre_id: m() }]),
            };
      case 'demandes':
        return r() < 0.4
          ? { kind: 'insert', table, row: { id: `d${Math.floor(r() * 1e6)}`, membre_id: m(), type: 'permission', tours: [t()], motif: 'voyage', statut: pick(['en_attente', 'acceptee']) } }
          : { kind: 'update', table, key: { id: pick(ids('demandes')) }, patch: { statut: pick(['acceptee', 'refusee', 'en_attente']) } };
      case 'annonces':
        return { kind: 'insert', table, row: { id: `an${Math.floor(r() * 1e6)}`, texte: 'Rendez-vous dimanche' } };
      case 'comptages':
        return { kind: 'insert', table, row: { id: `k${Math.floor(r() * 1e6)}`, tour_id: t(), montant_cotisations_attendu: 5000, montant_amendes_attendu: 0, montant_especes_attendu: 5000, montant_especes_compte: montant(), montant_mobile_attendu: 0, montant_mobile_compte: pick([0, montant()]) } };
      case 'appels':
        return r() < 0.5 || etat.data.appels.length === 0
          ? { kind: 'insert', table, row: { id: `ap${Math.floor(r() * 1e6)}`, motif: pick(['Mariage', '', 'Remplir la caisse']), montant: pick([1000, 2000, montant()]), date: date(), dispensees: pick([[], [m()]]) } }
          : { kind: 'update', table, key: { id: pick(etat.data.appels).id }, patch: pick([{ dispensees: [m()] }, { dispensees: [] }, { annulee: true, motif_annulation: pick(['erreur', '']) }, { annulee: false }, { montant: montant() }, { motif: 'Baptême' }]) };
      case 'caisse': {
        const ap = etat.data.appels.length && r() < 0.5 ? pick(etat.data.appels) : null;
        // la moitié du temps, une écriture bien formée (un versement d'appel, un don, une dépense) : sinon la caisse resterait vide
        if (r() < 0.5) {
          const sens = ap ? 'entree' : pick(['entree', 'sortie']);
          return {
            kind: 'insert',
            table,
            row: { id: `c${Math.floor(r() * 1e6)}`, sens, montant: ap ? ap.montant : pick([500, 1000, 3000, 20000]), motif: ap ? null : 'don', membre_id: ap ? m() : pick([null, m()]), appel_id: ap?.id ?? null, moyen: pick(['especes', 'mobile_money']), date_paiement: '2027-01-10T15:00:00.000Z' },
          };
        }
        return r() < 0.6 || etat.data.caisse.length === 0
          ? {
              kind: 'insert',
              table,
              row: {
                id: `c${Math.floor(r() * 1e6)}`,
                sens: pick(['entree', 'entree', 'sortie', 'autre']),
                montant: ap && r() < 0.7 ? ap.montant : pick([1000, 3000, 50000, montant()]),
                motif: pick([null, 'don', 'cadeau']),
                membre_id: pick([null, m()]),
                appel_id: ap?.id ?? pick([null, null, 'inconnu']),
                moyen: pick(['especes', 'mobile_money', null, 'cheque']),
                date_paiement: pick(['2027-01-10T15:00:00.000Z', '2027-03-14T15:00:00.000Z', null, 'hier']),
              },
            }
          : { kind: 'update', table, key: { id: pick(etat.data.caisse).id }, patch: pick([{ annulee: true, motif_annulation: pick(['erreur', '']) }, { annulee: false }, { montant: montant() }, { membre_id: m() }, { sens: 'sortie' }]) };
      }
      default:
        return { kind: 'update', table: 'reglages', key: { id: 1 }, patch: pick([{ heure_limite: pick(['12:00', '13:30', '14:00']) }, { amende_retard_1: montant() }, { montant_cotisation: montant() }]) };
    }
  }

  const compteLignes = (d: Data) => Object.fromEntries(TABLES_ECRITES.filter((t) => t !== 'reglages').map((t) => [t, (d[t] as unknown[]).length]));
  let acceptees = 0;
  let refusees = 0;

  for (let i = 0; i < pas; i++) {
    const brut = opAuHasard();
    // la caisse : le plus souvent la trésorière (sinon presque tout serait refusé et la caisse resterait vide)
    const tresoriere = comptes().find((c) => c.poste === 'tresorerie' && c.poste_valide);
    const surCaisse = ['caisse', 'appels'].includes((brut as { table?: string }).table ?? '');
    const auteur: Compte = surCaisse && tresoriere && r() < 0.7 ? tresoriere : pick(comptes());
    const avant = structuredClone(etat.data);
    const journalAvant = etat.journal.length;

    // Le verdict de l'appli (mêmes règles, avant envoi)
    const op = nettoyerOp(brut);
    let verdictAppli: string | null = typeof op === 'string' ? op : null;
    if (typeof op !== 'string') {
      const moi = avant.comptes.find((c) => c.id === auteur.id) ?? null;
      verdictAppli = peutEcrire(moi, op) ?? conflitInteret(avant, moi, op) ?? cassePar(avant, applyOp(avant, op, { compteId: auteur.id, now: new Date().toISOString() }), new Date().toISOString().slice(0, 10));
    }

    const rep = appel({ action: 'ecrire', jeton: jetons[auteur.id], ops: [brut] });
    const contexte = `pas ${i} (graine ${graine}) · ${auteur.nom} · ${JSON.stringify(brut)}`;
    expect(rep.ok, contexte).toBe(true);
    const verdictServeur: string | null = rep.resultats[0];

    // 1. cohérence
    expect(problemes(etat.data), contexte).toEqual([]);
    // 2. rien ne disparaît
    const n0 = compteLignes(avant);
    const n1 = compteLignes(etat.data);
    for (const t of Object.keys(n0)) expect(n1[t], `${contexte} · ${t}`).toBeGreaterThanOrEqual(n0[t]);
    // 3. droits : sans poste validé (et pas administratrice), rien ne passe sauf ses propres réglages de compte
    const d = droits(avant.comptes.find((c) => c.id === auteur.id) ?? null);
    if (!d.bureau && verdictServeur === null) expect((brut as Op).kind !== 'rpc' && (brut as { table: string }).table, contexte).toBe('comptes');
    // 4. même verdict des deux côtés
    expect(verdictServeur === null, `${contexte} · appli : ${verdictAppli} · serveur : ${verdictServeur}`).toBe(verdictAppli === null);
    // 5. journal
    if (verdictServeur === null && JSON.stringify(avant) !== JSON.stringify(etat.data)) expect(etat.journal.length, contexte).toBeGreaterThan(journalAvant);
    if (verdictServeur === null) acceptees++;
    else refusees++;
  }
  return { acceptees, refusees, etat };
}

describe('invariants : des milliers d’écritures au hasard', () => {
  for (const graine of [1, 2, 3, 42, 2027]) {
    it(`graine ${graine}`, () => {
      const { acceptees, refusees, etat } = scenario(graine, 1500);
      // le test doit vraiment exercer les deux chemins
      expect(acceptees).toBeGreaterThan(100);
      expect(refusees).toBeGreaterThan(100);
      // … y compris la caisse de la famille : des appels, des versements, des dépenses, des annulations
      expect(etat.data.appels.length).toBeGreaterThan(3);
      expect(etat.data.caisse.filter((x) => x.sens === 'entree').length).toBeGreaterThan(3);
      expect(etat.data.caisse.filter((x) => x.sens === 'sortie').length).toBeGreaterThan(0);
      expect(etat.data.caisse.filter((x) => x.appel_id).length).toBeGreaterThan(0);
    });
  }
});
