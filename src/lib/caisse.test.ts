import { describe, expect, it } from 'vitest';
import { appelsDus, attenduSeance, encaissements, historiqueCaisse, seanceDeComptage, soldeCaisse, soldeMembre, suiviAppel } from './rules';
import { applyOp } from '../data/apply';
import { cassePar, problemes } from './coherence';
import { conflitInteret, peutEcrire } from './perms';
import { DEFAULT_REGLAGES, EMPTY_DATA, type Amende, type Appel, type Compte, type Data, type Membre, type MouvementCaisse, type Op, type Tour } from './types';

/**
 * La caisse de la famille, dans toutes les combinaisons. Les résultats attendus sont recalculés ici à la main
 * (un « deuxième calcul »), sans passer par les fonctions de l'appli :
 *  - le solde : amendes réglées + entrées − dépenses, rien d'annulé, espèces + mobile = total ;
 *  - on ne dépense jamais l'argent que la caisse n'a pas (ni par une dépense, ni en annulant une entrée) ;
 *  - un appel à cotiser : qui doit (membre ce jour-là, pas dispensée), qui a versé, une seule fois, le bon montant ;
 *  - un mouvement ne se modifie pas : il s'annule avec un motif, et l'annulation est définitive ;
 *  - les droits : la trésorerie (et l'administratrice) seulement, et jamais pour soi-même ;
 *  - le comptage de la séance compte aussi l'argent versé à la caisse ; après le comptage, il ne s'annule plus.
 * Les mêmes fonctions de vérification tournent sur le serveur (core.ts), donc l'appli et le serveur sont d'accord.
 */

const ctx = { compteId: 'c-tres', now: '2027-03-01T10:00:00.000Z' };
const AUJ = '2027-06-01';

function membre(id: string, entree = '2026-01-01', sortie: string | null = null): Membre {
  return { id, nom: id[0].toUpperCase() + id.slice(1), telephone: null, couleur: '#fff', active: sortie === null, date_entree: entree, date_sortie: sortie, created_at: '' };
}
function tour(id: string, numero: number, date: string, h1: string, h2: string, statut: Tour['statut'] = 'termine'): Tour {
  return { id, numero, date, heure_debut: '13:00', lieu: null, hote_1: h1, hote_2: h2, statut, programme_ambiance: null, compte_rendu: null, montant_cotisation_applique: null, motif_annulation: null, created_at: '' };
}
function compte(id: string, membre_id: string | null, opts: Partial<Compte> = {}): Compte {
  return { id, nom: id, telephone: null, membre_id, poste: null, poste_demande: null, poste_valide: false, rang: null, est_admin: false, created_at: '', ...opts } as Compte;
}
function mvt(id: string, sens: MouvementCaisse['sens'], montant: number, o: Partial<MouvementCaisse> = {}): MouvementCaisse {
  return { id, sens, montant, motif: 'don', membre_id: null, appel_id: null, moyen: 'especes', date_paiement: '2027-02-01T10:00:00.000Z', annulee: false, motif_annulation: null, saisie_par: 'c-tres', created_at: '', ...o };
}
function appel(id: string, montant: number, date = '2027-02-01', o: Partial<Appel> = {}): Appel {
  return { id, motif: 'Mariage', montant, date, dispensees: [], annulee: false, motif_annulation: null, saisie_par: 'c-tres', created_at: '', ...o };
}
function amende(id: string, membre_id: string, montant: number, o: Partial<Amende> = {}): Amende {
  return { id, membre_id, tour_id: null, type: 'autre', montant, motif: 'x', payee: true, date_paiement: '2027-01-20T10:00:00.000Z', annulee: false, motif_annulation: null, saisie_par: null, created_at: '', moyen: 'especes', ...o };
}
const tres = compte('c-tres', 'e', { poste: 'tresorerie', poste_valide: true, rang: 'titulaire' });
const adj = compte('c-adj', 'f', { poste: 'tresorerie', poste_valide: true, rang: 'adjoint' });
const admin = compte('c-admin', 'a', { est_admin: true });
const secr = compte('c-secr', 'b', { poste: 'secretariat', poste_valide: true, rang: 'titulaire' });
const simple = compte('c-simple', 'c');
const ids = ['a', 'b', 'c', 'd', 'e', 'f'];
const famille = (o: Partial<Data> = {}): Data => ({ ...EMPTY_DATA, membres: ids.map((x) => membre(x)), comptes: [tres, adj, admin, secr, simple], reglages: { ...DEFAULT_REGLAGES, montant_cotisation: 2500 }, ...o });
const ecrire = (d: Data, c: Compte, op: Op | Op[]): string | null => {
  let cur = d;
  for (const o of Array.isArray(op) ? op : [op]) {
    const r = peutEcrire(c, o) ?? conflitInteret(cur, c, o) ?? cassePar(cur, applyOp(cur, o, ctx), AUJ);
    if (r) return r;
    cur = applyOp(cur, o, ctx);
  }
  return null;
};
const inserer = (row: Partial<MouvementCaisse>): Op => ({ kind: 'insert', table: 'caisse', row: { id: 'n' + Math.random().toString(36).slice(2), date_paiement: '2027-03-01T10:00:00.000Z', moyen: 'especes', ...row } });

function hasard(graine: number) {
  let s = graine >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), s | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------------------------------------------------------
describe('le solde de la caisse : 500 caisses au hasard, recalculées à la main', () => {
  it('amendes réglées + entrées − dépenses ; rien d’annulé ; espèces + mobile = total ; l’historique tombe juste', () => {
    for (let g = 1; g <= 500; g++) {
      const r = hasard(g);
      const pick = <T,>(l: T[]) => l[Math.floor(r() * l.length)];
      const amendes = Array.from({ length: Math.floor(r() * 8) }, (_, i) => {
        const payee = r() < 0.6;
        return amende(`a${i}`, pick(ids), pick([250, 500, 1000, 2000]), { payee, date_paiement: payee ? '2027-01-20T10:00:00.000Z' : null, annulee: !payee && r() < 0.3, moyen: payee ? pick(['especes', 'mobile_money', null] as const) : null });
      });
      const caisse = Array.from({ length: Math.floor(r() * 10) }, (_, i) => mvt(`m${i}`, pick(['entree', 'entree', 'sortie'] as const), pick([500, 1000, 5000, 12000]), { moyen: pick(['especes', 'mobile_money'] as const), annulee: r() < 0.2, motif_annulation: 'erreur' }));
      const d = famille({ amendes, caisse });

      // le deuxième calcul
      let esp = 0;
      let mob = 0;
      for (const a of amendes) if (a.payee && !a.annulee) a.moyen === 'mobile_money' ? (mob += a.montant!) : (esp += a.montant!);
      for (const m of caisse) if (!m.annulee) (m.moyen === 'mobile_money' ? (x: number) => (mob += x) : (x: number) => (esp += x))(m.sens === 'entree' ? m.montant : -m.montant);

      const s = soldeCaisse(d);
      expect(s, `graine ${g}`).toMatchObject({ total: esp + mob, especes: esp, mobile: mob });
      expect(s.amendes + s.entrees - s.sorties).toBe(s.total);
      // l'historique : chaque ligne vivante, une fois ; la somme = le solde
      const h = historiqueCaisse(d);
      expect(h.filter((l) => !l.mouvement?.annulee).reduce((t, l) => t + l.montant, 0)).toBe(s.total);
      expect(h.length).toBe(amendes.filter((a) => a.payee && !a.annulee).length + caisse.length);
      for (let i = 1; i < h.length; i++) expect(h[i - 1].jour >= h[i].jour).toBe(true);
    }
  });
  it('une caisse vide, les cotisations des tours n’y entrent pas (elles sont aux hôtes)', () => {
    const T = tour('t1', 1, '2027-01-10', 'a', 'b');
    const d = famille({
      tours: [T],
      cotisations: [{ tour_id: 't1', membre_id: 'c', montant: 2500, payee: true, date_paiement: '2027-01-10T14:00:00.000Z', saisie_par: null, pour_hote: null, moyen: 'especes', complement: null, complement_pour: null, date_complement: null, moyen_complement: null }],
    });
    expect(soldeCaisse(d)).toEqual({ total: 0, especes: 0, mobile: 0, amendes: 0, entrees: 0, sorties: 0 });
    expect(soldeCaisse({ ...d, caisse: undefined as never, appels: undefined as never }).total).toBe(0); // anciennes données sans la table
  });
});

// ---------------------------------------------------------------------------------------------------------------
describe('on ne dépense pas l’argent que la caisse n’a pas', () => {
  // la caisse a : 1 000 d'amende + 3 000 de don = 4 000
  const base = () => famille({ amendes: [amende('am', 'c', 1000)], caisse: [mvt('don', 'entree', 3000)] });
  for (const montant of [1, 500, 3999, 4000, 4001, 5000, 1_000_000])
    it(`dépense de ${montant} FCFA (la caisse a 4 000)`, () => {
      const r = ecrire(base(), tres, inserer({ sens: 'sortie', montant, motif: 'cadeau' }));
      if (montant <= 4000) expect(r).toBeNull();
      else expect(r).toMatch(/n’a que 4000 FCFA/);
    });
  it('deux dépenses de suite : la seconde est refusée si la première a vidé la caisse', () => {
    expect(ecrire(base(), tres, [inserer({ sens: 'sortie', montant: 3000, motif: 'x' }), inserer({ sens: 'sortie', montant: 1000, motif: 'y' })])).toBeNull();
    expect(ecrire(base(), tres, [inserer({ sens: 'sortie', montant: 3000, motif: 'x' }), inserer({ sens: 'sortie', montant: 1001, motif: 'y' })])).toMatch(/n’a que 1000 FCFA/);
  });
  it('annuler une entrée déjà dépensée : refusé (la caisse passerait sous zéro) ; retirer le paiement d’une amende dépensée : refusé', () => {
    const d = { ...base(), caisse: [...base().caisse, mvt('dep', 'sortie', 3500, { motif: 'cadeau', date_paiement: '2027-02-02T10:00:00.000Z' })] };
    expect(ecrire(d, tres, { kind: 'update', table: 'caisse', key: { id: 'don' }, patch: { annulee: true, motif_annulation: 'erreur' } })).toMatch(/n’a que 500 FCFA/);
    expect(ecrire(d, admin, { kind: 'update', table: 'amendes', key: { id: 'am' }, patch: { payee: false, date_paiement: null } })).toMatch(/n’a que 500 FCFA/);
    // annuler la dépense, elle, rend l'argent à la caisse
    expect(ecrire(d, tres, { kind: 'update', table: 'caisse', key: { id: 'dep' }, patch: { annulee: true, motif_annulation: 'pas achetée' } })).toBeNull();
  });
  it('une caisse déjà sous zéro (anciennes données) n’empêche pas d’y remettre de l’argent', () => {
    const d = famille({ caisse: [mvt('dep', 'sortie', 2000, { motif: 'x' })] });
    expect(ecrire(d, tres, inserer({ sens: 'entree', montant: 500, motif: 'don' }))).toBeNull();
    expect(ecrire(d, tres, inserer({ sens: 'sortie', montant: 1, motif: 'x' }))).toMatch(/n’a que 0 FCFA/);
  });
});

// ---------------------------------------------------------------------------------------------------------------
describe('un appel à cotiser : qui doit, qui a versé — toutes les situations d’une personne', () => {
  // la date de l'appel : 2027-02-01
  const situations = {
    entree: [
      ['avant', '2026-01-01'],
      ['le jour même', '2027-02-01'],
      ['après', '2027-03-01'],
    ],
    sortie: [
      ['toujours là', null],
      ['partie avant', '2027-01-15'],
      ['partie après', '2027-04-01'],
    ],
    dispensee: [false, true],
    versement: ['aucun', 'versé', 'versé puis annulé'],
    appelAnnule: [false, true],
  } as const;
  const cas: [string, string, string | null, boolean, string, boolean][] = [];
  for (const [ne, e] of situations.entree)
    for (const [ns, s] of situations.sortie) for (const disp of situations.dispensee) for (const v of situations.versement) for (const an of situations.appelAnnule) cas.push([`entrée ${ne}, ${ns}, ${disp ? 'dispensée' : 'pas dispensée'}, ${v}, appel ${an ? 'annulé' : 'en cours'}`, e, s, disp, v, an]);

  it(`${cas.length} combinaisons`, () => {
    for (const [nom, entree, sortie, disp, v, an] of cas) {
      if (sortie && sortie < entree) continue;
      const x = membre('x', entree, sortie);
      const A = appel('ap', 1000, '2027-02-01', { dispensees: disp ? ['x'] : [], annulee: an, motif_annulation: an ? 'annulé' : null });
      const caisse = v === 'aucun' ? [] : [mvt('v', 'entree', 1000, { motif: null, membre_id: 'x', appel_id: 'ap', annulee: v !== 'versé', motif_annulation: v !== 'versé' ? 'erreur' : null })];
      const d = famille({ membres: [...famille().membres, x], appels: [A], caisse });
      // le deuxième calcul
      const membreCeJour = entree <= '2027-02-01' && (sortie === null || sortie > '2027-02-01');
      const concernee = membreCeJour && !disp;
      const aVerse = v === 'versé';
      const doit = concernee && !aVerse && !an;

      expect(appelsDus(d, 'x').length, nom).toBe(doit ? 1 : 0);
      const sv = suiviAppel(d, A);
      expect(sv.concernees.some((m) => m.id === 'x'), nom).toBe(concernee);
      expect(sv.restantes.some((m) => m.id === 'x'), nom).toBe(doit);
      expect(sv.versees.some((m) => m.id === 'x'), nom).toBe(concernee && aVerse);
      expect(sv.recu).toBe(sv.versees.length * 1000);
      expect(sv.attendu).toBe(sv.concernees.length * 1000);
      // ce qu'elle doit (Accueil, fiche) : 1 000 si elle doit, rien sinon ; ce qu'elle a payé compte son versement
      const so = soldeMembre(d, 'x');
      expect(so.du, nom).toBe(doit ? 1000 : 0);
      expect(so.paye, nom).toBe(aVerse ? 1000 : 0);
      // la cohérence : un versement vivant d'une personne qui n'était pas là ou dispensée est un problème
      const pb = problemes(d).map((p) => p.cle.split(':')[0]);
      if (aVerse && !membreCeJour) expect(pb, nom).toContain('caisse-appel-hors');
      if (aVerse && membreCeJour && disp) expect(pb, nom).toContain('caisse-appel-dispense');
      if (!aVerse || (membreCeJour && !disp)) expect(pb, nom).toEqual([]);
      // et l'écriture qui ferait ce versement : acceptée seulement si elle doit
      const sans = { ...d, caisse: caisse.filter((m) => m.annulee) };
      const r = ecrire(sans, tres, inserer({ sens: 'entree', montant: 1000, motif: null, membre_id: 'x', appel_id: 'ap' }));
      if (concernee && !an) expect(r, nom).toBeNull();
      else expect(r, nom).not.toBeNull();
    }
  });
});

// ---------------------------------------------------------------------------------------------------------------
describe('les versements et dépenses mal formés : refusés, avec une raison claire', () => {
  const d = () => famille({ appels: [appel('ap', 1000), appel('vieux', 2000, '2027-01-01', { annulee: true, motif_annulation: 'x' })], caisse: [mvt('v', 'entree', 1000, { motif: null, membre_id: 'c', appel_id: 'ap' }), mvt('don', 'entree', 5000)] });
  const refus: [string, Op | Op[], RegExp][] = [
    ['un montant qui n’est pas celui de l’appel', inserer({ sens: 'entree', montant: 500, motif: null, membre_id: 'd', appel_id: 'ap' }), /1000 FCFA par personne/],
    ['verser deux fois pour le même appel', inserer({ sens: 'entree', montant: 1000, motif: null, membre_id: 'c', appel_id: 'ap' }), /a déjà versé/],
    ['un versement d’appel sans dire qui', inserer({ sens: 'entree', montant: 1000, motif: null, membre_id: null, appel_id: 'ap' }), /dire qui a versé/],
    ['un appel qui n’existe pas', inserer({ sens: 'entree', montant: 1000, motif: null, membre_id: 'd', appel_id: 'nope' }), /n’existe pas/],
    ['une personne qui n’existe pas', inserer({ sens: 'entree', montant: 1000, motif: 'don', membre_id: 'zz' }), /n’existe pas/],
    ['verser pour un appel annulé', inserer({ sens: 'entree', montant: 2000, motif: null, membre_id: 'd', appel_id: 'vieux' }), /est annulé/],
    ['une dépense « pour un appel »', inserer({ sens: 'sortie', montant: 1000, motif: null, appel_id: 'ap' }), /ne répond pas à un appel|motif/],
    ['une dépense sans motif', inserer({ sens: 'sortie', montant: 1000, motif: '  ' }), /à quoi sert l’argent/],
    ['un don sans motif', inserer({ sens: 'entree', montant: 1000, motif: null }), /d’où vient l’argent/],
    ['un montant nul', inserer({ sens: 'entree', montant: 0, motif: 'don' }), /positif/],
    ['un montant négatif', inserer({ sens: 'entree', montant: -1000, motif: 'don' }), /positif/],
    ['un montant à virgule', inserer({ sens: 'entree', montant: 1000.5, motif: 'don' }), /entier|positif/],
    ['sans moyen', inserer({ sens: 'entree', montant: 1000, motif: 'don', moyen: null }), /espèces ou par mobile money/],
    ['sans date', inserer({ sens: 'entree', montant: 1000, motif: 'don', date_paiement: null }), /date/],
    ['ni entrée ni sortie', inserer({ sens: 'autre' as never, montant: 1000, motif: 'don' }), /entrée ou une sortie|invalide/],
    ['changer le montant d’un mouvement', { kind: 'update', table: 'caisse', key: { id: 'don' }, patch: { montant: 4000 } }, /ne se modifie pas/],
    ['changer qui a versé', { kind: 'update', table: 'caisse', key: { id: 'v' }, patch: { membre_id: 'd' } }, /ne se modifie pas/],
    ['transformer une entrée en dépense', { kind: 'update', table: 'caisse', key: { id: 'don' }, patch: { sens: 'sortie' } }, /ne se modifie pas/],
    ['annuler sans dire pourquoi', { kind: 'update', table: 'caisse', key: { id: 'don' }, patch: { annulee: true } }, /Dis pourquoi/],
    [
      'désannuler',
      [
        { kind: 'update', table: 'caisse', key: { id: 'don' }, patch: { annulee: true, motif_annulation: 'x' } },
        { kind: 'update', table: 'caisse', key: { id: 'don' }, patch: { annulee: false } },
      ],
      /annulé le reste/,
    ],
    ['un appel sans motif', { kind: 'insert', table: 'appels', row: { id: 'n', motif: ' ', montant: 1000, date: '2027-03-01' } }, /motif/],
    ['un appel à 0 FCFA', { kind: 'insert', table: 'appels', row: { id: 'n', motif: 'x', montant: 0, date: '2027-03-01' } }, /positif/],
    ['un appel sans date', { kind: 'insert', table: 'appels', row: { id: 'n', motif: 'x', montant: 1000, date: 'demain' } }, /date/],
    ['changer le montant d’un appel', { kind: 'update', table: 'appels', key: { id: 'ap' }, patch: { montant: 1500 } }, /ne changent plus|est de 1500 FCFA par personne/],
    ['changer la date d’un appel', { kind: 'update', table: 'appels', key: { id: 'ap' }, patch: { date: '2027-02-15' } }, /ne changent plus/],
    ['annuler un appel sans dire pourquoi', { kind: 'update', table: 'appels', key: { id: 'ap' }, patch: { annulee: true } }, /Dis pourquoi/],
    ['désannuler un appel', { kind: 'update', table: 'appels', key: { id: 'vieux' }, patch: { annulee: false } }, /annulé le reste/],
    ['dispenser une personne qui a déjà versé', { kind: 'update', table: 'appels', key: { id: 'ap' }, patch: { dispensees: ['c'] } }, /dispensée/],
    ['dispenser une personne qui n’existe pas', { kind: 'update', table: 'appels', key: { id: 'ap' }, patch: { dispensees: ['zz'] } }, /n’existe pas/],
  ];
  it.each(refus)('%s', (_, op, attendu) => {
    expect(ecrire(d(), tres, op)).toMatch(attendu);
  });
  const ok: [string, Op | Op[]][] = [
    ['un versement juste', inserer({ sens: 'entree', montant: 1000, motif: null, membre_id: 'd', appel_id: 'ap', moyen: 'mobile_money' })],
    ['un don sans nom', inserer({ sens: 'entree', montant: 750, motif: 'don de tante Awa' })],
    ['une dépense', inserer({ sens: 'sortie', montant: 6000, motif: 'cadeau', membre_id: 'd' })],
    ['annuler un versement (avec motif), puis le refaire', [{ kind: 'update', table: 'caisse', key: { id: 'v' }, patch: { annulee: true, motif_annulation: 'erreur de nom' } }, inserer({ sens: 'entree', montant: 1000, motif: null, membre_id: 'c', appel_id: 'ap' })]],
    ['changer le motif d’un appel', { kind: 'update', table: 'appels', key: { id: 'ap' }, patch: { motif: 'Mariage de Mariama' } }],
    ['dispenser une personne qui n’a pas versé', { kind: 'update', table: 'appels', key: { id: 'ap' }, patch: { dispensees: ['d'] } }],
    ['annuler un appel (avec motif) : ce qui est versé reste', { kind: 'update', table: 'appels', key: { id: 'ap' }, patch: { annulee: true, motif_annulation: 'reporté' } }],
  ];
  it.each(ok)('accepté : %s', (_, op) => {
    expect(ecrire(d(), tres, op)).toBeNull();
  });
  it('annuler un appel ne retire pas l’argent déjà versé', () => {
    const apres = applyOp(d(), { kind: 'update', table: 'appels', key: { id: 'ap' }, patch: { annulee: true, motif_annulation: 'reporté' } }, ctx);
    expect(soldeCaisse(apres).total).toBe(soldeCaisse(d()).total);
    expect(appelsDus(apres, 'd')).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------------------------
describe('qui peut toucher à la caisse', () => {
  const d = () => famille({ appels: [appel('ap', 1000)], caisse: [mvt('don', 'entree', 5000), mvt('ve', 'entree', 1000, { motif: null, membre_id: 'e', appel_id: 'ap' })] });
  const ops: Record<string, Op> = {
    'lancer un appel': { kind: 'insert', table: 'appels', row: { id: 'n', motif: 'Baptême', montant: 500, date: '2027-03-01' } },
    'noter un versement (de d)': inserer({ sens: 'entree', montant: 1000, motif: null, membre_id: 'd', appel_id: 'ap' }),
    'noter une dépense': inserer({ sens: 'sortie', montant: 1000, motif: 'cadeau' }),
    'annuler un don': { kind: 'update', table: 'caisse', key: { id: 'don' }, patch: { annulee: true, motif_annulation: 'erreur' } },
    'dispenser d': { kind: 'update', table: 'appels', key: { id: 'ap' }, patch: { dispensees: ['d'] } },
  };
  // [compte, peut ?]
  const qui: [string, Compte, boolean][] = [
    ['la trésorière', tres, true],
    ['son adjointe', adj, true],
    ['l’administratrice', admin, true],
    ['la secrétaire', secr, false],
    ['une membre simple', simple, false],
    ['une personne non connectée', null as never, false],
  ];
  for (const [nom, c, peut] of qui)
    for (const [quoi, op] of Object.entries(ops))
      it(`${nom} : ${quoi} → ${peut ? 'oui' : 'non'}`, () => {
        const r = peutEcrire(c, op) ?? conflitInteret(d(), c, op) ?? cassePar(d(), applyOp(d(), op, ctx), AUJ);
        if (peut) expect(r).toBeNull();
        else expect(r).not.toBeNull();
      });

  it('pour soi-même : verser sa part, oui ; se faire une dépense, annuler son versement, se dispenser : non (l’administratrice, oui)', () => {
    // la trésorière est la membre « e »
    expect(ecrire(d(), tres, inserer({ sens: 'entree', montant: 500, motif: 'don', membre_id: 'e' }))).toBeNull();
    expect(ecrire(d(), tres, inserer({ sens: 'sortie', montant: 500, motif: 'remboursement', membre_id: 'e' }))).toMatch(/l’administratrice/);
    expect(ecrire(d(), tres, { kind: 'update', table: 'caisse', key: { id: 've' }, patch: { annulee: true, motif_annulation: 'x' } })).toMatch(/qui te concerne/);
    const sansVersement = { ...d(), caisse: d().caisse.filter((m) => m.id !== 've') };
    expect(ecrire(sansVersement, tres, { kind: 'update', table: 'appels', key: { id: 'ap' }, patch: { dispensees: ['e'] } })).toMatch(/te dispenser toi-même/);
    expect(ecrire(sansVersement, tres, { kind: 'update', table: 'appels', key: { id: 'ap' }, patch: { dispensees: ['d'] } })).toBeNull();
    // l'adjointe peut le faire pour la trésorière, et l'administratrice aussi
    expect(ecrire(d(), adj, inserer({ sens: 'sortie', montant: 500, motif: 'remboursement', membre_id: 'e' }))).toBeNull();
    expect(ecrire(sansVersement, admin, { kind: 'update', table: 'appels', key: { id: 'ap' }, patch: { dispensees: ['e'] } })).toBeNull();
    // retirer la dispense d'une autre en gardant la sienne, ce n'est pas se dispenser
    const dispensee = { ...sansVersement, appels: [appel('ap', 1000, '2027-02-01', { dispensees: ['e', 'd'] })] };
    expect(ecrire(dispensee, tres, { kind: 'update', table: 'appels', key: { id: 'ap' }, patch: { dispensees: ['e'] } })).toBeNull();
    expect(ecrire(dispensee, tres, { kind: 'update', table: 'appels', key: { id: 'ap' }, patch: { dispensees: ['d'] } })).toMatch(/te dispenser toi-même/);
  });
});

// ---------------------------------------------------------------------------------------------------------------
describe('le comptage de la séance compte aussi l’argent versé à la caisse', () => {
  const T1 = tour('t1', 1, '2027-01-10', 'a', 'b');
  const T2 = tour('t2', 2, '2027-02-14', 'c', 'd', 'a_venir');
  const base = (o: Partial<Data> = {}) => famille({ tours: [T1, T2], appels: [appel('ap', 1000, '2027-01-05')], ...o });
  it('un versement le jour du tour : compté à ce tour ; entre deux tours : au suivant ; une dépense : jamais', () => {
    const d = base({
      caisse: [
        mvt('v1', 'entree', 1000, { motif: null, membre_id: 'c', appel_id: 'ap', date_paiement: '2027-01-10T14:00:00.000Z' }),
        mvt('v2', 'entree', 1000, { motif: null, membre_id: 'd', appel_id: 'ap', moyen: 'mobile_money', date_paiement: '2027-01-20T14:00:00.000Z' }),
        mvt('dep', 'sortie', 500, { motif: 'x', date_paiement: '2027-01-10T15:00:00.000Z' }),
        mvt('ann', 'entree', 3000, { annulee: true, motif_annulation: 'x', date_paiement: '2027-01-10T14:00:00.000Z' }),
      ],
    });
    expect(attenduSeance(d, T1)).toMatchObject({ especes: 1000, mobile: 0, caisseEspeces: 1000, caisseMobile: 0, cotisations: 0, amendes: 0 });
    expect(attenduSeance(d, T2)).toMatchObject({ especes: 0, mobile: 1000, caisseEspeces: 0, caisseMobile: 1000 });
    // chaque franc reçu, une fois, à une séance
    const e = encaissements(d).filter((x) => x.quoi === 'caisse');
    expect(e.map((x) => x.mouvement!.id)).toEqual(['v1', 'v2']);
    expect(e.map((x) => seanceDeComptage(d, x.jour)?.id)).toEqual(['t1', 't2']);
  });
  it('après le comptage, la trésorière ne peut plus annuler un versement compté (l’administratrice, oui) ; avant, oui', () => {
    const v = mvt('v1', 'entree', 1000, { motif: null, membre_id: 'c', appel_id: 'ap', date_paiement: '2027-01-10T14:00:00.000Z' });
    const k = (le: string) => ({ id: 'k', tour_id: 't1', montant_cotisations_attendu: 0, montant_cotisations_compte: null, montant_amendes_attendu: 0, montant_amendes_compte: null, montant_especes_attendu: 1000, montant_especes_compte: 1000, montant_mobile_attendu: 0, montant_mobile_compte: 0, commentaire: null, saisie_par: 'c-tres', created_at: le });
    const op: Op = { kind: 'update', table: 'caisse', key: { id: 'v1' }, patch: { annulee: true, motif_annulation: 'erreur' } };
    expect(ecrire(base({ caisse: [v] }), tres, op)).toBeNull();
    expect(ecrire(base({ caisse: [v], comptages: [k('2027-01-10T17:00:00.000Z')] }), tres, op)).toMatch(/déjà dans le comptage de la séance n°1/);
    expect(ecrire(base({ caisse: [v], comptages: [k('2027-01-10T17:00:00.000Z')] }), admin, op)).toBeNull();
    expect(ecrire(base({ caisse: [v], comptages: [k('2027-01-10T13:00:00.000Z')] }), tres, op)).toBeNull(); // compté avant le versement
    // une dépense notée après le comptage s'annule toujours (elle n'est pas dans le comptage)
    const dep = mvt('dep', 'sortie', 500, { motif: 'x', date_paiement: '2027-01-10T14:00:00.000Z' });
    expect(ecrire(base({ caisse: [v, dep], comptages: [k('2027-01-10T17:00:00.000Z')] }), tres, { kind: 'update', table: 'caisse', key: { id: 'dep' }, patch: { annulee: true, motif_annulation: 'erreur' } })).toBeNull();
  });
});
