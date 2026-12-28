import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { traiter, type Reponse } from './core';
import { etatVide, stockageMemoire, type EtatMemoire } from './memoire';
import { applyOp } from '../data/apply';
import { avecAttendu } from '../lib/concurrence';
import { analyseAbsences } from '../lib/rules';
import type { Data, Op } from '../lib/types';

/**
 * Deux personnes du bureau qui ont les mêmes droits font la même chose en même temps : la titulaire et son
 * adjointe, la trésorière et l'administratrice… Chacune part de ce que montre son téléphone (le même écran),
 * fait son geste, et le vrai serveur reçoit les deux, l'une après l'autre (il les traite une par une).
 * À chaque fois on vérifie :
 *  - si les deux veulent la même chose : les deux passent, et c'est fait une seule fois ;
 *  - si elles veulent des choses différentes : la première passe, la seconde est refusée AVEC le message qui dit
 *    ce qui est noté et par qui ; rien n'est écrasé, rien n'est compté deux fois ;
 *  - si elles touchent à des choses différentes : les deux passent (pas de faux conflit).
 */

beforeAll(() => {
  vi.useFakeTimers({ toFake: ['Date'], shouldAdvanceTime: true });
  vi.setSystemTime(new Date('2027-02-20T13:00:00Z'));
});
afterAll(() => vi.useRealTimers());

const CODE = 'TEST-1234';
const AUJ = '2027-02-20';
let etat: EtatMemoire;
let st: ReturnType<typeof stockageMemoire>;
const appel = (req: Record<string, unknown>) => traiter({ code: CODE, ...req }, st) as Reponse & Record<string, any>;
const jetons: Record<string, string> = {};
const noms = ['Awa', 'Binta', 'Coumba', 'Dior', 'Fatou', 'Gnima', 'Khady', 'Mariama', 'Nafi', 'Penda', 'Rama'];
const id = (nom: string) => 'm-' + nom.toLowerCase();

/** Les comptes : l'administratrice, et chaque poste avec sa titulaire et son adjointe. */
const BUREAU: [string, string | null, 'titulaire' | 'adjoint' | null][] = [
  ['Awa', null, null], // l'administratrice
  ['Binta', 'presidence', 'titulaire'],
  ['Coumba', 'presidence', 'adjoint'],
  ['Dior', 'secretariat', 'titulaire'],
  ['Fatou', 'secretariat', 'adjoint'],
  ['Gnima', 'tresorerie', 'titulaire'],
  ['Khady', 'tresorerie', 'adjoint'],
];

beforeEach(() => {
  etat = etatVide(CODE);
  st = stockageMemoire(etat);
  for (const n of noms) etat.data.membres.push({ id: id(n), nom: n, telephone: null, couleur: '#fff', active: true, date_entree: '2026-01-01', date_sortie: null, created_at: '' });
  BUREAU.forEach(([n, poste, rang], i) => {
    const c = appel({ action: 'inscription', membre_id: id(n), telephone: `77100000${i}`, pin: '1234', poste_demande: poste });
    jetons[n] = c.jeton;
    if (poste) appel({ action: 'ecrire', jeton: jetons.Awa, ops: [{ kind: 'update', table: 'comptes', key: { id: c.compteId }, patch: { poste, poste_valide: true, rang } }] });
  });
  etat.data.reglages = { ...etat.data.reglages, montant_cotisation: 2500, amende_absences: 1000, heure_debut: '13:00', heure_limite: '13:30', amende_retard_1: 250, amende_retard_2: 500 };
  const tour = (tid: string, numero: number, date: string, h1: string, h2: string, statut: string) =>
    ({ id: tid, numero, date, heure_debut: '13:00', lieu: null, hote_1: id(h1), hote_2: id(h2), statut, programme_ambiance: null, compte_rendu: null, montant_cotisation_applique: statut === 'termine' ? 2500 : null, motif_annulation: null, created_at: '' }) as never;
  etat.data.tours.push(tour('t1', 1, '2026-12-20', 'Mariama', 'Nafi', 'termine'), tour('t2', 2, '2027-01-17', 'Penda', 'Rama', 'termine'), tour('t3', 3, AUJ, 'Binta', 'Coumba', 'en_cours'), tour('t4', 4, '2027-03-21', 'Dior', 'Fatou', 'a_venir'));
  // Rama absente aux deux derniers tours sans permission : amende « 2 absences » à décider (elle est hôte du t2 : on prend Nafi)
  for (const t of ['t1', 't2']) for (const m of noms) {
    const tt = etat.data.tours.find((x) => x.id === t)!;
    if (m === 'Mariama' || m === 'Nafi' ? t === 't1' : m === 'Penda' || m === 'Rama' ? t === 't2' : false) continue;
    const absente = m === 'Khady';
    etat.data.presences.push({ tour_id: t, membre_id: id(m), statut: absente ? 'absente' : 'presente', heure_arrivee: absente ? null : '12:50', updated_at: '' });
    void tt;
  }
  etat.data.amendes.push({ id: 'am1', membre_id: id('Dior'), tour_id: 't2', type: 'autre', montant: 500, motif: 'Tenue', payee: false, date_paiement: null, annulee: false, motif_annulation: null, saisie_par: null, created_at: '2027-01-17T15:00:00Z', moyen: null });
  etat.data.demandes.push({ id: 'd1', membre_id: id('Nafi'), type: 'permission', tours: ['t4'], motif: 'Voyage', statut: 'en_attente', decidee_par: null, date_decision: null, commentaire: null, created_at: '2027-02-10T10:00:00Z' });
  etat.data.appels.push({ id: 'ap1', motif: 'Mariage', montant: 1000, date: '2027-02-01', dispensees: [], annulee: false, motif_annulation: null, saisie_par: null, created_at: '' });
  etat.data.caisse.push({ id: 'don', sens: 'entree', montant: 20000, motif: 'don', membre_id: null, appel_id: null, moyen: 'especes', date_paiement: '2027-02-01T10:00:00Z', annulee: false, motif_annulation: null, saisie_par: null, created_at: '' });
});

const vue = (): Data => structuredClone(etat.data);
const ctx = { compteId: null, now: '2027-02-20T13:00:00.000Z' };
/** Ce que le téléphone envoie : le geste, avec ce que son écran montrait (comme la file d'envoi de l'appli). */
const envoyer = (qui: string, v: Data, ops: Op[]): (string | null)[] => {
  let d = v;
  const avec = ops.map((o) => {
    const x = avecAttendu(d, o);
    d = applyOp(d, o, ctx);
    return x;
  });
  const r = appel({ action: 'ecrire', jeton: jetons[qui], ops: avec });
  expect(r.ok, JSON.stringify(r)).toBe(true);
  return r.resultats;
};
/** Les deux téléphones partent du même écran ; la première envoie, puis la seconde. */
function enMemeTemps(a: [string, Op | Op[]], b: [string, Op | Op[]]) {
  const v = vue();
  const ra = envoyer(a[0], v, ([] as Op[]).concat(a[1]));
  const rb = envoyer(b[0], v, ([] as Op[]).concat(b[1]));
  return { ra, rb, d: etat.data };
}
const ok = (r: (string | null)[]) => expect(r.every((x) => x === null), JSON.stringify(r)).toBe(true);
const refuse = (r: (string | null)[], motif: RegExp) => expect(r.find(Boolean) ?? '', JSON.stringify(r)).toMatch(motif);
const presence = (m: string, statut: 'presente' | 'absente', h: string | null): Op => ({ kind: 'upsert', table: 'presences', row: { tour_id: 't3', membre_id: id(m), statut, heure_arrivee: h } });
const cotisation = (m: string, moyen: string, quand: string, o: Record<string, unknown> = {}): Op => ({ kind: 'upsert', table: 'cotisations', row: { tour_id: 't3', membre_id: id(m), montant: 2500, payee: true, pour_hote: null, moyen, date_paiement: quand, ...o } });

// ---------------------------------------------------------------------------------------------------------------
describe('la séance : la secrétaire et son adjointe marquent les arrivées', () => {
  it('la même arrivée, à la même minute : les deux passent, une seule présence, une seule amende', () => {
    const { ra, rb, d } = enMemeTemps(['Dior', presence('Penda', 'presente', '13:20')], ['Fatou', presence('Penda', 'presente', '13:20')]);
    ok(ra);
    ok(rb);
    expect(d.presences.filter((p) => p.tour_id === 't3' && p.membre_id === id('Penda'))).toHaveLength(1);
    expect(d.amendes.filter((a) => a.tour_id === 't3' && a.membre_id === id('Penda') && !a.annulee).map((a) => a.montant)).toEqual([250]);
  });
  it('deux heures différentes : la première reste ; la seconde est refusée, avec ce qui est noté et par qui', () => {
    const { ra, rb, d } = enMemeTemps(['Dior', presence('Penda', 'presente', '13:05')], ['Fatou', presence('Penda', 'presente', '13:40')]);
    ok(ra);
    refuse(rb, /Penda est déjà notée là à 13h05, par Dior/);
    expect(d.presences.find((p) => p.tour_id === 't3' && p.membre_id === id('Penda'))?.heure_arrivee).toBe('13:05');
    expect(d.amendes.filter((a) => a.tour_id === 't3' && a.membre_id === id('Penda') && !a.annulee).map((a) => a.montant)).toEqual([250]);
  });
  it('l’une la marque là, l’autre absente : refusé', () => {
    const { ra, rb, d } = enMemeTemps(['Dior', presence('Penda', 'presente', '13:05')], ['Fatou', presence('Penda', 'absente', null)]);
    ok(ra);
    refuse(rb, /déjà notée là à 13h05/);
    expect(d.presences.find((p) => p.tour_id === 't3' && p.membre_id === id('Penda'))?.statut).toBe('presente');
  });
  it('des personnes différentes : les deux passent', () => {
    const { ra, rb, d } = enMemeTemps(['Dior', presence('Penda', 'presente', '13:05')], ['Fatou', presence('Rama', 'presente', '13:10')]);
    ok(ra);
    ok(rb);
    expect(d.presences.filter((p) => p.tour_id === 't3').map((p) => p.membre_id).sort()).toEqual([id('Penda'), id('Rama')].sort());
  });
  it('une correction sur le même téléphone (13:05 puis 13:35) : aucun faux conflit', () => {
    ok(envoyer('Dior', vue(), [presence('Penda', 'presente', '13:05'), presence('Penda', 'presente', '13:35')]));
    expect(etat.data.presences.find((p) => p.tour_id === 't3' && p.membre_id === id('Penda'))?.heure_arrivee).toBe('13:35');
    // puis une autre fois, avec un écran à jour
    ok(envoyer('Fatou', vue(), [presence('Penda', 'presente', '13:25')]));
  });
  it('les deux commencent la séance, puis la terminent : rien en double', () => {
    etat.data.tours = etat.data.tours.map((t) => (t.id === 't3' ? { ...t, statut: 'a_venir' } : t));
    const deb = enMemeTemps(['Dior', { kind: 'rpc', fn: 'commencer_seance', args: { p_tour: 't3' } }], ['Fatou', { kind: 'rpc', fn: 'commencer_seance', args: { p_tour: 't3' } }]);
    ok(deb.ra);
    ok(deb.rb);
    expect(etat.data.presences.filter((p) => p.tour_id === 't3')).toHaveLength(2); // les deux hôtes, une fois
    const fin = enMemeTemps(['Dior', { kind: 'rpc', fn: 'terminer_tour', args: { p_tour: 't3' } }], ['Fatou', { kind: 'rpc', fn: 'terminer_tour', args: { p_tour: 't3' } }]);
    ok(fin.ra);
    ok(fin.rb);
    expect(etat.data.tours.find((t) => t.id === 't3')?.statut).toBe('termine');
    expect(new Set(etat.data.presences.filter((p) => p.tour_id === 't3').map((p) => p.membre_id)).size).toBe(etat.data.presences.filter((p) => p.tour_id === 't3').length);
  });
  it('l’une termine la séance (les absentes sont notées), l’autre, pas encore à jour, marque une arrivée : refusé', () => {
    const { ra, rb, d } = enMemeTemps(['Dior', { kind: 'rpc', fn: 'terminer_tour', args: { p_tour: 't3' } }], ['Fatou', presence('Penda', 'presente', '13:45')]);
    ok(ra);
    refuse(rb, /Penda est déjà notée absente, par Dior/);
    expect(d.presences.find((p) => p.tour_id === 't3' && p.membre_id === id('Penda'))?.statut).toBe('absente');
    // à jour, elle corrige : ça passe
    ok(envoyer('Fatou', vue(), [presence('Penda', 'presente', '13:45')]));
  });
});

// ---------------------------------------------------------------------------------------------------------------
describe('l’argent : la trésorière et son adjointe (ou l’administratrice)', () => {
  it('la même cotisation notée deux fois (deux heures de paiement) : la seconde est refusée, rien n’est compté deux fois', () => {
    const { ra, rb, d } = enMemeTemps(['Gnima', cotisation('Penda', 'especes', '2027-02-20T13:10:00Z')], ['Khady', cotisation('Penda', 'especes', '2027-02-20T13:11:00Z')]);
    ok(ra);
    refuse(rb, /la cotisation de Penda est déjà notée : 2\s500\sFCFA en espèces, par Gnima/i);
    expect(d.cotisations.filter((c) => c.tour_id === 't3' && c.membre_id === id('Penda'))).toHaveLength(1);
    expect(d.cotisations.find((c) => c.tour_id === 't3' && c.membre_id === id('Penda'))?.date_paiement).toBe('2027-02-20T13:10:00Z');
  });
  it('espèces pour l’une, mobile money pour l’autre : refusé, le moyen noté ne change pas', () => {
    const { rb, d } = enMemeTemps(['Gnima', cotisation('Penda', 'especes', '2027-02-20T13:10:00Z')], ['Khady', cotisation('Penda', 'mobile_money', '2027-02-20T13:11:00Z')]);
    refuse(rb, /en espèces, par Gnima/);
    expect(d.cotisations.find((c) => c.tour_id === 't3' && c.membre_id === id('Penda'))?.moyen).toBe('especes');
  });
  it('la cotisation entière pour l’une, une seule part pour l’autre : refusé, la cotisation entière reste', () => {
    const { rb, d } = enMemeTemps(['Gnima', cotisation('Penda', 'especes', '2027-02-20T13:10:00Z')], ['Awa', cotisation('Penda', 'especes', '2027-02-20T13:10:00Z', { montant: 1250, pour_hote: id('Binta') })]);
    refuse(rb, /déjà notée : 2\s500/);
    expect(d.cotisations.find((c) => c.tour_id === 't3' && c.membre_id === id('Penda'))?.montant).toBe(2500);
  });
  it('l’une retire un paiement pendant que l’autre change le moyen : refusé', () => {
    ok(envoyer('Gnima', vue(), [cotisation('Penda', 'especes', '2027-02-20T13:10:00Z')]));
    const { ra, rb, d } = enMemeTemps(
      ['Gnima', { kind: 'update', table: 'cotisations', key: { tour_id: 't3', membre_id: id('Penda') }, patch: { payee: false, date_paiement: null } }],
      ['Khady', cotisation('Penda', 'mobile_money', '2027-02-20T13:10:00Z')],
    );
    ok(ra);
    refuse(rb, /a été modifiée \(pas payée pour l’instant\), par Gnima/);
    expect(d.cotisations.find((c) => c.tour_id === 't3' && c.membre_id === id('Penda'))?.payee).toBe(false);
  });
  it('une amende réglée en espèces par l’une et par mobile money par l’autre : refusé', () => {
    const payer = (moyen: string, h: string): Op => ({ kind: 'update', table: 'amendes', key: { id: 'am1' }, patch: { payee: true, moyen, date_paiement: `2027-02-20T${h}:00Z` } });
    const { ra, rb, d } = enMemeTemps(['Gnima', payer('especes', '13:10')], ['Khady', payer('mobile_money', '13:12')]);
    ok(ra);
    refuse(rb, /Cette amende de Dior est déjà notée réglée : 500\sFCFA en espèces, par Gnima/);
    expect(d.amendes.find((a) => a.id === 'am1')).toMatchObject({ payee: true, moyen: 'especes', date_paiement: '2027-02-20T13:10:00Z' });
  });
  it('l’une règle l’amende, l’autre l’annule : refusé (une amende payée ne s’annule pas en douce)', () => {
    const { rb, d } = enMemeTemps(
      ['Gnima', { kind: 'update', table: 'amendes', key: { id: 'am1' }, patch: { payee: true, moyen: 'especes', date_paiement: '2027-02-20T13:10:00Z' } }],
      ['Awa', { kind: 'update', table: 'amendes', key: { id: 'am1' }, patch: { annulee: true, motif_annulation: 'erreur' } }],
    );
    refuse(rb, /déjà notée réglée/);
    expect(d.amendes.find((a) => a.id === 'am1')).toMatchObject({ payee: true, annulee: false });
  });
  it('les deux annulent l’amende, avec des motifs différents : la première reste, la seconde est prévenue', () => {
    const annuler = (m: string): Op => ({ kind: 'update', table: 'amendes', key: { id: 'am1' }, patch: { annulee: true, motif_annulation: m } });
    const { rb, d } = enMemeTemps(['Gnima', annuler('Erreur de nom')], ['Khady', annuler('Elle avait la tenue')]);
    refuse(rb, /déjà annulée \(« Erreur de nom »\), par Gnima/);
    expect(d.amendes.find((a) => a.id === 'am1')?.motif_annulation).toBe('Erreur de nom');
  });
  it('la même amende « autre » créée par les deux : une seule', () => {
    const creer = (nid: string): Op => ({ kind: 'insert', table: 'amendes', row: { id: nid, membre_id: id('Penda'), tour_id: 't3', type: 'autre', montant: 500, motif: 'Téléphone en réunion', created_at: '2027-02-20T13:20:00Z' } });
    const { ra, rb, d } = enMemeTemps(['Gnima', creer('n1')], ['Khady', creer('n2')]);
    ok(ra);
    refuse(rb, /déjà notée aujourd’hui pour Penda/);
    expect(d.amendes.filter((a) => a.membre_id === id('Penda') && a.type === 'autre')).toHaveLength(1);
  });
  it('l’amende « 2 absences » : les deux l’appliquent, ou l’une l’applique et l’autre non : une seule décision', () => {
    const cas = analyseAbsences(etat.data).cas.find((c) => c.membre_id === id('Khady'))!;
    expect(cas).toBeTruthy();
    const decision = (nid: string, annulee: boolean): Op => ({ kind: 'insert', table: 'amendes', row: { id: nid, membre_id: id('Khady'), tour_id: cas.tour.id, type: 'absences', montant: 1000, motif: '2 absences', payee: false, annulee, motif_annulation: annulee ? 'Elle était malade' : null, created_at: '2027-02-20T13:20:00Z' } });
    for (const autre of [false, true]) {
      etat.data.amendes = etat.data.amendes.filter((a) => a.type !== 'absences');
      const { ra, rb, d } = enMemeTemps(['Gnima', decision('x1', false)], ['Awa', decision('x2', autre)]);
      ok(ra);
      refuse(rb, autre ? /déjà prise \(appliquée\)/ : /déjà une amende d'absences|déjà prise/);
      expect(d.amendes.filter((a) => a.type === 'absences' && a.membre_id === id('Khady'))).toHaveLength(1);
    }
  });
  it('le comptage fait par les deux : le second est prévenu, avec le comptage de la première', () => {
    const compter = (nid: string, esp: number): Op => ({ kind: 'insert', table: 'comptages', row: { id: nid, tour_id: 't3', montant_cotisations_attendu: 0, montant_amendes_attendu: 0, montant_especes_attendu: 0, montant_especes_compte: esp, montant_mobile_attendu: 0, montant_mobile_compte: 0 } });
    const { ra, rb, d } = enMemeTemps(['Gnima', compter('k1', 17500)], ['Khady', compter('k2', 17000)]);
    ok(ra);
    refuse(rb, /Un comptage de ce tour vient d’être enregistré par Gnima \(espèces 17\s500\sFCFA/);
    expect(d.comptages.map((c) => c.id)).toEqual(['k1']);
    // en le voyant, elle peut recompter
    ok(envoyer('Khady', vue(), [compter('k3', 17000)]));
  });
});

// ---------------------------------------------------------------------------------------------------------------
describe('la caisse de la famille, à deux', () => {
  const verser = (m: string, nid: string): Op => ({ kind: 'insert', table: 'caisse', row: { id: nid, sens: 'entree', montant: 1000, motif: null, membre_id: id(m), appel_id: 'ap1', moyen: 'especes', date_paiement: '2027-02-20T13:30:00Z' } });
  it('le même versement d’appel noté par les deux : une seule fois', () => {
    const { rb, d } = enMemeTemps(['Gnima', verser('Penda', 'v1')], ['Khady', verser('Penda', 'v2')]);
    refuse(rb, /Penda a déjà versé pour l’appel « Mariage »/);
    expect(d.caisse.filter((x) => x.appel_id === 'ap1')).toHaveLength(1);
  });
  it('la même dépense notée par les deux : une seule fois', () => {
    const depense = (nid: string): Op => ({ kind: 'insert', table: 'caisse', row: { id: nid, sens: 'sortie', montant: 8000, motif: 'Cadeau de mariage', membre_id: null, appel_id: null, moyen: 'especes', date_paiement: '2027-02-20T14:00:00Z' } });
    const { rb, d } = enMemeTemps(['Gnima', depense('s1')], ['Khady', depense('s2')]);
    refuse(rb, /Cette dépense est déjà notée aujourd’hui/);
    expect(d.caisse.filter((x) => x.sens === 'sortie')).toHaveLength(1);
  });
  it('deux dispenses en même temps : aucune n’efface l’autre', () => {
    const dispenser = (m: string): Op => ({ kind: 'update', table: 'appels', key: { id: 'ap1' }, patch: { dispensees: [id(m)] } });
    const { ra, rb, d } = enMemeTemps(['Gnima', dispenser('Penda')], ['Khady', dispenser('Rama')]);
    ok(ra);
    refuse(rb, /dispensées : Penda/);
    expect(d.appels.find((a) => a.id === 'ap1')?.dispensees).toEqual([id('Penda')]);
  });
  it('l’une annule l’appel, l’autre dispense quelqu’un : refusé (l’appel est annulé)', () => {
    const { ra, rb, d } = enMemeTemps(['Gnima', { kind: 'update', table: 'appels', key: { id: 'ap1' }, patch: { annulee: true, motif_annulation: 'Reporté' } }], ['Khady', { kind: 'update', table: 'appels', key: { id: 'ap1' }, patch: { dispensees: [id('Rama')] } }]);
    ok(ra);
    refuse(rb, /cet appel à cotiser est déjà annulé, par Gnima/i);
    expect(d.appels.find((a) => a.id === 'ap1')?.dispensees).toEqual([]);
  });
  it('le même appel lancé par les deux : un seul', () => {
    const lancer = (nid: string): Op => ({ kind: 'insert', table: 'appels', row: { id: nid, motif: 'Baptême de Fatou', montant: 500, date: AUJ } });
    const { rb, d } = enMemeTemps(['Gnima', lancer('a1')], ['Khady', lancer('a2')]);
    refuse(rb, /déjà lancé aujourd’hui/);
    expect(d.appels.filter((a) => a.motif === 'Baptême de Fatou')).toHaveLength(1);
  });
  it('les deux annulent le même mouvement : la seconde est prévenue, l’argent n’est retiré qu’une fois', () => {
    const annuler = (m: string): Op => ({ kind: 'update', table: 'caisse', key: { id: 'don' }, patch: { annulee: true, motif_annulation: m } });
    const { rb, d } = enMemeTemps(['Gnima', annuler('Erreur')], ['Khady', annuler('Doublon')]);
    refuse(rb, /déjà annulé, par Gnima/);
    expect(d.caisse.find((x) => x.id === 'don')?.motif_annulation).toBe('Erreur');
  });
});

// ---------------------------------------------------------------------------------------------------------------
describe('les demandes, les tours, les réglages, les fiches', () => {
  const decider = (statut: string): Op => ({ kind: 'update', table: 'demandes', key: { id: 'd1' }, patch: { statut } });
  it('l’une accepte la demande, l’autre la refuse : la première décision reste', () => {
    const { ra, rb, d } = enMemeTemps(['Gnima', decider('acceptee')], ['Khady', decider('refusee')]);
    ok(ra);
    refuse(rb, /la demande de Nafi est déjà acceptée, par Gnima/i);
    expect(d.demandes.find((x) => x.id === 'd1')?.statut).toBe('acceptee');
  });
  it('les deux acceptent : les deux passent (c’est la même décision)', () => {
    const { ra, rb } = enMemeTemps(['Gnima', decider('acceptee')], ['Khady', decider('acceptee')]);
    ok(ra);
    ok(rb);
  });
  it('la même demande enregistrée par les deux : une seule', () => {
    const noter = (nid: string): Op => ({ kind: 'insert', table: 'demandes', row: { id: nid, membre_id: id('Penda'), type: 'permission', tours: ['t4'], motif: 'Mariage à Thiès', statut: 'en_attente', created_at: '2027-02-20T13:00:00Z' } });
    const { rb, d } = enMemeTemps(['Gnima', noter('n1')], ['Khady', noter('n2')]);
    refuse(rb, /déjà enregistrée/);
    expect(d.demandes.filter((x) => x.membre_id === id('Penda'))).toHaveLength(1);
  });
  it('la présidente et la vice-présidente changent la date du tour, différemment : la première reste', () => {
    const date = (j: string): Op => ({ kind: 'update', table: 'tours', key: { id: 't4' }, patch: { date: j } });
    const { ra, rb, d } = enMemeTemps(['Binta', date('2027-03-28')], ['Coumba', date('2027-04-04')]);
    ok(ra);
    refuse(rb, /le tour n°4 a été modifié \(28\/03\/2027, à venir\), par Binta/i);
    expect(d.tours.find((t) => t.id === 't4')?.date).toBe('2027-03-28');
  });
  it('l’une change le lieu, l’autre le programme du même tour : les deux passent', () => {
    const { ra, rb, d } = enMemeTemps(['Binta', { kind: 'update', table: 'tours', key: { id: 't4' }, patch: { lieu: 'Chez Dior, Mermoz' } }], ['Coumba', { kind: 'update', table: 'tours', key: { id: 't4' }, patch: { heure_debut: '14:00' } }]);
    ok(ra);
    ok(rb);
    expect(d.tours.find((t) => t.id === 't4')).toMatchObject({ lieu: 'Chez Dior, Mermoz', heure_debut: '14:00' });
  });
  it('l’une annule le tour, l’autre change sa date : refusé', () => {
    const { rb, d } = enMemeTemps(['Binta', { kind: 'update', table: 'tours', key: { id: 't4' }, patch: { statut: 'annule', motif_annulation: 'Pluie' } }], ['Coumba', { kind: 'update', table: 'tours', key: { id: 't4' }, patch: { date: '2027-04-04' } }]);
    refuse(rb, /annulé\), par Binta/);
    expect(d.tours.find((t) => t.id === 't4')?.date).toBe('2027-03-21');
  });
  it('les deux font le tirage du même tour (même date) : un seul tour programmé', () => {
    const tirer = (nid: string, h1: string, h2: string): Op => ({ kind: 'insert', table: 'tours', row: { id: nid, numero: 5, date: '2027-04-18', heure_debut: '13:00', hote_1: id(h1), hote_2: id(h2), statut: 'a_venir' } });
    const { ra, rb, d } = enMemeTemps(['Binta', tirer('x5', 'Gnima', 'Khady')], ['Coumba', tirer('y5', 'Awa', 'Penda')]);
    ok(ra);
    refuse(rb, /Le tour n°5 est déjà programmé le 18\/04\/2027 \(chez Gnima & Khady\)/);
    expect(d.tours.filter((t) => t.date === '2027-04-18')).toHaveLength(1);
  });
  it('les réglages : la même valeur changée différemment est refusée ; deux réglages différents passent', () => {
    const regler = (p: Record<string, unknown>): Op => ({ kind: 'update', table: 'reglages', key: { id: 1 }, patch: p });
    const a = enMemeTemps(['Gnima', regler({ amende_retard_1: 300 })], ['Khady', regler({ amende_retard_1: 400 })]);
    ok(a.ra);
    refuse(a.rb, /les réglages ont été modifiés, par Gnima/i);
    expect(etat.data.reglages.amende_retard_1).toBe(300);
    const b = enMemeTemps(['Gnima', regler({ heure_limite: '13:45' })], ['Khady', regler({ montant_cotisation: 3000 })]);
    ok(b.ra);
    ok(b.rb);
    expect(etat.data.reglages).toMatchObject({ heure_limite: '13:45', montant_cotisation: 3000 });
  });
  it('la fiche d’une membre : deux champs différents passent ; modifier une membre que l’autre vient de faire partir : refusé', () => {
    const a = enMemeTemps(['Dior', { kind: 'update', table: 'membres', key: { id: id('Penda') }, patch: { telephone: '770000001' } }], ['Fatou', { kind: 'update', table: 'membres', key: { id: id('Penda') }, patch: { nom: 'Penda Sy' } }]);
    ok(a.ra);
    ok(a.rb);
    const b = enMemeTemps(['Dior', { kind: 'update', table: 'membres', key: { id: id('Rama') }, patch: { active: false, date_sortie: AUJ } }], ['Fatou', { kind: 'update', table: 'membres', key: { id: id('Rama') }, patch: { telephone: '770000002' } }]);
    ok(b.ra);
    refuse(b.rb, /la fiche de Rama a été modifiée, par Dior/i);
  });
});

// ---------------------------------------------------------------------------------------------------------------
describe('ce qui ne doit jamais se perdre sans le dire', () => {
  it('régler une amende de retard juste après l’avoir vue apparaître : le paiement est bien écrit', () => {
    // l'administratrice (elle a les deux droits) marque l'arrivée (l'amende apparaît chez elle), puis la règle, avant tout rechargement
    const v = vue();
    const p = presence('Penda', 'presente', '13:40');
    const local = applyOp(v, p, ctx);
    const amende = local.amendes.find((a) => a.tour_id === 't3' && a.membre_id === id('Penda') && a.type === 'retard')!;
    expect(amende.montant).toBe(500);
    ok(envoyer('Awa', v, [p, { kind: 'update', table: 'amendes', key: { id: amende.id }, patch: { payee: true, moyen: 'especes', date_paiement: '2027-02-20T13:41:00Z' } }]));
    const sur = etat.data.amendes.filter((a) => a.tour_id === 't3' && a.membre_id === id('Penda') && a.type === 'retard');
    expect(sur).toHaveLength(1);
    expect(sur[0]).toMatchObject({ id: amende.id, payee: true, moyen: 'especes' });
  });
  it('modifier une ligne que le serveur n’a pas : refusé avec un message (plus d’« accepté » pour rien)', () => {
    refuse(envoyer('Awa', vue(), [{ kind: 'update', table: 'amendes', key: { id: 'inconnue' }, patch: { payee: true, moyen: 'especes', date_paiement: '2027-02-20T13:41:00Z' } }]), /n’existe pas \(ou plus\) sur le serveur/);
  });
  it('un téléphone d’une ancienne version (sans « ce que je voyais ») écrit comme avant', () => {
    ok(envoyer('Dior', vue(), [presence('Penda', 'presente', '13:05')]));
    const r = appel({ action: 'ecrire', jeton: jetons.Fatou, ops: [presence('Penda', 'presente', '13:40')] });
    expect(r.resultats).toEqual([null]);
  });
  it('« ce que je voyais » ne laisse rien passer d’autre : une valeur fausse dedans est seulement comparée', () => {
    const r = appel({ action: 'ecrire', jeton: jetons.Gnima, ops: [{ kind: 'update', table: 'amendes', key: { id: 'am1' }, patch: { payee: true, moyen: 'especes', date_paiement: '2027-02-20T13:41:00Z' }, attendu: { payee: false, montant: 500, annulee: false, inconnu: 'x', saisie_par: 'pirate' } }] });
    expect(r.resultats).toEqual([null]);
    expect(etat.data.amendes.find((a) => a.id === 'am1')).not.toHaveProperty('inconnu');
  });
});
