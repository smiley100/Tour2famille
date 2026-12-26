import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { traiter, type Reponse } from './core';
import { empreinteCode } from '../data/sheets';
import { etatVide, stockageMemoire, type EtatMemoire } from './memoire';

// Les dates des tours de test sont en 2027 : on se place au milieu de la saison (le temps continue de passer)
beforeAll(() => {
  vi.useFakeTimers({ toFake: ['Date'], shouldAdvanceTime: true });
  vi.setSystemTime(new Date('2027-06-01T12:00:00Z'));
});
afterAll(() => vi.useRealTimers());

const CODE = 'TEST-1234';

function serveur() {
  const etat = etatVide(CODE);
  const st = stockageMemoire(etat);
  const appel = Object.assign((req: Record<string, unknown>) => traiter({ code: CODE, ...req }, st) as Reponse & Record<string, any>, { etat });
  return { etat, st, appel };
}

/**
 * Inscrire une personne au bureau, comme dans l'appli : dès que la liste de la famille existe, avec son nom de la
 * liste (une personne de la liste sans compte ; on l'ajoute à la liste s'il n'en reste pas).
 */
let auto = 0;
function inscrire(appel: ReturnType<typeof serveur>['appel'], tel: string, poste: string | null, nom = 'X') {
  const d = appel.etat.data;
  let membre_id: string | null = null;
  // (seule la toute première, avant que la liste existe, s'inscrit sans nom de la liste)
  if (d.membres.some((m) => m.active) || d.comptes.length > 0) {
    let libre = d.membres.find((m) => m.active && !d.comptes.some((c) => c.membre_id === m.id));
    if (!libre) d.membres.push((libre = membre(`auto${++auto}`, d.membres.some((m) => m.nom === nom) ? `${nom} ${auto}` : nom)));
    membre_id = libre.id;
  }
  const r = appel({ action: 'inscription', nom, membre_id, telephone: tel, pin: '1234', poste_demande: poste });
  expect(r.ok, r.message).toBe(true);
  return r as unknown as { jeton: string; compteId: string; admin: boolean };
}

function membre(id: string, nom: string) {
  return { id, nom, telephone: null, couleur: '#fff', active: true, date_entree: '2026-01-01', date_sortie: null, created_at: '' };
}

function preparer(etat: EtatMemoire) {
  etat.data.membres.push(membre('m1', 'Awa'), membre('m2', 'Fatou'), membre('m3', 'Khady'));
}

describe('le gardien (serveur Google Sheets)', () => {
  it('refuse tout sans le bon code de la famille', async () => {
    const { st } = serveur();
    expect(traiter({ action: 'charger', code: 'MAUVAIS' }, st)).toMatchObject({ ok: false, erreur: 'code' });
    expect(traiter({ action: 'charger', code: 'test 1234' }, st)).toMatchObject({ ok: true }); // casse et espaces ignorés
    // l'appli envoie l'empreinte du code, jamais le code ; la même que celle que calcule le téléphone
    const empreinte = createHash('sha256').update('tour-de-famille:TEST1234').digest('hex');
    expect(await empreinteCode('test-1234')).toBe(empreinte);
    expect(traiter({ action: 'charger', empreinte }, st)).toMatchObject({ ok: true });
    expect(traiter({ action: 'charger', empreinte: empreinte.toUpperCase() }, st)).toMatchObject({ ok: true });
    expect(traiter({ action: 'charger', empreinte: createHash('sha256').update('tour-de-famille:TEST1235').digest('hex') }, st)).toMatchObject({ ok: false, erreur: 'code' });
    // l'empreinte prime : un bon code en plus d'une mauvaise empreinte ne passe pas
    expect(traiter({ action: 'charger', empreinte: 'abc', code: CODE }, st)).toMatchObject({ ok: false, erreur: 'code' });
    // une clé de photo ne se prend pas pour le code
    expect(traiter({ action: 'photo', cle: 'famille' }, st)).toMatchObject({ ok: false, erreur: 'code' });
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
    const admin = inscrire(appel, '771111111', null, 'Rokhaya'); // la toute première, avant la liste : elle tape son nom
    preparer(etat);
    const v1 = appel({ action: 'version' }).version;
    appel({ action: 'ecrire', jeton: admin.jeton, ops: [{ kind: 'update', table: 'membres', key: { id: 'm1' }, patch: { telephone: '+221 77 000 00 00' } }] });
    expect(appel({ action: 'version' }).version).not.toBe(v1);
    const j = appel({ action: 'journal', jeton: admin.jeton }).journal;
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

describe('double vérification (administratrice)', () => {
  const dernierCode = (etat: EtatMemoire) => /(\d{6})/.exec(etat.mails!.at(-1)!.sujet)![1];

  function activer() {
    const s = serveur();
    const admin = inscrire(s.appel, '771111111', null, 'Aïcha');
    expect(s.appel({ action: 'securite', jeton: admin.jeton, etape: 'etat' })).toMatchObject({ ok: true, active: false });
    expect(s.appel({ action: 'securite', jeton: admin.jeton, etape: 'envoyer', email: 'pas-un-mail' }).ok).toBe(false);
    expect(s.appel({ action: 'securite', jeton: admin.jeton, etape: 'envoyer', email: 'Aicha.Test@Gmail.com ' })).toMatchObject({ ok: true, email: 'ai•••@gmail.com' });
    expect(s.etat.mails![0].a).toBe('aicha.test@gmail.com');
    const otp = dernierCode(s.etat);
    const conf = { action: 'securite', jeton: admin.jeton, etape: 'confirmer', question: 'Le nom de ma première maîtresse ?', reponse: 'Madame Ndèye Fall' };
    expect(s.appel({ ...conf, otp: otp === '000000' ? '111111' : '000000' })).toMatchObject({ ok: false, erreur: 'identifiants' });
    const r = s.appel({ ...conf, otp });
    expect(r.ok).toBe(true);
    return { ...s, admin, jetonCourt: r.jeton as string };
  }

  it("s'active avec un code reçu par e-mail, sans jamais garder la réponse en clair", () => {
    const { etat, appel, admin, jetonCourt } = activer();
    expect(etat.codes[0].email).toBe('aicha.test@gmail.com');
    expect(etat.codes[0].reponse).not.toMatch(/fall/i);
    expect(Number(jetonCourt.split('.')[1]) - Date.now()).toBeLessThan(8 * 3600 * 1000 + 5000);
    expect(appel({ action: 'securite', jeton: admin.jeton, etape: 'etat' })).toMatchObject({ active: true, question: 'Le nom de ma première maîtresse ?' });
    // impossible de la remplacer depuis l'application (par exemple avec un téléphone volé)
    expect(appel({ action: 'securite', jeton: admin.jeton, etape: 'envoyer', email: 'pirate@mail.com' })).toMatchObject({ ok: false, erreur: 'deja' });
    expect(etat.journal.some((j) => j.action === 'double vérification activée')).toBe(true);
  });

  it('demande à chaque connexion le code à 4 chiffres, la question secrète et le code e-mail', () => {
    const { etat, appel } = activer();
    const c = appel({ action: 'connexion', telephone: '771111111', pin: '1234' });
    expect(c).toMatchObject({ ok: true, etape: 'verification', question: 'Le nom de ma première maîtresse ?', email: 'ai•••@gmail.com' });
    expect(c.jeton).toBeUndefined();
    const otp = dernierCode(etat);
    expect(appel({ action: 'verification', defi: c.defi, otp, reponse: 'Madame Diop' })).toMatchObject({ ok: false, erreur: 'identifiants' });
    expect(appel({ action: 'verification', defi: c.defi, otp: '12345', reponse: 'madame ndeye fall' })).toMatchObject({ ok: false });
    expect(appel({ action: 'verification', defi: c.defi + 'x', otp, reponse: 'madame ndeye fall' })).toMatchObject({ ok: false, erreur: 'expire' });
    const v = appel({ action: 'verification', defi: c.defi, otp, reponse: '  MADAME ndeye   FALL ' }); // accents, majuscules et espaces ignorés
    expect(v.ok).toBe(true);
    expect(Number((v.jeton as string).split('.')[1]) - Date.now()).toBeLessThan(8 * 3600 * 1000 + 5000);
    // le même code ne sert qu'une fois
    expect(appel({ action: 'verification', defi: c.defi, otp, reponse: 'madame ndeye fall' })).toMatchObject({ ok: false, erreur: 'expire' });
    // une nouvelle connexion envoie un nouveau code
    appel({ action: 'connexion', telephone: '771111111', pin: '1234' });
    expect(etat.mails!.length).toBe(3);
  });

  it('bloque après 5 erreurs et efface le code envoyé', () => {
    const { etat, appel } = activer();
    const c = appel({ action: 'connexion', telephone: '771111111', pin: '1234' });
    const otp = dernierCode(etat);
    for (let i = 0; i < 5; i++) appel({ action: 'verification', defi: c.defi, otp, reponse: 'faux' });
    expect(appel({ action: 'verification', defi: c.defi, otp, reponse: 'madame ndeye fall' })).toMatchObject({ ok: false, erreur: 'bloque' });
  });

  it('les autres membres du bureau gardent la connexion simple', () => {
    const { appel } = activer();
    inscrire(appel, '772222222', 'tresorerie', 'Sokhna');
    const c = appel({ action: 'connexion', telephone: '772222222', pin: '1234' });
    expect(c.jeton).toBeTruthy();
    expect(c.etape).toBeUndefined();
    // et ne peuvent pas l'activer : elle est réservée à l'administratrice
    expect(appel({ action: 'securite', jeton: c.jeton, etape: 'envoyer', email: 'sokhna@example.com' })).toMatchObject({ ok: false, erreur: 'droits' });
  });

  it('on ne demande son poste qu’une fois ; ensuite seule l’administratrice le change', () => {
    const { appel, etat } = serveur();
    const admin = inscrire(appel, '771111111', null);
    const sans = inscrire(appel, '772222222', null); // inscrite sans poste
    const avec = inscrire(appel, '773333333', 'tresorerie');
    const demander = (j: string, id: string, p: string | null) =>
      appel({ action: 'ecrire', jeton: j, ops: [{ kind: 'update', table: 'comptes', key: { id }, patch: { poste_demande: p } }] }).resultats[0];
    expect(demander(sans.jeton, sans.compteId, 'ambiance')).toBeNull(); // première demande : oui
    expect(demander(sans.jeton, sans.compteId, 'presidence')).toMatch(/déjà demandé/);
    expect(demander(avec.jeton, avec.compteId, 'presidence')).toMatch(/déjà demandé/);
    expect(demander(avec.jeton, avec.compteId, null)).toMatch(/déjà demandé/);
    expect(demander(admin.jeton, avec.compteId, 'presidence')).toBeNull(); // l'administratrice, oui
    expect(etat.data.comptes.find((c) => c.id === sans.compteId)?.poste_demande).toBe('ambiance');
  });

  it('changer son code à 4 chiffres garde la double vérification', () => {
    const { etat, appel, jetonCourt } = activer();
    expect(appel({ action: 'pin', jeton: jetonCourt, pin: '9876' }).ok).toBe(true);
    const c = appel({ action: 'connexion', telephone: '771111111', pin: '9876' });
    expect(c.etape).toBe('verification');
    expect(appel({ action: 'verification', defi: c.defi, otp: dernierCode(etat), reponse: 'Madame Ndeye Fall' }).ok).toBe(true);
  });
});

describe('photo de famille', () => {
  const photo = (n: number) => 'data:image/jpeg;base64,' + 'A'.repeat(n);
  it('la communication, la présidence ou l’administratrice la changent ; tout le monde (avec le code) la voit', () => {
    const { appel, etat } = serveur();
    const admin = inscrire(appel, '771111111', null);
    const amb = inscrire(appel, '772222222', 'ambiance');
    const com = inscrire(appel, '773333333', 'communication');
    appel({ action: 'ecrire', jeton: admin.jeton, ops: [{ kind: 'update', table: 'comptes', key: { id: amb.compteId }, patch: { poste: 'ambiance', poste_valide: true } }] });
    expect(appel({ action: 'photo_envoyer', jeton: amb.jeton, cle: 'famille', donnees: photo(100) })).toMatchObject({ ok: false, erreur: 'droits' });
    expect(appel({ action: 'photo_envoyer', jeton: com.jeton, cle: 'famille', donnees: photo(100) })).toMatchObject({ ok: false, erreur: 'droits' }); // poste pas encore validé
    appel({ action: 'ecrire', jeton: admin.jeton, ops: [{ kind: 'update', table: 'comptes', key: { id: com.compteId }, patch: { poste: 'communication', poste_valide: true } }] });
    expect(appel({ action: 'photo_envoyer', jeton: com.jeton, cle: 'famille', donnees: 'javascript:alert(1)' })).toMatchObject({ ok: false, erreur: 'donnees' });
    expect(appel({ action: 'photo_envoyer', jeton: com.jeton, cle: 'famille', donnees: photo(700000) })).toMatchObject({ ok: false, erreur: 'donnees' });
    expect(appel({ action: 'photo_envoyer', jeton: com.jeton, cle: 'membre:x', donnees: photo(100) }).ok).toBe(false);
    const v = appel({ action: 'version' }).version;
    expect(appel({ action: 'photo_envoyer', jeton: com.jeton, cle: 'famille', donnees: photo(100) }).ok).toBe(true);
    expect(appel({ action: 'version' }).version).not.toBe(v);
    expect(appel({ action: 'charger' }).photos).toHaveProperty('famille');
    expect(appel({ action: 'photo', cle: 'famille' }).donnees).toBe(photo(100));
    expect(traiter({ action: 'photo', cle: 'famille', code: 'FAUX' }, stockageMemoire(etat))).toMatchObject({ ok: false, erreur: 'code' });
    // une nouvelle photo remplace l'ancienne à l'affichage, l'ancienne est gardée
    appel({ action: 'photo_envoyer', jeton: admin.jeton, cle: 'famille', donnees: photo(200) });
    expect(appel({ action: 'photo', cle: 'famille' }).donnees).toBe(photo(200));
    expect(etat.photos).toHaveLength(2);
    expect(etat.journal.filter((j) => j.action === 'photo changée')).toHaveLength(2);
  });
});

describe('photos de profil proposées par les membres', () => {
  const img = (c: string) => 'data:image/jpeg;base64,' + c.repeat(50);
  it('un membre propose sans compte, seule l’administratrice valide ou refuse', () => {
    const { appel, etat } = serveur();
    preparer(etat);
    const admin = inscrire(appel, '771111111', null);
    const pres = inscrire(appel, '772222222', 'presidence');
    appel({ action: 'ecrire', jeton: admin.jeton, ops: [{ kind: 'update', table: 'comptes', key: { id: pres.compteId }, patch: { poste: 'presidence', poste_valide: true } }] });

    expect(appel({ action: 'photo_proposer', membre_id: 'inconnu', donnees: img('A') }).ok).toBe(false);
    expect(appel({ action: 'photo_proposer', membre_id: 'm2', donnees: 'pas une image' }).ok).toBe(false);
    expect(appel({ action: 'photo_proposer', membre_id: 'm2', donnees: img('A') }).ok).toBe(true);
    const meta = () => appel({ action: 'charger' }).photos as Record<string, string>;
    expect(meta()).toHaveProperty('proposition:m2');
    expect(meta()).not.toHaveProperty('membre:m2'); // pas encore visible

    expect(appel({ action: 'photo_decider', jeton: pres.jeton, membre_id: 'm2', accepter: true })).toMatchObject({ ok: false, erreur: 'droits' });
    expect(appel({ action: 'photo_decider', membre_id: 'm2', accepter: true })).toMatchObject({ ok: false, erreur: 'session' });
    expect(appel({ action: 'photo_decider', jeton: admin.jeton, membre_id: 'm2', accepter: true }).ok).toBe(true);
    expect(appel({ action: 'photos', cles: ['membre:m2', 'membre:m1'] }).photos).toEqual({ 'membre:m2': img('A'), 'membre:m1': null });
    // plus rien en attente : une 2e décision est refusée
    expect(appel({ action: 'photo_decider', jeton: admin.jeton, membre_id: 'm2', accepter: true }).ok).toBe(false);

    // nouvelle proposition refusée : l'ancienne photo validée reste
    appel({ action: 'photo_proposer', membre_id: 'm2', donnees: img('B') });
    expect(appel({ action: 'photo_decider', jeton: admin.jeton, membre_id: 'm2', accepter: false }).ok).toBe(true);
    expect(appel({ action: 'photo', cle: 'membre:m2' }).donnees).toBe(img('A'));
    expect(etat.journal.map((j) => j.action).filter((a) => a.startsWith('photo'))).toEqual(['photo proposée', 'photo validée', 'photo proposée', 'photo refusée']);
  });

  it('limite les envois répétés', () => {
    const { appel, etat } = serveur();
    preparer(etat);
    for (let i = 0; i < 5; i++) appel({ action: 'photo_proposer', membre_id: 'm1', donnees: img('C') });
    expect(appel({ action: 'photo_proposer', membre_id: 'm1', donnees: img('C') })).toMatchObject({ ok: false, erreur: 'bloque' });
  });
});

describe("garde-fous sur l'argent", () => {
  function bureau() {
    const s = serveur();
    preparer(s.etat);
    const admin = inscrire(s.appel, '771111111', null);
    const tres = s.appel({ action: 'inscription', membre_id: 'm2', telephone: '773333333', pin: '1234', poste_demande: 'tresorerie' }) as any;
    s.appel({ action: 'ecrire', jeton: admin.jeton, ops: [{ kind: 'update', table: 'comptes', key: { id: tres.compteId }, patch: { poste: 'tresorerie', poste_valide: true } }] });
    return { ...s, admin, tres };
  }

  it('refuse les montants négatifs, à virgule ou absurdes, et les heures mal écrites', () => {
    const { appel, tres } = bureau();
    const r = appel({
      action: 'ecrire',
      jeton: tres.jeton,
      ops: [
        { kind: 'insert', table: 'amendes', row: { id: 'a1', membre_id: 'm1', type: 'autre', montant: -500 } },
        { kind: 'update', table: 'reglages', key: { id: 1 }, patch: { montant_cotisation: 2500.5 } },
        { kind: 'update', table: 'reglages', key: { id: 1 }, patch: { amende_retard_2: 1e12 } },
        { kind: 'update', table: 'reglages', key: { id: 1 }, patch: { heure_limite: '25:99' } },
        { kind: 'update', table: 'reglages', key: { id: 1 }, patch: { montant_cotisation: 3000, amende_absences: 1000 } },
      ],
    });
    expect(r.resultats.slice(0, 4).every((x: string | null) => typeof x === 'string')).toBe(true);
    expect(r.resultats[4]).toBeNull();
  });

  it("personne n'est juge et partie : sa propre amende, sa propre demande, le nom d'une autre", () => {
    const { appel, etat, tres, admin } = bureau();
    appel({
      action: 'ecrire',
      jeton: admin.jeton,
      ops: [
        { kind: 'insert', table: 'amendes', row: { id: 'a1', membre_id: 'm2', type: 'autre', montant: 500 } },
        { kind: 'insert', table: 'amendes', row: { id: 'a2', membre_id: 'm3', type: 'autre', montant: 500 } },
        { kind: 'insert', table: 'demandes', row: { id: 'd1', membre_id: 'm2', type: 'permission', tours: [] } },
      ],
    });
    const r = appel({
      action: 'ecrire',
      jeton: tres.jeton,
      ops: [
        { kind: 'update', table: 'amendes', key: { id: 'a1' }, patch: { annulee: true, motif_annulation: 'oups' } },
        { kind: 'update', table: 'amendes', key: { id: 'a1' }, patch: { montant: 0 } },
        { kind: 'update', table: 'demandes', key: { id: 'd1' }, patch: { statut: 'acceptee' } },
        { kind: 'insert', table: 'demandes', row: { id: 'd2', membre_id: 'm2', type: 'permission', tours: [], statut: 'acceptee' } },
        { kind: 'update', table: 'comptes', key: { id: tres.compteId }, patch: { membre_id: 'm2' } },
        { kind: 'update', table: 'amendes', key: { id: 'a1' }, patch: { payee: true, date_paiement: '2027-01-10T14:00:00.000Z', moyen: 'especes' } }, // payer sa propre amende : oui
        { kind: 'update', table: 'amendes', key: { id: 'a2' }, patch: { annulee: true, motif_annulation: 'erreur' } }, // celle d'une autre : oui
      ],
    });
    expect(r.resultats.slice(0, 4).map((x: string | null) => !!x)).toEqual([true, true, true, true]);
    expect(r.resultats.slice(4)).toEqual([null, null, null]);
    expect(etat.data.amendes.find((a) => a.id === 'a1')).toMatchObject({ annulee: false, montant: 500, payee: true });
    // l'administratrice, elle, peut tout corriger
    const adminCompte = etat.data.comptes.find((c) => c.id === admin.compteId)!;
    adminCompte.membre_id = 'm1';
    const a = appel({ action: 'ecrire', jeton: admin.jeton, ops: [{ kind: 'update', table: 'demandes', key: { id: 'd1' }, patch: { statut: 'acceptee' } }] });
    expect(a.resultats).toEqual([null]);
  });

  it('un numéro est bloqué 6 h après 15 mauvais codes, et l’administratrice le voit au journal', () => {
    const { appel, st, etat } = serveur();
    inscrire(appel, '771111111', null);
    for (let n = 0; n < 3; n++) {
      for (let i = 0; i < 5; i++) appel({ action: 'connexion', telephone: '771111111', pin: '0000' });
      st.effacerEchecs('tel:771111111'); // 15 minutes plus tard
    }
    expect(appel({ action: 'connexion', telephone: '771111111', pin: '1234' })).toMatchObject({ ok: false, erreur: 'bloque' });
    expect(etat.journal.some((j) => j.action.startsWith('numéro bloqué'))).toBe(true);
  });

  it("ne montre pas les détails techniques d'une erreur", () => {
    const { st } = serveur();
    st.lire = () => {
      throw new Error('Feuille « codes » introuvable, ligne 42');
    };
    const r = traiter({ action: 'charger', code: CODE }, st) as any;
    expect(r).toMatchObject({ ok: false, erreur: 'serveur' });
    expect(r.message).not.toMatch(/codes|42/);
  });
});

describe('comptages de la caisse', () => {
  it('la trésorerie enregistre un comptage, qui ne se modifie plus ensuite', () => {
    const { appel, etat } = serveur();
    preparer(etat);
    const admin = inscrire(appel, '771111111', null);
    const sec = inscrire(appel, '772222222', 'secretariat');
    const ligne = { id: 'k1', tour_id: 't1', montant_cotisations_attendu: 5000, montant_amendes_attendu: 0, montant_especes_attendu: 5000, montant_especes_compte: 4000, montant_mobile_attendu: 0, montant_mobile_compte: 0, saisie_par: 'faux' };
    appel({ action: 'ecrire', jeton: admin.jeton, ops: [{ kind: 'insert', table: 'tours', row: { id: 't1', numero: 1, date: '2027-01-10', hote_1: 'm1', hote_2: 'm2' } }] });
    expect(appel({ action: 'ecrire', jeton: sec.jeton, ops: [{ kind: 'insert', table: 'comptages', row: ligne }] }).resultats[0]).toMatch(/trésorerie/);
    // un comptage pour un tour qui n'existe pas : refusé
    expect(appel({ action: 'ecrire', jeton: admin.jeton, ops: [{ kind: 'insert', table: 'comptages', row: { ...ligne, id: 'k0', tour_id: 'inconnu' } }] }).resultats[0]).toMatch(/n’existe pas/);
    expect(appel({ action: 'ecrire', jeton: admin.jeton, ops: [{ kind: 'insert', table: 'comptages', row: ligne }] }).resultats).toEqual([null]);
    expect(etat.data.comptages[0]).toMatchObject({ montant_especes_compte: 4000, saisie_par: admin.compteId });
    const r = appel({ action: 'ecrire', jeton: admin.jeton, ops: [{ kind: 'update', table: 'comptages', key: { id: 'k1' }, patch: { montant_especes_compte: 5000 } }] });
    expect(r.resultats[0]).toMatch(/ne se modifie pas/);
    expect(etat.journal.some((j) => j.table_nom === 'comptages')).toBe(true);
  });
});

describe('dépannage depuis le classeur', () => {
  it('débloque les connexions et donne un nouveau code à 4 chiffres', async () => {
    const { debloquerConnexions, nouveauCodeSecretDepuisClasseur } = await import('./core');
    const { appel, st, etat } = serveur();
    inscrire(appel, '771111111', null);
    for (let i = 0; i < 5; i++) appel({ action: 'connexion', telephone: '771111111', pin: '0000' });
    expect(appel({ action: 'connexion', telephone: '771111111', pin: '1234' })).toMatchObject({ erreur: 'bloque' });
    debloquerConnexions(st);
    expect(appel({ action: 'connexion', telephone: '771111111', pin: '1234' }).ok).toBe(true);
    expect(nouveauCodeSecretDepuisClasseur(st, '+221 77 111 11 11', '12')).toMatchObject({ ok: false });
    expect(nouveauCodeSecretDepuisClasseur(st, '770000000', '5678')).toMatchObject({ ok: false });
    expect(nouveauCodeSecretDepuisClasseur(st, '+221 77 111 11 11', '5678').ok).toBe(true);
    expect(appel({ action: 'connexion', telephone: '771111111', pin: '1234' }).ok).toBe(false);
    expect(appel({ action: 'connexion', telephone: '771111111', pin: '5678' }).ok).toBe(true);
    expect(etat.journal.at(-1)?.action).toBe('code secret changé');
  });
});

describe('le bureau : deux places par poste, journal réservé', () => {
  it("seule l'administratrice lit le journal", () => {
    const { appel } = serveur();
    const admin = inscrire(appel, '771111111', null);
    const sec = inscrire(appel, '772222222', 'secretariat');
    expect(appel({ action: 'journal' })).toMatchObject({ ok: false, erreur: 'session' });
    expect(appel({ action: 'journal', jeton: sec.jeton })).toMatchObject({ ok: false, erreur: 'droits' });
    expect(appel({ action: 'journal', jeton: admin.jeton }).ok).toBe(true);
  });

  it('une titulaire et une remplaçante par poste, pas trois', () => {
    const { appel, etat } = serveur();
    const admin = inscrire(appel, '771111111', null);
    const a = inscrire(appel, '772222222', 'presidence');
    const b = inscrire(appel, '773333333', 'presidence');
    const c = inscrire(appel, '774444444', 'presidence');
    const valider = (id: string, rang: string) =>
      appel({ action: 'ecrire', jeton: admin.jeton, ops: [{ kind: 'update', table: 'comptes', key: { id }, patch: { poste: 'presidence', poste_valide: true, rang } }] }).resultats[0];
    expect(valider(a.compteId, 'titulaire')).toBeNull();
    expect(valider(b.compteId, 'adjoint')).toBeNull();
    expect(valider(c.compteId, 'titulaire')).toMatch(/occupe déjà.*Présidente/);
    expect(valider(c.compteId, 'adjoint')).toMatch(/Vice-présidente/);
    expect(valider(c.compteId, 'chef')).toMatch(/non autorisée/);
    // la vice-présidente a les mêmes droits (elle remplace la présidente absente)
    const tour = appel({ action: 'ecrire', jeton: b.jeton, ops: [{ kind: 'insert', table: 'tours', row: { id: 't9', numero: 9, date: '2027-05-09' } }] });
    expect(tour.resultats).toEqual([null]);
    // personne ne se donne une place soi-même
    expect(appel({ action: 'ecrire', jeton: c.jeton, ops: [{ kind: 'update', table: 'comptes', key: { id: c.compteId }, patch: { rang: 'adjoint' } }] }).resultats[0]).toMatch(/administratrice/);
    expect(etat.data.comptes.find((x) => x.id === c.compteId)?.poste_valide).toBe(false);
  });
});

describe("s'inscrire au bureau : avec son propre nom de la liste", () => {
  it('seule la toute première (avant la liste) tape son nom ; ensuite, un nom de la liste, actif et libre', () => {
    const { appel, etat } = serveur();
    const ins = (tel: string, x: Record<string, unknown>) => appel({ action: 'inscription', telephone: tel, pin: '1234', poste_demande: 'ambiance', ...x });
    expect(ins('771111111', { nom: 'Aïcha', poste_demande: null })).toMatchObject({ ok: true, admin: true });
    expect(etat.data.comptes[0].membre_id).toBeNull();
    preparer(etat);
    etat.data.membres.push({ ...membre('m4', 'Partie'), active: false, date_sortie: '2026-06-01' });
    // la liste existe : un nom tapé ne suffit plus
    expect(ins('772222222', { nom: 'Quelqu’une' })).toMatchObject({ ok: false, message: expect.stringMatching(/Choisis ton nom dans la liste/) });
    // un nom qui n'existe pas, ou d'une personne partie
    expect(ins('772222222', { membre_id: 'inconnu' })).toMatchObject({ ok: false, message: expect.stringMatching(/ne fait pas partie/) });
    expect(ins('772222222', { membre_id: 'm4' })).toMatchObject({ ok: false, message: expect.stringMatching(/ne fait pas partie/) });
    // son nom : oui, une fois
    expect(ins('772222222', { membre_id: 'm1' })).toMatchObject({ ok: true, admin: false });
    expect(etat.data.comptes.find((c) => c.membre_id === 'm1')).toMatchObject({ nom: 'Awa', est_admin: false });
    expect(ins('773333333', { membre_id: 'm1' })).toMatchObject({ ok: false, message: expect.stringMatching(/Awa a déjà un compte/) });
    // la deuxième n'est jamais administratrice, quoi qu'elle envoie
    expect(ins('774444444', { membre_id: 'm2', est_admin: true, poste: 'presidence', poste_valide: true })).toMatchObject({ ok: true, admin: false });
    expect(etat.data.comptes.find((c) => c.membre_id === 'm2')).toMatchObject({ est_admin: false, poste: null, poste_valide: false });
  });
});

describe('relier un compte du bureau à son nom', () => {
  it('une seule fois ; ensuite seule l’administratrice change le nom relié, et jamais vers un nom déjà pris', () => {
    const { appel, etat } = serveur();
    preparer(etat);
    const admin = inscrire(appel, '771111111', null);
    const sec = inscrire(appel, '772222222', 'secretariat');
    const relier = (j: string, id: string, m: string) => appel({ action: 'ecrire', jeton: j, ops: [{ kind: 'update', table: 'comptes', key: { id }, patch: { membre_id: m } }] }).resultats[0];
    expect(relier(admin.jeton, admin.compteId, 'm1')).toBeNull();
    expect(relier(sec.jeton, sec.compteId, 'm1')).toMatch(/déjà relié/); // le nom de l'administratrice
    expect(relier(sec.jeton, sec.compteId, 'm2')).toBeNull();
    expect(relier(sec.jeton, sec.compteId, 'm3')).toMatch(/seule l’administratrice/);
    expect(relier(admin.jeton, admin.compteId, 'm2')).toMatch(/déjà relié/); // même l'administratrice
    expect(relier(admin.jeton, sec.compteId, 'm3')).toBeNull(); // correction par l'administratrice
    expect(etat.data.comptes.find((c) => c.id === admin.compteId)?.membre_id).toBe('m1');
  });
});
