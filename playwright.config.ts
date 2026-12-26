import { defineConfig, devices } from '@playwright/test';

/**
 * Parcours dans un vrai navigateur (téléphone), contre le gardien local (mêmes règles que le script Google).
 * npm run e2e
 */
export const CODE_E2E = 'TEST-2027';
export const DONNEES_E2E = 'dev-dist/e2e.json';

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: false,
  workers: 1,
  // pas de nouvel essai : un test qui échoue « parfois » est un vrai problème à corriger
  retries: 0,
  timeout: 60_000,
  reporter: process.env.CI ? [['list'], ['github']] : 'list',
  use: {
    ...devices['Pixel 7'],
    baseURL: 'http://localhost:4174/',
    serviceWorkers: 'block',
    locale: 'fr-FR',
    timezoneId: 'Africa/Dakar',
    trace: 'off',
  },
  webServer: [
    {
      command: `node -e "require('fs').rmSync('${DONNEES_E2E}',{force:true})" && node scripts/serveur-local.mjs`,
      url: 'http://localhost:8788/',
      env: { PORT: '8788', LATENCE: '0', CODE_FAMILLE: CODE_E2E, DONNEES: DONNEES_E2E },
      reuseExistingServer: false,
    },
    {
      command: 'npx vite build --outDir dist-e2e --emptyOutDir && npx vite preview --outDir dist-e2e --port 4174 --strictPort',
      url: 'http://localhost:4174/',
      env: { VITE_API_URL: 'http://localhost:8788' },
      reuseExistingServer: false,
      timeout: 120_000,
    },
  ],
});
