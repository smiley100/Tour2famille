import { useEffect, useSyncExternalStore } from 'react';
import { backendActuel, backendMode } from './store';

/**
 * Photos (photo de famille) : gardées sur le téléphone pour s'afficher même sans réseau,
 * et rechargées seulement quand une nouvelle version existe.
 */
let meta: Record<string, string> = {};
const versions = new Map<string, number>();
const listeners = new Set<() => void>();
const enCours = new Set<string>();
const emit = () => listeners.forEach((l) => l());
const cleCache = (cle: string) => `tdf-photo-${backendMode()}-${cle}`;

function lireCache(cle: string): { maj: string; src: string } | null {
  try {
    return JSON.parse(localStorage.getItem(cleCache(cle)) || 'null');
  } catch {
    return null;
  }
}

function ecrireCache(cle: string, maj: string, src: string) {
  try {
    localStorage.setItem(cleCache(cle), JSON.stringify({ maj, src }));
  } catch {
    /* mémoire du téléphone pleine : la photo sera rechargée la prochaine fois */
  }
  versions.set(cle, (versions.get(cle) ?? 0) + 1);
  emit();
}

export function majPhotos(m: Record<string, string>) {
  meta = { ...m };
  emit();
}

// Les photos demandées en même temps (une liste de membres) partent en une seule demande
const aCharger = new Map<string, string>();
let minuterie: ReturnType<typeof setTimeout> | null = null;

function telecharger(cle: string, maj: string) {
  if (enCours.has(cle)) return;
  enCours.add(cle);
  aCharger.set(cle, maj);
  if (!minuterie) minuterie = setTimeout(() => void chargerLot(), 60);
}

async function chargerLot() {
  minuterie = null;
  const lot = [...aCharger.entries()].slice(0, 40);
  lot.forEach(([c]) => aCharger.delete(c));
  if (aCharger.size) minuterie = setTimeout(() => void chargerLot(), 60);
  const b = backendActuel();
  try {
    let res: Record<string, string | null>;
    if (b?.photosLot) res = await b.photosLot(lot.map(([c]) => c));
    else if (b?.photo) res = Object.fromEntries(await Promise.all(lot.map(async ([c]) => [c, await b.photo!(c)] as const)));
    else res = {};
    for (const [c, maj] of lot) if (res[c]) ecrireCache(c, maj, res[c]!);
  } catch {
    /* hors ligne : on réessaiera au prochain affichage */
  } finally {
    lot.forEach(([c]) => enCours.delete(c));
  }
}

/** Les dates des dernières versions de toutes les photos (pour savoir ce qui attend une validation). */
export function useMetaPhotos(): Record<string, string> {
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => meta,
  );
  return meta;
}

export async function proposerPhoto(membreId: string, donnees: string) {
  const b = backendActuel();
  if (!b?.proposerPhoto) throw new Error('Impossible d’envoyer la photo ici.');
  await b.proposerPhoto(membreId, donnees);
  const cle = 'proposition:' + membreId;
  const maj = new Date().toISOString();
  meta = { ...meta, [cle]: maj };
  ecrireCache(cle, maj, donnees);
}

export async function deciderPhoto(membreId: string, accepter: boolean) {
  const b = backendActuel();
  if (!b?.deciderPhoto) throw new Error('Impossible ici.');
  await b.deciderPhoto(membreId, accepter);
  const maj = new Date(Date.now() + 1).toISOString();
  meta = { ...meta, [(accepter ? 'membre:' : 'refus:') + membreId]: maj };
  if (accepter) {
    const src = lireCache('proposition:' + membreId)?.src;
    if (src) ecrireCache('membre:' + membreId, maj, src);
  }
  emit();
}

/** L'image à afficher (ou null s'il n'y a pas encore de photo). */
export function usePhoto(cle: string | null): string | null {
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => (cle ? `${meta[cle] ?? ''}|${versions.get(cle) ?? 0}` : ''),
  );
  const cache = cle ? lireCache(cle) : null;
  const attendue = cle ? meta[cle] : undefined;
  useEffect(() => {
    if (cle && attendue && cache?.maj !== attendue) telecharger(cle, attendue);
  }, [cle, attendue, cache?.maj]);
  return cache?.src ?? null;
}

export async function envoyerPhoto(cle: string, donnees: string) {
  const b = backendActuel();
  if (!b?.envoyerPhoto) throw new Error('Impossible d’envoyer la photo ici.');
  await b.envoyerPhoto(cle, donnees);
  const maj = new Date().toISOString();
  meta = { ...meta, [cle]: maj };
  ecrireCache(cle, maj, donnees);
}
