// Lance le gardien en local (imitation du script Google) : npm run serveur
import { build } from 'esbuild';
await build({ entryPoints: ['src/server/local.ts'], bundle: true, platform: 'node', format: 'esm', outfile: 'dev-dist/serveur.mjs', logLevel: 'warning' });
await import('../dev-dist/serveur.mjs');
