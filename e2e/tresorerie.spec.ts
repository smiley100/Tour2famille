import { expect, test, type Page } from '@playwright/test';
import { CODE_E2E } from '../playwright.config';
import { classeur, ouvrirLienFamille, panneau, surveiller } from './outils';

/**
 * L'argent et les amendes, au toucher, contre le vrai serveur local : la trésorière tient une séance
 * (retard, cotisations en espèces et par mobile money, amende réglée), compte l'argent, puis essaie de retirer
 * un paiement déjà compté ; l'amende « 2 absences » appliquée puis annulée d'elle-même par une permission.
 * Chaque fois : ce que montre l'écran ET ce qui est écrit dans le classeur.
 * (Toutes les combinaisons, sans navigateur : src/lib/argent.test.ts.)
 */
test.describe.configure({ mode: 'serial' });

const API = 'http://localhost:8788/';
const post = (body: object) => fetch(API, { method: 'POST', body: JSON.stringify({ code: CODE_E2E, ...body }) }).then((r) => r.json());
const d = () => classeur().data as Record<string, any[]> & ReturnType<typeof classeur>['data'];
const id = (nom: string) => d().membres.find((m) => m.nom === nom)!.id as string;
const aujourdhui = new Date().toISOString().slice(0, 10); // le serveur et l'appli sont à l'heure de Dakar (UTC)
const NOMS = ['Kas Ada', 'Kas Bea', 'Kas Cira', 'Kas Dia', 'Kas Ela', 'Kas Fifi'];
const TRES = { tel: '773000001', pin: '4826' };
let jetonAdmin = '';
const ecrire = async (ops: object[]) => {
  const r = await post({ action: 'ecrire', jeton: jetonAdmin, ops });
  expect(r.resultats, JSON.stringify(r)).toEqual(ops.map(() => null));
};

/** Deux tours terminés (Kas Fifi absente aux deux), et la séance d'aujourd'hui en cours. */
test.beforeAll(async () => {
  if (!d().comptes.some((c) => c.est_admin)) await post({ action: 'inscription', nom: 'Aïcha Admin', telephone: '771000001', pin: '2580' });
  jetonAdmin = (await post({ action: 'connexion', telephone: '771000001', pin: '2580' })).jeton;
  await ecrire(NOMS.filter((n) => !d().membres.some((m) => m.nom === n)).map((nom) => ({ kind: 'insert', table: 'membres', row: { id: 'kas-' + nom.slice(4).toLowerCase(), nom, date_entree: '2026-01-01' } })));
  await ecrire([{ kind: 'update', table: 'reglages', key: { id: 1 }, patch: { montant_cotisation: 2500, amende_absences: 1000 } }]);
  const ins = await post({ action: 'inscription', membre_id: id('Kas Ela'), telephone: TRES.tel, pin: TRES.pin, poste_demande: 'tresorerie' });
  expect(ins.ok, JSON.stringify(ins)).toBe(true);
  // (une autre spec a peut-être déjà une trésorière titulaire : Kas Ela est adjointe)
  const titulaire = d().comptes.some((c) => c.poste === 'tresorerie' && c.poste_valide && c.rang === 'titulaire');
  await ecrire([{ kind: 'update', table: 'comptes', key: { id: ins.compteId }, patch: { poste: 'tresorerie', poste_valide: true, rang: titulaire ? 'adjoint' : 'titulaire' } }]);

  const n = Math.max(0, ...d().tours.map((t) => t.numero));
  const tour = (k: string, i: number, date: string, h1: string, h2: string) => ({ kind: 'insert', table: 'tours', row: { id: k, numero: n + i, date, heure_debut: '00:00', hote_1: id(h1), hote_2: id(h2) } });
  await ecrire([tour('kas-t1', 1, '2026-11-01', 'Kas Ada', 'Kas Bea'), tour('kas-t2', 2, '2026-12-01', 'Kas Cira', 'Kas Dia'), tour('kas-t3', 3, aujourdhui, 'Kas Bea', 'Kas Dia')]);
  // les autres familles des autres specs : présentes ou non, peu importe ; ici, seule Kas Fifi est absente
  for (const t of ['kas-t1', 'kas-t2']) {
    const tt = d().tours.find((x) => x.id === t)!;
    const ops: object[] = [{ kind: 'rpc', fn: 'commencer_seance', args: { p_tour: t } }];
    for (const m of d().membres.filter((x) => x.active && x.id !== tt.hote_1 && x.id !== tt.hote_2)) {
      const absente = m.nom === 'Kas Fifi';
      ops.push({ kind: 'upsert', table: 'presences', row: { tour_id: t, membre_id: m.id, statut: absente ? 'absente' : 'presente', heure_arrivee: absente ? null : '00:00' } });
      if (!absente) ops.push({ kind: 'upsert', table: 'cotisations', row: { tour_id: t, membre_id: m.id, montant: 2500, payee: true, moyen: 'especes', date_paiement: tt.date + 'T12:00:00.000Z' } });
    }
    ops.push({ kind: 'rpc', fn: 'terminer_tour', args: { p_tour: t } });
    await ecrire(ops);
  }
  await ecrire([{ kind: 'rpc', fn: 'commencer_seance', args: { p_tour: 'kas-t3' } }]);
});

async function tresoriere(page: Page) {
  await ouvrirLienFamille(page);
  await page.getByRole('button', { name: 'Je regarde seulement' }).click();
  await page.getByRole('button', { name: 'Famille', exact: true }).click();
  await page.getByRole('button', { name: /Je fais partie du bureau/ }).click();
  await panneau(page).getByPlaceholder('77 123 45 67').fill(TRES.tel);
  await panneau(page).locator('input[type=password]').first().fill(TRES.pin);
  await panneau(page).getByRole('button', { name: 'Me connecter' }).click();
  await expect(page.getByRole('button', { name: "Quitter l'espace bureau" })).toBeVisible();
}
const ligne = (page: Page, nom: string) => page.locator('.seance-ligne').filter({ hasText: nom });

test('séance : retard, cotisation en espèces et par mobile money, amende réglée ; le comptage tombe juste ; un paiement compté ne se retire plus', async ({ page }) => {
  const garde = surveiller(page);
  await tresoriere(page);
  await page.goto('./#/seance/kas-t3');
  // le secrétariat note l'arrivée de Kas Ada à 00:40 (la séance commençait à 00:00) : 40 minutes, 2ᵉ palier
  await ecrire([{ kind: 'upsert', table: 'presences', row: { tour_id: 'kas-t3', membre_id: id('Kas Ada'), statut: 'presente', heure_arrivee: '00:40' } }]);
  const retard = 500;
  const amendeAda = () => d().amendes.find((a) => a.tour_id === 'kas-t3' && a.membre_id === id('Kas Ada') && a.type === 'retard' && !a.annulee);
  expect(amendeAda()?.montant).toBe(retard);
  await page.reload();
  await expect(ligne(page, 'Kas Ada')).toContainText(/Là ✓ à 0h40 · retard 500\sFCFA/);
  // la trésorière ne note pas les présences (c'est le secrétariat)
  await expect(ligne(page, 'Kas Cira').getByRole('button', { name: 'Là ✓' })).toHaveCount(0);
  // les hôtes ne cotisent pas et ne sont pas en retard
  for (const h of ['Kas Bea', 'Kas Dia']) await expect(ligne(page, h).getByRole('button', { name: /A cotisé|a cotisé/ })).toHaveCount(0);

  await ligne(page, 'Kas Ada').getByRole('button', { name: /a cotisé en espèces/ }).click();
  await ligne(page, 'Kas Cira').getByRole('button', { name: /par mobile money/ }).click();
  const cot = (nom: string) => d().cotisations.find((c) => c.tour_id === 'kas-t3' && c.membre_id === id(nom));
  await expect.poll(() => [cot('Kas Ada')?.moyen, cot('Kas Ada')?.montant, cot('Kas Cira')?.moyen]).toEqual(['especes', 2500, 'mobile_money']);
  expect(cot('Kas Ada').date_paiement.slice(0, 10)).toBe(aujourdhui);

  // l'amende de retard, réglée en espèces (onglet Caisse → Amendes)
  await page.goto('./#/caisse/amendes');
  const am = page.locator('.ligne').filter({ hasText: 'Kas Ada' }).filter({ hasText: /Retard/ });
  await am.getByRole('button', { name: /💵 Payée/ }).click();
  await expect.poll(() => [amendeAda()?.payee, amendeAda()?.moyen]).toEqual([true, 'especes']);

  // le comptage : espèces = la cotisation de Kas Ada (+ l'amende) ; mobile money = celle de Kas Cira
  await page.goto('./#/caisse');
  await page.getByRole('button', { name: /Compter l'argent · tour n°/ }).click();
  const p = panneau(page);
  const esp = 2500 + retard;
  await expect(p.locator('.comptage-ligne').filter({ hasText: 'Espèces attendues' })).toContainText(new RegExp(`${esp.toLocaleString('fr-FR').replace(/\s/g, '\\s')}\\sFCFA`));
  await expect(p.locator('.comptage-ligne').filter({ hasText: 'Mobile money attendu' })).toContainText(/2\s500\sFCFA/);
  await expect(p).toContainText(/Kas Cira \(2\s500\sFCFA\)/);
  await expect(p.locator('.comptage-ligne').filter({ hasText: 'À remettre aux hôtes' })).toContainText(/5\s000\sFCFA/);
  // il manque 1 000 en espèces : l'appli le dit ; puis on recompte juste
  const champs = p.locator('input[inputmode=numeric]');
  await champs.nth(0).fill(String(esp - 1000));
  await expect(p).toContainText(/manque/i);
  await champs.nth(0).fill(String(esp));
  await champs.nth(1).fill('2500');
  await p.getByRole('button', { name: 'Enregistrer ce comptage' }).click();
  await expect.poll(() => (d().comptages ?? []).filter((c: any) => c.tour_id === 'kas-t3').map((c: any) => [c.montant_especes_attendu, c.montant_especes_compte, c.montant_mobile_attendu, c.montant_mobile_compte])).toEqual([[esp, esp, 2500, 2500]]);

  // retirer la cotisation déjà comptée : refusé, avec la raison ; rien ne change dans le classeur
  await page.goto('./#/seance/kas-t3');
  await ligne(page, 'Kas Ada').getByRole('button', { name: /💵 A cotisé ✓/ }).click();
  await panneau(page).getByRole('button', { name: /Retirer : elle n'a pas payé/ }).click();
  await expect(page.getByText(/déjà dans le comptage de la séance/)).toBeVisible();
  await page.waitForTimeout(500);
  expect(cot('Kas Ada')).toMatchObject({ payee: true, montant: 2500, moyen: 'especes' });
  // le serveur refuse aussi, même en passant outre l'écran ; l'administratrice, elle, peut (c'est noté au journal)
  const { jeton } = await post({ action: 'connexion', telephone: TRES.tel, pin: TRES.pin });
  const r = await post({ action: 'ecrire', jeton, ops: [{ kind: 'update', table: 'cotisations', key: { tour_id: 'kas-t3', membre_id: id('Kas Cira') }, patch: { payee: false } }] });
  expect(r.resultats[0]).toMatch(/déjà dans le comptage de la séance/);
  expect(cot('Kas Cira').payee).toBe(true);
  await garde.verifier();
});

test('amende « 2 absences » : la trésorière l’applique ; la permission acceptée ensuite l’annule d’elle-même', async ({ page }) => {
  const garde = surveiller(page);
  await tresoriere(page);
  await page.goto('./#/caisse');
  const cas = page.locator('.ligne').filter({ hasText: 'Kas Fifi' }).filter({ hasText: 'sans permission acceptée' });
  await expect(cas).toBeVisible();
  await cas.getByRole('button', { name: /Appliquer l'amende \(1\s000\sFCFA\)/ }).click();
  const amende = () => d().amendes.find((a) => a.membre_id === id('Kas Fifi') && a.type === 'absences');
  await expect.poll(() => amende() && [amende().montant, amende().tour_id, amende().annulee]).toEqual([1000, 'kas-t2', false]);
  await expect(cas).toHaveCount(0);

  // Kas Fifi avait demandé une permission pour le tour du 1er novembre ; la trésorière l'accepte
  await ecrire([{ kind: 'insert', table: 'demandes', row: { id: 'kas-perm', membre_id: id('Kas Fifi'), type: 'permission', tours: ['kas-t1'], motif: 'Voyage à Thiès' } }]);
  await page.goto('./#/caisse/demandes');
  await page.locator('.ligne').filter({ hasText: 'Kas Fifi' }).filter({ hasText: 'Voyage à Thiès' }).getByRole('button', { name: 'Accepter' }).click();
  await expect.poll(() => d().demandes.find((x: any) => x.id === 'kas-perm')?.statut).toBe('acceptee');
  await expect.poll(() => [amende().annulee, amende().payee]).toEqual([true, false]);
  expect(amende().motif_annulation).toMatch(/ne s’applique plus/);
  // et elle n'est plus à confirmer, ni comptée dans ce qu'elle doit
  await page.goto('./#/caisse/amendes');
  await expect(page.locator('.ligne').filter({ hasText: 'Kas Fifi' }).filter({ hasText: /absences/ })).toContainText('Annulée');
  await garde.verifier();
});

test("la cotisation d'une personne arrivée après le tour est refusée par le serveur", async () => {
  await ecrire([{ kind: 'insert', table: 'membres', row: { id: 'kas-gaby', nom: 'Kas Gaby', date_entree: '2026-12-10' } }]);
  const r = await post({ action: 'ecrire', jeton: jetonAdmin, ops: [{ kind: 'upsert', table: 'cotisations', row: { tour_id: 'kas-t2', membre_id: 'kas-gaby', montant: 2500, payee: true, moyen: 'especes', date_paiement: '2026-12-01T12:00:00.000Z' } }] });
  expect(r.resultats[0]).toMatch(/ne faisait pas partie de la famille le jour du tour/);
});
