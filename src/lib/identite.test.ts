import { describe, expect, it } from 'vitest';
import { choisirNom, identite, nomApresConnexion } from './identite';
import { conflitInteret, droits, peutEcrire } from './perms';
import { cassePar } from './coherence';
import { telephoneMembre } from './rules';
import { applyOp } from '../data/apply';
import { EMPTY_DATA, type Compte, type Data, type Membre, type Op } from './types';

/**
 * TOUTES les combinaisons « qui est-on sur ce téléphone » :
 * le nom touché sur le téléphone × le compte du bureau connecté × chaque nom que l'on peut toucher.
 * Pour chacune : le nom affiché, les droits, ce que l'appli fait, et ce que le serveur accepte.
 */
const m = (id: string, nom: string, active = true): Membre => ({ id, nom, telephone: null, couleur: '#fff', active, date_entree: '2026-01-01', date_sortie: active ? null : '2026-06-01', created_at: '' });
const c = (id: string, nom: string, membre_id: string | null, x: Partial<Compte> = {}): Compte => ({
  id,
  membre_id,
  nom,
  telephone: null,
  email: null,
  poste_demande: null,
  poste: null,
  poste_valide: false,
  rang: null,
  est_admin: false,
  created_at: '',
  ...x,
});

const data: Data = {
  ...EMPTY_DATA,
  membres: [m('aicha', 'Aïcha'), m('awa', 'Awa'), m('fatou', 'Fatou'), m('libre', 'Libre'), m('partie', 'Partie', false)],
  comptes: [
    c('admin', 'Aïcha', 'aicha', { est_admin: true }),
    c('tres', 'Fatou', 'fatou', { poste_demande: 'tresorerie', poste: 'tresorerie', poste_valide: true, rang: 'titulaire' }),
    c('seule', 'Khady (sans nom)', null, { poste_demande: 'ambiance' }), // compte pas encore relié à un nom
    c('perdue', 'Ancienne', 'efface'), // relié à un nom qui n'existe plus
  ],
};

const COMPTES = [null, 'admin', 'tres', 'seule', 'perdue', 'inconnu'] as const; // inconnu : compte effacé
const NOMS_TOUCHES = [null, 'visiteuse', 'aicha', 'awa', 'fatou', 'libre', 'partie', 'efface'] as const;
const CIBLES = ['aicha', 'awa', 'fatou', 'libre', 'partie', 'efface'] as const;
const compte = (id: string | null) => data.comptes.find((x) => x.id === id) ?? null;
const nom = (id: string | null) => data.membres.find((x) => x.id === id)?.nom ?? null;

describe('qui est-on sur ce téléphone : toutes les combinaisons', () => {
  for (const cid of COMPTES)
    for (const moi of NOMS_TOUCHES) {
      it(`compte ${cid ?? 'aucun'} · nom touché ${moi ?? 'aucun'}`, () => {
        const q = identite(data, cid, moi);
        const k = compte(cid);
        expect(q.compte).toBe(k);
        if (k) {
          // connectée au bureau : on est ce compte, le nom touché ne compte JAMAIS
          for (const autre of NOMS_TOUCHES) expect(identite(data, cid, autre)).toEqual(q);
          expect(q.membre?.id ?? null).toBe(data.membres.some((x) => x.id === k.membre_id) ? k.membre_id : null);
          expect(q.nom).toBe(nom(k.membre_id) ?? k.nom);
          expect(q.aRelier).toBe(!q.membre);
          expect(q.demanderNom).toBe(false);
          expect(q.visiteuse).toBe(false);
        } else {
          // sans compte : le nom touché, s'il existe
          expect(q.membre?.id ?? null).toBe(moi && moi !== 'visiteuse' && nom(moi) ? moi : null);
          expect(q.nom).toBe(moi && moi !== 'visiteuse' ? nom(moi) : null);
          expect(q.aRelier).toBe(false);
          expect(q.visiteuse).toBe(moi === 'visiteuse');
          expect(q.demanderNom).toBe(!moi);
        }
        // les droits ne dépendent que du compte
        expect(droits(q.compte)).toEqual(droits(k));
        if (!k) expect(droits(q.compte).bureau).toBe(false);

        for (const cible of CIBLES) {
          const r = choisirNom(data, cid, cible);
          const cibleOk = data.membres.some((x) => x.id === cible && x.active);
          const priseParAutre = data.comptes.some((x) => x.membre_id === cible && x.id !== k?.id);
          if (!cibleOk) expect(r.action, `${cible} : pas dans la famille`).toBe('refus');
          else if (!k) expect(r).toEqual({ action: 'retenir', membreId: cible });
          else if (k.membre_id === cible) expect(r.action).toBe('rien');
          else if (k.membre_id) expect(r).toEqual({ action: 'quitter', membreId: cible });
          else if (priseParAutre) expect(r.action).toBe('refus');
          else expect(r).toEqual({ action: 'relier', membreId: cible });

          // relier = une écriture : le serveur doit être d'accord avec l'appli
          const op: Op = { kind: 'update', table: 'comptes', key: { id: k?.id ?? 'x' }, patch: { membre_id: cible } };
          if (k && !k.membre_id && cibleOk) {
            const serveur = peutEcrire(k, op) ?? conflitInteret(data, k, op) ?? cassePar(data, applyOp(data, op, { compteId: k.id, now: '' }));
            expect(serveur === null, `serveur pour relier ${k.id} à ${cible} : ${serveur}`).toBe(r.action === 'relier');
            if (r.action === 'relier') {
              const apres = applyOp(data, op, { compteId: k.id, now: '' });
              const q2 = identite(apres, cid, moi);
              expect([q2.nom, q2.aRelier]).toEqual([nom(cible), false]);
              // une fois relié, on ne se relie plus à un autre nom soi-même
              for (const autre of CIBLES.filter((x) => x !== cible && data.membres.some((y) => y.id === x && y.active))) {
                expect(choisirNom(apres, cid, autre).action).toBe('quitter');
                const op2: Op = { kind: 'update', table: 'comptes', key: { id: k.id }, patch: { membre_id: autre } };
                expect(peutEcrire(k, op2) ?? conflitInteret(apres, { ...k, membre_id: cible }, op2)).not.toBeNull();
              }
            }
          }
          // « quitter » : on déconnecte le bureau ; on est alors la personne touchée, sans aucun droit
          if (r.action === 'quitter' || r.action === 'retenir') {
            const q3 = identite(data, null, cible);
            expect([q3.nom, q3.compte, droits(q3.compte).bureau]).toEqual([nom(cible), null, false]);
          }
        }
      });
    }

  it('après la connexion, le téléphone retient le nom du compte (ou aucun), et le garde après la déconnexion', () => {
    for (const k of data.comptes)
      for (const moi of NOMS_TOUCHES) {
        const retenu = nomApresConnexion(data, k.id);
        expect(retenu).toBe(k.membre_id);
        // connectée : le nom du compte
        expect(identite(data, k.id, retenu).nom).toBe(nom(k.membre_id) ?? k.nom);
        // déconnectée ensuite : jamais le nom touché avant la connexion (ce pouvait être une autre)
        const apres = identite(data, null, retenu);
        if (k.membre_id && nom(k.membre_id)) expect(apres.nom).toBe(nom(k.membre_id));
        else expect(apres.nom === null && apres.membre === null).toBe(true);
        if (moi && moi !== k.membre_id) expect(apres.membre?.id).not.toBe(moi);
      }
  });
});

describe('le bureau : une responsable est une personne de la liste, présente', () => {
  const ctx = { compteId: 'admin', now: '' };
  const refus = (d: Data, op: Op) => peutEcrire(compte('admin'), op) ?? conflitInteret(d, compte('admin'), op) ?? cassePar(d, applyOp(d, op, ctx));

  it('on ne valide pas le poste d’un compte qui n’est relié à aucun nom', () => {
    const op: Op = { kind: 'update', table: 'comptes', key: { id: 'seule' }, patch: { poste: 'ambiance', poste_valide: true, rang: 'titulaire' } };
    expect(refus(data, op)).toMatch(/Relie d'abord le compte « Khady \(sans nom\) »/);
    // une fois relié, oui
    const relie = applyOp(data, { kind: 'update', table: 'comptes', key: { id: 'seule' }, patch: { membre_id: 'libre' } }, ctx);
    expect(refus(relie, op)).toBeNull();
  });

  it('on ne délie pas une responsable de son nom', () => {
    expect(refus(data, { kind: 'update', table: 'comptes', key: { id: 'tres' }, patch: { membre_id: null } })).toMatch(/Relie d'abord/);
  });

  it('on ne désactive pas une membre qui a encore un poste ou qui est administratrice', () => {
    const sortie = (id: string): Op => ({ kind: 'update', table: 'membres', key: { id }, patch: { active: false, date_sortie: '2026-12-01' } });
    expect(refus(data, sortie('fatou'))).toMatch(/Fatou a un poste au bureau : retire-le d'abord/);
    expect(refus(data, sortie('aicha'))).toMatch(/Aïcha est administratrice/);
    // une membre sans poste, oui (même si elle a demandé un poste)
    expect(refus(data, sortie('awa'))).toBeNull();
    // et une fois son poste retiré, Fatou peut partir
    const sansPoste = applyOp(data, { kind: 'update', table: 'comptes', key: { id: 'tres' }, patch: { poste: null, poste_valide: false, rang: null } }, ctx);
    expect(refus(sansPoste, sortie('fatou'))).toBeNull();
  });

  it('on ne relie pas un compte à une personne qui ne fait plus partie de la famille', () => {
    expect(choisirNom(data, 'seule', 'partie')).toMatchObject({ action: 'refus' });
  });
});

describe('le numéro de téléphone', () => {
  const d0: Data = {
    ...EMPTY_DATA,
    membres: [{ ...m('awa', 'Awa'), telephone: '77 000 00 01' }, { ...m('fatou', 'Fatou'), telephone: null }, { ...m('khady', 'Khady'), telephone: '77 000 00 03' }],
    comptes: [c('c-awa', 'Awa', 'awa', { telephone: '78 111 11 11', poste: 'tresorerie', poste_valide: true, rang: 'titulaire' }), c('c-fatou', 'Fatou', 'fatou', { telephone: '76 222 22 22' })],
  };
  it("au bureau : le numéro de l'inscription passe avant celui de la liste ; sinon, celui de la liste", () => {
    expect(telephoneMembre(d0, d0.membres[0])).toEqual({ numero: '78 111 11 11', duBureau: true });
    expect(telephoneMembre(d0, d0.membres[1])).toEqual({ numero: '76 222 22 22', duBureau: true }); // rien dans la liste : celui du bureau
    expect(telephoneMembre(d0, d0.membres[2])).toEqual({ numero: '77 000 00 03', duBureau: false });
  });
  it('une membre du bureau ne change pas elle-même le numéro de son compte (ni son nom, ni ses droits) ; l’administratrice oui', () => {
    const awa = d0.comptes[0];
    const refuse = (patch: Record<string, unknown>) => peutEcrire(awa, { kind: 'update', table: 'comptes', key: { id: 'c-awa' }, patch });
    expect(refuse({ telephone: '70 999 99 99' })).toMatch(/administratrice/);
    expect(refuse({ nom: 'Autre' })).toMatch(/administratrice/);
    expect(refuse({ est_admin: true })).toMatch(/administratrice/);
    expect(refuse({ poste_demande: 'ambiance' })).toBeNull(); // demander un poste : oui
    expect(peutEcrire(awa, { kind: 'insert', table: 'comptes', row: { id: 'c-awa', nom: 'x' } })).toMatch(/administratrice/);
    const admin = c('c-admin', 'Admin', null, { est_admin: true });
    expect(peutEcrire(admin, { kind: 'update', table: 'comptes', key: { id: 'c-awa' }, patch: { telephone: '70 999 99 99' } })).toBeNull();
  });
});
