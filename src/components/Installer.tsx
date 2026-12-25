import { useEffect, useState } from 'react';
import { Panneau } from './ui';

/**
 * Installer l'application sur l'écran d'accueil (PWA).
 * Android (Chrome, Edge, Samsung) : le navigateur propose sa fenêtre d'installation, qu'on ouvre avec un bouton.
 * iPhone / iPad : pas de bouton possible, Apple l'interdit ; on explique Partager → « Sur l'écran d'accueil ».
 */

interface InvitationInstall extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

let invitation: InvitationInstall | null = null;
const abonnes = new Set<() => void>();
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault(); // on garde l'invitation pour notre bouton
    invitation = e as InvitationInstall;
    abonnes.forEach((f) => f());
  });
  window.addEventListener('appinstalled', () => {
    invitation = null;
    localStorage.setItem('tdf-installee', '1');
    abonnes.forEach((f) => f());
  });
}

export function estInstallee(): boolean {
  if (typeof window === 'undefined') return false;
  return window.matchMedia?.('(display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone === true;
}

export function estApple(): boolean {
  const ua = navigator.userAgent;
  return /iphone|ipad|ipod/i.test(ua) || (/macintosh/i.test(ua) && navigator.maxTouchPoints > 1);
}

function useInvitation() {
  const [, maj] = useState(0);
  useEffect(() => {
    const f = () => maj((n) => n + 1);
    abonnes.add(f);
    return () => void abonnes.delete(f);
  }, []);
  return invitation;
}

async function installer() {
  if (!invitation) return false;
  await invitation.prompt();
  const { outcome } = await invitation.userChoice;
  invitation = null;
  return outcome === 'accepted';
}

/** Les explications, selon le téléphone. */
function Explications() {
  if (estApple())
    return (
      <ol className="etapes-install">
        <li>
          Ouvre l'appli dans <b>Safari</b> (l'icône boussole bleue).
        </li>
        <li>
          Touche le bouton <b>Partager</b> <span className="icone-ios">⬆️</span> (le carré avec une flèche, en bas de l'écran).
        </li>
        <li>
          Descends et touche <b>« Sur l'écran d'accueil »</b>, puis <b>Ajouter</b>.
        </li>
      </ol>
    );
  return (
    <ol className="etapes-install">
      <li>
        Ouvre l'appli dans <b>Chrome</b>.
      </li>
      <li>
        Touche le menu <b>⋮</b> en haut à droite.
      </li>
      <li>
        Touche <b>« Installer l'application »</b> ou <b>« Ajouter à l'écran d'accueil »</b>, puis confirme.
      </li>
    </ol>
  );
}

/** Bandeau discret à l'accueil, qu'on peut fermer. */
export function BandeauInstaller() {
  const inv = useInvitation();
  const [ferme, setFerme] = useState(() => localStorage.getItem('tdf-install-plus-tard') === '1' || localStorage.getItem('tdf-installee') === '1');
  const [aide, setAide] = useState(false);
  if (ferme || estInstallee()) return null;
  const fermer = () => {
    localStorage.setItem('tdf-install-plus-tard', '1');
    setFerme(true);
  };
  return (
    <div className="bandeau-install">
      <span className="gros" aria-hidden>
        📲
      </span>
      <div style={{ flex: 1 }}>
        <b>Installe l'appli sur ton téléphone</b>
        <div className="petit">Elle s'ouvre d'un toucher, comme WhatsApp, et marche même sans réseau.</div>
        <div className="rangee" style={{ marginTop: 8 }}>
          <button className="btn btn-primaire btn-petit" onClick={() => (inv ? void installer().then((ok) => ok && setFerme(true)) : setAide(true))}>
            {inv ? 'Installer' : 'Voir comment'}
          </button>
          <button className="btn btn-fantome btn-petit" onClick={fermer}>
            Plus tard
          </button>
        </div>
      </div>
      <Panneau ouvert={aide} onFermer={() => setAide(false)} titre="📲 Installer l'appli">
        <Explications />
        <p className="texte-doux petit">Une icône 🌺 apparaît sur ton écran d'accueil. Rien à télécharger sur le Play Store ou l'App Store.</p>
      </Panneau>
    </div>
  );
}

/** Bouton toujours disponible (onglet Famille), même après « Plus tard ». */
export function BoutonInstaller() {
  const inv = useInvitation();
  const [aide, setAide] = useState(false);
  if (estInstallee()) return <p className="texte-doux petit">📲 L'appli est installée sur ce téléphone.</p>;
  return (
    <>
      <button className="btn btn-secondaire btn-petit" onClick={() => (inv ? void installer() : setAide(true))}>
        📲 Installer l'appli
      </button>
      <Panneau ouvert={aide} onFermer={() => setAide(false)} titre="📲 Installer l'appli">
        <Explications />
        <p className="texte-doux petit">Une icône 🌺 apparaît sur ton écran d'accueil. Rien à télécharger sur le Play Store ou l'App Store.</p>
      </Panneau>
    </>
  );
}
