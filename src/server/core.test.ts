import { describe, expect, it } from 'vitest';
import { traiter, type Reponse } from './core';
import { etatVide, stockageMemoire, type EtatMemoire } from './memoire';

const CODE = 'TEST-1234';

function serveur() {
  const etat = etatVide(CODE);
  const st = stockageMemoire(etat);
  const appel = (req: Record<string, unknown>) => traiter({ code: CODE, ...req }, st) as Reponse & Record<string, any>;
  return { etat, st, appel };
}

function inscrire(appel: ReturnType<typeof serveur>['appel'], tel: string, poste: string | null, nom = 'X') {
  const r = appel({ action: 'inscription', nom, telephone: tel, pin: '1234', poste_demande: poste });
  expect(r.ok).toBe(true);
  return r as unknown as { jeton: string; compteId: string; admin: boolean };
}

function membre(id: string, nom: string) {
  return { id, nom, telephone: null, couleur: '#fff', active: true, date_entree: '2026-01-01', date_sortie: null, created_at: '' };
}

function preparer(etat: EtatMemoire) {
  etat.data.membres.push(membre('m1', 'Awa'), membre('m2', 'Fatou'), membre('m3', 'Khady'));
}

describe('le gardien (serveur Google Sheets)', () => {
  it('refuse tout sans le bon code de la famille', () => {
    const { st } = serveur();
    expect(traiter({ action: 'charger', code: 'MAUVAIS' }, st)).toMatchObject({ ok: false, erreur: 'code' });
    expect(traiter({ action: 'charger', code: 'test 1234' }, st)).toMatchObject({ ok: true }); // casse et espaces ignorés
  });

  it('le premier compte du bureau est administratrice, les suivantes sont en attente', () => {
    const { appel, etat } = serveur();
    expect(inscrire(appel, '+221 77 111 11 11', null, 'Admin').admin).toBe(true);
    expect(inscrire(appel, '77 222 22 22', 'secretariat', 'Sec').admin).toBe(false);
    const sec = etat.data.comptes.find((c) => c.nom === 'Sec')!;
    expect(sec.poste).toBeNull();
    expect(sec.poste_valide).toBe(false);
    expect(etat.codes[0].hash).not.toContain('1234'); // le code secret n'est jamais stocké en clair
  });

  it('connexion par numéro + code secret, quel que soit le format du numéro', () => {
    const { appel } = serveur();
    inscrire(appel, '+221 77 111 11 11', null);
    expect(appel({ action: 'connexion', telephone: '771111111', pin: '1234' }).ok).toBe(true);
    expect(appel({ action: 'connexion', telephone: '00221771111111', pin: '1234' }).ok).toBe(true);
    expect(appel({ action: 'connexion', telephone: '771111111', pin: '9999' })).toMatchObject({ ok: false, erreur: 'identifiants' });
  });

  it('bloque après 5 mauvais codes', () => {
    const { appel } = serveur();
    inscrire(appel, '771111111', null);
    for (let i = 0; i < 5; i++) appel({ action: 'connexion', telephone: '771111111', pin: '0000' });
    expect(appel({ action: 'connexion', telephone: '771111111', pin: '1234' })).toMatchObject({ ok: false, erreur: 'bloque' });
  });

  it('un numéro ne peut pas avoir deux comptes', () => {
    const { appel } = serveur();
    inscrire(appel, '771111111', null);
    expect(appel({ action: 'inscription', nom: 'Y', telephone: '+221771111111', pin: '1111' })).toMatchObject({ ok: false, erreur: 'existe' });
  });

  it('applique la matrice des droits et calcule les amendes de retard', () => {
    const { appel, etat } = serveur();
    preparer(etat);
    const admin = inscrire(appel, '771111111', null);
    const sec = inscrire(appel, '772222222', 'secretariat');
    const tres = inscrire(appel, '773333333', 'tresorerie');
    // poste pas encore validé : refusé
    const avant = appel({ action: 'ecrire', jeton: sec.jeton, ops: [{ kind: 'upsert', table: 'presences', row: { tour_id: 't1', membre_id: 'm3', statut: 'presente', heure_arrivee: '13:20' } }] });
    expect(avant.resultats[0]).toMatch(/secrétariat/);
    // l'administratrice valide les postes et crée le tour
    const v = appel({
      action: 'ecrire',
      jeton: admin.jeton,
      ops: [
        { kind: 'update', table: 'comptes', key: { id: sec.compteId }, patch: { poste: 'secretariat', poste_valide: true } },
        { kind: 'update', table: 'comptes', key: { id: tres.compteId }, patch: { poste: 'tresorerie', poste_valide: true } },
        { kind: 'insert', table: 'tours', row: { id: 't1', numero: 1, date: '2027-01-10', heure_debut: '13:00', hote_1: 'm1', hote_2: 'm2' } },
      ],
    });
    expect(v.resultats).toEqual([null, null, null]);
    // le secrétariat coche Khady à 13h20 → amende de 250 calculée par le serveur
    const r = appel({
      action: 'ecrire',
      jeton: sec.jeton,
      ops: [
        { kind: 'rpc', fn: 'commencer_seance', args: { p_tour: 't1' } },
        { kind: 'upsert', table: 'presences', row: { tour_id: 't1', membre_id: 'm3', statut: 'presente', heure_arrivee: '13:20' } },
        { kind: 'upsert', table: 'cotisations', row: { tour_id: 't1', membre_id: 'm3', payee: true } },
        { kind: 'update', table: 'tours', key: { id: 't1' }, patch: { date: '2027-02-01' } },
      ],
    });
    expect(r.resultats[0]).toBeNull();
    expect(r.resultats[1]).toBeNull();
    expect(r.resultats[2]).toMatch(/trésorerie/);
    expect(r.resultats[3]).toMatch(/présidence/);
    expect(etat.data.amendes.map((a) => [a.membre_id, a.montant])).toEqual([['m3', 250]]);
    expect(etat.data.amendes[0].saisie_par).toBe(sec.compteId);
    expect(etat.data.presences.filter((p) => p.statut === 'presente').map((p) => p.membre_id).sort()).toEqual(['m1', 'm2', 'm3']);
    expect(etat.data.tours[0].date).toBe('2027-01-10');
    // la trésorerie ne peut pas toucher aux présences
    const t = appel({ action: 'ecrire', jeton: tres.jeton, ops: [{ kind: 'upsert', table: 'presences', row: { tour_id: 't1', membre_id: 'm3', statut: 'absente' } }] });
    expect(t.resultats[0]).toMatch(/secrétariat/);
  });

  it('personne ne peut se donner un poste ni falsifier « qui a saisi »', () => {
    const { appel, etat } = serveur();
    preparer(etat);
    inscrire(appel, '771111111', null);
    const b = inscrire(appel, '772222222', null);
    const r = appel({ action: 'ecrire', jeton: b.jeton, ops: [{ kind: 'update', table: 'comptes', key: { id: b.compteId }, patch: { poste: 'tresorerie', poste_valide: true } }] });
    expect(r.resultats[0]).toMatch(/administratrice/);
    expect(appel({ action: 'ecrire', jeton: b.jeton + 'x', ops: [] })).toMatchObject({ ok: false, erreur: 'session' });
    expect(appel({ action: 'ecrire', jeton: 'faux.999999999999999.abc', ops: [] })).toMatchObject({ ok: false, erreur: 'session' });
    const c = appel({ action: 'ecrire', jeton: b.jeton, ops: [{ kind: 'insert', table: 'comptes', row: { id: 'pirate', nom: 'P', est_admin: true } }] });
    expect(c.resultats[0]).toMatch(/inscription/);
  });

  it('refuse les colonnes inconnues et les valeurs hors liste', () => {
    const { appel, etat } = serveur();
    preparer(etat);
    const admin = inscrire(appel, '771111111', null);
    const r = appel({
      action: 'ecrire',
      jeton: admin.jeton,
      ops: [
        { kind: 'insert', table: 'membres', row: { id: 'm9', nom: 'Rama', pirate: 'x', active: true, date_entree: '2027-01-01' } },
        { kind: 'upsert', table: 'presences', row: { tour_id: 't', membre_id: 'm9', statut: 'en_vacances' } },
        { kind: 'insert', table: 'inconnue', row: { id: 'x' } },
      ],
    });
    expect(r.resultats[0]).toBeNull();
    expect(r.resultats[1]).toMatch(/non autorisée/);
    expect(r.resultats[2]).toMatch(/inconnue/);
    expect(etat.data.membres.find((m) => m.id === 'm9')).not.toHaveProperty('pirate');
  });

  it('note chaque changement au journal et change la version', () => {
    const { appel, etat } = serveur();
    preparer(etat);
    const admin = inscrire(appel, '771111111', null, 'Rokhaya');
    const v1 = appel({ action: 'version' }).version;
    appel({ action: 'ecrire', jeton: admin.jeton, ops: [{ kind: 'update', table: 'membres', key: { id: 'm1' }, patch: { telephone: '+221 77 000 00 00' } }] });
    expect(appel({ action: 'version' }).version).not.toBe(v1);
    const j = appel({ action: 'journal' }).journal;
    expect(j[0]).toMatchObject({ auteur_nom: 'Rokhaya', action: 'update', table_nom: 'membres', ligne_id: 'm1' });
    expect(j[0].ancienne.telephone).toBeNull();
    expect(j[0].nouvelle.telephone).toBe('+221 77 000 00 00');
    // renvoyer la même écriture (coupure réseau) ne crée rien de plus
    const n = etat.journal.length;
    appel({ action: 'ecrire', jeton: admin.jeton, ops: [{ kind: 'update', table: 'membres', key: { id: 'm1' }, patch: { telephone: '+221 77 000 00 00' } }] });
    expect(etat.journal.length).toBe(n);
  });

  it("l'administratrice peut donner un nouveau code secret", () => {
    const { appel } = serveur();
    const admin = inscrire(appel, '771111111', null);
    const b = inscrire(appel, '772222222', 'ambiance');
    expect(appel({ action: 'pin', jeton: b.jeton, compte_id: admin.compteId, pin: '0000' })).toMatchObject({ ok: false, erreur: 'droits' });
    expect(appel({ action: 'pin', jeton: admin.jeton, compte_id: b.compteId, pin: '4321' }).ok).toBe(true);
    expect(appel({ action: 'connexion', telephone: '772222222', pin: '4321' }).ok).toBe(true);
    expect(appel({ action: 'connexion', telephone: '772222222', pin: '1234' }).ok).toBe(false);
  });
});
