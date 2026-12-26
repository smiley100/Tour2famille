import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { traiter, type Reponse } from './core';
import { etatVide, stockageMemoire } from './memoire';
import { analyseAbsences, attenduDe, attenduSeance, cagnotte, cotisationsDues, dispenses, soldeMembre } from '../lib/rules';
import { problemes } from '../lib/coherence';

// Les dates des tours de test sont en 2027 : on se place au milieu de la saison (le temps continue de passer)
beforeAll(() => {
  vi.useFakeTimers({ toFake: ['Date'], shouldAdvanceTime: true });
  vi.setSystemTime(new Date('2027-06-01T12:00:00Z'));
});
afterAll(() => vi.useRealTimers());

/**
 * Une saison entière, comme dans la vraie vie, en passant par le gardien (serveur) avec les vrais rôles.
 * À chaque étape on vérifie l'argent attendu au franc près, et que les erreurs « logiques » sont refusées
 * avec un message clair (et pas en silence).
 */
const CODE = 'TEST-1234';

function famille() {
  const etat = etatVide(CODE);
  const st = stockageMemoire(etat);
  const appel = (req: Record<string, unknown>) => traiter({ code: CODE, ...req }, st) as Reponse & Record<string, any>;
  const noms = ['Awa', 'Fatou', 'Khady', 'Ndeye', 'Coumba', 'Mariama', 'Astou', 'Bineta'];
  noms.forEach((nom, i) => etat.data.membres.push({ id: `m${i + 1}`, nom, telephone: null, couleur: '#fff', active: true, date_entree: '2026-01-01', date_sortie: null, created_at: '' }));
  const admin = appel({ action: 'inscription', membre_id: 'm1', telephone: '771000001', pin: '1234' });
  const compte = (membre: string, tel: string, poste: string) => {
    const c = appel({ action: 'inscription', membre_id: membre, telephone: tel, pin: '1234', poste_demande: poste });
    expect(appel({ action: 'ecrire', jeton: admin.jeton, ops: [{ kind: 'update', table: 'comptes', key: { id: c.compteId }, patch: { poste: poste, poste_valide: true, rang: 'titulaire' } }] }).resultats).toEqual([null]);
    return c.jeton as string;
  };
  const sec = compte('m2', '771000002', 'secretariat');
  const tres = compte('m3', '771000003', 'tresorerie');
  const pres = compte('m4', '771000004', 'presidence');
  const ecrire = (jeton: string, ...ops: unknown[]) => appel({ action: 'ecrire', jeton, ops }).resultats as (string | null)[];
  const ok = (jeton: string, ...ops: unknown[]) => expect(ecrire(jeton, ...ops)).toEqual(ops.map(() => null));
  return { etat, appel, admin: admin.jeton as string, sec, tres, pres, ecrire, ok };
}

const tour = (id: string, numero: number, date: string, h1: string, h2: string) => ({ kind: 'insert', table: 'tours', row: { id, numero, date, heure_debut: '13:00', hote_1: h1, hote_2: h2 } });
const arrivee = (t: string, m: string, h: string | null, statut = 'presente') => ({ kind: 'upsert', table: 'presences', row: { tour_id: t, membre_id: m, statut, heure_arrivee: h } });
const cotise = (t: string, m: string, montant = 2500) => ({ kind: 'upsert', table: 'cotisations', row: { tour_id: t, membre_id: m, montant, payee: true, date_paiement: '2027-01-10T14:00:00.000Z' } });

describe('une saison complète', () => {
  it('tirage, séance, retards, cotisations, clôture, absences, permission, comptage', () => {
    const f = famille();
    const { etat, ok, ecrire } = f;
    ok(f.admin, { kind: 'update', table: 'reglages', key: { id: 1 }, patch: { montant_cotisation: 2500, amende_absences: 1000 } });

    // --- Tour n°1 chez Awa & Fatou
    ok(f.pres, tour('t1', 1, '2027-01-10', 'm1', 'm2'));
    ok(f.sec, { kind: 'rpc', fn: 'commencer_seance', args: { p_tour: 't1' } });
    expect(etat.data.presences.filter((p) => p.tour_id === 't1').map((p) => p.membre_id).sort()).toEqual(['m1', 'm2']);
    // retards : 0 / 250 / 500 selon l'heure
    ok(f.sec, arrivee('t1', 'm3', '12:58'), arrivee('t1', 'm4', '13:20'), arrivee('t1', 'm5', '13:45'), arrivee('t1', 'm6', '13:05'));
    const retard = (m: string) => etat.data.amendes.filter((a) => a.tour_id === 't1' && a.membre_id === m && a.type === 'retard' && !a.annulee).map((a) => a.montant);
    expect([retard('m3'), retard('m4'), retard('m5'), retard('m6')]).toEqual([[], [250], [500], [250]]);
    // on corrige l'heure de m6 (erreur de saisie) : l'amende disparaît, sans doublon
    ok(f.sec, arrivee('t1', 'm6', '12:59'));
    expect(retard('m6')).toEqual([]);
    ok(f.sec, arrivee('t1', 'm6', '13:31'));
    expect(retard('m6')).toEqual([500]);
    // la séance commence finalement à 13h30 : les retards sont recalculés avec la nouvelle heure
    ok(f.pres, { kind: 'update', table: 'tours', key: { id: 't1' }, patch: { heure_debut: '13:30' } });
    expect([retard('m3'), retard('m4'), retard('m5'), retard('m6')]).toEqual([[], [], [250], [250]]);
    ok(f.pres, { kind: 'update', table: 'tours', key: { id: 't1' }, patch: { heure_debut: '13:00' } });
    expect([retard('m3'), retard('m4'), retard('m5'), retard('m6')]).toEqual([[], [250], [500], [500]]);
    // la trésorerie change le montant des retards pendant la séance : les amendes non payées suivent
    ok(f.admin, { kind: 'update', table: 'reglages', key: { id: 1 }, patch: { amende_retard_1: 300 } });
    expect(retard('m4')).toEqual([300]);
    ok(f.admin, { kind: 'update', table: 'reglages', key: { id: 1 }, patch: { amende_retard_1: 250 } });
    expect(retard('m4')).toEqual([250]);
    // les hôtes ne cotisent pas et ne sont jamais absentes
    expect(ecrire(f.tres, cotise('t1', 'm1'))[0]).toMatch(/reçoit ce tour/);
    expect(ecrire(f.sec, arrivee('t1', 'm2', null, 'absente'))[0]).toMatch(/reçoit ce tour/);
    // la trésorerie coche 4 cotisations ; m7 et m8 ne sont pas venues
    ok(f.tres, cotise('t1', 'm3'), cotise('t1', 'm4'), cotise('t1', 'm5'), cotise('t1', 'm6'));
    // la secrétaire ne touche pas à l'argent
    expect(ecrire(f.sec, cotise('t1', 'm7'))[0]).toBeTruthy();
    const t1 = () => etat.data.tours.find((t) => t.id === 't1')!;
    const c = cagnotte(etat.data, t1());
    expect([c.prevu, c.encaisse, c.manque]).toEqual([15000, 10000, 5000]);
    expect(c.parHote.map((h) => [h.id, h.prevu, h.recu])).toEqual([
      ['m1', 7500, 5000],
      ['m2', 7500, 5000],
    ]);
    // l'amende de m5 est payée le jour même
    const am5 = etat.data.amendes.find((a) => a.membre_id === 'm5' && a.type === 'retard')!;
    ok(f.tres, { kind: 'update', table: 'amendes', key: { id: am5.id }, patch: { payee: true, date_paiement: '2027-01-10T15:00:00.000Z' } });
    // payée : on ne l'annule pas et son montant ne change plus
    expect(ecrire(f.admin, { kind: 'update', table: 'amendes', key: { id: am5.id }, patch: { annulee: true, motif_annulation: 'x' } })[0]).toMatch(/payée/);
    expect(ecrire(f.admin, { kind: 'update', table: 'amendes', key: { id: am5.id }, patch: { montant: 100 } })[0]).toMatch(/payée/);
    // le comptage de la caisse : 10 000 de cotisations + 500 d'amendes
    const att = attenduSeance(etat.data, t1());
    expect([att.cotisations, att.amendes]).toEqual([10000, 500]);

    // Clôture : m7 et m8 sont notées absentes, le montant du tour est figé
    ok(f.sec, { kind: 'rpc', fn: 'terminer_tour', args: { p_tour: 't1' } });
    expect(etat.data.presences.filter((p) => p.tour_id === 't1' && p.statut === 'absente').map((p) => p.membre_id).sort()).toEqual(['m7', 'm8']);
    expect(t1()).toMatchObject({ statut: 'termine', montant_cotisation_applique: 2500 });
    // un tour terminé ne revient pas en arrière, ses hôtes ne changent plus
    expect(ecrire(f.admin, { kind: 'update', table: 'tours', key: { id: 't1' }, patch: { statut: 'a_venir' } })[0]).toMatch(/terminé/);
    expect(ecrire(f.admin, { kind: 'update', table: 'tours', key: { id: 't1' }, patch: { hote_1: 'm3' } })[0]).toMatch(/terminé/);
    // la cotisation change après coup : le tour n°1 garde 2 500
    ok(f.admin, { kind: 'update', table: 'reglages', key: { id: 1 }, patch: { montant_cotisation: 3000 } });
    expect(cagnotte(etat.data, t1()).prevu).toBe(15000);
    expect(cotisationsDues(etat.data).map((d) => [d.membre_id, d.montant])).toEqual([['m7', 2500], ['m8', 2500]]);
    // m7 paie en retard
    ok(f.tres, cotise('t1', 'm7'));
    expect(soldeMembre(etat.data, 'm7').du).toBe(0);
    expect(soldeMembre(etat.data, 'm8').du).toBe(2500);

    // --- Tour n°2 : m8 demande une permission (acceptée), m7 absente à nouveau
    ok(f.pres, tour('t2', 2, '2027-02-14', 'm3', 'm4'));
    ok(f.tres, { kind: 'insert', table: 'demandes', row: { id: 'd1', membre_id: 'm8', type: 'permission', tours: ['t2'], motif: 'Voyage', statut: 'acceptee' } });
    ok(f.sec, { kind: 'rpc', fn: 'commencer_seance', args: { p_tour: 't2' } });
    ok(f.sec, ...['m1', 'm2', 'm5', 'm6'].map((m) => arrivee('t2', m, '12:50')));
    ok(f.sec, { kind: 'rpc', fn: 'terminer_tour', args: { p_tour: 't2' } });
    const { cas, aRisque } = analyseAbsences(etat.data);
    // m7 : 2 absences sans permission → amende d'absences ; m8 : protégée par sa permission
    expect(cas.map((x) => x.membre_id)).toEqual(['m7']);
    expect(aRisque.map((x) => x.membre_id)).toEqual([]);
    const amendeAbs = { kind: 'insert', table: 'amendes', row: { id: 'abs1', membre_id: 'm7', tour_id: 't2', type: 'absences', montant: 1000, motif: '2 absences' } };
    ok(f.tres, amendeAbs);
    // pas deux fois la même amende (deux téléphones, double toucher)
    expect(ecrire(f.tres, { ...amendeAbs, row: { ...amendeAbs.row, id: 'abs2' } })[0]).toMatch(/déjà une amende/);

    // --- Tour n°3 : annulé alors que des présences étaient notées
    ok(f.pres, tour('t3', 3, '2027-03-14', 'm5', 'm6'));
    ok(f.sec, { kind: 'rpc', fn: 'commencer_seance', args: { p_tour: 't3' } });
    ok(f.pres, { kind: 'update', table: 'tours', key: { id: 't3' }, patch: { statut: 'annule', motif_annulation: 'Deuil' } });
    expect(ecrire(f.sec, arrivee('t3', 'm1', '13:00'))[0]).toMatch(/annulé/);
    expect(ecrire(f.tres, cotise('t3', 'm1'))[0]).toMatch(/annulé/);
    expect(ecrire(f.pres, { kind: 'update', table: 'tours', key: { id: 't3' }, patch: { statut: 'a_venir' } })[0]).toMatch(/annulé/);

    // --- Tour n°4 : deux téléphones programment « le n°4 » hors ligne
    ok(f.pres, tour('t4a', 4, '2027-04-11', 'm7', 'm8'));
    ok(f.admin, tour('t4b', 4, '2027-04-18', 'm1', 'm2'));
    expect(etat.data.tours.find((t) => t.id === 't4b')!.numero).toBe(5);
    // m7 reçoit un tour à venir : on ne la retire pas de la tontine sans changer les hôtes
    expect(ecrire(f.sec, { kind: 'update', table: 'membres', key: { id: 'm7' }, patch: { active: false, date_sortie: '2027-03-20' } })[0]).toMatch(/change d'abord les hôtes/);
    // une hôte en double, un nom vide, un doublon de nom : refusés
    expect(ecrire(f.pres, tour('t9', 9, '2027-05-09', 'm3', 'm3'))[0]).toMatch(/même personne/);
    expect(ecrire(f.sec, { kind: 'update', table: 'membres', key: { id: 'm8' }, patch: { nom: '' } })[0]).toBeTruthy();
    expect(ecrire(f.sec, { kind: 'insert', table: 'membres', row: { id: 'n1', nom: 'awa', date_entree: '2027-01-01' } })[0]).toMatch(/déjà une membre/);

    // --- Le jour J : rien ne s'ouvre avant (on est le 1er juin 2027)
    ok(f.pres, tour('t8', 8, '2027-07-04', 'm3', 'm5'));
    expect(ecrire(f.sec, { kind: 'rpc', fn: 'commencer_seance', args: { p_tour: 't8' } })[0]).toMatch(/s'ouvrent le jour du tour/);
    expect(ecrire(f.sec, arrivee('t8', 'm1', '12:50'))[0]).toMatch(/jour du tour/);
    expect(ecrire(f.tres, cotise('t8', 'm1'))[0]).toMatch(/jour du tour/);
    expect(etat.data.tours.find((t) => t.id === 't8')!.statut).toBe('a_venir');

    // --- Espèces, mobile money et réciprocité, en passant par le serveur
    ok(f.pres, tour('t6', 6, '2027-05-02', 'm5', 'm6'));
    ok(f.sec, { kind: 'rpc', fn: 'commencer_seance', args: { p_tour: 't6' } });
    const paie = (t: string, m: string, montant: number, pour_hote: string | null, moyen: string) => ({
      kind: 'upsert',
      table: 'cotisations',
      row: { tour_id: t, membre_id: m, montant, payee: true, pour_hote, moyen, date_paiement: '2027-05-02T14:00:00.000Z' },
    });
    // m3 ne cotise que pour m5 (et pas pour m6), par Wave
    ok(f.tres, paie('t6', 'm3', 1500, 'm5', 'mobile_money'), paie('t6', 'm4', 3000, null, 'especes'));
    expect(ecrire(f.tres, paie('t6', 'm1', 1500, 'm8', 'especes'))[0]).toMatch(/ne reçoit pas le tour/);
    expect(ecrire(f.tres, paie('t6', 'm1', 3000, null, 'cheque'))[0]).toBeTruthy();
    const t6 = () => etat.data.tours.find((t) => t.id === 't6')!;
    expect(cagnotte(etat.data, t6()).parHote.map((h) => [h.id, h.recu])).toEqual([['m5', 3000], ['m6', 1500]]);
    expect(attenduSeance(etat.data, t6())).toMatchObject({ especes: 3000, mobile: 1500 });
    ok(f.sec, { kind: 'rpc', fn: 'terminer_tour', args: { p_tour: 't6' } });
    // m6 devait sa part à m3 depuis le tour n°2 (non versée) : m3 qui saute m6 au tour n°6, c'est la compensation
    const dues = (m: string, t: string) => cotisationsDues(etat.data).filter((d) => d.membre_id === m && d.tour.id === t).map((d) => [d.montant, d.hotes]);
    // (m5 aussi lui devait sa part : m3 a quand même cotisé pour m5, donc la dette de m5 reste)
    expect(dispenses(etat.data, t6(), 'm3').map((d) => [d.hote, d.raison, d.tour.id])).toEqual([['m5', 'compensation', 't2'], ['m6', 'compensation', 't2']]);
    expect(dues('m3', 't6')).toEqual([]);
    // (personne n'a cotisé au tour n°2 de ce test) : m6 ne doit plus que la part de m4 ; m5 doit toujours les deux
    expect(dues('m6', 't2')).toEqual([[1500, ['m4']]]);
    expect(dues('m5', 't2')).toEqual([[3000, ['m3', 'm4']]]);
    // m1, absente au tour n°6, n'a rien versé : elle doit leur part aux deux hôtes (3 000 à présent : 1 500 chacune)
    expect(dues('m1', 't6')).toEqual([[3000, ['m5', 'm6']]]);
    // au tour de m1, m6 ne cotise donc pas pour elle (seulement pour l'autre hôte)
    ok(f.pres, tour('t7', 7, '2027-05-16', 'm3', 'm1'));
    const t7 = () => etat.data.tours.find((t) => t.id === 't7')!;
    expect(attenduDe(etat.data, t7(), 'm6')).toBe(1500);
    expect(dispenses(etat.data, t7(), 'm6').map((d) => [d.hote, d.raison, d.tour.id])).toEqual([['m1', 'compensation', 't6']]);

    // À la fin : rien d'incohérent, rien d'effacé, tout est au journal
    expect(problemes(etat.data)).toEqual([]);
    expect(etat.journal.length).toBeGreaterThan(30);
  });
});
