import { BackendError, type Backend } from './backend';
import { EMPTY_DATA, type Data, type JournalEntry, type Op, type Poste } from '../lib/types';

/**
 * Connexion au « gardien » : le script Google (Apps Script) installé sur le classeur Google Sheets.
 * L'adresse du script est fixée à la construction du site (VITE_API_URL).
 */
const API = (import.meta.env.VITE_API_URL as string | undefined)?.trim();
export const sheetsConfigured = !!API && (API.startsWith('https://') || API.startsWith('http://localhost'));

const K = { code: 'tdf-code-famille', jeton: 'tdf-jeton', compte: 'tdf-compte' };

export const session = {
  code: () => localStorage.getItem(K.code),
  setCode: (c: string) => localStorage.setItem(K.code, c.trim()),
  oublierCode: () => localStorage.removeItem(K.code),
  jeton: () => localStorage.getItem(K.jeton),
  /** Fin de la session du bureau (le jeton contient sa date d'expiration). */
  expiration: (): number | null => {
    const j = localStorage.getItem(K.jeton);
    const exp = j ? Number(j.split('.')[1]) : NaN;
    return Number.isFinite(exp) ? exp : null;
  },
  compteId: () => localStorage.getItem(K.compte),
  connecter: (compteId: string, jeton: string) => {
    localStorage.setItem(K.compte, compteId);
    localStorage.setItem(K.jeton, jeton);
  },
  deconnecter: () => {
    localStorage.removeItem(K.compte);
    localStorage.removeItem(K.jeton);
  },
};

/** Lit le code de la famille dans le lien partagé (…?famille=ABCD-EFGH), puis l'efface de la barre d'adresse. */
export function lireCodeDuLien() {
  const u = new URL(location.href);
  const c = u.searchParams.get('famille');
  if (c) {
    session.setCode(c);
    u.searchParams.delete('famille');
    history.replaceState(null, '', u.pathname + u.search + u.hash);
  }
}

interface Rep {
  ok: boolean;
  erreur?: string;
  message?: string;
  [k: string]: unknown;
}

export class ErreurServeur extends BackendError {
  raison: string;
  constructor(message: string, raison: string, permanent: boolean) {
    super(message, permanent);
    this.raison = raison;
  }
}

async function appel(body: Record<string, unknown>, timeoutMs = 30000): Promise<Rep> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  let res: Response;
  try {
    // text/plain : pas de requête « preflight », le script Google répond directement
    res = await fetch(API!, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ code: session.code(), ...body }),
      redirect: 'follow',
      signal: ctrl.signal,
    });
  } catch {
    throw new ErreurServeur('Pas de connexion internet.', 'reseau', false);
  } finally {
    clearTimeout(t);
  }
  let rep: Rep;
  try {
    rep = (await res.json()) as Rep;
  } catch {
    throw new ErreurServeur('Le serveur ne répond pas correctement.', 'reseau', false);
  }
  if (!rep.ok) {
    const raison = rep.erreur ?? 'serveur';
    throw new ErreurServeur(rep.message ?? 'Erreur.', raison, raison !== 'serveur' && raison !== 'session');
  }
  return rep;
}

export async function verifierCode(code: string): Promise<boolean> {
  try {
    await appel({ action: 'version', code });
    return true;
  } catch (e) {
    if (e instanceof ErreurServeur && e.raison === 'code') return false;
    throw e;
  }
}

export interface Verification {
  defi: string;
  question: string;
  email: string;
}

/** Renvoie l'identifiant du compte, ou la deuxième étape à passer si la double vérification est active. */
export async function connexionBureau(telephone: string, pin: string): Promise<{ compteId: string } | { verification: Verification }> {
  const r = await appel({ action: 'connexion', telephone, pin });
  if (r.etape === 'verification') return { verification: { defi: r.defi as string, question: r.question as string, email: r.email as string } };
  session.connecter(r.compteId as string, r.jeton as string);
  return { compteId: r.compteId as string };
}

export async function verifierConnexion(defi: string, reponse: string, otp: string) {
  const r = await appel({ action: 'verification', defi, reponse, otp });
  session.connecter(r.compteId as string, r.jeton as string);
  return r.compteId as string;
}

export async function etatSecurite() {
  const r = await appel({ action: 'securite', jeton: session.jeton(), etape: 'etat' });
  return { active: !!r.active, email: (r.email as string | null) ?? null, question: (r.question as string | null) ?? null };
}

export async function envoyerCodeActivation(email: string) {
  const r = await appel({ action: 'securite', jeton: session.jeton(), etape: 'envoyer', email });
  return r.email as string;
}

export async function activerSecurite(compteId: string, otp: string, question: string, reponse: string) {
  const r = await appel({ action: 'securite', jeton: session.jeton(), etape: 'confirmer', otp, question, reponse });
  session.connecter(compteId, r.jeton as string);
}

export async function inscriptionBureau(p: { nom: string; membre_id: string | null; telephone: string; pin: string; poste_demande: Poste | null }) {
  const r = await appel({ action: 'inscription', ...p });
  session.connecter(r.compteId as string, r.jeton as string);
  return { compteId: r.compteId as string, admin: !!r.admin };
}

export async function changerCodeSecret(compteId: string, pin: string) {
  await appel({ action: 'pin', jeton: session.jeton(), compte_id: compteId, pin });
}

export function createSheetsBackend(): Backend {
  let version: string | null = null;
  let photos: Record<string, string> = {};
  return {
    mode: 'sheets',
    photosMeta: () => photos,
    async photo(cle) {
      const r = await appel({ action: 'photo', cle }, 45000);
      return (r.donnees as string | null) ?? null;
    },
    async photosLot(cles) {
      const r = await appel({ action: 'photos', cles }, 45000);
      return r.photos as Record<string, string | null>;
    },
    async proposerPhoto(membreId, donnees) {
      await appel({ action: 'photo_proposer', membre_id: membreId, donnees }, 60000);
    },
    async deciderPhoto(membreId, accepter) {
      if (!session.jeton()) throw new ErreurServeur('Connecte-toi au bureau (onglet Famille).', 'session', true);
      await appel({ action: 'photo_decider', jeton: session.jeton(), membre_id: membreId, accepter }, 45000);
    },
    async envoyerPhoto(cle, donnees) {
      if (!session.jeton()) throw new ErreurServeur('Connecte-toi au bureau (onglet Famille) pour changer la photo.', 'session', true);
      await appel({ action: 'photo_envoyer', jeton: session.jeton(), cle, donnees }, 60000);
    },
    async loadAll(): Promise<Data> {
      const r = await appel({ action: 'charger' }, 45000);
      version = r.version as string;
      photos = (r.photos as Record<string, string> | undefined) ?? {};
      return { ...EMPTY_DATA, ...(r.data as Data) };
    },
    async run(op: Op) {
      const [res] = await this.runBatch!([op]);
      if (res) throw new BackendError(res, true);
    },
    async runBatch(ops: Op[]) {
      if (!session.jeton()) return ops.map(() => 'Connecte-toi au bureau (onglet Famille) pour modifier.');
      const r = await appel({ action: 'ecrire', jeton: session.jeton(), ops }, 45000);
      return r.resultats as (string | null)[];
    },
    subscribe(onChange) {
      // Pas de « temps réel » chez Google : on demande toutes les 20 secondes si quelque chose a changé.
      const verifier = async () => {
        if (document.visibilityState !== 'visible' || !navigator.onLine) return;
        try {
          const r = await appel({ action: 'version' }, 15000);
          if (version !== null && r.version !== version) onChange('tours');
        } catch {
          /* réessai au prochain tour */
        }
      };
      const id = setInterval(verifier, 20000);
      return () => clearInterval(id);
    },
    async loadJournal(tout = false): Promise<JournalEntry[]> {
      const r = await appel({ action: 'journal', tout, jeton: session.jeton() }, 45000);
      return r.journal as JournalEntry[];
    },
  };
}
