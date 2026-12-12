import { useState } from 'react';
import { Champ } from '../components/ui';
import { ChoixNom, ChoixPoste } from './Famille';
import { supabase } from '../data/supabase';
import { mutate, useStore } from '../data/store';
import { toast } from '../data/toast';
import type { Poste } from '../lib/types';

const telActif = import.meta.env.VITE_AUTH_PHONE === 'true';

function messageErreur(e: { message?: string } | null): string {
  const m = e?.message ?? '';
  if (/rate|limit|seconds/i.test(m)) return 'Trop de demandes. Patiente une minute puis réessaie.';
  if (/expired|invalid/i.test(m)) return 'Ce code ne marche pas ou a expiré. Demande un nouveau code.';
  if (/network|fetch/i.test(m)) return 'Pas de connexion internet. Réessaie quand le réseau revient.';
  return m || 'Une erreur est survenue. Réessaie.';
}

/** Connexion sans mot de passe : un code reçu par e-mail (ou par SMS si activé). */
export function Connexion() {
  const [mode, setMode] = useState<'email' | 'tel'>(telActif ? 'tel' : 'email');
  const [ident, setIdent] = useState('');
  const [etape, setEtape] = useState<'ident' | 'code'>('ident');
  const [code, setCode] = useState('');
  const [attente, setAttente] = useState(false);

  const normaliseTel = (t: string) => {
    let s = t.replace(/[^\d+]/g, '');
    if (!s.startsWith('+')) s = s.startsWith('00') ? '+' + s.slice(2) : '+221' + s;
    return s;
  };

  const envoyer = async () => {
    setAttente(true);
    const { error } =
      mode === 'email'
        ? await supabase().auth.signInWithOtp({ email: ident.trim(), options: { shouldCreateUser: true, emailRedirectTo: location.origin + location.pathname } })
        : await supabase().auth.signInWithOtp({ phone: normaliseTel(ident) });
    setAttente(false);
    if (error) return toast(messageErreur(error), 'error');
    setEtape('code');
  };

  const verifier = async () => {
    setAttente(true);
    const { error } =
      mode === 'email'
        ? await supabase().auth.verifyOtp({ email: ident.trim(), token: code.trim(), type: 'email' })
        : await supabase().auth.verifyOtp({ phone: normaliseTel(ident), token: code.trim(), type: 'sms' });
    setAttente(false);
    if (error) toast(messageErreur(error), 'error');
  };

  return (
    <div className="connexion">
      <header className="entete wax">
        <div className="logo">🌺</div>
        <h1>Tour de famille</h1>
        <p className="sous">Nos tours, nos cotisations, en toute transparence 💛</p>
      </header>
      <div className="contenu remonte">
        <section className="carte liste" style={{ gap: 14 }}>
          {etape === 'ident' ? (
            <>
              <h2>Se connecter</h2>
              <p className="texte-doux">Pas de mot de passe : tu reçois un petit code {mode === 'email' ? 'par e-mail' : 'par SMS'}.</p>
              {telActif && (
                <div className="choix">
                  <button className={`puce ${mode === 'tel' ? 'active' : ''}`} onClick={() => setMode('tel')}>
                    📱 Téléphone
                  </button>
                  <button className={`puce ${mode === 'email' ? 'active' : ''}`} onClick={() => setMode('email')}>
                    ✉️ E-mail
                  </button>
                </div>
              )}
              <Champ label={mode === 'email' ? 'Mon adresse e-mail' : 'Mon numéro de téléphone'}>
                <input
                  className="input"
                  type={mode === 'email' ? 'email' : 'tel'}
                  inputMode={mode === 'email' ? 'email' : 'tel'}
                  autoComplete={mode === 'email' ? 'email' : 'tel'}
                  placeholder={mode === 'email' ? 'prenom@exemple.com' : '77 123 45 67'}
                  value={ident}
                  onChange={(e) => setIdent(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && ident.trim() && void envoyer()}
                />
              </Champ>
              <button className="btn btn-primaire btn-large" disabled={!ident.trim() || attente} onClick={envoyer}>
                {attente ? 'Envoi…' : 'Recevoir mon code'}
              </button>
            </>
          ) : (
            <>
              <h2>Ton code</h2>
              <p className="texte-doux">
                Nous avons envoyé un code à <b>{ident}</b>.{mode === 'email' && ' Tu peux aussi simplement cliquer sur le lien dans l’e-mail.'}
              </p>
              <input
                className="input code-input"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={8}
                placeholder="••••••"
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
                onKeyDown={(e) => e.key === 'Enter' && code.length >= 6 && void verifier()}
              />
              <button className="btn btn-primaire btn-large" disabled={code.length < 6 || attente} onClick={verifier}>
                {attente ? 'Vérification…' : 'Valider'}
              </button>
              <div className="rangee">
                <button className="btn btn-fantome" onClick={envoyer} disabled={attente}>
                  Renvoyer le code
                </button>
                <button className="btn btn-fantome" onClick={() => setEtape('ident')}>
                  Changer {mode === 'email' ? "d'adresse" : 'de numéro'}
                </button>
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  );
}

/** Première connexion : on crée le compte et on le relie à un nom de la liste de la famille. */
export function Inscription({ phone, onDeconnexion }: { phone: string | null; onDeconnexion: () => void }) {
  const { compteId, data } = useStore();
  const [nom, setNom] = useState('');
  const [tel, setTel] = useState(phone ? '+' + phone.replace(/^\+/, '') : '');
  const [membreId, setMembreId] = useState<string | null>(null);
  const [pasDansListe, setPasDansListe] = useState(false);
  const [poste, setPoste] = useState<Poste | null>(null);
  const membre = data.membres.find((m) => m.id === membreId);

  const valider = () => {
    if (!compteId) return;
    mutate(
      {
        kind: 'insert',
        table: 'comptes',
        row: {
          id: compteId,
          membre_id: membreId,
          nom: (membre?.nom ?? nom).trim(),
          telephone: tel.trim() || membre?.telephone || null,
          email: null, // l'e-mail reste privé (il n'est connu que du service de connexion)
          poste_demande: poste,
          poste: null,
          poste_valide: false,
          est_admin: false,
          created_at: new Date().toISOString(),
        },
      },
      { skipCheck: true, message: 'Bienvenue dans le tour de famille ! 💛' },
    );
  };

  return (
    <div className="connexion">
      <header className="entete wax">
        <div className="logo">🌸</div>
        <h1>Bienvenue !</h1>
        <p className="sous">Encore une petite étape</p>
      </header>
      <div className="contenu remonte">
        <section className="carte liste" style={{ gap: 14 }}>
          <h2>1. Qui es-tu dans la famille ?</h2>
          {membre ? (
            <div className="ligne">
              <div className="corps nom">{membre.nom}</div>
              <button className="btn btn-fantome btn-petit" onClick={() => setMembreId(null)}>
                Changer
              </button>
            </div>
          ) : pasDansListe || data.membres.length === 0 ? (
            <>
              <p className="texte-doux petit">
                {data.membres.length === 0 ? 'La liste de la famille n’est pas encore remplie. ' : ''}Indique ton nom : le secrétariat te reliera à la liste.
              </p>
              <Champ label="Prénom et nom">
                <input className="input" value={nom} onChange={(e) => setNom(e.target.value)} />
              </Champ>
              {data.membres.length > 0 && (
                <button className="lien" onClick={() => setPasDansListe(false)}>
                  Revenir à la liste
                </button>
              )}
            </>
          ) : (
            <>
              <ChoixNom compte={null} onChoisi={setMembreId} />
              <button className="lien" onClick={() => setPasDansListe(true)}>
                Mon nom n'est pas dans la liste
              </button>
            </>
          )}

          <h2>2. Mon téléphone</h2>
          <Champ label="Numéro" aide="Il s'affiche pour qu'on puisse t'appeler si tu fais partie du bureau.">
            <input className="input" type="tel" inputMode="tel" value={tel} onChange={(e) => setTel(e.target.value)} placeholder="+221 77 123 45 67" />
          </Champ>

          <h2>3. Fais-tu partie du bureau ?</h2>
          <ChoixPoste valeur={poste} onChange={setPoste} />
          {poste && <p className="texte-doux petit">Ton poste sera « en attente » jusqu'à la validation par l'administratrice.</p>}

          <button className="btn btn-primaire btn-large" disabled={!membre && !nom.trim()} onClick={valider}>
            C'est parti ! 🎉
          </button>
          <button className="btn btn-fantome" onClick={onDeconnexion}>
            Se déconnecter
          </button>
        </section>
      </div>
    </div>
  );
}
