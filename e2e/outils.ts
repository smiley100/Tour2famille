import { expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { CODE_E2E, DONNEES_E2E } from '../playwright.config';

/** Les données du gardien local, telles qu'enregistrées (comme le classeur Google). */
export function classeur() {
  let texte = '{"data":{"comptes":[],"membres":[],"tours":[],"amendes":[],"presences":[],"cotisations":[]}}';
  try {
    texte = readFileSync(DONNEES_E2E, 'utf8');
  } catch {
    /* pas encore créé : le gardien n'a encore rien enregistré */
  }
  return JSON.parse(texte) as { data: { comptes: any[]; membres: any[]; tours: any[]; amendes: any[]; presences: any[]; cotisations: any[] } };
}

/** Aucune page blanche, aucun plantage, aucune erreur non affichée. */
export function surveiller(page: Page) {
  const erreurs: string[] = [];
  page.on('pageerror', (e) => erreurs.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error' && !/Failed to load resource|favicon/.test(m.text())) erreurs.push(m.text());
  });
  return {
    erreurs,
    async verifier() {
      await expect(page.getByText('Oups, cet écran a eu un problème')).toHaveCount(0);
      expect(erreurs, erreurs.join('\n')).toEqual([]);
    },
  };
}

export async function ouvrirLienFamille(page: Page) {
  await page.addInitScript(() => localStorage.setItem('tdf-ouverture', 'non'));
  await page.goto('./?famille=' + CODE_E2E);
}

export const panneau = (page: Page) => page.locator('.panneau').last();
