import { useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { Panneau, Toasts } from './components/ui';
import { Accueil } from './screens/Accueil';
import { Tours, FicheTour } from './screens/Tours';
import { Seance } from './screens/Seance';
import { Caisse } from './screens/Caisse';
import { Famille } from './screens/Famille';
import { Connexion, Inscription } from './screens/Connexion';
import { aller, useRoute, type Onglet } from './lib/nav';
import { refresh, setCompteId, startStore, useStore } from './data/store';
import { createSupabaseBackend, supabase, supabaseConfigured } from './data/supabase';
import { createDemoBackend, currentPersona, PERSONAS, PERSONA_KEY, resetDemo } from './data/demo';

const ONGLETS: { id: Onglet; ico: string; label: string }[] = [
  { id: 'accueil', ico: '🏠', label: 'Accueil' },
  { id: 'tours', ico: '📅', label: 'Tours' },
  { id: 'caisse', ico: '💰', label: 'Caisse' },
  { id: 'famille', ico: '👭', label: 'Famille' },
];

function Coquille({ onDeconnexion, bandeau }: { onDeconnexion?: () => void; bandeau?: React.ReactNode }) {
  const route = useRoute();
  return (
    <div className="app">
      {bandeau}
      <main>
        {route.onglet === 'accueil' && <Accueil />}
        {route.onglet === 'tours' && <Tours />}
        {route.onglet === 'caisse' && <Caisse vue={route.vue} />}
        {route.onglet === 'famille' && <Famille onDeconnexion={onDeconnexion} />}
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
          En mode démonstration, les données sont fictives et restent sur cet appareil. Branchez Supabase pour la vraie application (voir le README).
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
      </Panneau>
    </>
  );
  return <Coquille bandeau={bandeau} />;
}

function AppSupabase() {
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const { ready, me, loadError } = useStore();

  useEffect(() => {
    void supabase()
      .auth.getSession()
      .then(({ data }) => setSession(data.session));
    const { data } = supabase().auth.onAuthStateChange((_e, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, []);

  const userId = session?.user.id ?? null;
  useEffect(() => {
    if (userId) void startStore(createSupabaseBackend(), userId);
  }, [userId]);

  const deconnexion = async () => {
    await supabase().auth.signOut();
    location.hash = '';
  };

  if (session === undefined) return <Chargement />;
  if (!session) return <Connexion />;
  if (!ready) return <Chargement erreur={loadError} />;
  if (!me) return <Inscription phone={session.user.phone ?? null} onDeconnexion={deconnexion} />;
  return <Coquille onDeconnexion={deconnexion} />;
}

export function App() {
  return (
    <>
      {supabaseConfigured ? <AppSupabase /> : <AppDemo />}
      <Toasts />
    </>
  );
}
