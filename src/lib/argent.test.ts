import { describe, expect, it } from 'vitest';
import { analyseAbsences, attenduSeance, cagnotte, dispenses, encaissements, partsDues, rattrapage, seanceDeComptage } from './rules';
import { applyOp } from '../data/apply';
import { cassePar, problemes } from './coherence';
import { conflitInteret, peutEcrire } from './perms';
import { DEFAULT_REGLAGES, EMPTY_DATA, type Amende, type Compte, type Cotisation, type Data, type Membre, type Op, type Reglages, type Tour } from './types';

/**
 * L'argent et les amendes, dans toutes les combinaisons. Les résultats attendus sont écrits ici avec les règles
 * de la famille, sans passer par le code de l'appli (un « deuxième calcul ») :
 *  - cotiser pour deux hôtes : payer tout, une seule, rien ; payer plus tard, avant ou après le tour suivant ;
 *  - les dettes, la compensation, la nouvelle venue ;
 *  - l'amende de retard à chaque minute qui compte, avec plusieurs réglages ;
 *  - l'amende « 2 absences » pour toutes les suites de 4 tours (présente, absente, excusée, pas concernée) ;
 *  - la caisse : chaque franc reçu est compté une fois, et une seule, à une séance ;
 *  - après le comptage, un paiement ne se retire plus (sauf l'administratrice) ;
 *  - l'appli et le serveur sont d'accord (mêmes fonctions de vérification que le serveur).
 */

const ctx = { compteId: 'c-tres', now: '2027-01-10T13:00:00.000Z' };
const R: Reglages = { ...DEFAULT_REGLAGES, montant_cotisation: 2500, amende_absences: 1000 };

function membre(id: string, entree = '2026-01-01'): Membre {
  return { id, nom: id[0].toUpperCase() + id.slice(1), telephone: null, couleur: '#fff', active: true, date_entree: entree, date_sortie: null, created_at: '' };
}
function tour(id: string, numero: number, date: string, h1: string, h2: string, statut: Tour['statut'] = 'termine', heure = '13:00'): Tour {
  return { id, numero, date, heure_debut: heure, lieu: null, hote_1: h1, hote_2: h2, statut, programme_ambiance: null, compte_rendu: null, montant_cotisation_applique: null, motif_annulation: null, created_at: '' };
}
function cot(tourId: string, m: string, montant: number, quand: string, pour: string | null = null, moyen: 'especes' | 'mobile_money' = 'especes'): Cotisation {
  return { tour_id: tourId, membre_id: m, montant, payee: true, date_paiement: quand + 'T14:00:00.000Z', saisie_par: null, pour_hote: pour, moyen, complement: null, complement_pour: null, date_complement: null, moyen_complement: null };
}
function compte(id: string, membre_id: string | null, opts: Partial<Compte> = {}): Compte {
  return { id, nom: id, telephone: null, membre_id, poste: null, poste_demande: null, poste_valide: false, rang: null, est_admin: false, created_at: '', ...opts } as Compte;
}
const presences = (t: Tour, ids: string[]) => ids.map((m) => ({ tour_id: t.id, membre_id: m, statut: 'presente' as const, heure_arrivee: '12:50', updated_at: '' }));
const ecrire = (d: Data, c: Compte, op: Op): string | null => {
  const r = peutEcrire(c, op) ?? conflitInteret(d, c, op);
  if (r) return r;
  return cassePar(d, applyOp(d, op, ctx), '2027-06-01');
};

// ---------------------------------------------------------------------------------------------------------------
describe('cotiser pour deux hôtes : toutes les combinaisons sur trois tours', () => {
  // T1 : Fatou & Bineta reçoivent, Alimatou cotise (ou pas).  T2 : Alimatou & Xadi reçoivent, Fatou cotise (ou pas).
  // T3 : Fatou & Yacine reçoivent, Alimatou cotise (on regarde si elle est dispensée pour Fatou).
  const noms = ['fatou', 'bineta', 'alimatou', 'xadi', 'yacine'];
  const T1 = tour('t1', 1, '2027-01-10', 'fatou', 'bineta');
  const T2 = tour('t2', 2, '2027-02-14', 'alimatou', 'xadi');
  const T3 = tour('t3', 3, '2027-03-14', 'fatou', 'yacine');
  type Choix = 'tout' | 'rien' | 'fatou' | 'bineta' | 'alimatou' | 'xadi';
  type Tard = 'jamais' | 'avant-t2' | 'apres-t2';

  /** Le tour T1 (Alimatou), avec un éventuel paiement du reste plus tard. */
  function versementT1(choix: Choix, tard: Tard): Cotisation[] {
    const quand = tard === 'avant-t2' ? '2027-01-20' : '2027-02-20';
    if (choix === 'tout') return [cot('t1', 'alimatou', 2500, '2027-01-10')];
    if (choix === 'rien') return tard === 'jamais' ? [] : [cot('t1', 'alimatou', 2500, quand)];
    const c = cot('t1', 'alimatou', 1250, '2027-01-10', choix);
    if (tard === 'jamais') return [c];
    const autre = choix === 'fatou' ? 'bineta' : 'fatou';
    return [{ ...c, montant: 2500, pour_hote: null, complement: 1250, complement_pour: autre, date_complement: quand + 'T10:00:00.000Z', moyen_complement: 'mobile_money' }];
  }
  function versementT2(choix: Choix): Cotisation[] {
    if (choix === 'rien') return [];
    if (choix === 'tout') return [cot('t2', 'fatou', 2500, '2027-02-14')];
    return [cot('t2', 'fatou', 1250, '2027-02-14', choix)]; // « seulement pour X »
  }
  function donnees(c1: Choix, tard: Tard, c2: Choix): Data {
    const membres = noms.map((n) => membre(n));
    const tours = [T1, T2, { ...T3, statut: 'a_venir' as const }]; // (en cours, la compensation de T3 serait déjà faite)
    const pres = [...presences(T1, ['alimatou', 'xadi', 'yacine']), ...presences(T2, ['fatou', 'bineta', 'yacine']), ...presences(T3, ['bineta', 'alimatou', 'xadi'])];
    const autres = [
      // les autres paient tout, pour ne regarder que Alimatou et Fatou
      cot('t1', 'xadi', 2500, '2027-01-10'), cot('t1', 'yacine', 2500, '2027-01-10'),
      cot('t2', 'bineta', 2500, '2027-02-14'), cot('t2', 'yacine', 2500, '2027-02-14'),
    ];
    return { ...EMPTY_DATA, membres, tours, presences: pres, reglages: R, cotisations: [...versementT1(c1, tard), ...versementT2(c2), ...autres] };
  }

  const cas: [Choix, Tard, Choix][] = [];
  for (const c1 of ['tout', 'rien', 'fatou', 'bineta'] as Choix[])
    for (const tard of (c1 === 'tout' ? ['jamais'] : ['jamais', 'avant-t2', 'apres-t2']) as Tard[])
      for (const c2 of ['tout', 'rien', 'alimatou', 'xadi'] as Choix[]) cas.push([c1, tard, c2]);

  it.each(cas)('T1 Alimatou paie %s (le reste : %s), T2 Fatou paie %s', (c1, tard, c2) => {
    const d = donnees(c1, tard, c2);
    // --- Le deuxième calcul, avec les règles de la famille
    const couvreT1 = (h: string) => c1 === 'tout' || c1 === h;
    // le reste, réglé plus tard : « avant T2 » efface la dette avant le tour de Fatou ; « après T2 » non
    const detteAversF_aT2 = !couvreT1('fatou') && tard !== 'avant-t2';
    const fatouDispensee = detteAversF_aT2; // Fatou ne cotise pas pour Alimatou : les deux s'annulent
    const couvreT2 = (h: string) => c2 === 'tout' || c2 === h;
    // Dettes à la fin :
    const attendues: string[] = [];
    if (!couvreT1('bineta') && tard === 'jamais') attendues.push('alimatou>bineta@t1');
    if (!couvreT1('fatou') && tard === 'jamais' && couvreT2('alimatou')) attendues.push('alimatou>fatou@t1'); // Fatou a payé quand même : la dette reste
    if (!fatouDispensee && !couvreT2('alimatou')) attendues.push('fatou>alimatou@t2');
    if (!couvreT2('xadi')) attendues.push('fatou>xadi@t2');
    // (une dette créée puis compensée, puis réglée après T2 : le paiement tardif est un plus pour Fatou, pas une dette)

    // --- Ce que dit l'appli
    const dettes = [...partsDues(d, 't1', 'alimatou'), ...partsDues(d, 't2', 'fatou')].map((x) => `${x.membre_id}>${x.hote}@${x.tour.id}`);
    expect(dettes.sort()).toEqual(attendues.sort());
    expect(dispenses(d, T2, 'fatou').map((x) => `${x.hote}:${x.raison}`)).toEqual(fatouDispensee ? ['alimatou:compensation'] : []);
    // T3 : Alimatou ne cotise pas pour Fatou si Fatou lui doit encore sa part
    const fDoitA = attendues.includes('fatou>alimatou@t2');
    expect(dispenses(d, d.tours[2], 'alimatou').map((x) => `${x.hote}:${x.raison}`)).toEqual(fDoitA ? ['fatou:compensation'] : []);

    // --- L'argent des hôtes : ce que reçoit chacune = ce qui a été versé pour elle, rien ne se perd
    for (const t of [T1, T2]) {
      const c = cagnotte(d, t);
      expect(c.parHote.reduce((s, h) => s + (h.recu ?? 0), 0)).toBe(c.encaisse);
    }
    // ce qui manque encore à T2 = les parts ni versées ni dispensées
    const manquantes = cagnotte(d, T2).partsManquantes.filter((x) => x.membre_id === 'fatou').map((x) => x.hote).sort();
    expect(manquantes).toEqual(['alimatou', 'xadi'].filter((h) => !couvreT2(h) && !(h === 'alimatou' && fatouDispensee)).sort());
  });

  it('régler une dette par l’appli (rattrapage) : la dette disparaît, le versement du jour J reste tel quel', () => {
    for (const c1 of ['rien', 'fatou', 'bineta'] as Choix[]) {
      let d = donnees(c1, 'jamais', 'tout');
      const avant = d.cotisations.find((c) => c.tour_id === 't1' && c.membre_id === 'alimatou');
      for (let i = 0; i < 2 && partsDues(d, 't1', 'alimatou').length; i++)
        d = applyOp(d, { kind: 'upsert', table: 'cotisations', row: rattrapage(d, T1, 'alimatou', 'mobile_money', '2027-03-01T10:00:00.000Z') }, ctx);
      expect(partsDues(d, 't1', 'alimatou')).toEqual([]);
      const apres = d.cotisations.find((c) => c.tour_id === 't1' && c.membre_id === 'alimatou')!;
      expect(apres.montant).toBe(2500);
      if (avant) expect({ montant: avant.montant, date: avant.date_paiement, moyen: avant.moyen }).toEqual({ montant: 1250, date: apres.date_paiement, moyen: apres.moyen }); // le jour J ne change pas
      expect(problemes(d)).toEqual([]);
    }
  });
});

// ---------------------------------------------------------------------------------------------------------------
describe('la nouvelle venue : celles déjà passées dans le cycle ne cotisent pas pour elle', () => {
  const tours = [tour('t1', 1, '2027-01-10', 'a', 'b'), tour('t2', 2, '2027-02-14', 'c', 'd'), tour('t3', 3, '2027-03-14', 'e', 'n', 'en_cours')];
  for (const arrivee of ['2026-12-01', '2027-01-20', '2027-02-20']) {
    it(`arrivée le ${arrivee}`, () => {
      const membres = ['a', 'b', 'c', 'd', 'e'].map((x) => membre(x)).concat(membre('n', arrivee));
      const pres = tours.flatMap((t) => presences(t, ['a', 'b', 'c', 'd', 'e', 'n'].filter((m) => m !== t.hote_1 && m !== t.hote_2 && (m !== 'n' || arrivee <= t.date))));
      const cots = tours.slice(0, 2).flatMap((t) => pres.filter((p) => p.tour_id === t.id).map((p) => cot(t.id, p.membre_id, 2500, t.date)));
      const d: Data = { ...EMPTY_DATA, membres, tours, presences: pres, reglages: R, cotisations: cots };
      // à T3 (n reçoit) : a, b (passées à T1) et c, d (T2) sont dispensées pour n si n n'était pas là quand elles ont reçu
      for (const [m, recu] of [['a', '2027-01-10'], ['b', '2027-01-10'], ['c', '2027-02-14'], ['d', '2027-02-14']] as const) {
        const attendu = arrivee > recu ? [`n:arrivee`] : [];
        expect(dispenses(d, tours[2], m).filter((x) => x.hote === 'n').map((x) => `${x.hote}:${x.raison}`), `${m}`).toEqual(attendu);
      }
      // et personne n'est dispensée pour e (là depuis le début)
      for (const m of ['a', 'b', 'c', 'd']) expect(dispenses(d, tours[2], m).filter((x) => x.hote === 'e')).toEqual([]);
    });
  }
  it("une personne arrivée après le tour n'y cotise pas (le serveur refuse)", () => {
    const d: Data = { ...EMPTY_DATA, membres: [membre('a'), membre('b'), membre('n', '2027-02-01')], tours: [tour('t1', 1, '2027-01-10', 'a', 'b')], reglages: R };
    const tres = compte('c-tres', null, { poste: 'tresorerie', poste_valide: true, rang: 'titulaire' });
    expect(ecrire(d, tres, { kind: 'upsert', table: 'cotisations', row: cot('t1', 'n', 2500, '2027-01-10') as never })).toMatch(/ne faisait pas partie de la famille/);
  });
});

// ---------------------------------------------------------------------------------------------------------------
describe('amende de retard : chaque minute qui compte, plusieurs réglages, chaque statut', () => {
  const min = (h: string) => Number(h.slice(0, 2)) * 60 + Number(h.slice(3, 5));
  const reglages: Reglages[] = [
    R,
    { ...R, amende_retard_1: 100, amende_retard_2: 1000 },
    { ...R, heure_debut: '14:00', heure_limite: '14:45' },
    { ...R, heure_debut: '13:00', heure_limite: '13:01' }, // un palier d'une minute
  ];
  const heuresTour = ['13:00', '15:30'];
  const arrivees = ['00:00', '12:59', '13:00', '13:01', '13:15', '13:30', '13:31', '13:45', '13:46', '14:00', '15:29', '15:30', '15:31', '16:00', '16:01', '23:59', null];
  /** Le deuxième calcul : en retard après l'heure du tour ; le palier dure autant que dans les réglages. */
  const oracle = (r: Reglages, heureTour: string, a: string | null) => {
    if (!a) return 0;
    const retard = min(a) - min(heureTour);
    if (retard <= 0) return 0;
    return retard <= min(r.heure_limite) - min(r.heure_debut) ? r.amende_retard_1 : r.amende_retard_2;
  };
  const base = (r: Reglages, h: string): Data => ({ ...EMPTY_DATA, membres: ['a', 'b', 'c'].map((x) => membre(x)), tours: [tour('t1', 1, '2027-01-10', 'a', 'b', 'en_cours', h)], reglages: r });
  const actives = (d: Data, m = 'c') => d.amendes.filter((a) => a.type === 'retard' && a.membre_id === m && !a.annulee);

  const grille: [number, string, string | null, 'presente' | 'absente' | null, boolean][] = [];
  for (const [i] of reglages.entries()) for (const h of heuresTour) for (const a of arrivees) for (const s of ['presente', 'absente', null] as const) for (const hote of [false, true]) grille.push([i, h, a, s, hote]);

  it(`${grille.length} cas : réglage × heure du tour × arrivée × statut × hôte`, () => {
    for (const [i, h, a, s, hote] of grille) {
      const r = reglages[i];
      const m = hote ? 'a' : 'c';
      const d = applyOp(base(r, h), { kind: 'upsert', table: 'presences', row: { tour_id: 't1', membre_id: m, statut: s, heure_arrivee: a } }, ctx);
      const attendu = hote || s !== 'presente' ? 0 : oracle(r, h, a);
      const l = actives(d, m);
      expect(l.map((x) => x.montant), JSON.stringify({ i, h, a, s, hote })).toEqual(attendu ? [attendu] : []);
      expect(problemes(d)).toEqual([]);
    }
  });

  it('corriger l’heure dans tous les ordres : toujours une seule amende, au bon montant ; jamais effacée', () => {
    for (const r of reglages) {
      let d = base(r, '13:00');
      const vues = new Set<string>();
      for (const a of [...arrivees, ...[...arrivees].reverse()]) {
        d = applyOp(d, { kind: 'upsert', table: 'presences', row: { tour_id: 't1', membre_id: 'c', statut: 'presente', heure_arrivee: a } }, ctx);
        expect(actives(d).map((x) => x.montant)).toEqual(oracle(r, '13:00', a) ? [oracle(r, '13:00', a)] : []);
        d.amendes.forEach((x) => vues.add(x.id));
        expect(d.amendes.map((x) => x.id).sort()).toEqual([...vues].sort()); // rien ne disparaît
      }
    }
  });

  it('une amende de retard déjà payée ne change plus, même si l’heure est corrigée', () => {
    let d = applyOp(base(R, '13:00'), { kind: 'upsert', table: 'presences', row: { tour_id: 't1', membre_id: 'c', statut: 'presente', heure_arrivee: '13:40' } }, ctx);
    const id = actives(d)[0].id;
    d = applyOp(d, { kind: 'update', table: 'amendes', key: { id }, patch: { payee: true, moyen: 'especes', date_paiement: '2027-01-10T15:00:00.000Z' } }, ctx);
    for (const a of ['12:00', '13:10', null]) {
      d = applyOp(d, { kind: 'upsert', table: 'presences', row: { tour_id: 't1', membre_id: 'c', statut: 'presente', heure_arrivee: a } }, ctx);
      expect(d.amendes.find((x) => x.id === id)).toMatchObject({ montant: 500, payee: true, annulee: false });
    }
  });

  it("l'heure du tour, les réglages ou les hôtes changent pendant la séance : les retards sont recalculés", () => {
    let d = applyOp(base(R, '13:00'), { kind: 'upsert', table: 'presences', row: { tour_id: 't1', membre_id: 'c', statut: 'presente', heure_arrivee: '13:40' } }, ctx);
    d = applyOp(d, { kind: 'update', table: 'tours', key: { id: 't1' }, patch: { heure_debut: '13:30' } }, ctx);
    expect(actives(d).map((x) => x.montant)).toEqual([250]);
    d = applyOp(d, { kind: 'update', table: 'reglages', key: { id: 1 }, patch: { amende_retard_1: 300 } }, ctx);
    expect(actives(d).map((x) => x.montant)).toEqual([300]);
    // c devient hôte : une hôte n'a pas d'amende de retard
    d = applyOp(d, { kind: 'update', table: 'tours', key: { id: 't1' }, patch: { hote_2: 'c' } }, ctx);
    expect(actives(d)).toEqual([]);
    expect(problemes(d)).toEqual([]);
  });

  it('on ne choisit pas comme hôte une personne notée absente', () => {
    let d = applyOp(base(R, '13:00'), { kind: 'upsert', table: 'presences', row: { tour_id: 't1', membre_id: 'c', statut: 'absente', heure_arrivee: null } }, ctx);
    const sec = compte('c-pres', null, { poste: 'presidence', poste_valide: true, rang: 'titulaire' });
    expect(ecrire(d, sec, { kind: 'update', table: 'tours', key: { id: 't1' }, patch: { hote_2: 'c' } })).toMatch(/notée absente/);
    d = { ...d };
  });
});

// ---------------------------------------------------------------------------------------------------------------
describe('amende « 2 absences de suite » : les 256 suites de 4 tours', () => {
  type S = 'P' | 'A' | 'E' | '-'; // présente, absente, absente excusée (permission acceptée), pas concernée
  const tours = [1, 2, 3, 4].map((i) => tour(`t${i}`, i, `2027-0${i}-10`, 'a', 'b'));
  const suites: S[][] = [];
  for (const x of ['P', 'A', 'E', '-'] as S[]) for (const y of ['P', 'A', 'E', '-'] as S[]) for (const z of ['P', 'A', 'E', '-'] as S[]) for (const w of ['P', 'A', 'E', '-'] as S[]) suites.push([x, y, z, w]);
  const donnees = (s: S[], permissions = true): Data => ({
    ...EMPTY_DATA,
    membres: ['a', 'b', 'c'].map((x) => membre(x)),
    tours,
    presences: tours.flatMap((t, i) => (s[i] === '-' ? [] : [{ tour_id: t.id, membre_id: 'c', statut: s[i] === 'P' ? ('presente' as const) : ('absente' as const), heure_arrivee: null, updated_at: '' }])),
    demandes: permissions
      ? tours.filter((_, i) => s[i] === 'E').map((t) => ({ id: 'd-' + t.id, membre_id: 'c', type: 'permission' as const, tours: [t.id], motif: 'voyage', statut: 'acceptee' as const, decidee_par: null, date_decision: null, commentaire: null, created_at: '' }))
      : [],
    reglages: R,
  });
  /** Le deuxième calcul : on compte les absences sans permission ; présente ou excusée remet à zéro ; à 2, amende et on repart. */
  const oracle = (s: S[]) => {
    const amendes: string[] = [];
    let n = 0;
    s.forEach((x, i) => {
      if (x === 'P' || x === 'E') n = 0;
      else if (x === 'A' && ++n === 2) {
        amendes.push(`t${i + 1}`);
        n = 0;
      }
    });
    return { amendes, aRisque: n === 1 };
  };

  it.each(suites.map((s) => [s.join('')]))('%s', (txt) => {
    const s = txt.split('') as S[];
    const d = donnees(s);
    const { cas, aRisque } = analyseAbsences(d);
    const o = oracle(s);
    expect(cas.map((c) => c.tour.id)).toEqual(o.amendes);
    expect(aRisque.some((r) => r.membre_id === 'c')).toBe(o.aRisque);
    // une hôte n'est jamais absente : a et b ne sont jamais concernées
    expect(cas.filter((c) => c.membre_id !== 'c')).toEqual([]);
  });

  it("la permission acceptée APRÈS l'amende : l'amende non payée est annulée d'elle-même ; payée, elle reste", () => {
    for (const payee of [false, true]) {
      let d = donnees(['A', 'A', 'P', 'P'], false);
      const a: Amende = { id: 'x', membre_id: 'c', tour_id: 't2', type: 'absences', montant: 1000, motif: '', payee, date_paiement: payee ? '2027-02-10T15:00:00.000Z' : null, annulee: false, motif_annulation: null, saisie_par: null, created_at: '', moyen: payee ? 'especes' : null };
      d = applyOp(d, { kind: 'insert', table: 'amendes', row: a as never }, ctx);
      expect(analyseAbsences(d).cas.map((c) => c.amende?.id)).toEqual(['x']);
      d = applyOp(d, { kind: 'insert', table: 'demandes', row: { id: 'p1', membre_id: 'c', type: 'permission', tours: ['t1'], motif: 'malade', statut: 'acceptee' } }, ctx);
      expect(d.amendes.find((x) => x.id === 'x')).toMatchObject(payee ? { annulee: false, payee: true } : { annulee: true, payee: false });
      expect(problemes(d)).toEqual([]);
    }
  });

  it('la permission retirée ensuite : le cas revient, à confirmer de nouveau ; « ne pas appliquer » reste une décision', () => {
    let d = donnees(['A', 'A', 'P', 'P'], false);
    d = applyOp(d, { kind: 'insert', table: 'amendes', row: { id: 'x', membre_id: 'c', tour_id: 't2', type: 'absences', montant: 1000 } }, ctx);
    d = applyOp(d, { kind: 'insert', table: 'demandes', row: { id: 'p1', membre_id: 'c', type: 'permission', tours: ['t1'], motif: 'malade', statut: 'acceptee' } }, ctx);
    expect(analyseAbsences(d).cas).toEqual([]);
    d = applyOp(d, { kind: 'update', table: 'demandes', key: { id: 'p1' }, patch: { statut: 'refusee' } }, ctx);
    expect(analyseAbsences(d).cas.map((c) => c.amende)).toEqual([null]); // à confirmer de nouveau
    d = applyOp(d, { kind: 'insert', table: 'amendes', row: { id: 'y', membre_id: 'c', tour_id: 't2', type: 'absences', montant: 1000, annulee: true, motif_annulation: 'décidé en réunion' } }, ctx);
    expect(analyseAbsences(d).cas.map((c) => c.amende?.id)).toEqual(['y']);
    expect(problemes(d)).toEqual([]);
  });

  it("la présence corrigée (elle était là) : même chose", () => {
    let d = donnees(['A', 'A', '-', '-'], false);
    d = applyOp(d, { kind: 'insert', table: 'amendes', row: { id: 'x', membre_id: 'c', tour_id: 't2', type: 'absences', montant: 1000 } }, ctx);
    d = applyOp(d, { kind: 'upsert', table: 'presences', row: { tour_id: 't1', membre_id: 'c', statut: 'presente', heure_arrivee: '12:50' } }, ctx);
    expect(d.amendes.find((x) => x.id === 'x')).toMatchObject({ annulee: true });
  });
});

// ---------------------------------------------------------------------------------------------------------------
describe('la caisse : chaque franc reçu est compté à une séance, une seule', () => {
  function hasard(graine: number) {
    let s = graine >>> 0;
    return () => {
      s = (s + 0x6d2b79f5) >>> 0;
      let t = Math.imul(s ^ (s >>> 15), s | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  it('300 caisses au hasard (paiements le jour J, en retard, entre deux tours, tours annulés, amendes sans tour)', () => {
    for (let g = 1; g <= 300; g++) {
      const r = hasard(g);
      const pick = <T,>(l: T[]) => l[Math.floor(r() * l.length)];
      const ids = ['a', 'b', 'c', 'd', 'e', 'f'];
      const tours = [1, 2, 3, 4, 5].map((i) => tour(`t${i}`, i, `2027-0${i}-1${i % 3}`, ids[(2 * i) % 6], ids[(2 * i + 1) % 6], pick(['termine', 'termine', 'annule', 'en_cours', 'a_venir'])));
      const jours = ['2027-01-11', '2027-01-25', '2027-02-12', '2027-03-10', '2027-03-21', '2027-04-11', '2027-05-12', '2027-06-30', '2027-12-01'];
      const cotisations: Cotisation[] = [];
      for (const t of tours) for (const m of ids) {
        if (m === t.hote_1 || m === t.hote_2 || r() < 0.3) continue;
        const c = cot(t.id, m, pick([2500, 1250]), r() < 0.7 ? t.date : pick(jours), null, pick(['especes', 'mobile_money']));
        if (c.montant === 1250) c.pour_hote = t.hote_1;
        if (c.montant === 1250 && r() < 0.5) Object.assign(c, { montant: 2500, pour_hote: null, complement: 1250, complement_pour: t.hote_2, date_complement: pick(jours.filter((j) => j >= c.date_paiement!.slice(0, 10))) + 'T09:00:00.000Z', moyen_complement: pick(['especes', 'mobile_money']) });
        cotisations.push(c);
      }
      const amendes: Amende[] = Array.from({ length: 8 }, (_, i) => ({ id: `a${i}`, membre_id: pick(ids), tour_id: pick([null, ...tours.map((t) => t.id)]), type: 'autre', montant: pick([250, 500, 1000]), motif: '', payee: r() < 0.7, date_paiement: pick(jours) + 'T16:00:00.000Z', annulee: false, motif_annulation: null, saisie_par: null, created_at: '', moyen: pick(['especes', 'mobile_money', null]) }));
      amendes.forEach((a) => !a.payee && (a.date_paiement = null));
      const d: Data = { ...EMPTY_DATA, membres: ids.map((x) => membre(x)), tours, reglages: R, cotisations, amendes };

      const tout = encaissements(d);
      const total = tout.reduce((s, e) => s + e.montant, 0);
      // chaque franc : à la première séance ce jour-là ou après (aucune s'il n'y en a plus : il attend la prochaine)
      const seances = d.tours.filter((t) => t.statut !== 'annule');
      const parSeance = seances.map((t) => attenduSeance(d, t));
      const compte = parSeance.reduce((s, a) => s + a.especes + a.mobile, 0);
      const enAttente = tout.filter((e) => !seanceDeComptage(d, e.jour)).reduce((s, e) => s + e.montant, 0);
      expect(compte + enAttente, `graine ${g}`).toBe(total);
      // espèces + mobile = cotisations du tour + dettes réglées + amendes ; et chaque détail tombe juste
      for (const a of parSeance) {
        expect(a.especes).toBe(a.cotisationsEspeces + a.rattrapagesEspeces + a.amendesEspeces + a.caisseEspeces);
        expect(a.mobile).toBe(a.cotisationsMobile + a.rattrapagesMobile + a.amendesMobile + a.caisseMobile);
        expect(a.amendes).toBe(a.amendesEspeces + a.amendesMobile);
        expect(a.amendesPayees.reduce((s, x) => s + (x.montant ?? 0), 0)).toBe(a.amendes);
        expect(a.rattrapages.flatMap((x) => x.versementsDuJour).reduce((s, v) => s + v.montant, 0)).toBe(a.rattrapagesEspeces + a.rattrapagesMobile);
      }
      // ce qui a été versé pour une cotisation = ce qu'elle vaut (jour J + complément), jamais plus, jamais moins
      for (const c of cotisations) expect(tout.filter((e) => e.cotisation === c).reduce((s, e) => s + e.montant, 0)).toBe(c.montant);
      // et chaque versement va à la bonne hôte : une part (1 250) par hôte, chaque hôte une seule fois
      for (const c of cotisations) {
        const l = tout.filter((e) => e.cotisation === c);
        for (const e of l) expect(e.montant).toBe(e.pour.length * 1250);
        const hotes = l.flatMap((e) => e.pour);
        const t = tours.find((x) => x.id === c.tour_id)!;
        expect(hotes.sort()).toEqual((c.pour_hote ? [c.pour_hote] : [t.hote_1!, t.hote_2!]).sort());
      }
      // tours annulés : ce qui leur reviendrait passe à la séance suivante
      for (const t of d.tours.filter((x) => x.statut === 'annule')) expect(seanceDeComptage(d, t.date)?.id).not.toBe(t.id);
    }
  });
});

// ---------------------------------------------------------------------------------------------------------------
describe('après le comptage : un paiement compté ne se retire plus (sauf l’administratrice)', () => {
  const T1 = tour('t1', 1, '2027-01-10', 'a', 'b');
  const T2 = tour('t2', 2, '2027-02-14', 'c', 'd', 'a_venir');
  const tres = compte('c-tres', 'e', { poste: 'tresorerie', poste_valide: true, rang: 'titulaire' });
  const admin = compte('c-admin', 'f', { est_admin: true });
  const amende: Amende = { id: 'am', membre_id: 'c', tour_id: 't1', type: 'autre', montant: 500, motif: '', payee: true, date_paiement: '2027-01-10T15:00:00.000Z', annulee: false, motif_annulation: null, saisie_par: null, created_at: '', moyen: 'especes' };
  const base = (compteLe: string | null): Data => ({
    ...EMPTY_DATA,
    membres: ['a', 'b', 'c', 'd', 'e', 'f'].map((x) => membre(x)),
    comptes: [tres, admin],
    tours: [T1, T2],
    presences: presences(T1, ['c', 'd', 'e', 'f']),
    reglages: R,
    cotisations: [cot('t1', 'c', 2500, '2027-01-10'), cot('t1', 'd', 1250, '2027-01-10', 'a')],
    amendes: [amende],
    comptages: compteLe ? [{ id: 'k', tour_id: 't1', montant_cotisations_attendu: 3750, montant_cotisations_compte: null, montant_amendes_attendu: 500, montant_amendes_compte: null, montant_especes_attendu: 4250, montant_especes_compte: 4250, montant_mobile_attendu: 0, montant_mobile_compte: 0, commentaire: null, saisie_par: 'c-tres', created_at: compteLe }] : [],
  });
  const ops: [string, Op][] = [
    ['retirer une cotisation', { kind: 'update', table: 'cotisations', key: { tour_id: 't1', membre_id: 'c' }, patch: { payee: false } }],
    ['changer son moyen', { kind: 'update', table: 'cotisations', key: { tour_id: 't1', membre_id: 'c' }, patch: { moyen: 'mobile_money' } }],
    ['changer son montant', { kind: 'update', table: 'cotisations', key: { tour_id: 't1', membre_id: 'c' }, patch: { montant: 1250, pour_hote: 'a' } }],
    ['retirer le paiement d’une amende', { kind: 'update', table: 'amendes', key: { id: 'am' }, patch: { payee: false, date_paiement: null } }],
    ['changer le moyen d’une amende', { kind: 'update', table: 'amendes', key: { id: 'am' }, patch: { moyen: 'mobile_money' } }],
  ];
  it.each(ops)('%s', (_, op) => {
    // pas encore compté : la trésorière peut corriger ; compté : non ; l'administratrice : oui (c'est noté au journal)
    expect(ecrire(base(null), tres, op)).toBeNull();
    expect(ecrire(base('2027-01-10T17:00:00.000Z'), tres, op)).toMatch(/déjà dans le comptage de la séance n°1/);
    expect(ecrire(base('2027-01-10T17:00:00.000Z'), admin, op)).toBeNull();
    // un comptage fait AVANT ce paiement ne le contient pas : on peut encore le corriger
    expect(ecrire(base('2027-01-10T13:30:00.000Z'), tres, op)).toBeNull();
  });
  it('régler sa dette après le comptage reste possible (le complément n’enlève rien de ce qui est compté)', () => {
    const d = base('2027-01-10T17:00:00.000Z');
    const row = rattrapage(d, T1, 'd', 'mobile_money', '2027-02-01T10:00:00.000Z');
    expect(ecrire(d, tres, { kind: 'upsert', table: 'cotisations', row })).toBeNull();
    // il sera compté à la séance suivante (T2), pas à celle déjà comptée
    const apres = applyOp(d, { kind: 'upsert', table: 'cotisations', row }, ctx);
    expect(attenduSeance(apres, T1)).toMatchObject({ especes: 4250, mobile: 0 });
    expect(attenduSeance(apres, T2)).toMatchObject({ mobile: 1250, rattrapagesMobile: 1250 });
  });
  it('un paiement sans date, ou une amende à montant négatif : refusés', () => {
    const d = base(null);
    expect(ecrire(d, tres, { kind: 'upsert', table: 'cotisations', row: { ...cot('t1', 'e', 2500, '2027-01-10'), date_paiement: null } })).toMatch(/date de paiement/);
    expect(ecrire(d, tres, { kind: 'insert', table: 'amendes', row: { id: 'n', membre_id: 'c', type: 'autre', montant: -500 } })).toMatch(/nombre positif/);
    expect(ecrire(d, tres, { kind: 'update', table: 'amendes', key: { id: 'am' }, patch: { annulee: true, motif_annulation: 'x' } })).toMatch(/payée ne peut pas être annulée/);
  });
});
