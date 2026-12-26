import { describe, expect, it } from 'vitest';
import { amendeRetard, analyseAbsences, attenduDe, attenduSeance, cagnotte, caisseOuverte, cotisationsDues, dispenses, ecartComptage, infoCycle, partsDues, rattrapage, tirerBinome } from './rules';
import { applyOp, terminerTour } from '../data/apply';
import { fcfa, dateLongue } from './format';
import { peutEcrire } from './perms';
import { DEFAULT_REGLAGES, EMPTY_DATA, type Compte, type Data, type Membre, type Tour } from './types';

const R = DEFAULT_REGLAGES;
const ctx = { compteId: 'c', now: '2027-01-10T13:00:00Z' };

function membre(id: string): Membre {
  return { id, nom: id.toUpperCase(), telephone: null, couleur: '#fff', active: true, date_entree: '2026-01-01', date_sortie: null, created_at: '' };
}
function tour(id: string, numero: number, date: string, h1: string, h2: string, statut: Tour['statut'] = 'termine'): Tour {
  return { id, numero, date, heure_debut: '13:00', lieu: null, hote_1: h1, hote_2: h2, statut, programme_ambiance: null, compte_rendu: null, montant_cotisation_applique: null, motif_annulation: null, created_at: '' };
}

/** Construit des données : 5 membres, des tours terminés où `absences[i]` liste les absentes du tour i. */
function scenario(absences: string[][], extra: Partial<Data> = {}): Data {
  const membres = ['a', 'b', 'c', 'd', 'e'].map(membre);
  const tours = absences.map((_, i) => tour(`t${i + 1}`, i + 1, `2027-0${i + 1}-10`, 'a', 'b'));
  const presences = tours.flatMap((t, i) =>
    membres.map((m) => ({ tour_id: t.id, membre_id: m.id, statut: absences[i].includes(m.id) ? ('absente' as const) : ('presente' as const), heure_arrivee: '12:50', updated_at: '' })),
  );
  return { ...EMPTY_DATA, membres, tours, presences, reglages: { ...R, montant_cotisation: 2500 }, ...extra };
}

describe('amende de retard (4.1)', () => {
  it('applique les paliers 13h00 / 13h30', () => {
    expect(amendeRetard('12:55', '13:00', R)).toBe(0);
    expect(amendeRetard('13:00', '13:00', R)).toBe(0);
    expect(amendeRetard('13:01', '13:00', R)).toBe(250);
    expect(amendeRetard('13:30', '13:00', R)).toBe(250);
    expect(amendeRetard('13:31', '13:00', R)).toBe(500);
  });
  it("suit l'heure de début propre au tour", () => {
    expect(amendeRetard('14:20', '14:00', R)).toBe(250);
    expect(amendeRetard('14:45', '14:00', R)).toBe(500);
  });
  it('crée, met à jour puis annule l’amende quand on corrige l’heure', () => {
    let d: Data = { ...scenario([]), tours: [tour('t1', 1, '2027-01-10', 'a', 'b', 'en_cours')] };
    d = applyOp(d, { kind: 'upsert', table: 'presences', row: { tour_id: 't1', membre_id: 'c', statut: 'presente', heure_arrivee: '13:20' } }, ctx);
    expect(d.amendes.filter((a) => !a.annulee).map((a) => a.montant)).toEqual([250]);
    d = applyOp(d, { kind: 'upsert', table: 'presences', row: { tour_id: 't1', membre_id: 'c', statut: 'presente', heure_arrivee: '13:40' } }, ctx);
    expect(d.amendes.filter((a) => !a.annulee).map((a) => a.montant)).toEqual([500]);
    d = applyOp(d, { kind: 'upsert', table: 'presences', row: { tour_id: 't1', membre_id: 'c', statut: 'presente', heure_arrivee: '12:59' } }, ctx);
    expect(d.amendes.filter((a) => !a.annulee)).toHaveLength(0);
    expect(d.amendes).toHaveLength(1); // jamais supprimée, seulement annulée
  });
  it('les hôtes n’ont jamais d’amende de retard', () => {
    let d: Data = { ...scenario([]), tours: [tour('t1', 1, '2027-01-10', 'a', 'b', 'en_cours')] };
    d = applyOp(d, { kind: 'upsert', table: 'presences', row: { tour_id: 't1', membre_id: 'a', statut: 'presente', heure_arrivee: '14:00' } }, ctx);
    expect(d.amendes).toHaveLength(0);
  });
});

describe('absences répétées (4.2)', () => {
  it('signale le risque après une absence non excusée', () => {
    const a = analyseAbsences(scenario([[], ['c']]));
    expect(a.aRisque.map((x) => x.membre_id)).toEqual(['c']);
    expect(a.cas).toHaveLength(0);
  });
  it('détecte 2 absences consécutives', () => {
    const a = analyseAbsences(scenario([['c'], ['c']]));
    expect(a.cas.map((x) => [x.membre_id, x.tour.id])).toEqual([['c', 't2']]);
    expect(a.aRisque).toHaveLength(0); // le compteur repart de zéro
  });
  it('une 3ᵉ absence ne redéclenche pas tout de suite (compteur remis à zéro)', () => {
    const a = analyseAbsences(scenario([['c'], ['c'], ['c']]));
    expect(a.cas).toHaveLength(1);
    expect(a.aRisque.map((x) => x.membre_id)).toEqual(['c']);
    const b = analyseAbsences(scenario([['c'], ['c'], ['c'], ['c']]));
    expect(b.cas).toHaveLength(2);
  });
  it('une permission acceptée annule le décompte', () => {
    const d = scenario([['c'], ['c']], {
      demandes: [{ id: 'x', membre_id: 'c', type: 'permission', tours: ['t2'], motif: '', statut: 'acceptee', decidee_par: null, date_decision: null, commentaire: null, created_at: '' }],
    });
    const a = analyseAbsences(d);
    expect(a.cas).toHaveLength(0);
    expect(a.aRisque).toHaveLength(0);
  });
  it('une permission refusée ne protège pas', () => {
    const d = scenario([['c'], ['c']], {
      demandes: [{ id: 'x', membre_id: 'c', type: 'permission', tours: ['t2'], motif: '', statut: 'refusee', decidee_par: null, date_decision: null, commentaire: null, created_at: '' }],
    });
    expect(analyseAbsences(d).cas).toHaveLength(1);
  });
  it('les hôtes sont considérées présentes', () => {
    const a = analyseAbsences(scenario([['a'], ['a']]));
    expect(a.cas).toHaveLength(0);
  });
  it('une présence entre deux absences remet à zéro', () => {
    expect(analyseAbsences(scenario([['c'], [], ['c']])).cas).toHaveLength(0);
  });
});

describe('cotisations (4.4)', () => {
  it('calcule la cagnotte et la part de chaque hôte', () => {
    const d = scenario([[]]);
    const c = cagnotte(d, d.tours[0]);
    expect(c.cotisantes).toHaveLength(3);
    expect(c.prevu).toBe(7500);
    expect(c.parHote).toEqual([
      { id: 'a', prevu: 3750, recu: 0 }, // personne n'a encore versé : les hôtes ne reçoivent que ce qui est encaissé
      { id: 'b', prevu: 3750, recu: 0 },
    ]);
    expect(cotisationsDues(d)).toHaveLength(3);
  });
  it('garde le montant en vigueur à la date du tour', () => {
    let d = scenario([]);
    d = { ...d, tours: [tour('t1', 1, '2027-01-10', 'a', 'b', 'en_cours')] };
    d = terminerTour(d, 't1', ctx);
    expect(d.tours[0].montant_cotisation_applique).toBe(2500);
    d = { ...d, reglages: { ...d.reglages, montant_cotisation: 3000 } };
    expect(cagnotte(d, d.tours[0]).montant).toBe(2500);
  });
  it('affiche « à fixer » tant que le montant est vide', () => {
    const d = { ...scenario([[]]), reglages: R };
    expect(cagnotte(d, d.tours[0]).prevu).toBeNull();
    expect(fcfa(null)).toBe('à fixer');
  });
  it('la clôture note absentes les personnes non cochées', () => {
    let d = scenario([]);
    d = { ...d, tours: [tour('t1', 1, '2027-01-10', 'a', 'b', 'en_cours')] };
    d = terminerTour(d, 't1', ctx);
    expect(d.presences.filter((p) => p.statut === 'absente').map((p) => p.membre_id).sort()).toEqual(['c', 'd', 'e']);
    expect(d.presences.filter((p) => p.statut === 'presente').map((p) => p.membre_id).sort()).toEqual(['a', 'b']);
  });
});

describe('tirage au sort (4.5)', () => {
  it('ne tire que parmi celles qui n’ont pas encore reçu', () => {
    const d = scenario([[], []]); // tours chez a&b deux fois
    const info = infoCycle({ ...d, tours: [tour('t1', 1, '2027-01-10', 'a', 'b')] });
    expect(info.eligibles.map((m) => m.id)).toEqual(['c', 'd', 'e']);
    for (let i = 0; i < 30; i++) {
      const b = tirerBinome(info)!;
      expect(b[0].id).not.toBe(b[1].id);
      expect(['c', 'd', 'e']).toContain(b[0].id);
      expect(['c', 'd', 'e']).toContain(b[1].id);
    }
  });
  it('commence un nouveau cycle quand tout le monde a reçu', () => {
    const d = { ...scenario([]), tours: [tour('t1', 1, '2027-01-10', 'a', 'b'), tour('t2', 2, '2027-02-10', 'c', 'd'), tour('t3', 3, '2027-03-10', 'e', 'a')] };
    const info = infoCycle(d);
    expect(info.cycle).toBe(2);
    expect(info.eligibles).toHaveLength(5);
  });
});

describe('droits (7.2)', () => {
  const compte = (poste: Compte['poste'], valide = true, admin = false): Compte => ({
    id: 'me', membre_id: null, nom: 'x', telephone: null, email: null, poste_demande: poste, poste, poste_valide: valide, rang: null, est_admin: admin, created_at: '',
  });
  const presence = { kind: 'upsert' as const, table: 'presences' as const, row: { tour_id: 't', membre_id: 'm' } };
  it('chaque poste ne gère que sa partie', () => {
    expect(peutEcrire(compte('secretariat'), presence)).toBeNull();
    expect(peutEcrire(compte('tresorerie'), presence)).not.toBeNull();
    expect(peutEcrire(compte(null), presence)).not.toBeNull();
    expect(peutEcrire(compte('ambiance'), { kind: 'update', table: 'tours', key: { id: 't' }, patch: { programme_ambiance: 'x' } })).toBeNull();
    expect(peutEcrire(compte('ambiance'), { kind: 'update', table: 'tours', key: { id: 't' }, patch: { date: '2027-01-01' } })).not.toBeNull();
  });
  it('un poste non validé a les droits d’une membre', () => {
    expect(peutEcrire(compte('secretariat', false), presence)).not.toBeNull();
  });
  it("l'administratrice peut tout faire", () => {
    expect(peutEcrire(compte(null, false, true), presence)).toBeNull();
  });
});

describe('format', () => {
  it('écrit les montants et les dates en français', () => {
    expect(fcfa(2500)).toBe('2 500 FCFA');
    expect(fcfa(250)).toBe('250 FCFA');
    expect(dateLongue('2027-01-10')).toBe('dimanche 10 janvier 2027');
  });
});

describe('comptage de la caisse', () => {
  it("compare l'argent compté avec les cotisations cochées et les amendes réglées le jour du tour", () => {
    const d = scenario([[]]);
    const t = d.tours[0];
    const membres = cagnotte(d, t).cotisantes;
    d.cotisations.push(
      { tour_id: t.id, membre_id: membres[0].id, montant: 2500, payee: true, date_paiement: t.date + 'T14:00:00.000Z', saisie_par: null, pour_hote: null, moyen: 'especes', complement: null, complement_pour: null, date_complement: null, moyen_complement: null },
      { tour_id: t.id, membre_id: membres[1].id, montant: 2500, payee: true, date_paiement: t.date + 'T14:05:00.000Z', saisie_par: null, pour_hote: null, moyen: 'mobile_money', complement: null, complement_pour: null, date_complement: null, moyen_complement: null },
    );
    d.amendes.push(
      { id: 'a1', membre_id: membres[0].id, tour_id: t.id, type: 'retard', montant: 250, motif: '', payee: true, date_paiement: t.date + 'T15:00:00.000Z', annulee: false, motif_annulation: null, saisie_par: null, created_at: '', moyen: 'mobile_money' },
      { id: 'a2', membre_id: membres[1].id, tour_id: null, type: 'autre', montant: 500, motif: '', payee: true, date_paiement: '2020-01-01T10:00:00.000Z', annulee: false, motif_annulation: null, saisie_par: null, created_at: '', moyen: null },
    );
    const att = attenduSeance(d, t);
    // l'amende réglée en 2020, sans séance depuis : comptée à cette séance (sinon, elle n'apparaîtrait dans aucun comptage)
    expect(att).toMatchObject({ cotisations: 5000, amendes: 750, prevu: 7500 });
    // en main : la cotisation et l'amende en espèces ; sur le téléphone : la cotisation et l'amende par mobile money
    expect(att).toMatchObject({ especes: 3000, mobile: 2750, cotisationsEspeces: 2500, cotisationsMobile: 2500, amendesMobile: 250, amendesEspeces: 500 });
    expect(ecartComptage(5000, 5000).verdict).toBe('ok');
    expect(ecartComptage(5000, 4000)).toEqual({ ecart: -1000, verdict: 'manque' });
    expect(ecartComptage(250, 750)).toEqual({ ecart: 500, verdict: 'surplus' });
  });
});

describe('cotiser pour les deux hôtes : dettes, compensation, nouvelle venue', () => {
  // L'exemple de la famille : au tour de Fatou & Bineta, Alimatou ne cotise que pour Bineta.
  const noms = ['fatou', 'bineta', 'alimatou', 'awa', 'khady'];
  const cot = (t: string, m: string, montant: number, pour_hote: string | null = null, date = '2027-01-10') => ({
    tour_id: t,
    membre_id: m,
    montant,
    payee: true,
    date_paiement: date + 'T14:00:00.000Z',
    saisie_par: null,
    pour_hote,
    moyen: 'especes' as const,
    complement: null,
    complement_pour: null,
    date_complement: null,
    moyen_complement: null,
  });
  // t2 (Alimatou & Awa) est passé, sauf si on dit le contraire
  const base = (cotisations: Data['cotisations'] = [], statutT2: Tour['statut'] = 'termine'): Data => ({
    ...EMPTY_DATA,
    membres: noms.map(membre),
    tours: [tour('t1', 1, '2027-01-10', 'fatou', 'bineta'), tour('t2', 2, '2027-02-14', 'alimatou', 'awa', statutT2), tour('t3', 3, '2027-03-14', 'khady', 'fatou', 'a_venir'), tour('t4', 4, '2027-04-11', 'alimatou', 'khady', 'a_venir')],
    // tout le monde était là aux deux premiers tours (terminés)
    presences: (statutT2 === 'termine' ? ['t1', 't2'] : ['t1']).flatMap((tid) => noms.map((m) => ({ tour_id: tid, membre_id: m, statut: 'presente' as const, heure_arrivee: '12:50', updated_at: '' }))),
    reglages: { ...R, montant_cotisation: 2500 },
    cotisations: [cot('t1', 'alimatou', 1250, 'bineta'), cot('t1', 'awa', 2500), cot('t1', 'khady', 2500), ...cotisations],
  });
  const t = (d: Data, id: string) => d.tours.find((x) => x.id === id)!;
  const du = (d: Data, m: string) => cotisationsDues(d).filter((x) => x.membre_id === m).map((x) => [x.tour.numero, x.montant, x.hotes]);

  it('chaque cotisation est partagée à parts égales ; ne cotiser que pour une hôte est une dette', () => {
    const d = base([], 'a_venir');
    const c = cagnotte(d, t(d, 't1'));
    expect(c.parHote).toEqual([
      { id: 'fatou', prevu: 3750, recu: 2500 },
      { id: 'bineta', prevu: 3750, recu: 3750 },
    ]);
    expect([c.encaisse, c.manque, c.complete]).toEqual([6250, 1250, false]);
    expect(c.partsManquantes).toEqual([{ membre_id: 'alimatou', hote: 'fatou' }]);
    expect(du(d, 'alimatou')).toEqual([[1, 1250, ['fatou']]]);
  });

  it('dette non réglée au tour d’Alimatou : Fatou ne cotise pas pour elle, les deux dettes s’annulent', () => {
    const d = base();
    const t2 = t(d, 't2');
    expect(dispenses(d, t2, 'fatou').map((x) => [x.hote, x.raison, x.tour.numero])).toEqual([['alimatou', 'compensation', 1]]);
    expect(attenduDe(d, t2, 'fatou')).toBe(1250);
    expect(attenduDe(d, t2, 'bineta')).toBe(2500);
    expect(cagnotte(d, t2).parHote.map((h) => [h.id, h.prevu])).toEqual([
      ['alimatou', 2500], // Bineta et Khady (pas Fatou)
      ['awa', 3750], // Fatou, Bineta et Khady
    ]);
    // Fatou ne verse que pour Awa : la compensation est faite, plus personne ne doit rien entre elles
    const d2 = base([cot('t2', 'fatou', 1250, 'awa', '2027-02-14'), cot('t2', 'bineta', 2500, null, '2027-02-14'), cot('t2', 'khady', 2500, null, '2027-02-14')]);
    expect(du(d2, 'alimatou')).toEqual([]);
    expect(du(d2, 'fatou')).toEqual([]);
    // et au tour suivant d'Alimatou, Fatou cotise normalement pour elle
    expect(dispenses(d2, t(d2, 't4'), 'fatou')).toEqual([]);
    expect(attenduDe(d2, t(d2, 't4'), 'fatou')).toBe(2500);
  });

  it('si Alimatou a réglé sa dette avant son tour, Fatou cotise normalement pour elle', () => {
    let d = base([], 'a_venir');
    const r = rattrapage(d, t(d, 't1'), 'alimatou', 'mobile_money', '2027-01-20T10:00:00.000Z');
    // le versement du jour J reste intact, le complément est noté à part
    expect(r).toMatchObject({ montant: 2500, pour_hote: null, moyen: 'especes', date_paiement: '2027-01-10T14:00:00.000Z', complement: 1250, moyen_complement: 'mobile_money' });
    d = { ...d, cotisations: d.cotisations.map((c) => (c.membre_id === 'alimatou' && c.tour_id === 't1' ? { ...c, ...r } : c)) };
    expect(du(d, 'alimatou')).toEqual([]);
    expect(dispenses(d, t(d, 't2'), 'fatou')).toEqual([]);
    expect(attenduDe(d, t(d, 't2'), 'fatou')).toBe(2500);
    // le comptage du tour n°1 ne change pas ; le complément est compté le jour où il a été payé
    expect(attenduSeance(d, t(d, 't1'))).toMatchObject({ cotisationsEspeces: 6250, cotisationsMobile: 0 });
    // une fois le tour n°2 passé (tout le monde a cotisé pour les deux), personne ne doit rien
    const plein = ['bineta', 'fatou', 'khady'].map((m) => cot('t2', m, 2500, null, '2027-02-14'));
    const d2: Data = { ...d, tours: d.tours.map((x) => (x.id === 't2' ? { ...x, statut: 'termine' } : x)), presences: [...d.presences, ...noms.map((m) => ({ tour_id: 't2', membre_id: m, statut: 'presente' as const, heure_arrivee: '12:50', updated_at: '' }))], cotisations: [...d.cotisations, ...plein] };
    expect(cotisationsDues(d2)).toEqual([]);
  });

  it('une dette réglée APRÈS la compensation ne change pas l’histoire', () => {
    // au tour n°2, Fatou n'a pas cotisé pour Alimatou (compensation) ; Alimatou paie quand même sa dette ensuite
    let d = base([cot('t2', 'fatou', 1250, 'awa', '2027-02-14')]);
    expect(partsDues(d, 't1', 'alimatou')).toEqual([]); // plus rien à régler : la caisse ne le propose pas
    d = { ...d, cotisations: d.cotisations.map((c) => (c.membre_id === 'alimatou' && c.tour_id === 't1' ? { ...c, montant: 2500, pour_hote: null, complement: 1250, complement_pour: 'fatou', date_complement: '2027-03-01T10:00:00.000Z' } : c)) };
    // Fatou reste dispensée au tour n°2 (la dette existait ce jour-là) : elle ne devient pas débitrice
    expect(dispenses(d, t(d, 't2'), 'fatou').map((x) => x.raison)).toEqual(['compensation']);
    expect(cotisationsDues(d).filter((x) => x.membre_id === 'fatou' || x.membre_id === 'alimatou')).toEqual([]);
  });

  it('si Fatou cotise quand même pour Alimatou, la dette d’Alimatou reste', () => {
    const d = base([cot('t2', 'fatou', 2500, null, '2027-02-14')]);
    expect(du(d, 'alimatou')).toEqual([[1, 1250, ['fatou']]]);
  });

  it('ne rien verser est une dette envers les deux hôtes (sauf dispense)', () => {
    const d = base([cot('t2', 'bineta', 2500, null, '2027-02-14')]);
    // au tour n°2, Fatou (dispensée pour Alimatou) et Khady n'ont rien versé
    expect(du(d, 'fatou')).toEqual([[2, 1250, ['awa']]]);
    expect(du(d, 'khady')).toEqual([[2, 2500, ['alimatou', 'awa']]]);
    expect(du(d, 'alimatou')).toEqual([]); // compensée : Fatou n'a pas cotisé pour elle
  });

  it('une nouvelle venue : celles qui avaient déjà reçu avant son arrivée ne cotisent pas pour elle', () => {
    // Nafi arrive après le tour n°1 ; elle reçoit au tour n°3 avec Khady
    const d0 = base();
    const d: Data = {
      ...d0,
      membres: [...d0.membres, { ...membre('nafi'), date_entree: '2027-01-20' }],
      tours: d0.tours.map((x) => (x.id === 't3' ? { ...x, hote_1: 'khady', hote_2: 'nafi' } : x)),
    };
    const t3 = t(d, 't3');
    // Fatou et Bineta avaient reçu au tour n°1, avant l'arrivée de Nafi : elles ne cotisent pas pour Nafi
    expect(dispenses(d, t3, 'fatou').map((x) => [x.hote, x.raison, x.tour.numero])).toEqual([['nafi', 'arrivee', 1]]);
    expect(dispenses(d, t3, 'bineta').map((x) => [x.hote, x.raison])).toEqual([['nafi', 'arrivee']]);
    expect(attenduDe(d, t3, 'fatou')).toBe(1250);
    // Alimatou et Awa ont reçu après son arrivée : elles cotisent pour Nafi
    const pourNafi = (m: string) => dispenses(d, t3, m).filter((x) => x.hote === 'nafi');
    expect(pourNafi('alimatou')).toEqual([]);
    expect(pourNafi('awa')).toEqual([]);
    // et Nafi elle-même cotise pour les deux
    expect(attenduDe(d, t(d, 't4'), 'nafi')).toBe(2500);
  });

  it('la caisse ne s’ouvre que le jour J', () => {
    const t1 = tour('t1', 1, '2027-01-10', 'a', 'b', 'a_venir');
    expect(caisseOuverte(t1, '2027-01-09')).toBe(false);
    expect(caisseOuverte(t1, '2027-01-10')).toBe(true);
    expect(caisseOuverte(t1, '2027-01-11')).toBe(true); // les retardataires paient après
  });

  it("le comptage du jour compte aussi les dettes d'anciens tours réglées ce jour-là", () => {
    let d = base([cot('t2', 'bineta', 2500, null, '2027-02-14')]);
    const r = rattrapage(d, t(d, 't2'), 'khady', 'mobile_money', '2027-02-14T15:00:00.000Z');
    d = { ...d, cotisations: [...d.cotisations, r as Data['cotisations'][number]] };
    // Khady règle le tour n°2 le jour même : c'est une cotisation du tour n°2
    expect(attenduSeance(d, t(d, 't2'))).toMatchObject({ cotisationsEspeces: 2500, cotisationsMobile: 2500 });
    // Fatou règle sa part du tour n°2 le jour du tour n°3 (en espèces)
    const r2 = rattrapage(d, t(d, 't2'), 'fatou', 'especes', '2027-03-14T14:00:00.000Z');
    d = { ...d, cotisations: [...d.cotisations, r2 as Data['cotisations'][number]] };
    const att3 = attenduSeance(d, { ...t(d, 't3'), statut: 'en_cours' });
    expect([att3.rattrapagesEspeces, att3.rattrapages.map((x) => x.membre_id)]).toEqual([1250, ['fatou']]);
  });
});
