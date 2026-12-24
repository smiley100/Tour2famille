// Assemble le « gardien » (src/server) en un seul fichier à coller dans Google Apps Script.
// Usage : npm run build:script  →  apps-script/Code.gs
import { build } from 'esbuild';
import { writeFileSync } from 'node:fs';

const res = await build({
  entryPoints: ['src/server/appsscript.ts'],
  bundle: true,
  format: 'iife',
  globalName: 'TDF',
  target: 'es2019',
  platform: 'neutral',
  charset: 'utf8',
  legalComments: 'none',
  write: false,
});

const entete = `/**
 * 🌺 Tour de famille : le « gardien » du classeur Google Sheets.
 *
 * NE PAS MODIFIER À LA MAIN : ce fichier est fabriqué par « npm run build:script »
 * à partir de src/server/ (les mêmes règles que l'application, testées).
 *
 * Installation : voir le README (Extensions > Apps Script, coller ce fichier, menu « Tour de famille > Installer »).
 */
`;

const points = `
// Fonctions appelées par Google (application Web, menu, sauvegarde quotidienne)
function doGet(e) { return TDF.doGet(e); }
function doPost(e) { return TDF.doPost(e); }
function onOpen() { return TDF.onOpen(); }
function installer() { return TDF.installer(); }
function sauvegarde() { return TDF.sauvegarde(); }
function afficherCode() { return TDF.afficherCode(); }
function nouveauCode() { return TDF.nouveauCode(); }
function desactiverDoubleVerification() { return TDF.desactiverDoubleVerification(); }
function debloquer() { return TDF.debloquer(); }
function nouveauCodeSecret() { return TDF.nouveauCodeSecret(); }
`;

writeFileSync('apps-script/Code.gs', entete + res.outputFiles[0].text + points);
writeFileSync(
  'apps-script/appsscript.json',
  JSON.stringify(
    {
      timeZone: 'Africa/Dakar',
      runtimeVersion: 'V8',
      exceptionLogging: 'STACKDRIVER',
      webapp: { executeAs: 'USER_DEPLOYING', access: 'ANYONE_ANONYMOUS' },
    },
    null,
    2,
  ) + '\n',
);
console.log('apps-script/Code.gs prêt (' + Math.round(res.outputFiles[0].text.length / 1024) + ' Ko)');
