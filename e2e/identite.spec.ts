import { expect, test, type Browser, type Page } from '@playwright/test';
import { CODE_E2E } from '../playwright.config';
import { classeur, ouvrirLienFamille, panneau, surveiller } from './outils';

/**
 * « Qui suis-je sur ce téléphone ? », au toucher, contre le vrai serveur local : chaque combinaison du nom touché
 * sur le téléphone et du compte du bureau, chaque action (connexion, inscription, « Ce n'est pas moi »,
 * « Choisir mon nom », déconnexion, fin de session, rechargement). Pour chacune : le nom affiché, les droits,
 * et ce qui est écrit dans le classeur. (La même chose, sans navigateur et pour toutes les combinaisons :
 * src/lib/identite.test.ts.)
 */
test.describe.configure({ mode: 'serial' });

const API = 'http://localhost:8788/';
const post = (body: object) => fetch(API, { method: 'POST', body: JSON.stringify({ code: CODE_E2E, ...body }) }).then((r) => r.json());
const NOMS = ['Ida Awa', 'Ida Binta', 'Ida Coumba', 'Ida Dior', 'Ida Eva', 'Ida Fanta', 'Ida Gnima'];
const idDe = (nom: string) => classeur().data.membres.find((m) => m.nom === nom)!.id;
const compte = (tel: string) => classeur().data.comptes.find((c) => (c.telephone ?? '').replace(/\D/g, '').endsWith(tel))!;
const TEL = { relie: '772000001', seule: '772000002', seule2: '772000003', admin: '771000001' };
let jetonAdmin = '';

/** Préparer : l'administratrice, les noms, un compte relié (poste validé) et deux comptes pas reliés. */
test.beforeAll(async () => {
  if (!classeur().data.comptes.some((c) => c.est_admin)) await post({ action: 'inscription', nom: 'Aïcha Admin', telephone: TEL.admin, pin: '2580' });
  jetonAdmin = (await post({ action: 'connexion', telephone: TEL.admin, pin: '2580' })).jeton;
  const manquants = NOMS.filter((n) => !classeur().data.membres.some((m) => m.nom === n));
  const ops = manquants.map((nom) => ({ kind: 'insert', table: 'membres', row: { id: 'id-' + nom.split(' ')[1].toLowerCase(), nom, date_entree: '2026-01-01' } }));
  if (ops.length) expect((await post({ action: 'ecrire', jeton: jetonAdmin, ops })).resultats.every((r: unknown) => r === null)).toBe(true);
  const inscrire = (tel: string, nom: string, poste: string) => post({ action: 'inscription', membre_id: idDe(nom), telephone: tel, pin: '4826', poste_demande: poste });
  expect(await inscrire(TEL.relie, 'Ida Binta', 'communication')).toMatchObject({ ok: true, admin: false });
  expect(await inscrire(TEL.seule, 'Ida Coumba', 'ambiance')).toMatchObject({ ok: true });
  expect(await inscrire(TEL.seule2, 'Ida Eva', 'ambiance')).toMatchObject({ ok: true });
  const ecrire = (op: object) => post({ action: 'ecrire', jeton: jetonAdmin, ops: [op] }).then((r) => r.resultats[0]);
  // Ida Binta : communication validée ; les deux autres : l'administratrice enlève le nom relié (compte « pas relié »)
  expect(await ecrire({ kind: 'update', table: 'comptes', key: { id: compte(TEL.relie).id }, patch: { poste: 'communication', poste_valide: true, rang: 'titulaire' } })).toBeNull();
  for (const t of [TEL.seule, TEL.seule2]) expect(await ecrire({ kind: 'update', table: 'comptes', key: { id: compte(t).id }, patch: { membre_id: null } })).toBeNull();
  expect(compte(TEL.seule).membre_id).toBeNull();
});

async function telephone(browser: Browser) {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  return { page, garde: surveiller(page) };
}
/** La carte « mon compte » de l'onglet Famille. */
const carte = (page: Page) => page.locator('section.carte').filter({ has: page.getByRole('button', { name: /Ce n’est pas moi|Choisir mon nom/ }) });
async function famille(page: Page) {
  await page.getByRole('button', { name: 'Famille', exact: true }).click();
  await expect(carte(page)).toBeVisible();
}
async function toucherNomAccueil(page: Page, nom: string) {
  await page.getByText(nom, { exact: true }).click();
  const oui = page.getByRole('button', { name: /Oui, c.est moi/ });
  if (await oui.count()) await oui.first().click();
}
async function connecter(page: Page, tel: string, pin = '4826') {
  await famille(page);
  await page.getByRole('button', { name: /Je fais partie du bureau/ }).click();
  await panneau(page).getByPlaceholder('77 123 45 67').fill(tel);
  await panneau(page).locator('input[type=password]').first().fill(pin);
  await panneau(page).getByRole('button', { name: 'Me connecter' }).click();
  await expect(page.getByRole('button', { name: "Quitter l'espace bureau" })).toBeVisible();
}
async function deconnecter(page: Page) {
  await page.getByRole('button', { name: "Quitter l'espace bureau" }).click();
}
const sansBureau = async (page: Page) => {
  await expect(page.getByRole('button', { name: "Quitter l'espace bureau" })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Je fais partie du bureau/ })).toBeVisible();
};

test('aucun nom touché → je touche le mien : c’est retenu, sans aucun droit, même après rechargement', async ({ browser }) => {
  const { page, garde } = await telephone(browser);
  await ouvrirLienFamille(page);
  await toucherNomAccueil(page, 'Ida Awa');
  await famille(page);
  await expect(carte(page)).toContainText('Ida Awa');
  await expect(carte(page)).toContainText('Membre');
  await sansBureau(page);
  await page.reload();
  await famille(page);
  await expect(carte(page)).toContainText('Ida Awa');
  await garde.verifier();
});

test('« je regarde seulement » → connexion au bureau → déconnexion : on est la personne du compte', async ({ browser }) => {
  const { page, garde } = await telephone(browser);
  await ouvrirLienFamille(page);
  await page.getByRole('button', { name: 'Je regarde seulement' }).click();
  await famille(page);
  await expect(carte(page)).toContainText('Visiteuse');
  await connecter(page, TEL.relie);
  await expect(carte(page)).toContainText('Ida Binta');
  await expect(carte(page)).toContainText(/Communication/);
  await deconnecter(page);
  await sansBureau(page);
  await expect(carte(page)).toContainText('Ida Binta');
  await expect(carte(page)).not.toContainText('Visiteuse');
  await garde.verifier();
});

test('le nom d’une AUTRE touché → connexion à un compte relié : on est le compte (après rechargement aussi), et ensuite', async ({ browser }) => {
  const { page, garde } = await telephone(browser);
  await ouvrirLienFamille(page);
  await toucherNomAccueil(page, 'Ida Awa');
  await connecter(page, TEL.relie);
  await expect(carte(page)).toContainText('Ida Binta');
  await expect(carte(page)).not.toContainText('Ida Awa');
  await page.reload();
  await famille(page);
  await expect(carte(page)).toContainText('Ida Binta');
  // l'Accueil dit bonjour à la bonne personne
  await page.getByRole('button', { name: 'Accueil', exact: true }).click();
  await expect(page.getByText(/Bonjour Ida/)).toContainText('Bonjour Ida');
  await expect(page.locator('header')).not.toContainText('Bonjour Ida Awa');
  await famille(page);
  await deconnecter(page);
  await expect(carte(page)).toContainText('Ida Binta'); // pas « Ida Awa » : ce téléphone est celui d'Ida Binta
  await garde.verifier();
});

test('le nom d’une autre touché → connexion à un compte PAS relié : on est le compte, et on relie son propre nom', async ({ browser }) => {
  const { page, garde } = await telephone(browser);
  await ouvrirLienFamille(page);
  await toucherNomAccueil(page, 'Ida Awa');
  await connecter(page, TEL.seule);
  await expect(carte(page)).not.toContainText('Ida Awa');
  await expect(carte(page)).toContainText(/pas encore relié à ton nom/);
  // depuis l'Accueil (« Qui es-tu ? ») : les noms qui ont déjà un compte ne se choisissent pas
  await page.getByRole('button', { name: 'Accueil', exact: true }).click();
  await page.getByRole('button', { name: 'Qui es-tu ?' }).click();
  await expect(panneau(page).getByRole('button', { name: /Ida Binta/ })).toBeDisabled();
  await expect(panneau(page).getByRole('button', { name: /Ida Binta/ })).toContainText('A déjà un compte');
  // son propre nom : on demande confirmation, puis le compte est relié dans le classeur
  await panneau(page).getByRole('button', { name: /Ida Coumba/ }).click();
  await expect(panneau(page)).toContainText('sera relié à Ida Coumba');
  await panneau(page).getByRole('button', { name: /Oui, c'est moi : Ida/ }).click();
  await expect.poll(() => compte(TEL.seule).membre_id).toBe(idDe('Ida Coumba'));
  await page.reload();
  await famille(page);
  await expect(carte(page)).toContainText('Ida Coumba');
  await expect(carte(page)).not.toContainText(/pas encore relié/);

  // « Ce n'est pas moi » → une autre : on demande ; « Annuler » ne change rien
  await carte(page).getByRole('button', { name: 'Ce n’est pas moi' }).click();
  await panneau(page).getByRole('button', { name: /Ida Dior/ }).click();
  await expect(panneau(page)).toContainText('on déconnecte le compte du bureau de ce téléphone');
  await panneau(page).getByRole('button', { name: 'Annuler' }).click();
  await expect(carte(page)).toContainText('Ida Coumba');
  await expect(page.getByRole('button', { name: "Quitter l'espace bureau" })).toBeVisible();
  // confirmer : le bureau est déconnecté, on est Ida Dior sans droits ; le compte reste relié à Ida Coumba
  await carte(page).getByRole('button', { name: 'Ce n’est pas moi' }).click();
  await panneau(page).getByRole('button', { name: /Ida Dior/ }).click();
  await panneau(page).getByRole('button', { name: 'Oui, déconnecter le bureau' }).click();
  await sansBureau(page);
  await expect(carte(page)).toContainText('Ida Dior');
  expect(compte(TEL.seule).membre_id).toBe(idDe('Ida Coumba'));
  // une fois relié, on ne se relie plus soi-même à un autre nom (le serveur refuse)
  const { jeton } = await post({ action: 'connexion', telephone: TEL.seule, pin: '4826' });
  expect((await post({ action: 'ecrire', jeton, ops: [{ kind: 'update', table: 'comptes', key: { id: compte(TEL.seule).id }, patch: { membre_id: idDe('Ida Gnima') } }] })).resultats[0]).toMatch(/seule l’administratrice/);
  await garde.verifier();
});

test('déconnexion d’un compte pas relié : on redemande « Qui es-tu ? », jamais le nom touché avant', async ({ browser }) => {
  const { page, garde } = await telephone(browser);
  await ouvrirLienFamille(page);
  await toucherNomAccueil(page, 'Ida Awa');
  await connecter(page, TEL.seule2);
  await deconnecter(page);
  await expect(page.getByRole('heading', { name: 'Qui es-tu ?' })).toBeVisible();
  await expect(page.getByText('Touche ton nom')).toBeVisible();
  await garde.verifier();
});

test('inscription au bureau : rien n’est rempli avec le nom touché ; on choisit le sien, jamais celui d’une autre', async ({ browser }) => {
  const { page, garde } = await telephone(browser);
  await ouvrirLienFamille(page);
  await toucherNomAccueil(page, 'Ida Awa');
  await famille(page);
  await page.getByRole('button', { name: /Je fais partie du bureau/ }).click();
  await panneau(page).getByRole('button', { name: 'Première fois' }).click();
  // ni nom ni numéro d'avance
  await expect(panneau(page).getByPlaceholder('77 123 45 67')).toHaveValue('');
  await expect(panneau(page).getByRole('button', { name: /Ida Awa/ })).toContainText("C'est moi");
  await expect(panneau(page).getByRole('button', { name: /Ida Binta/ })).toBeDisabled();
  await panneau(page).getByRole('button', { name: /Ida Fanta/ }).click();
  await panneau(page).getByRole('button', { name: /Ambiance/ }).click();
  await panneau(page).getByPlaceholder('77 123 45 67').fill('77 200 00 04');
  await panneau(page).locator('input[type=password]').nth(0).fill('9182');
  await panneau(page).locator('input[type=password]').nth(1).fill('9182');
  await panneau(page).getByRole('button', { name: 'Envoyer ma demande' }).click();
  await expect.poll(() => compte('772000004')?.membre_id).toBe(idDe('Ida Fanta'));
  expect(compte('772000004')).toMatchObject({ est_admin: false, poste_valide: false, poste_demande: 'ambiance' });
  await expect(carte(page)).toContainText('Ida Fanta');
  await expect(carte(page)).not.toContainText('Ida Awa');
  await garde.verifier();
});

test('session du bureau terminée : on redevient la personne du compte, sans aucun droit', async ({ browser }) => {
  const { page, garde } = await telephone(browser);
  await ouvrirLienFamille(page);
  await toucherNomAccueil(page, 'Ida Awa');
  await connecter(page, TEL.relie);
  // le jeton a expiré (comme au bout de 8 heures avec la double vérification)
  await page.evaluate(() => {
    const j = localStorage.getItem('tdf-jeton')!.split('.');
    localStorage.setItem('tdf-jeton', [j[0], String(Date.now() - 1000), j[2]].join('.'));
  });
  await page.reload();
  await famille(page);
  await sansBureau(page);
  await expect(carte(page)).toContainText('Ida Binta');
  await garde.verifier();
});

test('l’administratrice change le nom relié d’un compte : son téléphone suit', async ({ browser }) => {
  const { page, garde } = await telephone(browser);
  await ouvrirLienFamille(page);
  await page.getByRole('button', { name: 'Je regarde seulement' }).click();
  await connecter(page, TEL.seule);
  await expect(carte(page)).toContainText('Ida Coumba');
  const r = await post({ action: 'ecrire', jeton: jetonAdmin, ops: [{ kind: 'update', table: 'comptes', key: { id: compte(TEL.seule).id }, patch: { membre_id: idDe('Ida Gnima') } }] });
  expect(r.resultats).toEqual([null]);
  await page.reload();
  await famille(page);
  await expect(carte(page)).toContainText('Ida Gnima');
  await garde.verifier();
});

test('l’administratrice : pas de poste validé sans nom relié, pas de départ d’une responsable avec son poste', async ({ browser }) => {
  const { page, garde } = await telephone(browser);
  await ouvrirLienFamille(page);
  await page.getByRole('button', { name: 'Je regarde seulement' }).click();
  await connecter(page, TEL.admin, '2580');
  // la demande d'Ida Eva (compte pas relié) : les boutons de validation sont bloqués, avec la raison
  const demande = page.locator('.ligne').filter({ hasText: 'Ida Eva' }).filter({ hasText: 'Demande' });
  await expect(demande).toContainText(/Pas encore reliée à un nom : relie-la d'abord/);
  for (const b of await demande.getByRole('button', { name: /Titulaire|Adjointe|Remplaçante/ }).all()) await expect(b).toBeDisabled();
  // le serveur refuse aussi (si l'on passe outre l'écran)
  const r = await post({ action: 'ecrire', jeton: jetonAdmin, ops: [{ kind: 'update', table: 'comptes', key: { id: compte(TEL.seule2).id }, patch: { poste: 'ambiance', poste_valide: true, rang: 'titulaire' } }] });
  expect(r.resultats[0]).toMatch(/Relie d'abord le compte/);
  // désactiver Ida Binta, qui a un poste validé : refusé (sinon elle garderait ses droits)
  const r2 = await post({ action: 'ecrire', jeton: jetonAdmin, ops: [{ kind: 'update', table: 'membres', key: { id: idDe('Ida Binta') }, patch: { active: false, date_sortie: '2026-12-01' } }] });
  expect(r2.resultats[0]).toMatch(/Ida Binta a un poste au bureau : retire-le d'abord/);
  expect(classeur().data.membres.find((m) => m.nom === 'Ida Binta')!.active).toBe(true);
  // dans la liste des membres : le numéro d'inscription au bureau d'Ida Binta (rien n'était noté dans la liste)
  expect(classeur().data.membres.find((m) => m.nom === 'Ida Binta')!.telephone ?? null).toBeNull();
  const cherche = page.getByPlaceholder('🔍 Chercher un nom'); // (seulement quand la liste est longue)
  if (await cherche.count()) await cherche.first().fill('Ida Binta');
  const ligneBinta = page.locator('.ligne').filter({ hasText: 'Ida Binta' }).filter({ hasText: 'a un compte ✓' });
  await expect(ligneBinta).toContainText('772000001');
  await ligneBinta.getByRole('button', { name: 'Modifier Ida Binta' }).click();
  await expect(panneau(page)).toContainText("C'est le numéro de son inscription au bureau");
  await expect(panneau(page)).toContainText('772000001');
  await garde.verifier();
});

test('la démo ne reste pas collée : en rouvrant le lien, on est dans la vraie appli', async ({ browser }) => {
  const ctx = await browser.newContext();
  const demo = await ctx.newPage();
  await demo.addInitScript(() => localStorage.setItem('tdf-ouverture', 'non'));
  await demo.goto('./?demo');
  await expect(demo.getByText(/démonstration|Démo/i).first()).toBeVisible();
  await demo.reload();
  await expect(demo.getByText(/démonstration|Démo/i).first()).toBeVisible(); // le même onglet reste en démo
  // une ancienne version gardait la démo pour toujours sur le téléphone
  await demo.evaluate(() => localStorage.setItem('tdf-mode-demo', '1'));
  const vraie = await ctx.newPage();
  await vraie.goto('./');
  await expect(vraie.getByLabel('Code de la famille')).toBeVisible();
  await ctx.close();
});
