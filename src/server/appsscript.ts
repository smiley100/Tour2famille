/**
 * Adaptateur Google Apps Script : le classeur Google Sheets sert de base de données.
 * Ce fichier est assemblé avec core.ts dans apps-script/Code.gs (npm run build:script).
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
import { debloquerConnexions, nouveauCodeSecretDepuisClasseur, traiter, type CodeSecret, type Stockage } from './core';
import { CODES_COLS, JOURNAL_COLS, PHOTOS_COLS, SCHEMA, cellulesDepuisLigne, cleDe, ligneDepuisCellules, reglagesDepuis, versCellule } from './schema';
import { DEFAULT_REGLAGES, EMPTY_DATA, type Data, type JournalEntry, type TableName } from '../lib/types';

declare const SpreadsheetApp: any;
declare const PropertiesService: any;
declare const LockService: any;
declare const Utilities: any;
declare const CacheService: any;
declare const ContentService: any;
declare const DriveApp: any;
declare const ScriptApp: any;
declare const Logger: any;
declare const MailApp: any;

const TABLES = Object.keys(SCHEMA) as TableName[];
const DOSSIER_SAUVEGARDES = 'Tour de famille - sauvegardes';

function props() {
  return PropertiesService.getScriptProperties();
}

function classeur() {
  const id = props().getProperty('SPREADSHEET_ID');
  return id ? SpreadsheetApp.openById(id) : SpreadsheetApp.getActiveSpreadsheet();
}

function hex(bytes: number[]): string {
  return bytes.map((b) => ((b < 0 ? b + 256 : b) as number).toString(16).padStart(2, '0')).join('');
}

function feuille(nom: string, entetes: string[]) {
  const ss = classeur();
  let f = ss.getSheetByName(nom);
  if (!f) {
    f = ss.insertSheet(nom);
    f.getRange(1, 1, 1, entetes.length).setValues([entetes]).setFontWeight('bold');
    f.setFrozenRows(1);
  }
  return f;
}

function lignes(f: any, n: number): unknown[][] {
  const der = f.getLastRow();
  if (der < 2) return [];
  return f.getRange(2, 1, der - 1, n).getValues();
}

/** Les numéros de ligne déjà lus, pour réécrire au bon endroit. */
const positions = new Map<TableName, Map<string, number>>();

function stockageSheets(): Stockage {
  const cache = CacheService.getScriptCache();
  // Les colonnes « clé, date, partie, total » de la feuille photos, lues une fois par demande
  let cachePhotos: unknown[][] | null = null;
  const lignesPhotos = () => (cachePhotos ??= lignes(feuillePhotos(), 4));
  return {
    lire(): Data {
      const data = { ...EMPTY_DATA } as Record<string, unknown>;
      for (const t of TABLES) {
        const cols = SCHEMA[t].map((c) => c[0]);
        const f = feuille(t, cols);
        const rows = lignes(f, cols.length);
        const pos = new Map<string, number>();
        const objs = rows.map((cells, i) => {
          const o = ligneDepuisCellules(t, cells);
          pos.set(t === 'reglages' ? '1' : cleDe(t, o), i + 2);
          return o;
        });
        positions.set(t, pos);
        if (t === 'reglages') data.reglages = reglagesDepuis(objs[0]);
        else data[t] = objs.filter((o) => cleDe(t, o).replace(/\//g, '') !== '');
      }
      return data as unknown as Data;
    },
    ecrire(t, rows) {
      const cols = SCHEMA[t];
      const f = feuille(t, cols.map((c) => c[0]));
      if (!positions.has(t)) {
        const pos0 = new Map<string, number>();
        lignes(f, cols.length).forEach((cells, i) => pos0.set(t === 'reglages' ? '1' : cleDe(t, ligneDepuisCellules(t, cells)), i + 2));
        positions.set(t, pos0);
      }
      const pos = positions.get(t)!;
      const nouvelles: unknown[][] = [];
      for (const r of rows) {
        const k = t === 'reglages' ? '1' : cleDe(t, r);
        const vals = cellulesDepuisLigne(t, t === 'reglages' ? { ...r, id: 1 } : r);
        const ligne = pos.get(k);
        if (ligne) f.getRange(ligne, 1, 1, cols.length).setValues([vals]);
        else {
          nouvelles.push(vals);
          pos.set(k, f.getLastRow() + nouvelles.length);
        }
      }
      if (nouvelles.length) f.getRange(f.getLastRow() + 1, 1, nouvelles.length, cols.length).setValues(nouvelles);
      positions.set(t, pos);
    },
    lireCodes(): CodeSecret[] {
      const f = feuille('codes', CODES_COLS);
      return lignes(f, CODES_COLS.length).map((c) => ({
        compte_id: String(c[0]),
        telephone: String(c[1]),
        sel: String(c[2]),
        hash: String(c[3]),
        created_at: String(c[4]),
        email: c[5] ? String(c[5]) : '',
        question: c[6] ? String(c[6]) : '',
        reponse: c[7] ? String(c[7]) : '',
      }));
    },
    ecrireCode(c) {
      const f = feuille('codes', CODES_COLS);
      const rows = lignes(f, CODES_COLS.length);
      const i = rows.findIndex((r) => String(r[0]) === c.compte_id);
      const vals = [c.compte_id, c.telephone, c.sel, c.hash, c.created_at, c.email ?? '', c.question ?? '', c.reponse ?? ''].map((v) => (v ? "'" + v : ''));
      if (i >= 0) f.getRange(i + 2, 1, 1, CODES_COLS.length).setValues([vals]);
      else f.appendRow(vals);
    },
    journaliser(entrees) {
      if (!entrees.length) return;
      const f = feuille('journal', JOURNAL_COLS);
      const debut = Math.max(1, f.getLastRow());
      const vals = entrees.map((e, i) => [
        debut + i,
        "'" + e.created_at,
        versCellule(e.auteur_id, 's'),
        versCellule(e.auteur_nom, 's'),
        versCellule(e.action, 's'),
        versCellule(e.table_nom, 's'),
        versCellule(e.ligne_id, 's'),
        e.ancienne ? "'" + JSON.stringify(e.ancienne) : '',
        e.nouvelle ? "'" + JSON.stringify(e.nouvelle) : '',
      ]);
      f.getRange(f.getLastRow() + 1, 1, vals.length, JOURNAL_COLS.length).setValues(vals);
    },
    lireJournal(tout): JournalEntry[] {
      const f = feuille('journal', JOURNAL_COLS);
      const der = f.getLastRow();
      if (der < 2) return [];
      const n = tout ? der - 1 : Math.min(500, der - 1);
      const rows = f.getRange(der - n + 1, 1, n, JOURNAL_COLS.length).getValues() as unknown[][];
      const json = (v: unknown) => {
        try {
          return v ? JSON.parse(String(v)) : null;
        } catch {
          return null;
        }
      };
      return rows.reverse().map((r) => ({
        id: Number(r[0]),
        created_at: r[1] instanceof Date ? r[1].toISOString() : String(r[1]),
        auteur_id: r[2] ? String(r[2]) : null,
        auteur_nom: r[3] ? String(r[3]) : null,
        action: String(r[4]),
        table_nom: String(r[5]),
        ligne_id: r[6] ? String(r[6]) : null,
        ancienne: json(r[7]),
        nouvelle: json(r[8]),
      }));
    },
    version: () => props().getProperty('VERSION') || '1',
    nouvelleVersion() {
      const v = String(Number(props().getProperty('VERSION') || '1') + 1);
      props().setProperty('VERSION', v);
      return v;
    },
    propriete: (n) => props().getProperty(n) || '',
    sha256: (s) => hex(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, s, Utilities.Charset.UTF_8)),
    hmac: (s, k) => hex(Utilities.computeHmacSha256Signature(s, k, Utilities.Charset.UTF_8)),
    echecs: (k) => Number(cache.get('echecs:' + k) || 0),
    noterEchec: (k, duree = 900) => cache.put('echecs:' + k, String(Number(cache.get('echecs:' + k) || 0) + 1), Math.min(duree, 21600)),
    effacerEchecs: (k) => cache.remove('echecs:' + k),
    verrou(fn) {
      const lock = LockService.getScriptLock();
      lock.waitLock(30000);
      try {
        return fn();
      } finally {
        lock.releaseLock();
      }
    },
    maintenant: () => new Date().toISOString(),
    cacheLire: (k) => cache.get('c:' + k),
    cacheEcrire: (k, v, sec) => cache.put('c:' + k, v, sec),
    cacheEffacer: (k) => cache.remove('c:' + k),
    hasard: () => Utilities.getUuid() + Utilities.getUuid(),
    envoyerMail: (a, sujet, texte) => MailApp.sendEmail(a, sujet, texte, { name: 'Tour de famille' }),
    lirePhotos() {
      const res: Record<string, string> = {};
      for (const [cle, maj] of lignesPhotos()) {
        const k = String(cle);
        const m = maj instanceof Date ? maj.toISOString() : String(maj);
        if (k && (!res[k] || m > res[k])) res[k] = m;
      }
      return res;
    },
    lirePhoto(cle) {
      const f = feuillePhotos();
      const rows = lignesPhotos();
      const maj = this.lirePhotos()[cle];
      if (!maj) return null;
      // Les morceaux d'une même version ont été écrits ensemble, à la suite
      const debut = rows.findIndex((r) => String(r[0]) === cle && (r[1] instanceof Date ? r[1].toISOString() : String(r[1])) === maj && Number(r[2]) === 0);
      if (debut < 0) return null;
      const total = Number(rows[debut][3]);
      const morceaux = f.getRange(debut + 2, 5, total, 1).getValues() as unknown[][];
      return morceaux.map((m) => String(m[0])).join('');
    },
    ecrirePhoto(cle, donnees, maj, auteur) {
      const f = feuillePhotos();
      const n = Math.ceil(donnees.length / TAILLE_MORCEAU);
      const vals = Array.from({ length: n }, (_, i) => ["'" + cle, "'" + maj, i, n, "'" + donnees.slice(i * TAILLE_MORCEAU, (i + 1) * TAILLE_MORCEAU), versCellule(auteur, 's')]);
      f.getRange(f.getLastRow() + 1, 1, n, PHOTOS_COLS.length).setValues(vals);
      cachePhotos = null;
    },
  };
}

const TAILLE_MORCEAU = 45000;
function feuillePhotos() {
  const f = feuille('photos', PHOTOS_COLS);
  return f;
}

function json(o: unknown) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

export function doPost(e: any) {
  let req: unknown = null;
  try {
    req = JSON.parse(e?.postData?.contents || 'null');
  } catch {
    return json({ ok: false, erreur: 'requete', message: 'Demande illisible.' });
  }
  return json(traiter(req, stockageSheets()));
}

export function doGet() {
  return json({ ok: true, app: 'tour-de-famille', message: 'Le gardien du Tour de famille fonctionne 🌺' });
}

function genererCode(): string {
  const alphabet = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // sans 0/O ni 1/I/L
  // hasard cryptographique (Utilities.getUuid) plutôt que Math.random
  const octets = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, Utilities.getUuid() + Utilities.getUuid());
  let s = '';
  for (let i = 0; i < 8; i++) s += alphabet[(octets[i] + 256) % alphabet.length];
  return s.slice(0, 4) + '-' + s.slice(4);
}

/** À lancer une fois (menu « Tour de famille > Installer ») : crée les feuilles, le code de la famille et la sauvegarde quotidienne. */
export function installer() {
  const p = props();
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  p.setProperty('SPREADSHEET_ID', ss.getId());
  if (!p.getProperty('SECRET')) p.setProperty('SECRET', Utilities.getUuid() + Utilities.getUuid());
  if (!p.getProperty('CODE_FAMILLE')) p.setProperty('CODE_FAMILLE', genererCode());
  if (!p.getProperty('VERSION')) p.setProperty('VERSION', '1');
  for (const t of TABLES) {
    // en-têtes à jour après une mise à jour du script (les nouvelles colonnes sont toujours ajoutées à la fin)
    const cols = SCHEMA[t].map((c) => c[0]);
    feuille(t, cols).getRange(1, 1, 1, cols.length).setValues([cols]).setFontWeight('bold');
  }
  const reg = feuille('reglages', SCHEMA.reglages.map((c) => c[0]));
  if (reg.getLastRow() < 2) reg.appendRow(cellulesDepuisLigne('reglages', DEFAULT_REGLAGES as unknown as Record<string, unknown>));
  const codes = feuille('codes', CODES_COLS);
  codes.getRange(1, 1, 1, CODES_COLS.length).setValues([CODES_COLS]); // en-têtes à jour après une mise à jour du script
  codes.hideSheet();
  feuille('journal', JOURNAL_COLS);
  feuillePhotos().hideSheet();
  if (!ScriptApp.getProjectTriggers().some((t: any) => t.getHandlerFunction() === 'sauvegarde')) {
    ScriptApp.newTrigger('sauvegarde').timeBased().everyDays(1).atHour(2).create();
  }
  ecrireLisezMoi();
  const feuille1 = ss.getSheetByName('Feuille 1') || ss.getSheetByName('Sheet1');
  if (feuille1 && feuille1.getLastRow() === 0 && ss.getSheets().length > 1) ss.deleteSheet(feuille1);
  const msg = `Installation terminée ✅\n\nCode de la famille : ${p.getProperty('CODE_FAMILLE')}\n\nÉtape suivante : Déployer > Gérer les déploiements > ✏️ > Nouvelle version (ou Nouveau déploiement la première fois). Voir la feuille « Lisez-moi ».`;
  Logger.log(msg);
  // Pas de fenêtre qui attend un clic : lancée depuis l'éditeur, elle bloquerait jusqu'au délai maximum de Google (6 min)
  try {
    ss.toast('Code de la famille : ' + p.getProperty('CODE_FAMILLE') + ' · détails dans la feuille « Lisez-moi »', 'Installation terminée ✅', 20);
  } catch {
    /* sans classeur ouvert : le message est dans le journal d'exécution */
  }
}

function ecrireLisezMoi() {
  const ss = classeur();
  const f = ss.getSheetByName('Lisez-moi') || ss.insertSheet('Lisez-moi', 0);
  f.clear();
  const code = props().getProperty('CODE_FAMILLE');
  const lignesTxt = [
    ['🌺 Tour de famille'],
    [''],
    ['Code de la famille', code],
    ['Partage le lien de l’application SANS le code. Donne le code à part (de vive voix, ou en message à chaque personne) : chacune le tape une seule fois. S’il circule trop : menu 🌺 Tour de famille > Changer le code.'],
    [''],
    ['Ce classeur est la base de données de l’application. Ne le partagez avec personne.'],
    ['Ne modifiez pas les feuilles à la main : passez par l’application (tout est noté dans la feuille « journal »).'],
    ['Une copie complète est faite chaque nuit dans le dossier Drive « ' + DOSSIER_SAUVEGARDES + ' ».'],
    ['Pour télécharger : Fichier > Télécharger > Microsoft Excel.'],
  ];
  lignesTxt.forEach((l, i) => f.getRange(i + 1, 1, 1, l.length).setValues([l]));
  f.getRange(1, 1).setFontSize(18).setFontWeight('bold');
  f.getRange(3, 1, 1, 2).setFontWeight('bold').setFontSize(14);
  f.setColumnWidth(1, 220);
}

/** Copie complète du classeur dans Drive (chaque nuit). Garde 60 jours de copies, et la copie du 1er de chaque mois pour toujours. */
export function sauvegarde() {
  const ss = classeur();
  const it = DriveApp.getFoldersByName(DOSSIER_SAUVEGARDES);
  const dossier = it.hasNext() ? it.next() : DriveApp.createFolder(DOSSIER_SAUVEGARDES);
  const jour = Utilities.formatDate(new Date(), 'Africa/Dakar', 'yyyy-MM-dd');
  DriveApp.getFileById(ss.getId()).makeCopy('Sauvegarde tour de famille ' + jour, dossier);
  const limite = Date.now() - 60 * 24 * 3600 * 1000;
  const fichiers = dossier.getFiles();
  while (fichiers.hasNext()) {
    const fi = fichiers.next();
    const d = fi.getDateCreated();
    if (d.getTime() < limite && d.getDate() !== 1) fi.setTrashed(true);
  }
}

export function afficherCode() {
  alerte('Code de la famille : ' + (props().getProperty('CODE_FAMILLE') || '(lancez d’abord « Installer »)'));
}

/** Change le code de la famille (s'il a circulé trop loin). Chaque téléphone devra taper le nouveau code. */
export function nouveauCode() {
  props().setProperty('CODE_FAMILLE', genererCode());
  ecrireLisezMoi();
  afficherCode();
}

/** Si l'e-mail ou la question secrète sont perdus : seule la propriétaire du classeur peut enlever la double vérification. */
export function desactiverDoubleVerification() {
  const f = classeur().getSheetByName('codes');
  if (!f || f.getLastRow() < 2) return alerte('Aucun compte n’a la double vérification.');
  const n = f.getLastRow() - 1;
  const plage = f.getRange(2, 6, n, 3);
  const actifs = (plage.getValues() as unknown[][]).filter((r) => r[0]).length;
  plage.setValues(Array.from({ length: n }, () => ['', '', '']));
  alerte(
    actifs
      ? `Double vérification désactivée (${actifs} compte${actifs > 1 ? 's' : ''}). La connexion se fait de nouveau avec le numéro et le code à 4 chiffres ; tu peux la réactiver dans l’application (onglet Famille).`
      : 'Aucun compte n’avait la double vérification.',
  );
}

/** Menu : effacer les blocages « Trop d'essais ». */
export function debloquer() {
  const n = debloquerConnexions(stockageSheets());
  alerte(`C'est débloqué ✅ (${n} compte${n > 1 ? 's' : ''} du bureau). Tu peux te reconnecter tout de suite.`);
}

/** Menu : code à 4 chiffres oublié. */
export function nouveauCodeSecret() {
  const ui = SpreadsheetApp.getUi();
  const t = ui.prompt('Nouveau code secret', 'Numéro de téléphone du compte (ex. 77 123 45 67) :', ui.ButtonSet.OK_CANCEL);
  if (t.getSelectedButton() !== ui.Button.OK) return;
  const p = ui.prompt('Nouveau code secret', 'Nouveau code à 4 chiffres :', ui.ButtonSet.OK_CANCEL);
  if (p.getSelectedButton() !== ui.Button.OK) return;
  const r = nouveauCodeSecretDepuisClasseur(stockageSheets(), t.getResponseText(), p.getResponseText().trim());
  alerte(r.ok ? `Nouveau code enregistré ✅${r.nom ? ' pour ' + r.nom : ''}. La connexion est débloquée.` : r.message);
}

export function onOpen() {
  try {
    SpreadsheetApp.getUi()
      .createMenu('🌺 Tour de famille')
      .addItem('1. Installer', 'installer')
      .addItem('Afficher le code de la famille', 'afficherCode')
      .addItem('Sauvegarder maintenant', 'sauvegarde')
      .addSeparator()
      .addItem('Changer le code de la famille', 'nouveauCode')
      .addItem('Débloquer les connexions (trop d’essais)', 'debloquer')
      .addItem('Nouveau code secret (code oublié)', 'nouveauCodeSecret')
      .addItem('Désactiver la double vérification', 'desactiverDoubleVerification')
      .addToUi();
  } catch {
    /* ouvert hors du classeur */
  }
}

function alerte(msg: string) {
  try {
    SpreadsheetApp.getUi().alert(msg);
  } catch {
    /* lancé depuis l'éditeur : le message est dans le journal d'exécution */
  }
}
