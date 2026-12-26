import { expect, test, type Browser } from '@playwright/test';
import { CODE_E2E } from '../playwright.config';
import { classeur, ouvrirLienFamille, panneau, surveiller } from './outils';

/**
 * Le bureau, du premier jour à la validation des postes, sur deux téléphones.
 * Contient le parcours qui a révélé l'erreur « une membre simple devient administratrice ».
 */
test.describe.configure({ mode: 'serial' });

const NOMS = ['Aïcha Admin', 'Awa Diop', 'Fatou Sarr', 'Khady Fall'];
const membreId = (nom: string) => classeur().data.membres.find((m) => m.nom === nom)?.id;
const compteDe = (nom: string) => classeur().data.comptes.find((c) => c.membre_id === membreId(nom));
const admin = () => classeur().data.comptes.find((c) => c.est_admin);

async function telephone(browser: Browser) {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  return { page, garde: surveiller(page) };
}

let tel1: Awaited<ReturnType<typeof telephone>>;

test('le code de la famille n’est jamais dans le lien, ni envoyé ni gardé tel quel', async ({ browser }) => {
  const { page } = await telephone(browser);
  const envois: string[] = [];
  page.on('request', (r) => r.method() === 'POST' && envois.push(r.postData() ?? ''));
  await page.addInitScript(() => localStorage.setItem('tdf-ouverture', 'non'));
  // un ancien lien avec le code : il est effacé de la barre d'adresse et ne fait pas entrer
  await page.goto('./?famille=' + CODE_E2E);
  await expect(page.getByLabel('Code de la famille')).toBeVisible();
  expect(page.url()).not.toContain('famille=');
  // un mauvais code est refusé
  await page.getByLabel('Code de la famille').fill('ABCD-EFGH');
  await page.getByRole('button', { name: 'Entrer' }).click();
  await expect(page.getByText('Ce code ne correspond pas')).toBeVisible();
  // le bon code fait entrer
  await page.getByLabel('Code de la famille').fill(CODE_E2E.toLowerCase());
  await page.getByRole('button', { name: 'Entrer' }).click();
  await expect(page.getByLabel('Code de la famille')).toHaveCount(0);
  await expect.poll(() => envois.length).toBeGreaterThan(1);
  const brut = CODE_E2E.replace('-', '');
  const garde = await page.evaluate(() => JSON.stringify(localStorage));
  for (const t of [...envois, garde, page.url()]) {
    expect(t.toUpperCase()).not.toContain(CODE_E2E);
    expect(t.toUpperCase()).not.toContain(brut);
  }
  expect(envois.every((e) => /"empreinte":"[0-9a-f]{64}"/.test(e))).toBe(true);
  await page.context().close();
});

test('un téléphone de l’ancienne version (code gardé tel quel) passe à l’empreinte sans rien retaper', async ({ browser }) => {
  const { page } = await telephone(browser);
  await page.addInitScript((c) => {
    localStorage.setItem('tdf-ouverture', 'non');
    if (!sessionStorage.getItem('deja')) localStorage.setItem('tdf-code-famille', c);
    sessionStorage.setItem('deja', '1');
  }, CODE_E2E);
  await page.goto('./');
  await expect(page.getByRole('button', { name: 'Je regarde seulement' })).toBeVisible();
  const garde = await page.evaluate(() => ({ ancien: localStorage.getItem('tdf-code-famille'), cle: localStorage.getItem('tdf-cle-famille') }));
  expect(garde.ancien).toBeNull();
  expect(garde.cle).toMatch(/^[0-9a-f]{64}$/);
  await page.context().close();
});

test('la première personne inscrite devient administratrice et ajoute la famille', async ({ browser }) => {
  tel1 = await telephone(browser);
  const { page } = tel1;
  await ouvrirLienFamille(page);
  await page.getByRole('button', { name: 'Je regarde seulement' }).click();
  await page.getByRole('button', { name: 'Famille' }).click();
  await page.getByRole('button', { name: /Je fais partie du bureau/ }).click();
  await panneau(page).getByPlaceholder('Prénom et nom').fill(NOMS[0]);
  await panneau(page).getByPlaceholder('77 123 45 67').fill('77 100 00 01');
  await panneau(page).locator('input[type=password]').nth(0).fill('2580');
  await panneau(page).locator('input[type=password]').nth(1).fill('2580');
  await panneau(page).getByRole('button', { name: 'Créer mon compte' }).click();
  await expect.poll(() => classeur().data.comptes.length).toBe(1);
  expect(admin()).toMatchObject({ est_admin: true });

  await page.getByRole('button', { name: '+ Ajouter' }).click();
  for (const n of NOMS) {
    await panneau(page).locator('input').first().fill(n);
    await panneau(page).getByRole('button', { name: 'Ajouter', exact: true }).click();
    await expect(page.getByText(`${n} ajoutée`)).toBeVisible();
  }
  await panneau(page).locator('.fermer').click();
  await expect.poll(() => classeur().data.membres.length).toBe(NOMS.length);
  // un doublon de nom est refusé avec un message, pas en silence
  await page.getByRole('button', { name: '+ Ajouter' }).click();
  await panneau(page).locator('input').first().fill('awa diop');
  await panneau(page).getByRole('button', { name: 'Ajouter', exact: true }).click();
  await expect(page.getByText(/déjà une membre qui s'appelle/)).toBeVisible();
  await panneau(page).locator('.fermer').click();
  expect(classeur().data.membres.length).toBe(NOMS.length);

  // elle relie son compte à son nom
  await page.getByRole('button', { name: 'Choisir mon nom' }).click();
  await panneau(page).getByText(NOMS[0]).click();
  const oui = page.getByRole('button', { name: /Oui, c.est moi/ });
  if (await oui.count()) await oui.click();
  await expect.poll(() => admin()?.membre_id).toBe(membreId(NOMS[0]));
  await tel1.garde.verifier();
});

test("« Ce n'est pas moi » sur le téléphone de l'administratrice ne donne pas ses droits à une autre", async () => {
  const { page } = tel1;
  await page.getByRole('button', { name: /Ce n.est pas moi/ }).click();
  await panneau(page).getByText('Awa Diop').click();
  await expect(page.getByText(/est connecté au bureau/)).toBeVisible();
  await page.getByRole('button', { name: /déconnecter/i }).click();
  // le compte de l'administratrice reste à son nom, Awa n'a aucun compte
  await expect.poll(() => admin()?.membre_id).toBe(membreId(NOMS[0]));
  expect(compteDe('Awa Diop')).toBeUndefined();
  expect(classeur().data.comptes.filter((c) => c.est_admin)).toHaveLength(1);
  // et l'écran montre Awa comme simple membre
  await expect(page.locator('.carte').first()).toContainText('Awa Diop');
  await expect(page.locator('.carte').first()).not.toContainText(/Administratrice/);
  await expect(page.getByRole('button', { name: '+ Ajouter' })).toHaveCount(0);
  await tel1.garde.verifier();
});

test("une membre demande un poste depuis son téléphone : elle n'a aucun droit avant validation", async ({ browser }) => {
  const { page, garde } = await telephone(browser);
  await ouvrirLienFamille(page);
  await page.getByText('Fatou Sarr').click();
  const oui = page.getByRole('button', { name: /Oui, c.est moi|C'est moi/ });
  if (await oui.count()) await oui.first().click();
  await page.getByRole('button', { name: 'Famille' }).click();
  await page.getByRole('button', { name: /Je fais partie du bureau/ }).click();
  await panneau(page).getByRole('button', { name: 'Première fois' }).click();
  // son nom n'est jamais choisi d'avance (même si elle l'a touché sur ce téléphone) : elle le choisit
  await panneau(page).getByText('Fatou Sarr').click();
  await panneau(page).getByRole('button', { name: /Trésorerie/ }).click();
  await panneau(page).getByPlaceholder('77 123 45 67').fill('77 100 00 03');
  await panneau(page).locator('input[type=password]').nth(0).fill('1357');
  await panneau(page).locator('input[type=password]').nth(1).fill('1357');
  await panneau(page).getByRole('button', { name: 'Envoyer ma demande' }).click();
  await expect.poll(() => compteDe('Fatou Sarr')?.poste_demande).toBe('tresorerie');
  expect(compteDe('Fatou Sarr')).toMatchObject({ est_admin: false, poste: null, poste_valide: false });
  // pas de deuxième demande possible, pas de bouton d'écriture
  await expect(page.getByRole('button', { name: 'Demander un poste' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: '+ Ajouter' })).toHaveCount(0);
  await garde.verifier();
});

test("l'administratrice se reconnecte et valide la trésorière comme titulaire", async () => {
  const { page } = tel1;
  await page.getByRole('button', { name: /Ce n.est pas moi/ }).click();
  await panneau(page).getByText(NOMS[0]).click();
  await page.getByRole('button', { name: /Je fais partie du bureau|Me connecter au bureau/ }).first().click();
  await panneau(page).getByPlaceholder('77 123 45 67').fill('771000001');
  await panneau(page).locator('input[type=password]').first().fill('2580');
  await panneau(page).getByRole('button', { name: 'Me connecter' }).click();
  await expect(page.getByRole('button', { name: '+ Ajouter' })).toBeVisible();
  await page.getByText(/à valider|en attente/i).first().scrollIntoViewIfNeeded();
  await page.getByRole('button', { name: /Titulaire/ }).first().click();
  await expect.poll(() => compteDe('Fatou Sarr')).toMatchObject({ poste: 'tresorerie', poste_valide: true, rang: 'titulaire', est_admin: false });
  await tel1.garde.verifier();
});

test('une modification faite hors ligne puis refusée par le serveur reste affichée (pas de refus silencieux)', async () => {
  const { page } = tel1;
  // pendant que ce téléphone est sans réseau, quelqu'un d'autre ajoute « Mariama Ba » depuis un autre téléphone
  await page.context().setOffline(true);
  const api = 'http://localhost:8788/';
  const post = (body: object) => fetch(api, { method: 'POST', body: JSON.stringify({ code: CODE_E2E, ...body }) }).then((r) => r.json());
  const { jeton } = await post({ action: 'connexion', telephone: '771000001', pin: '2580' });
  expect((await post({ action: 'ecrire', jeton, ops: [{ kind: 'insert', table: 'membres', row: { id: 'autre-tel', nom: 'Mariama Ba', date_entree: '2027-01-01' } }] })).resultats).toEqual([null]);
  // ce téléphone, sans le savoir, ajoute aussi « Mariama Ba »
  await page.getByRole('button', { name: '+ Ajouter' }).click();
  await panneau(page).locator('input').first().fill('Mariama Ba');
  await panneau(page).getByRole('button', { name: 'Ajouter', exact: true }).click();
  await panneau(page).locator('.fermer').click();
  await expect(page.getByText(/Hors ligne · 1 à envoyer/)).toBeVisible();
  // retour du réseau : le serveur refuse le doublon, et l'appli le montre jusqu'à ce qu'on le lise
  await page.context().setOffline(false);
  const bandeau = page.getByRole('alert').filter({ hasText: 'n’a pas été enregistrée' });
  await expect(bandeau).toBeVisible({ timeout: 20_000 });
  await expect(bandeau).toContainText(/déjà une membre qui s'appelle Mariama Ba/);
  expect(classeur().data.membres.filter((m) => m.nom === 'Mariama Ba')).toHaveLength(1);
  await page.reload();
  await expect(bandeau).toBeVisible();
  await bandeau.getByRole('button', { name: 'J’ai compris' }).click();
  await expect(bandeau).toHaveCount(0);
  await tel1.garde.verifier();
});

test('se connecter au bureau après avoir choisi un autre nom : on est son compte, pas le nom choisi', async ({ browser }) => {
  // un compte du bureau pas encore relié à un nom de la liste (comme celui de l'administratrice au début)
  const post = (body: object) => fetch('http://localhost:8788/', { method: 'POST', body: JSON.stringify({ code: CODE_E2E, ...body }) }).then((r) => r.json());
  expect(await post({ action: 'inscription', nom: 'Khady (compte)', membre_id: null, telephone: '77 100 00 04', pin: '4826', poste_demande: 'ambiance' })).toMatchObject({ ok: true });
  const { page, garde } = await telephone(browser);
  await ouvrirLienFamille(page);
  // sur ce téléphone, on touche d'abord le nom d'une autre (Awa)
  await page.getByText('Awa Diop').click();
  const oui = page.getByRole('button', { name: /Oui, c.est moi|C'est moi/ });
  if (await oui.count()) await oui.first().click();
  await page.getByRole('button', { name: 'Famille' }).click();
  await page.getByRole('button', { name: /Je fais partie du bureau/ }).click();
  await panneau(page).getByPlaceholder('77 123 45 67').fill('77 100 00 04');
  await panneau(page).locator('input[type=password]').first().fill('4826');
  await panneau(page).getByRole('button', { name: 'Me connecter' }).click();
  // la carte montre le compte connecté, pas « Awa Diop »
  const carte = page.locator('section.carte').filter({ hasText: 'Quitter l\'espace bureau' });
  await expect(carte).toContainText('Khady (compte)');
  await expect(carte).not.toContainText('Awa Diop');
  await expect(carte).toContainText(/pas encore relié à ton nom/);
  // elle relie son compte à son propre nom
  await carte.getByRole('button', { name: 'Choisir mon nom' }).click();
  await panneau(page).getByText('Khady Fall').click();
  await panneau(page).getByRole('button', { name: /Oui, c'est moi : Khady/ }).click();
  await expect.poll(() => classeur().data.comptes.find((c) => c.nom === 'Khady (compte)')?.membre_id).toBe(membreId('Khady Fall'));
  await expect(carte).toContainText('Khady Fall');
  expect(compteDe('Awa Diop')).toBeUndefined();
  await garde.verifier();
});
