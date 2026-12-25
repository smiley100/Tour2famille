import { describe, expect, it } from 'vitest';
import { amendeRetard, analyseAbsences, attenduDe, attenduSeance, cagnotte, caisseOuverte, cotisationsDues, dispenses, ecartComptage, infoCycle, reciprocites, tirerBinome } from './rules';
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
      { tour_id: t.id, membre_id: membres[0].id, montant: 2500, payee: true, date_paiement: t.date + 'T14:00:00.000Z', saisie_par: null, pour_hote: null, moyen: 'especes' },
      { tour_id: t.id, membre_id: membres[1].id, montant: 2500, payee: true, date_paiement: t.date + 'T14:05:00.000Z', saisie_par: null, pour_hote: null, moyen: 'mobile_money' },
    );
    d.amendes.push(
      { id: 'a1', membre_id: membres[0].id, tour_id: t.id, type: 'retard', montant: 250, motif: '', payee: true, date_paiement: t.date + 'T15:00:00.000Z', annulee: false, motif_annulation: null, saisie_par: null, created_at: '', moyen: 'mobile_money' },
      { id: 'a2', membre_id: membres[1].id, tour_id: null, type: 'autre', montant: 500, motif: '', payee: true, date_paiement: '2020-01-01T10:00:00.000Z', annulee: false, motif_annulation: null, saisie_par: null, created_at: '', moyen: null },
    );
    const att = attenduSeance(d, t);
    expect(att).toMatchObject({ cotisations: 5000, amendes: 250, prevu: 7500 });
    // en main : la cotisation en espèces ; sur le téléphone : la cotisation et l'amende par mobile money
    expect(att).toMatchObject({ especes: 2500, mobile: 2750, cotisationsEspeces: 2500, cotisationsMobile: 2500, amendesMobile: 250, amendesEspeces: 0 });
    expect(ecartComptage(5000, 5000).verdict).toBe('ok');
    expect(ecartComptage(5000, 4000)).toEqual({ ecart: -1000, verdict: 'manque' });
    expect(ecartComptage(250, 750)).toEqual({ ecart: 500, verdict: 'surplus' });
  });
});

describe('réciprocité : « elle n’a pas cotisé pour moi, je ne cotise pas pour elle »', () => {
  // L'exemple de la famille : au tour de Fatou & Bineta, Alimatou ne cotise que pour Bineta.
  const noms = ['fatou', 'bineta', 'alimatou', 'awa', 'khady'];
  const cot = (t: string, m: string, montant: number, pour_hote: string | null = null) => ({ tour_id: t, membre_id: m, montant, payee: true, date_paiement: '', saisie_par: null, pour_hote, moyen: 'especes' as const });
  const base = (): Data => ({
    ...EMPTY_DATA,
    membres: noms.map(membre),
    tours: [tour('t1', 1, '2027-01-10', 'fatou', 'bineta'), tour('t2', 2, '2027-02-14', 'alimatou', 'awa'), tour('t3', 3, '2027-03-14', 'khady', 'fatou', 'a_venir'), tour('t4', 4, '2027-04-11', 'alimatou', 'khady', 'a_venir')],
    // tout le monde était là aux deux premiers tours (terminés)
    presences: ['t1', 't2'].flatMap((tid) => noms.map((m) => ({ tour_id: tid, membre_id: m, statut: 'presente' as const, heure_arrivee: '12:50', updated_at: '' }))),
    reglages: { ...R, montant_cotisation: 2500 },
    cotisations: [cot('t1', 'alimatou', 1250, 'bineta'), cot('t1', 'awa', 2500), cot('t1', 'khady', 2500)],
  });
  const t = (d: Data, id: string) => d.tours.find((x) => x.id === id)!;

  it('chaque cotisation est partagée à parts égales ; celle qui ne cotise que pour une hôte ne crée pas de dette', () => {
    const d = base();
    const c = cagnotte(d, t(d, 't1'));
    expect(c.parHote).toEqual([
      { id: 'fatou', prevu: 2500, recu: 2500 },
      { id: 'bineta', prevu: 3750, recu: 3750 },
    ]);
    expect([c.encaisse, c.manque, c.complete]).toEqual([6250, 0, true]);
    expect(cotisationsDues(d).filter((x) => x.tour.id === 't1')).toEqual([]);
  });

  it('au tour d’Alimatou, Fatou ne cotise pas pour elle (seulement pour l’autre hôte)', () => {
    const d = base();
    const t2 = t(d, 't2');
    expect(dispenses(d, t2, 'fatou').map((x) => [x.de, x.pour, x.tour.numero])).toEqual([['alimatou', 'fatou', 1]]);
    expect(attenduDe(d, t2, 'fatou')).toBe(1250);
    expect(attenduDe(d, t2, 'bineta')).toBe(2500);
    const c = cagnotte(d, t2);
    expect(c.parHote.map((h) => [h.id, h.prevu])).toEqual([
      ['alimatou', 2500], // bineta et khady
      ['awa', 3750], // bineta, khady et fatou
    ]);
    // Fatou n'a rien payé au tour n°2 : elle ne doit que la part d'Awa
    const d2 = { ...d, tours: d.tours.map((x) => (x.id === 't2' ? x : x)), cotisations: [...d.cotisations, cot('t2', 'bineta', 2500), cot('t2', 'khady', 2500)] };
    expect(cotisationsDues(d2).find((x) => x.membre_id === 'fatou' && x.tour.id === 't2')?.montant).toBe(1250);
  });

  it('la réciprocité ne sert qu’une fois, et ne relance pas l’histoire en sens inverse', () => {
    const d = { ...base(), cotisations: [...base().cotisations, cot('t2', 'fatou', 1250, 'awa'), cot('t2', 'bineta', 2500), cot('t2', 'khady', 2500)] };
    // Fatou a fait la réciprocité : plus rien en cours (pas de « dette » inverse d'Alimatou)
    expect([...reciprocites(d).values()]).toEqual([]);
    // au tour suivant d'Alimatou (n°4), Fatou cotise normalement pour elle
    expect(dispenses(d, t(d, 't4'), 'fatou')).toEqual([]);
    expect(attenduDe(d, t(d, 't4'), 'fatou')).toBe(2500);
  });

  it('si la dispensée paie quand même, la réciprocité est consommée aussi', () => {
    const d = { ...base(), cotisations: [...base().cotisations, cot('t2', 'fatou', 2500)] };
    expect([...reciprocites(d).values()]).toEqual([]);
  });

  it('une nouvelle « non-cotisation » pendant le tour de la dispense crée une nouvelle réciprocité', () => {
    // au tour d'Alimatou & Awa, Bineta ne cotise que pour Awa : au prochain tour de Bineta, Alimatou sera dispensée pour elle
    const d = { ...base(), cotisations: [...base().cotisations, cot('t2', 'bineta', 1250, 'awa')] };
    const r = [...reciprocites(d).values()].map((x) => [x.de, x.pour]);
    expect(r).toEqual([['bineta', 'alimatou']]);
  });

  it('la caisse ne s’ouvre que le jour J', () => {
    const t1 = tour('t1', 1, '2027-01-10', 'a', 'b', 'a_venir');
    expect(caisseOuverte(t1, '2027-01-09')).toBe(false);
    expect(caisseOuverte(t1, '2027-01-10')).toBe(true);
    expect(caisseOuverte(t1, '2027-01-11')).toBe(true); // les retardataires paient après
  });
});
