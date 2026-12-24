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

async function telecharger(cle: string, maj: string) {
  const b = backendActuel();
  if (!b?.photo || enCours.has(cle)) return;
  enCours.add(cle);
  try {
    const src = await b.photo(cle);
    if (src) ecrireCache(cle, maj, src);
  } catch {
    /* hors ligne : on réessaiera */
  } finally {
    enCours.delete(cle);
  }
}

/** L'image à afficher (ou null s'il n'y a pas encore de photo). */
export function usePhoto(cle: string): string | null {
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => `${meta[cle] ?? ''}|${versions.get(cle) ?? 0}`,
  );
  const cache = lireCache(cle);
  const attendue = meta[cle];
  useEffect(() => {
    if (attendue && cache?.maj !== attendue) void telecharger(cle, attendue);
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
