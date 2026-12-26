import { useCallback, useEffect, useState } from 'react';
import { lireReglageOuverture, Ouverture } from './components/Ouverture';
import { Panneau, Toasts } from './components/ui';
import { BandeauRefus } from './components/EnTete';
import { Accueil } from './screens/Accueil';
import { Tours, FicheTour } from './screens/Tours';
import { Seance } from './screens/Seance';
import { Caisse } from './screens/Caisse';
import { Famille } from './screens/Famille';
import { EcranCode, EcranQuiEsTu } from './screens/Bienvenue';
import { identite } from './lib/identite';
import { aller, useRoute, type Onglet } from './lib/nav';
import { refresh, setCompteId, startStore, useStore } from './data/store';
import { toast } from './data/toast';
import { createSheetsBackend, effacerCodeDuLien, migrerCode, session, sheetsConfigured } from './data/sheets';
import { demoDemandee, quitterDemo } from './data/modeDemo';
import { createDemoBackend, currentPersona, PERSONAS, PERSONA_KEY, resetDemo } from './data/demo';

const ONGLETS: { id: Onglet; ico: string; label: string }[] = [
  { id: 'accueil', ico: '🏠', label: 'Accueil' },
  { id: 'tours', ico: '📅', label: 'Tours' },
  { id: 'caisse', ico: '💰', label: 'Caisse' },
  { id: 'famille', ico: '👭', label: 'Famille' },
];

function Coquille({ bandeau }: { bandeau?: React.ReactNode }) {
  const route = useRoute();
  return (
    <div className="app">
      {bandeau}
      <BandeauRefus />
      <main>
        {route.onglet === 'accueil' && <Accueil />}
        {route.onglet === 'tours' && <Tours />}
        {route.onglet === 'caisse' && <Caisse vue={route.vue} />}
        {route.onglet === 'famille' && <Famille />}
      </main>
      {route.tour && <FicheTour id={route.tour} />}
      {route.seance && <Seance id={route.seance} />}
      {!route.seance && (
        <nav className="onglets" aria-label="Navigation principale">
          <div className="onglets-inner">
            {ONGLETS.map((o) => (
              <button
                key={o.id}
                className={`onglet ${route.onglet === o.id ? 'active' : ''}`}
                aria-current={route.onglet === o.id ? 'page' : undefined}
                onClick={() => aller(o.id)}
              >
                <span className="ico" aria-hidden>
                  {o.ico}
                </span>
                {o.label}
              </button>
            ))}
          </div>
        </nav>
      )}
    </div>
  );
}

function Chargement({ erreur }: { erreur?: string | null }) {
  return (
    <div className="connexion">
      <header className="entete wax">
        <div className="logo">🌺</div>
        <h1>Tour de famille</h1>
        <p className="sous">{erreur ? 'Connexion impossible' : 'Chargement…'}</p>
      </header>
      {erreur && (
        <div className="contenu remonte">
          <div className="carte liste">
            <p>Impossible de joindre le serveur. Vérifie ta connexion internet.</p>
            <p className="texte-doux petit">{erreur}</p>
            <button className="btn btn-primaire" onClick={() => void refresh()}>
              Réessayer
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function AppDemo() {
  const { ready } = useStore();
  const [persona, setPersona] = useState(currentPersona());
  const [choix, setChoix] = useState(false);
  useEffect(() => {
    void startStore(createDemoBackend(), persona.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  if (!ready) return <Chargement />;
  const bandeau = (
    <>
      <button className="demo-bandeau" onClick={() => setChoix(true)}>
        🎭 Mode démonstration (données fictives) · vue : {persona.label} ▾
      </button>
      <Panneau ouvert={choix} onFermer={() => setChoix(false)} titre="Voir l'application comme…">
        <p className="texte-doux petit">
          En mode démonstration, les données sont fictives et restent sur cet appareil. Branchez le classeur Google pour la vraie application (voir le README).
        </p>
        <div className="liste">
          {PERSONAS.map((p) => (
            <button
              key={p.id}
              className={`btn ${p.id === persona.id ? 'btn-primaire' : 'btn-secondaire'}`}
              onClick={() => {
                localStorage.setItem(PERSONA_KEY, p.id);
                setPersona(p);
                setCompteId(p.id);
                setChoix(false);
              }}
            >
              {p.label}
            </button>
          ))}
        </div>
        <button
          className="btn btn-fantome"
          onClick={() => {
            resetDemo();
            location.reload();
          }}
        >
          🔄 Remettre la démo à zéro
        </button>
        {sheetsConfigured && (
          <button className="btn btn-secondaire" onClick={quitterDemo}>
            ← Quitter la démo
          </button>
        )}
      </Panneau>
    </>
  );
  return <Coquille bandeau={bandeau} />;
}

function finDeSession(): boolean {
  const exp = session.expiration();
  if (exp !== null && exp < Date.now()) {
    session.deconnecter();
    return true;
  }
  return false;
}

function AppGoogle() {
  const [code, setCode] = useState<string | null>(() => {
    effacerCodeDuLien();
    return session.cle();
  });
  // un téléphone qui gardait le code tel quel (ancienne version) : on le remplace par son empreinte
  const [migration, setMigration] = useState(() => !!session.ancienCode());
  useEffect(() => {
    if (!migration) return;
    migrerCode()
      .catch(() => session.oublierCode())
      .finally(() => {
        setCode(session.cle());
        setMigration(false);
      });
  }, [migration]);
  const { ready, loadError, loadRaison, moiId, me, data } = useStore();

  useEffect(() => {
    if (!code) return;
    finDeSession();
    void startStore(createSheetsBackend(), session.compteId());
    // Une session protégée (double vérification) se termine au bout de 8 heures : on repasse en simple membre.
    const id = setInterval(() => {
      if (finDeSession()) {
        setCompteId(null);
        toast('Ta session du bureau est terminée : reconnecte-toi dans l’onglet Famille.', 'info');
      }
    }, 30000);
    return () => clearInterval(id);
  }, [code]);

  if (migration) return <Chargement erreur={null} />;
  if (!code || loadRaison === 'code') {
    return (
      <EcranCode
        refuse={loadRaison === 'code'}
        onOk={() => {
          setCode(session.cle());
          if (loadRaison === 'code') void refresh();
        }}
      />
    );
  }
  if (!ready) return <Chargement erreur={loadError} />;
  if (identite(data, me?.id ?? null, moiId).demanderNom) return <EcranQuiEsTu />;
  return <Coquille />;
}

const MODE_DEMO = !sheetsConfigured || demoDemandee();


function avecOuverture() {
  if (typeof window === 'undefined') return false;
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return false;
  return lireReglageOuverture() !== 'non';
}

export function App() {
  const [ouverture, setOuverture] = useState(avecOuverture);
  const finOuverture = useCallback(() => setOuverture(false), []);
  useEffect(() => {
    const revoir = () => setOuverture(true);
    window.addEventListener('tdf-revoir-ouverture', revoir);
    return () => window.removeEventListener('tdf-revoir-ouverture', revoir);
  }, []);
  return (
    <>
      {ouverture && <Ouverture onFin={finOuverture} />}
      {MODE_DEMO ? <AppDemo /> : <AppGoogle />}
      <Toasts />
    </>
  );
}
