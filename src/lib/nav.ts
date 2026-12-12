import { useEffect, useState } from 'react';

export type Onglet = 'accueil' | 'tours' | 'caisse' | 'famille';

export interface Route {
  onglet: Onglet;
  tour?: string; // fiche d'un tour
  seance?: string; // écran de séance
  vue?: string; // sous-vue (ex. caisse/amendes)
}

export function lireRoute(hash = location.hash): Route {
  const [, a, b] = hash.replace(/^#\/?/, '#/').split('/');
  if (a === 'seance' && b) return { onglet: 'tours', seance: b };
  if (a === 'tours' && b) return { onglet: 'tours', tour: b };
  if (a === 'tours') return { onglet: 'tours' };
  if (a === 'caisse') return { onglet: 'caisse', vue: b };
  if (a === 'famille') return { onglet: 'famille' };
  return { onglet: 'accueil' };
}

export function aller(chemin: string) {
  const h = '#/' + chemin.replace(/^\//, '');
  if (location.hash !== h) location.hash = h;
  window.scrollTo({ top: 0 });
}


export function useRoute(): Route {
  const [r, setR] = useState(lireRoute());
  useEffect(() => {
    const on = () => setR(lireRoute());
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return r;
}
