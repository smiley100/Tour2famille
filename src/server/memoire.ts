/** Stockage en mémoire (ou dans un fichier JSON) : pour les tests et le serveur local de développement. */
import { createHash, createHmac, randomBytes } from 'node:crypto';
import { EMPTY_DATA, type Data, type JournalEntry, type TableName } from '../lib/types';
import { cleDe } from './schema';
import type { CodeSecret, Stockage } from './core';

export interface EtatMemoire {
  data: Data;
  codes: CodeSecret[];
  journal: JournalEntry[];
  version: number;
  proprietes: Record<string, string>;
  /** E-mails « envoyés » (tests et serveur local). */
  mails?: { a: string; sujet: string; texte: string }[];
  photos?: { cle: string; maj: string; donnees: string; auteur: string }[];
}

export function etatVide(codeFamille = 'TEST-1234'): EtatMemoire {
  return { data: structuredClone(EMPTY_DATA), codes: [], journal: [], version: 1, proprietes: { CODE_FAMILLE: codeFamille, SECRET: 'secret-de-test' } };
}

export function stockageMemoire(etat: EtatMemoire, apresEcriture?: () => void): Stockage {
  // un fichier d'une version précédente n'a pas les nouvelles tables : elles commencent vides
  etat.data = { ...structuredClone(EMPTY_DATA), ...etat.data };
  const echecs = new Map<string, number>();
  const cache = new Map<string, { v: string; fin: number }>();
  return {
    lire: () => structuredClone(etat.data),
    ecrire(table: TableName, lignes) {
      if (table === 'reglages') {
        etat.data.reglages = structuredClone(lignes[lignes.length - 1]) as unknown as Data['reglages'];
      } else {
        const list = etat.data[table] as unknown as Record<string, unknown>[];
        for (const l of lignes) {
          const i = list.findIndex((r) => cleDe(table, r) === cleDe(table, l));
          if (i >= 0) list[i] = structuredClone(l);
          else list.push(structuredClone(l));
        }
      }
      apresEcriture?.();
    },
    lireCodes: () => structuredClone(etat.codes),
    ecrireCode(c) {
      const i = etat.codes.findIndex((x) => x.compte_id === c.compte_id);
      if (i >= 0) etat.codes[i] = c;
      else etat.codes.push(c);
      apresEcriture?.();
    },
    journaliser(entrees) {
      for (const e of entrees) etat.journal.push({ id: etat.journal.length + 1, ...e });
      apresEcriture?.();
    },
    lireJournal: (tout) => [...etat.journal].reverse().slice(0, tout ? undefined : 500),
    version: () => String(etat.version),
    nouvelleVersion: () => String(++etat.version),
    propriete: (n) => etat.proprietes[n] ?? '',
    sha256: (s) => createHash('sha256').update(s).digest('hex'),
    hmac: (s, cle) => createHmac('sha256', cle).update(s).digest('hex'),
    echecs: (k) => echecs.get(k) ?? 0,
    noterEchec: (k, _duree?: number) => void echecs.set(k, (echecs.get(k) ?? 0) + 1),
    effacerEchecs: (k) => void echecs.delete(k),
    verrou: (fn) => fn(),
    maintenant: () => new Date().toISOString(),
    cacheLire(k) {
      const e = cache.get(k);
      return e && e.fin > Date.now() ? e.v : null;
    },
    cacheEcrire: (k, v, sec) => void cache.set(k, { v, fin: Date.now() + sec * 1000 }),
    cacheEffacer: (k) => void cache.delete(k),
    hasard: () => randomBytes(16).toString('hex'),
    lirePhotos() {
      const res: Record<string, string> = {};
      for (const p of etat.photos ?? []) if (!res[p.cle] || p.maj > res[p.cle]) res[p.cle] = p.maj;
      return res;
    },
    lirePhoto(cle) {
      const l = (etat.photos ?? []).filter((p) => p.cle === cle);
      return l.length ? l.reduce((a, b) => (b.maj >= a.maj ? b : a)).donnees : null;
    },
    ecrirePhoto(cle, donnees, maj, auteur) {
      (etat.photos ??= []).push({ cle, maj, donnees, auteur });
      apresEcriture?.();
    },
    envoyerMail(a, sujet, texte) {
      (etat.mails ??= []).push({ a, sujet, texte });
      if (process.env.TDF_LOG_MAILS) console.log(`📧 à ${a} : ${sujet}`);
    },
  };
}
