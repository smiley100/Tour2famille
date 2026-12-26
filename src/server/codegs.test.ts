/**
 * Exécute le vrai fichier apps-script/Code.gs dans une imitation des services Google
 * (classeur, propriétés, verrou…), pour vérifier ce qui sera collé dans Apps Script.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { createHash, createHmac, randomUUID } from 'node:crypto';
import vm from 'node:vm';

// Les tours de test sont en 2027 : on se place au milieu de la saison (la caisse ne s'ouvre que le jour J)
beforeAll(() => {
  vi.useFakeTimers({ toFake: ['Date'], shouldAdvanceTime: true });
  vi.setSystemTime(new Date('2027-06-01T12:00:00Z'));
});
afterAll(() => vi.useRealTimers());

function signe(buf: Buffer): number[] {
  return [...buf].map((b) => (b > 127 ? b - 256 : b));
}

/** Imite le comportement des cellules : l'apostrophe force le texte, sinon un nombre écrit en texte devient un nombre. */
function cellule(v: unknown): unknown {
  if (typeof v === 'string') {
    if (v.startsWith("'")) return v.slice(1);
    if (/^-?\d+(\.\d+)?$/.test(v)) return Number(v);
    if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return new Date(v + 'T00:00:00Z'); // Google convertit les dates !
  }
  return v;
}

function fauxGoogle() {
  const feuilles: { nom: string; data: unknown[][]; cachee: boolean }[] = [];
  const proprietes = new Map<string, string>();
  const mails: { a: string; sujet: string; texte: string }[] = [];
  const cache = new Map<string, string>();
  const plage = (f: { data: unknown[][] }, r: number, c: number, nr = 1, nc = 1) => {
    const self = {
      setValues(vals: unknown[][]) {
        vals.forEach((ligne, i) => {
          while (f.data.length < r + i) f.data.push([]);
          const row = f.data[r + i - 1];
          ligne.forEach((v, j) => (row[c + j - 1] = cellule(v)));
        });
        return self;
      },
      getValues() {
        return Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, j) => f.data[r + i - 1]?.[c + j - 1] ?? ''));
      },
      setFontWeight: () => self,
      setFontSize: () => self,
    };
    return self;
  };
  const sheet = (f: { nom: string; data: unknown[][]; cachee: boolean }) => ({
    getName: () => f.nom,
    getLastRow: () => f.data.length,
    getRange: (r: number, c: number, nr?: number, nc?: number) => plage(f, r, c, nr, nc),
    appendRow: (vals: unknown[]) => void f.data.push(vals.map(cellule)),
    setFrozenRows: () => {},
    hideSheet: () => void (f.cachee = true),
    clear: () => void (f.data = []),
    setColumnWidth: () => {},
  });
  const ss = {
    getId: () => 'classeur-1',
    getSheetByName: (n: string) => {
      const f = feuilles.find((x) => x.nom === n);
      return f ? sheet(f) : null;
    },
    insertSheet: (n: string) => {
      const f = { nom: n, data: [], cachee: false };
      feuilles.push(f);
      return sheet(f);
    },
    getSheets: () => feuilles.map(sheet),
    deleteSheet: () => {},
  };
  const google = {
    SpreadsheetApp: { getActiveSpreadsheet: () => ss, openById: () => ss, getUi: () => { throw new Error('pas d’interface'); } },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k: string) => proprietes.get(k) ?? null, setProperty: (k: string, v: string) => void proprietes.set(k, v) }) },
    LockService: { getScriptLock: () => ({ waitLock: () => {}, releaseLock: () => {} }) },
    CacheService: { getScriptCache: () => ({ get: (k: string) => cache.get(k) ?? null, put: (k: string, v: string) => void cache.set(k, v), remove: (k: string) => void cache.delete(k) }) },
    Utilities: {
      DigestAlgorithm: { SHA_256: 'sha256' },
      Charset: { UTF_8: 'utf8' },
      computeDigest: (_a: string, s: string) => signe(createHash('sha256').update(s).digest()),
      computeHmacSha256Signature: (s: string, k: string) => signe(createHmac('sha256', k).update(s).digest()),
      getUuid: () => randomUUID(),
      formatDate: (d: Date) => d.toISOString().slice(0, 10),
    },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: (s: string) => ({ setMimeType() { return this; }, contenu: s }) },
    ScriptApp: { getProjectTriggers: () => [], newTrigger: () => ({ timeBased: () => ({ everyDays: () => ({ atHour: () => ({ create: () => {} }) }) }) }) },
    DriveApp: {},
    MailApp: { sendEmail: (a: string, sujet: string, texte: string) => void mails.push({ a, sujet, texte }) },
    Logger: { log: () => {} },
  };
  return { google, feuilles, proprietes, mails };
}

function charger() {
  const { google, feuilles, proprietes, mails } = fauxGoogle();
  const ctx = vm.createContext({ ...google, Date }); // même horloge que le test
  vm.runInContext(readFileSync('apps-script/Code.gs', 'utf8'), ctx);
  const appel = (req: Record<string, unknown>) => JSON.parse(vm.runInContext('doPost', ctx)({ postData: { contents: JSON.stringify(req) } }).contenu);
  return { ctx, appel, feuilles, proprietes, mails };
}

describe('apps-script/Code.gs dans une imitation de Google', () => {
  it('s’installe, puis enregistre et relit les données sans les déformer', () => {
    const { ctx, appel, feuilles, proprietes } = charger();
    vm.runInContext('installer()', ctx);
    const code = proprietes.get('CODE_FAMILLE')!;
    expect(code).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    expect(feuilles.map((f) => f.nom)).toEqual(expect.arrayContaining(['membres', 'tours', 'presences', 'codes', 'journal', 'Lisez-moi']));
    expect(feuilles.find((f) => f.nom === 'codes')!.cachee).toBe(true);

    expect(appel({ action: 'charger', code: 'FAUX' }).ok).toBe(false);
    // l'appli envoie l'empreinte du code (calculée avec le vrai SHA-256 de Google)
    const empreinte = createHash('sha256').update('tour-de-famille:' + code.replace('-', '')).digest('hex');
    expect(appel({ action: 'charger', empreinte }).ok).toBe(true);
    expect(appel({ action: 'charger', empreinte: empreinte.replace(/.$/, '0') === empreinte ? empreinte.replace(/.$/, '1') : empreinte.replace(/.$/, '0') }).ok).toBe(false);
    const admin = appel({ action: 'inscription', code, nom: 'Rokhaya', telephone: '+221 77 123 45 67', pin: '2580' });
    expect(admin).toMatchObject({ ok: true, admin: true });

    const ops = [
      { kind: 'insert', table: 'membres', row: { id: 'm1', nom: 'Awa', telephone: '+221 77 000 00 01', couleur: '#F9C6D3', active: true, date_entree: '2026-12-01' } },
      { kind: 'insert', table: 'membres', row: { id: 'm2', nom: '=Fatou', telephone: null, couleur: '#FFD8B5', active: true, date_entree: '2026-12-01' } },
      { kind: 'insert', table: 'membres', row: { id: 'm3', nom: 'Khady', telephone: '0021', couleur: '#CFE8D5', active: true, date_entree: '2026-12-01' } },
      { kind: 'insert', table: 'tours', row: { id: 't1', numero: 1, date: '2027-01-10', heure_debut: '13:00', lieu: 'Chez Awa', hote_1: 'm1', hote_2: 'm2' } },
      { kind: 'update', table: 'reglages', key: { id: 1 }, patch: { montant_cotisation: 2500 } },
      { kind: 'rpc', fn: 'commencer_seance', args: { p_tour: 't1' } },
      { kind: 'upsert', table: 'presences', row: { tour_id: 't1', membre_id: 'm3', statut: 'presente', heure_arrivee: '13:40' } },
      { kind: 'insert', table: 'demandes', row: { id: 'd1', membre_id: 'm3', type: 'permission', tours: ['t1'], motif: 'Voyage' } },
    ];
    const r = appel({ action: 'ecrire', code, jeton: admin.jeton, ops });
    expect(r.resultats).toEqual(ops.map(() => null));
    // deuxième passage : correction de l'heure (la ligne doit être réécrite, pas dupliquée)
    appel({ action: 'ecrire', code, jeton: admin.jeton, ops: [{ kind: 'upsert', table: 'presences', row: { tour_id: 't1', membre_id: 'm3', statut: 'presente', heure_arrivee: '13:10' } }] });

    const { data } = appel({ action: 'charger', code });
    expect(data.membres.map((m: any) => [m.nom, m.telephone, m.date_entree, m.active])).toEqual([
      ['Awa', '+221 77 000 00 01', '2026-12-01', true],
      ['=Fatou', null, '2026-12-01', true],
      ['Khady', '0021', '2026-12-01', true],
    ]);
    expect(data.tours[0]).toMatchObject({ numero: 1, date: '2027-01-10', heure_debut: '13:00', statut: 'en_cours' });
    expect(data.reglages).toMatchObject({ montant_cotisation: 2500, amende_retard_1: 250, amende_absences: null, heure_debut: '13:00' });
    expect(data.presences).toHaveLength(3);
    expect(data.presences.find((p: any) => p.membre_id === 'm3')).toMatchObject({ heure_arrivee: '13:10' });
    expect(data.amendes.map((a: any) => [a.montant, a.annulee])).toEqual([[250, false]]);
    expect(data.demandes[0].tours).toEqual(['t1']);

    // connexion depuis un autre téléphone
    expect(appel({ action: 'connexion', code, telephone: '771234567', pin: '2580' }).ok).toBe(true);
    // le journal relit bien
    const j = appel({ action: 'journal', code, jeton: admin.jeton }).journal;
    expect(j.length).toBeGreaterThan(5);
    expect(j[0].auteur_nom).toBe('Rokhaya');
  });

  it('double vérification : e-mail, question secrète, et désactivation depuis le menu du classeur', () => {
    const { ctx, appel, feuilles, proprietes, mails } = charger();
    vm.runInContext('installer()', ctx);
    const code = proprietes.get('CODE_FAMILLE')!;
    const otp = () => /(\d{6})/.exec(mails.at(-1)!.sujet)![1];
    const a = appel({ action: 'inscription', code, nom: 'Aïcha', telephone: '771234567', pin: '2580' });
    expect(appel({ action: 'securite', code, jeton: a.jeton, etape: 'envoyer', email: 'aicha@example.com' }).ok).toBe(true);
    expect(mails[0].a).toBe('aicha@example.com');
    expect(appel({ action: 'securite', code, jeton: a.jeton, etape: 'confirmer', otp: otp(), question: 'Mon plat préféré ?', reponse: 'Thiéboudiène' }).ok).toBe(true);
    const codes = feuilles.find((f) => f.nom === 'codes')!;
    expect(codes.data[0]).toEqual(['compte_id', 'telephone', 'sel', 'hash', 'created_at', 'email', 'question', 'reponse']);
    expect(codes.data[1][5]).toBe('aicha@example.com');

    const c = appel({ action: 'connexion', code, telephone: '+221 77 123 45 67', pin: '2580' });
    expect(c).toMatchObject({ ok: true, etape: 'verification', question: 'Mon plat préféré ?' });
    expect(appel({ action: 'verification', code, defi: c.defi, otp: otp(), reponse: 'thieboudiene' }).ok).toBe(true);

    vm.runInContext('desactiverDoubleVerification()', ctx);
    const simple = appel({ action: 'connexion', code, telephone: '771234567', pin: '2580' });
    expect(simple.jeton).toBeTruthy();
    expect(simple.etape).toBeUndefined();
  });

  it('photo de famille découpée en morceaux puis recollée', () => {
    const { ctx, appel, feuilles, proprietes } = charger();
    vm.runInContext('installer()', ctx);
    const code = proprietes.get('CODE_FAMILLE')!;
    const a = appel({ action: 'inscription', code, nom: 'Aïcha', telephone: '771234567', pin: '2580' });
    const b64 = Array.from({ length: 130000 }, (_, i) => 'AB+/9z='[i % 6]).join('');
    const img = 'data:image/jpeg;base64,+' + b64.replace(/=/g, 'Q');
    expect(appel({ action: 'photo_envoyer', code, jeton: a.jeton, cle: 'famille', donnees: img }).ok).toBe(true);
    const f = feuilles.find((x) => x.nom === 'photos')!;
    expect(f.cachee).toBe(true);
    expect(f.data.length).toBe(1 + 3); // en-tête + 3 morceaux
    expect(appel({ action: 'photo', code, cle: 'famille' }).donnees).toBe(img);
    expect(Object.keys(appel({ action: 'charger', code }).photos)).toEqual(['famille']);
    // photo de profil proposée par un membre, validée par l'administratrice
    appel({ action: 'ecrire', code, jeton: a.jeton, ops: [{ kind: 'insert', table: 'membres', row: { id: 'm1', nom: 'Awa', active: true, date_entree: '2026-12-01' } }] });
    const portrait = 'data:image/jpeg;base64,' + 'Zz09'.repeat(5000);
    expect(appel({ action: 'photo_proposer', code, membre_id: 'm1', donnees: portrait }).ok).toBe(true);
    expect(appel({ action: 'photo_decider', code, jeton: a.jeton, membre_id: 'm1', accepter: true }).ok).toBe(true);
    expect(appel({ action: 'photos', code, cles: ['membre:m1', 'famille'] }).photos).toEqual({ 'membre:m1': portrait, famille: img });
  });
});
