/**
 * Serveur local qui imite le script Google, pour essayer l'application sur un ordinateur.
 * npm run serveur  →  http://localhost:8787 (données dans dev-dist/donnees-locales.json)
 */
import http from 'node:http';
process.env.TDF_LOG_MAILS = '1'; // les codes « envoyés par e-mail » s'affichent dans la console
import { existsSync, readFileSync, writeFileSync, mkdirSync, renameSync } from 'node:fs';
import { traiter } from './core';
import { etatVide, stockageMemoire, type EtatMemoire } from './memoire';

const FICHIER = process.env.DONNEES ?? 'dev-dist/donnees-locales.json';
const PORT = Number(process.env.PORT ?? 8787);
const CODE = process.env.CODE_FAMILLE ?? 'WAXX-2027';

mkdirSync('dev-dist', { recursive: true });
const etat: EtatMemoire = existsSync(FICHIER) ? JSON.parse(readFileSync(FICHIER, 'utf8')) : etatVide(CODE);
etat.proprietes.CODE_FAMILLE = CODE;
// écriture en deux temps (fichier provisoire puis renommage) : on ne lit jamais un fichier à moitié écrit
const st = stockageMemoire(etat, () => {
  writeFileSync(FICHIER + '.tmp', JSON.stringify(etat, null, 1));
  renameSync(FICHIER + '.tmp', FICHIER);
});

http
  .createServer((req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Content-Type', 'application/json');
    if (req.method !== 'POST') return res.end(JSON.stringify({ ok: true, app: 'tour-de-famille (local)' }));
    let corps = '';
    req.on('data', (c) => (corps += c));
    req.on('end', () => {
      let r: unknown;
      try {
        r = traiter(JSON.parse(corps), st);
      } catch {
        r = { ok: false, erreur: 'requete', message: 'Demande illisible.' };
      }
      setTimeout(() => res.end(JSON.stringify(r)), Number(process.env.LATENCE ?? 300));
    });
  })
  .listen(PORT, () => console.log(`Gardien local sur http://localhost:${PORT} — code de la famille : ${CODE}`));
