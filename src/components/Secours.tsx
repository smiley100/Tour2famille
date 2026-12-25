import { Component, type ErrorInfo, type ReactNode } from 'react';
import { toast } from '../data/toast';

/**
 * Filet de sécurité : si un écran plante, on n'affiche pas une page blanche.
 * On explique, on rassure (les données sont gardées) et on propose de recharger.
 */
export class Secours extends Component<{ children: ReactNode }, { erreur: Error | null }> {
  state = { erreur: null as Error | null };

  static getDerivedStateFromError(erreur: Error) {
    return { erreur };
  }

  componentDidCatch(erreur: Error, info: ErrorInfo) {
    console.error('Écran en erreur', erreur, info.componentStack);
    noterErreur(erreur.message);
  }

  render() {
    if (!this.state.erreur) return this.props.children;
    return (
      <div className="ecran-secours" role="alert">
        <div style={{ fontSize: '3rem' }}>🌺</div>
        <h1>Oups, cet écran a eu un problème</h1>
        <p>Tes données ne sont pas perdues : tout ce qui a été coché est gardé sur ce téléphone et sur le serveur.</p>
        <button className="btn btn-primaire" onClick={() => location.reload()}>
          Recharger l’appli
        </button>
        <button
          className="btn btn-fantome"
          onClick={() => {
            location.hash = '#/';
            this.setState({ erreur: null });
          }}
        >
          Revenir à l’accueil
        </button>
        <p className="texte-doux petit">Si ça recommence, dis à l’administratrice ce que tu faisais. Détail : {this.state.erreur.message}</p>
      </div>
    );
  }
}

/** Les dernières erreurs, gardées sur le téléphone pour aider à comprendre (sans données personnelles). */
export function noterErreur(message: string) {
  try {
    const l = JSON.parse(localStorage.getItem('tdf-erreurs') || '[]') as { at: string; message: string }[];
    l.unshift({ at: new Date().toISOString(), message: String(message).slice(0, 300) });
    localStorage.setItem('tdf-erreurs', JSON.stringify(l.slice(0, 20)));
  } catch {
    /* rien à faire : c'est seulement une aide au diagnostic */
  }
}

/** Les erreurs hors écran (promesses oubliées, scripts) : on prévient au lieu de se taire. */
export function surveillerErreurs() {
  let dernier = 0;
  const signaler = (message: string) => {
    noterErreur(message);
    if (Date.now() - dernier < 5000) return;
    dernier = Date.now();
    toast('Quelque chose n’a pas marché. Réessaie ; si ça recommence, préviens l’administratrice.', 'error', undefined, 6000);
  };
  window.addEventListener('error', (e) => {
    if (e.message?.includes('ResizeObserver')) return; // bruit sans conséquence des navigateurs
    signaler(e.message);
  });
  window.addEventListener('unhandledrejection', (e) => signaler(String((e.reason as Error)?.message ?? e.reason)));
}
