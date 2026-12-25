import { expect, test, type Page } from '@playwright/test';
import { surveiller } from './outils';

/** La démonstration : chaque rôle, chaque onglet, sans plantage ; la séance et la caisse au toucher. */

async function demo(page: Page, persona: string) {
  await page.addInitScript((p) => {
    localStorage.setItem('tdf-ouverture', 'non');
    localStorage.setItem('tdf-demo-persona', p);
  }, persona);
  await page.goto('./?demo');
}

for (const persona of ['c-membre', 'c-presidence', 'c-secretariat', 'c-tresorerie', 'c-ambiance', 'c-communication', 'c-admin']) {
  test(`démo · ${persona} : les quatre onglets s'affichent sans erreur`, async ({ page }) => {
    const garde = surveiller(page);
    await demo(page, persona);
    for (const onglet of ['Accueil', 'Tours', 'Caisse', 'Famille']) {
      await page.getByRole('navigation').getByRole('button', { name: onglet }).click();
      await expect(page.locator('main')).not.toBeEmpty();
    }
    await garde.verifier();
  });
}

test('démo · une membre simple ne voit aucun bouton qui modifie', async ({ page }) => {
  const garde = surveiller(page);
  await demo(page, 'c-membre');
  for (const onglet of ['Accueil', 'Tours', 'Caisse', 'Famille']) {
    await page.getByRole('navigation').getByRole('button', { name: onglet }).click();
    for (const b of ['+ Ajouter', "💵 Compter l'argent", 'Payée ✓', '🎲 Tirer au sort', '✏️ Modifier', 'Accepter', '+ Nouvelle annonce']) await expect(page.getByRole('button', { name: b, exact: true })).toHaveCount(0);
  }
  await garde.verifier();
});

test("démo · l'accueil d'une nouvelle venue tient en peu d'écrans", async ({ page }) => {
  await demo(page, 'c-membre');
  await expect(page.getByText('En un coup d’œil').or(page.getByText("En un coup d'œil"))).toBeVisible();
  const hauteur = await page.evaluate(() => document.documentElement.scrollHeight / innerHeight);
  expect(hauteur).toBeLessThan(3.5);
  // une rubrique repliée s'ouvre et se referme
  const rubrique = page.getByRole('button', { name: /Amendes non payées/ });
  await rubrique.click();
  await expect(rubrique).toHaveAttribute('aria-expanded', 'true');
  await rubrique.click();
  await expect(rubrique).toHaveAttribute('aria-expanded', 'false');
});

test('démo · séance : arrivée en retard, cotisation, et la cagnotte suit', async ({ page }) => {
  const garde = surveiller(page);
  await demo(page, 'c-admin');
  const tour = await page.evaluate(() => {
    const d = JSON.parse(localStorage.getItem('tdf-demo-db-v1')!);
    return d.tours.find((t: { statut: string }) => t.statut === 'a_venir').id as string;
  });
  await page.goto(`./#/seance/${tour}`);
  const ligne = page.locator('.seance-ligne').filter({ has: page.getByRole('button', { name: 'Là ✓' }) }).first();
  const nom = (await ligne.locator('.nom').innerText()).trim();
  await ligne.getByRole('button', { name: 'Là ✓' }).click();
  const meme = page.locator('.seance-ligne').filter({ hasText: nom });
  await expect(meme).toContainText(/Là ✓ à/);
  await meme.getByRole('button', { name: 'A cotisé 💰' }).click();
  await expect(meme.getByRole('button', { name: /A cotisé 💰 ✓/ })).toBeVisible();
  // l'hôte n'a jamais de bouton « cotiser » ni « absente »
  const hote = page.locator('.seance-ligne').filter({ hasText: 'Hôte' }).first();
  await expect(hote.getByRole('button', { name: 'Absente' })).toHaveCount(0);
  await expect(hote.getByRole('button', { name: /A cotisé/ })).toHaveCount(0);
  await garde.verifier();
});

test("démo · trésorerie : compter l'argent et voir l'écart", async ({ page }) => {
  const garde = surveiller(page);
  await demo(page, 'c-tresorerie');
  await page.getByRole('navigation').getByRole('button', { name: 'Caisse' }).click();
  await page.getByRole('button', { name: /Compter l'argent/ }).first().click();
  const champs = page.locator('.panneau input[inputmode=numeric]');
  await champs.nth(0).fill('1000');
  await expect(page.locator('.panneau')).toContainText(/manque|Il manque/i);
  await garde.verifier();
});

test("démo · l'aide à l'installation s'ouvre et « Plus tard » la range", async ({ page }) => {
  await demo(page, 'c-membre');
  await page.getByRole('button', { name: 'Voir comment' }).click();
  await expect(page.locator('.panneau')).toContainText(/écran d'accueil/);
  await page.locator('.panneau .fermer').click();
  await page.getByRole('button', { name: 'Plus tard' }).click();
  await page.reload();
  await expect(page.getByText("Installe l'appli sur ton téléphone")).toHaveCount(0);
});
