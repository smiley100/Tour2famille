import { useEffect, useState } from 'react';
import { ouvrirDemo } from '../data/modeDemo';
import { Avatar, Champ, Panneau, Pastille } from '../components/ui';
import { useApp } from '../data/hooks';
import { getState, refresh, setCompteId, setMoi, useStore } from '../data/store';
import { toast } from '../data/toast';
import { connexionBureau, ErreurServeur, inscriptionBureau, session, verifierCode, verifierConnexion, type Verification } from '../data/sheets';
import { choisirNom, nomApresConnexion } from '../lib/identite';
import { mutate } from '../data/store';
import { prenom } from '../lib/format';
import { trierMembres } from '../lib/rules';
import { POSTES, POSTE_LABEL, posteComplet, type Poste } from '../lib/types';

function message(e: unknown): string {
  return e instanceof ErreurServeur || e instanceof Error ? e.message : 'Une erreur est survenue.';
}

function Cadre({ logo, titre, sous, children }: { logo: string; titre: string; sous: string; children: React.ReactNode }) {
  return (
    <div className="connexion">
      <header className="entete wax">
        <div className="logo">{logo}</div>
        <h1>{titre}</h1>
        <p className="sous">{sous}</p>
      </header>
      <div className="contenu remonte">
        <section className="carte liste" style={{ gap: 14 }}>
          {children}
        </section>
      </div>
    </div>
  );
}

/** On tape le code de la famille (il n'est jamais dans le lien). Le téléphone n'en garde qu'une empreinte. */
export function EcranCode({ onOk, refuse }: { onOk: () => void; refuse?: boolean }) {
  const [code, setCode] = useState('');
  const [attente, setAttente] = useState(false);
  const valider = async () => {
    setAttente(true);
    try {
      if (await verifierCode(code)) onOk();
      else toast('Ce code ne correspond pas. Vérifie-le avec l’administratrice.', 'error');
    } catch (e) {
      toast(message(e), 'error');
    } finally {
      setAttente(false);
    }
  };
  return (
    <Cadre logo="🌺" titre="Tour de famille" sous="Nos tours, nos cotisations, en toute transparence 💛">
      <h2>Bienvenue !</h2>
      {refuse && <p className="bloc-vide" style={{ background: 'var(--corail-soft)', color: 'var(--corail-fonce)' }}>Le code de la famille a changé. Demande le nouveau code à l'administratrice.</p>}
      <p>Tape le <b>code de la famille</b> (demande-le à l'administratrice). Tu ne le taperas qu'une fois sur ce téléphone.</p>
      <input
        className="input code-input"
        style={{ letterSpacing: '0.2em' }}
        autoCapitalize="characters"
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        aria-label="Code de la famille"
        placeholder="ABCD-EFGH"
        value={code}
        onChange={(e) => setCode(e.target.value.toUpperCase())}
        onKeyDown={(e) => e.key === 'Enter' && code.trim() && void valider()}
      />
      <button className="btn btn-primaire btn-large" disabled={code.replace(/\W/g, '').length < 8 || attente} onClick={valider}>
        {attente ? 'Vérification…' : 'Entrer'}
      </button>
      <button className="btn btn-fantome" onClick={ouvrirDemo}>
        👀 Voir la démo (données fictives)
      </button>
    </Cadre>
  );
}

/** Liste des noms : « C'est moi ». */
export function ListeNoms({ onChoisi, exclusif = false, compteId }: { onChoisi: (membreId: string) => void; exclusif?: boolean; compteId?: string | null }) {
  const { data } = useApp();
  const [q, setQ] = useState('');
  const pris = new Set(exclusif ? data.comptes.filter((c) => c.membre_id && c.id !== compteId).map((c) => c.membre_id) : []);
  const liste = trierMembres(data.membres.filter((m) => m.active && m.nom.toLowerCase().includes(q.trim().toLowerCase())));
  return (
    <div className="liste">
      {data.membres.length > 8 && <input className="input" placeholder="🔍 Chercher mon nom" value={q} onChange={(e) => setQ(e.target.value)} />}
      {liste.map((m) => (
        <button key={m.id} className="ligne cliquable" disabled={pris.has(m.id)} style={pris.has(m.id) ? { opacity: 0.5 } : undefined} onClick={() => onChoisi(m.id)}>
          <Avatar membre={m} taille={42} />
          <div className="corps nom">{m.nom}</div>
          {pris.has(m.id) ? <Pastille ton="gris">A déjà un compte</Pastille> : <span className="gras" style={{ color: 'var(--rose-dark)' }}>C'est moi</span>}
        </button>
      ))}
      {liste.length === 0 && <p className="texte-doux">Ton nom n'est pas dans la liste ? Appelle le secrétariat pour qu'il t'ajoute.</p>}
    </div>
  );
}

/** Première ouverture : la personne touche son nom. Rien à taper. */
export function EcranQuiEsTu() {
  const { data } = useStore();
  return (
    <Cadre logo="🌸" titre="Qui es-tu ?" sous="Touche ton nom : c'est tout !">
      {data.membres.length === 0 ? (
        <p>La liste de la famille n'est pas encore remplie. Reviens un peu plus tard 💛</p>
      ) : (
        <ListeNoms
          onChoisi={(id) => {
            setMoi(id);
            toast(`Bienvenue ${prenom(data.membres.find((m) => m.id === id)?.nom ?? '')} ! 💛`);
          }}
        />
      )}
      <button className="btn btn-fantome" onClick={() => setMoi('visiteuse')}>
        Je regarde seulement
      </button>
    </Cadre>
  );
}

/**
 * Toucher son nom, de n'importe où (Accueil, Famille…). Les mêmes règles partout (lib/identite.ts) :
 * sans compte, le téléphone retient le nom ; compte pas relié : on confirme, puis on relie ;
 * compte relié à une autre : c'est une autre personne, on déconnecte le bureau de ce téléphone.
 */
export function QuiEsTuSheet({ ouvert, onFermer }: { ouvert: boolean; onFermer: () => void }) {
  const { data, me } = useApp();
  const [choix, setChoix] = useState<{ id: string; cas: 'relier' | 'quitter' } | null>(null);
  const nomDe = (id: string | null) => data.membres.find((m) => m.id === id)?.nom ?? '';
  const statut = !me ? '' : me.est_admin ? 'Administratrice' : me.poste && me.poste_valide ? posteComplet(me.poste, me.rang) : 'compte du bureau';
  const toucher = (id: string) => {
    onFermer();
    const c = choisirNom(data, me?.id ?? null, id);
    if (c.action === 'retenir') setMoi(id);
    else if (c.action === 'refus') toast(c.message, 'error');
    else if (c.action === 'relier' || c.action === 'quitter') setChoix({ id, cas: c.action });
  };
  const confirmer = () => {
    if (!choix || !me) return;
    if (choix.cas === 'relier') {
      if (mutate({ kind: 'update', table: 'comptes', key: { id: me.id }, patch: { membre_id: choix.id } }, { message: 'Ton compte est relié à ton nom 💛' })) setMoi(choix.id);
    } else {
      session.deconnecter();
      setCompteId(null);
      setMoi(choix.id);
      toast(`Bienvenue ${prenom(nomDe(choix.id))} 💛 Le compte du bureau est déconnecté de ce téléphone.`, 'info');
    }
    setChoix(null);
  };
  return (
    <>
      <Panneau ouvert={ouvert} onFermer={onFermer} titre="Qui es-tu ?">
        <p className="texte-doux petit">{me && !me.membre_id ? 'Choisis ton propre nom : ton compte du bureau y sera relié.' : 'Retenu sur ce téléphone seulement.'}</p>
        <ListeNoms exclusif={!!me && !me.membre_id} compteId={me?.id ?? null} onChoisi={toucher} />
      </Panneau>
      <Panneau ouvert={!!choix} onFermer={() => setChoix(null)} titre={choix?.cas === 'relier' ? 'C’est bien toi ?' : 'Une autre personne ?'}>
        {choix && me && (
          <div className="liste">
            {choix.cas === 'relier' ? (
              <p>
                Ton compte du bureau (<b>{statut}</b>) sera relié à <b>{nomDe(choix.id)}</b> dans la liste de la famille. Choisis ton propre nom seulement : ensuite, seule
                l'administratrice pourra le changer.
              </p>
            ) : (
              <p>
                Ce téléphone est connecté au bureau en tant que <b>{nomDe(me.membre_id)}</b> ({statut}). Pour continuer en tant que <b>{nomDe(choix.id)}</b>, on déconnecte
                le compte du bureau de ce téléphone. Rien n'est changé dans les comptes.
              </p>
            )}
            <button className="btn btn-primaire btn-large" onClick={confirmer}>
              {choix.cas === 'relier' ? `Oui, c'est moi : ${prenom(nomDe(choix.id))}` : 'Oui, déconnecter le bureau'}
            </button>
            <button className="btn btn-fantome" onClick={() => setChoix(null)}>
              Annuler
            </button>
          </div>
        )}
      </Panneau>
    </>
  );
}

/** Le bureau se connecte avec son numéro et un code secret à 4 chiffres (comme Wave ou Orange Money). */
export function BureauSheet({ ouvert, onFermer }: { ouvert: boolean; onFermer: () => void }) {
  const { data } = useApp();
  const [onglet, setOnglet] = useState<'connexion' | 'inscription'>(data.comptes.length === 0 ? 'inscription' : 'connexion');
  // rien n'est rempli d'avance avec la personne choisie sur ce téléphone : c'est peut-être une autre
  const [tel, setTel] = useState('');
  const [pin, setPin] = useState('');
  const [pin2, setPin2] = useState('');
  const [poste, setPoste] = useState<Poste | null>(null);
  const [membreId, setMembreId] = useState<string | null>(null);
  const [nom, setNom] = useState('');
  const [attente, setAttente] = useState(false);
  const [verif, setVerif] = useState<Verification | null>(null);
  const [reponse, setReponse] = useState('');
  const [otp, setOtp] = useState('');
  // à l'inscription, on choisit son nom soi-même : jamais celui touché avant sur ce téléphone, qui peut être celui d'une autre
  const membre = membreId ? data.membres.find((m) => m.id === membreId) : undefined;
  const premier = data.comptes.length === 0;
  // À chaque ouverture : « J'ai déjà mon code » dès qu'un compte existe
  useEffect(() => {
    if (ouvert) setOnglet(data.comptes.length === 0 ? 'inscription' : 'connexion');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ouvert]);

  const fin = async (compteId: string, texte: string) => {
    setCompteId(compteId);
    await refresh();
    // ce téléphone devient celui de la personne du compte : son nom, ou aucun si le compte n'est pas relié
    // (le nom touché avant peut être celui d'une autre ; après la déconnexion, on redemandera « Qui es-tu ? »)
    setMoi(nomApresConnexion(getState().data, compteId));
    toast(texte);
    setPin('');
    setPin2('');
    setVerif(null);
    setReponse('');
    setOtp('');
    onFermer();
  };

  const connecter = async () => {
    setAttente(true);
    try {
      const r = await connexionBureau(tel, pin);
      if ('verification' in r) setVerif(r.verification);
      else await fin(r.compteId, 'Te voilà connectée au bureau 💛');
    } catch (e) {
      toast(message(e), 'error');
    } finally {
      setAttente(false);
    }
  };

  const valider = async () => {
    if (!verif) return;
    setAttente(true);
    try {
      const id = await verifierConnexion(verif.defi, reponse, otp);
      await fin(id, 'Te voilà connectée au bureau 👑 (pour 8 heures)');
    } catch (e) {
      const raison = (e as { raison?: string }).raison;
      toast(message(e), 'error');
      if (raison === 'expire' || raison === 'bloque') {
        setVerif(null);
        setOtp('');
      }
    } finally {
      setAttente(false);
    }
  };

  const inscrire = async () => {
    setAttente(true);
    try {
      const r = await inscriptionBureau({ nom: membre?.nom ?? nom, membre_id: membre?.id ?? null, telephone: tel, pin, poste_demande: premier ? null : poste });
      if (membre) setMoi(membre.id);
      await fin(r.compteId, r.admin ? 'Tu es l’administratrice de l’application 👑' : 'Demande envoyée : l’administratrice va valider ton poste.');
    } catch (e) {
      toast(message(e), 'error');
    } finally {
      setAttente(false);
    }
  };

  const champTel = (
    <Champ label="Mon numéro de téléphone">
      <input className="input" type="tel" inputMode="tel" autoComplete="tel" placeholder="77 123 45 67" value={tel} onChange={(e) => setTel(e.target.value)} />
    </Champ>
  );
  const champPin = (valeur: string, set: (v: string) => void, label: string) => (
    <Champ label={label}>
      <input
        className="input code-input"
        type="password"
        inputMode="numeric"
        autoComplete={onglet === 'connexion' ? 'current-password' : 'new-password'}
        maxLength={4}
        placeholder="••••"
        value={valeur}
        onChange={(e) => set(e.target.value.replace(/\D/g, '').slice(0, 4))}
      />
    </Champ>
  );

  return (
    <Panneau ouvert={ouvert} onFermer={onFermer} titre="👑 Espace du bureau">
      <p className="texte-doux petit">Seules les responsables du bureau ont besoin d'un code. Les membres voient tout sans code.</p>
      {!premier && !verif && (
        <div className="segments">
          <button className={onglet === 'connexion' ? 'active' : ''} onClick={() => setOnglet('connexion')}>
            J'ai déjà mon code
          </button>
          <button className={onglet === 'inscription' ? 'active' : ''} onClick={() => setOnglet('inscription')}>
            Première fois
          </button>
        </div>
      )}
      {verif ? (
        <>
          <p className="bloc-vide">🔐 Double vérification : réponds à ta question et tape le code envoyé à <b>{verif.email}</b>.</p>
          <Champ label={verif.question || 'Ta question secrète'}>
            <input className="input" autoComplete="off" value={reponse} onChange={(e) => setReponse(e.target.value)} placeholder="Ta réponse" />
          </Champ>
          <Champ label="Code reçu par e-mail (6 chiffres)" aide="Regarde aussi dans les spams. Le code est valable 10 minutes.">
            <input
              className="input code-input"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              placeholder="••••••"
              value={otp}
              onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
            />
          </Champ>
          <button className="btn btn-primaire btn-large" disabled={attente || otp.length !== 6 || !reponse.trim()} onClick={valider}>
            {attente ? 'Vérification…' : 'Valider'}
          </button>
          <button
            className="btn btn-fantome"
            onClick={() => {
              setVerif(null);
              setOtp('');
            }}
          >
            Recommencer
          </button>
        </>
      ) : onglet === 'connexion' ? (
        <>
          {champTel}
          {champPin(pin, setPin, 'Mon code secret (4 chiffres)')}
          <button className="btn btn-primaire btn-large" disabled={attente || pin.length !== 4 || tel.replace(/\D/g, '').length < 7} onClick={connecter}>
            {attente ? 'Vérification…' : 'Me connecter'}
          </button>
          <p className="texte-doux petit centre">Code oublié ? Appelle l'administratrice : elle t'en donne un nouveau.</p>
        </>
      ) : (
        <>
          {premier && <p className="bloc-vide">Tu es la première : tu deviendras l'administratrice de l'application 👑</p>}
          <div className="champ">
            <span className="label">Qui es-tu ?</span>
            {membre ? (
              <div className="ligne">
                <Avatar membre={membre} taille={38} />
                <div className="corps nom">{membre.nom}</div>
                <button className="btn btn-fantome btn-petit" onClick={() => setMembreId('')}>
                  Changer
                </button>
              </div>
            ) : data.membres.length === 0 ? (
              <input className="input" placeholder="Prénom et nom" value={nom} onChange={(e) => setNom(e.target.value)} />
            ) : (
              <ListeNoms exclusif onChoisi={setMembreId} />
            )}
          </div>
          {!premier && (
            <div className="champ">
              <span className="label">Mon poste au bureau</span>
              <div className="choix">
                {POSTES.map((p) => (
                  <button key={p} className={`puce ${poste === p ? 'active' : ''}`} onClick={() => setPoste(p)}>
                    {POSTE_LABEL[p]}
                  </button>
                ))}
              </div>
              <span className="aide">Choisis bien : on ne le demande qu'une fois. L'administratrice validera ton poste ; en attendant, tu vois tout comme une membre.</span>
            </div>
          )}
          {champTel}
          {champPin(pin, setPin, 'Choisis un code secret (4 chiffres)')}
          {champPin(pin2, setPin2, 'Retape ce code')}
          {pin2.length === 4 && pin !== pin2 && <p className="petit gras montant-rouge">Les deux codes ne sont pas pareils.</p>}
          <button
            className="btn btn-primaire btn-large"
            disabled={attente || pin.length !== 4 || pin !== pin2 || tel.replace(/\D/g, '').length < 7 || (!membre && !nom.trim()) || (!premier && !poste)}
            onClick={inscrire}
          >
            {attente ? 'Envoi…' : premier ? 'Créer mon compte' : 'Envoyer ma demande'}
          </button>
        </>
      )}
    </Panneau>
  );
}
