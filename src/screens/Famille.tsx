import { useEffect, useRef, useState } from 'react';
import { deciderPhoto, proposerPhoto, useMetaPhotos, usePhoto } from '../data/photos';
import { portraitCarre } from '../lib/image';
import { photoEnAttente } from '../lib/perms';
import { fcfa, prenom } from '../lib/format';
import { Avatar, Bloc, Champ, ListeCourte, Panneau, Pastille, Vide, correspond } from '../components/ui';
import { EnTete } from '../components/EnTete';
import { Contacts } from '../components/Contacts';
import { BoutonInstaller } from '../components/Installer';
import { useApp } from '../data/hooks';
import { backendMode, loadJournal, mutate, setCompteId, setMoi } from '../data/store';
import { activerSecurite, changerCodeSecret, envoyerCodeActivation, etatSecurite, session } from '../data/sheets';
import { BureauSheet, QuiEsTuSheet } from './Bienvenue';
import { ReglagesSheet } from './Caisse';
import { ecrireReglageOuverture, lireReglageOuverture, type ReglageOuverture } from '../components/Ouverture';
import { toast } from '../data/toast';
import { aujourdhui, couleurAleatoire, dateCourte, dateHeure, telLien, uuid } from '../lib/format';
import { classeur, telecharger, xlsx } from '../lib/export';
import { toursActifs, trierMembres } from '../lib/rules';
import { POSTES, POSTE_LABEL, RANGS, posteComplet, rangLabel, type Compte, type JournalEntry, type Membre, type Poste, type Rang } from '../lib/types';

export function Famille() {
  const { data, droits } = useApp();
  const [ajout, setAjout] = useState(false);
  const [edition, setEdition] = useState<Membre | null>(null);
  const [journal, setJournal] = useState(false);
  const [q, setQ] = useState('');
  const [voirAnciennes, setVoirAnciennes] = useState(false);
  const actives = trierMembres(data.membres.filter((m) => m.active));
  const trouvees = actives.filter((m) => correspond(m.nom, q));
  const anciennes = trierMembres(data.membres.filter((m) => !m.active));
  const relie = (id: string) => data.comptes.some((c) => c.membre_id === id);

  return (
    <>
      <EnTete titre="La famille 👭" sous={`${actives.length} membres`} />
      <div className="contenu remonte">
        <MonCompte />

        {droits.admin && <MontantsAdmin />}
        {droits.admin && <PhotosAValider />}
        {droits.admin && <Validations />}

        <Bloc icone="👑" titre="Le bureau" repliable ouvertParDefaut>
          <Contacts details />
        </Bloc>

        <Bloc
          icone="🌸"
          titre="Les membres du tour"
          nombre={actives.length}
          action={
            droits.secretariat && (
              <button className="btn-crayon" onClick={() => setAjout(true)}>
                + Ajouter
              </button>
            )
          }
        >
          {actives.length === 0 && <Vide>La liste de la famille est vide. Le secrétariat la remplit une seule fois au départ.</Vide>}
          <div className="liste">
            {actives.length > 8 && <input className="input" placeholder="🔍 Chercher un nom" value={q} onChange={(e) => setQ(e.target.value)} />}
            {q && trouvees.length === 0 && <p className="texte-doux petit">Personne ne s'appelle comme ça dans la liste.</p>}
            <ListeCourte limite={q ? 50 : 8} quoi="membres">{trouvees.map((m) => (
              <div className="ligne" key={m.id}>
                <Avatar membre={m} taille={42} />
                <div className="corps">
                  <div className="nom ellipsis">{m.nom}</div>
                  <div className="detail">
                    {m.telephone ?? 'pas de numéro'}
                    {relie(m.id) ? ' · a un compte ✓' : ''}
                  </div>
                </div>
                {m.telephone && !droits.secretariat && (
                  <a className="btn btn-appel btn-petit" href={telLien(m.telephone)} aria-label={`Appeler ${m.nom}`}>
                    📞
                  </a>
                )}
                {droits.secretariat && (
                  <button className="btn-crayon" onClick={() => setEdition(m)} aria-label={`Modifier ${m.nom}`}>
                    ✏️
                  </button>
                )}
              </div>
            ))}</ListeCourte>
          </div>
          {anciennes.length > 0 && (
            <>
              <button className="lien" style={{ marginTop: 12 }} onClick={() => setVoirAnciennes(!voirAnciennes)}>
                {voirAnciennes ? 'Masquer les anciennes membres ▴' : `Anciennes membres (${anciennes.length}) ▾`}
              </button>
              {voirAnciennes && <div className="liste">
                {anciennes.map((m) => (
                  <div className="ligne" key={m.id} style={{ opacity: 0.7 }}>
                    <Avatar membre={m} taille={36} />
                    <div className="corps">
                      <div className="nom">{m.nom}</div>
                      <div className="detail">Désactivée{m.date_sortie ? ` le ${m.date_sortie.split('-').reverse().join('/')}` : ''}</div>
                    </div>
                    {droits.secretariat && (
                      <button className="btn-crayon" onClick={() => setEdition(m)}>
                        ✏️
                      </button>
                    )}
                  </div>
                ))}
              </div>}
            </>
          )}
        </Bloc>

        <Bloc icone="📱" titre="Sur ce téléphone" repliable>
          <BoutonInstaller />
          <ReglageOuverture />
        </Bloc>

        <Bloc icone="🗂️" titre="Transparence et sauvegarde" repliable={!droits.admin}>
          <div className="liste">
            {droits.admin && (
              <button className="btn btn-secondaire btn-large" onClick={() => setJournal(true)}>
                📖 Journal des modifications
              </button>
            )}
            {droits.admin && <ExportBouton />}
            <p className="texte-doux petit">
              Rien n'est jamais supprimé : les membres, tours et amendes sont archivés, et chaque modification est notée dans le journal
              {droits.admin ? '. Toi seule peux le lire.' : ", que l'administratrice peut consulter."}
            </p>
          </div>
        </Bloc>
      </div>

      <MembreSheet ouvert={ajout} onFermer={() => setAjout(false)} />
      <MembreSheet ouvert={!!edition} membre={edition} onFermer={() => setEdition(null)} />
      <JournalSheet ouvert={journal} onFermer={() => setJournal(false)} />
    </>
  );
}

function MonCompte() {
  const { me, moi, data, moiId } = useApp();
  const [qui, setQui] = useState(false);
  const [bureau, setBureau] = useState(false);
  const [poste, setPoste] = useState(false);
  const [code, setCode] = useState(false);
  const [securite, setSecurite] = useState(false);
  const demo = backendMode() === 'demo';
  const fin = !demo && me ? session.expiration() : null;
  const sessionCourte = fin !== null && fin - Date.now() < 24 * 3600 * 1000;
  const statut = !me
    ? 'Membre'
    : me.est_admin
      ? 'Administratrice'
      : me.poste && me.poste_valide
        ? posteComplet(me.poste, me.rang)
        : me.poste_demande
          ? `${POSTE_LABEL[me.poste_demande]} (en attente de validation)`
          : 'Membre du bureau (poste à choisir)';
  // Choisir un nom alors qu'un compte du bureau est connecté : on ne déplace jamais ce compte en silence
  const [choix, setChoix] = useState<{ id: string; cas: 'relier' | 'quitter' } | null>(null);
  const nomDe = (id: string | null) => data.membres.find((m) => m.id === id)?.nom ?? '';
  const changerNom = (id: string) => {
    setQui(false);
    if (!me || me.membre_id === id) return setMoi(id);
    // compte pas encore relié : on demande si c'est bien son nom ; déjà relié à quelqu'un d'autre : c'est une autre personne qui utilise ce téléphone
    setChoix({ id, cas: me.membre_id ? 'quitter' : 'relier' });
  };
  const confirmerNom = () => {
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
    <section className="carte">
      <div className="ligne" style={{ background: 'none', padding: 0 }}>
        <Avatar membre={moi} nom={moi?.nom ?? me?.nom ?? '?'} taille={52} />
        <div className="corps">
          <div className="nom">{moi?.nom ?? me?.nom ?? (moiId === 'visiteuse' ? 'Visiteuse' : 'Tu n’as pas encore choisi ton nom')}</div>
          <div className="detail">{statut}</div>
          {me && !me.membre_id && <div className="detail gras montant-corail">⚠️ Ton compte n'est pas encore relié à ton nom dans la liste : touche « Choisir mon nom ».</div>}
          {sessionCourte && (
            <div className="detail">
              🔐 Connectée jusqu'à {new Date(fin!).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }).replace(':', 'h')}
            </div>
          )}
        </div>
        {me?.poste_demande && !me.poste_valide && !me.est_admin && <Pastille ton="peche">En attente</Pastille>}
      </div>
      <div className="rangee" style={{ marginTop: 12 }}>
        {!demo && (
          <button className={`btn ${moi ? 'btn-secondaire' : 'btn-primaire'} btn-petit`} onClick={() => setQui(true)}>
            {moi ? 'Ce n’est pas moi' : 'Choisir mon nom'}
          </button>
        )}
        {moi && <MaPhoto membreId={moi.id} />}
        {!demo && !me && (
          <button className="btn btn-secondaire btn-petit" onClick={() => setBureau(true)}>
            👑 Je fais partie du bureau
          </button>
        )}
        {/* une seule demande de poste : ensuite, seule l'administratrice la change */}
        {!demo && me && !me.est_admin && !me.poste_demande && !me.poste_valide && (
          <button className="btn btn-secondaire btn-petit" onClick={() => setPoste(true)}>
            Demander un poste
          </button>
        )}
        {!demo && me && (
          <button className="btn btn-secondaire btn-petit" onClick={() => setCode(true)}>
            🔒 Changer mon code
          </button>
        )}
        {!demo && me?.est_admin && (
          <button className={`btn ${!sessionCourte ? 'btn-primaire' : 'btn-secondaire'} btn-petit`} onClick={() => setSecurite(true)}>
            🔐 Double vérification
          </button>
        )}
        {!demo && me && (
          <button
            className="btn btn-fantome btn-petit"
            onClick={() => {
              session.deconnecter();
              setCompteId(null);
              toast('Tu n’es plus connectée au bureau sur ce téléphone.', 'info');
            }}
          >
            Quitter l'espace bureau
          </button>
        )}
        {demo && <p className="texte-doux petit">En démonstration, changez de rôle avec le bandeau orange en haut.</p>}
      </div>
      <QuiEsTuSheet ouvert={qui} onFermer={() => setQui(false)} onChoisi={changerNom} />
      <Panneau ouvert={!!choix} onFermer={() => setChoix(null)} titre={choix?.cas === 'relier' ? 'C’est bien toi ?' : 'Une autre personne ?'}>
        {choix && me && (
          <div className="liste">
            {choix.cas === 'relier' ? (
              <p>
                Ton compte du bureau (<b>{statut}</b>) sera relié à <b>{nomDe(choix.id)}</b> dans la liste de la famille. Choisis ton propre nom seulement.
              </p>
            ) : (
              <p>
                Ce téléphone est connecté au bureau en tant que <b>{nomDe(me.membre_id)}</b> ({statut}). Pour continuer en tant que <b>{nomDe(choix.id)}</b>, on déconnecte
                le compte du bureau de ce téléphone. Rien n'est changé dans les comptes.
              </p>
            )}
            <button className="btn btn-primaire btn-large" onClick={confirmerNom}>
              {choix.cas === 'relier' ? `Oui, c'est moi : ${prenom(nomDe(choix.id))}` : 'Oui, déconnecter le bureau'}
            </button>
            <button className="btn btn-fantome" onClick={() => setChoix(null)}>
              Annuler
            </button>
          </div>
        )}
      </Panneau>
      {!demo && <BureauSheet ouvert={bureau} onFermer={() => setBureau(false)} />}
      {me && (
        <Panneau ouvert={poste} onFermer={() => setPoste(false)} titre="Mon poste au bureau">
          <p className="texte-doux">
            Choisis bien : tu ne fais cette demande <b>qu'une seule fois</b>. Ensuite, seule l'administratrice peut la changer. En attendant sa validation, tu as les mêmes
            droits qu'une membre.
          </p>
          <ChoixPoste
            valeur={me.poste_demande}
            onChange={(p) => {
              if (mutate({ kind: 'update', table: 'comptes', key: { id: me.id }, patch: { poste_demande: p } }, { skipCheck: true, message: p ? 'Demande envoyée à l’administratrice' : 'C’est noté' })) setPoste(false);
            }}
          />
        </Panneau>
      )}
      {me && <NouveauCode ouvert={code} onFermer={() => setCode(false)} compteId={me.id} pour="toi" />}
      {me && securite && <DoubleVerification onFermer={() => setSecurite(false)} compteId={me.id} />}
      {data.membres.length === 0 && !me && <p className="texte-doux petit">La liste de la famille est vide : le secrétariat doit d'abord saisir les noms.</p>}
    </section>
  );
}

/** Un membre propose sa photo de profil ; l'administratrice la valide avant qu'elle apparaisse. */
function MaPhoto({ membreId }: { membreId: string }) {
  const meta = useMetaPhotos();
  const champ = useRef<HTMLInputElement>(null);
  const [envoi, setEnvoi] = useState(false);
  const attente = photoEnAttente(meta, membreId);
  const choisir = async (f: File | undefined) => {
    if (!f) return;
    setEnvoi(true);
    try {
      await proposerPhoto(membreId, await portraitCarre(f));
      toast('Photo envoyée 💛 Elle apparaîtra dès que l’administratrice l’aura validée.');
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setEnvoi(false);
      if (champ.current) champ.current.value = '';
    }
  };
  return (
    <>
      <button className="btn btn-secondaire btn-petit" disabled={envoi} onClick={() => champ.current?.click()}>
        {envoi ? 'Envoi…' : meta['membre:' + membreId] ? '📷 Changer ma photo' : '📷 Ajouter ma photo'}
      </button>
      {attente && <Pastille ton="peche">Photo en attente de validation</Pastille>}
      <input ref={champ} type="file" accept="image/*" hidden onChange={(e) => void choisir(e.target.files?.[0])} />
    </>
  );
}

function PhotoProposee({ membre }: { membre: Membre }) {
  const src = usePhoto('proposition:' + membre.id);
  const [attente, setAttente] = useState(false);
  const decider = async (accepter: boolean) => {
    setAttente(true);
    try {
      await deciderPhoto(membre.id, accepter);
      toast(accepter ? `Photo de ${prenom(membre.nom)} validée 📷` : 'Photo refusée', accepter ? 'success' : 'info');
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setAttente(false);
    }
  };
  return (
    <div className="ligne" style={{ alignItems: 'center' }}>
      {src ? <img src={src} alt="" className="photo-proposee" /> : <Avatar membre={membre} taille={64} />}
      <div className="corps">
        <div className="nom">{membre.nom}</div>
        <div className="rangee" style={{ marginTop: 6 }}>
          <button className="btn btn-vert btn-petit" disabled={attente || !src} onClick={() => void decider(true)}>
            Valider
          </button>
          <button className="btn btn-rouge btn-petit" disabled={attente} onClick={() => void decider(false)}>
            Refuser
          </button>
        </div>
      </div>
    </div>
  );
}

/** Raccourci pour l'administratrice : les mêmes réglages que Caisse > ⚙️ Réglages. */
function MontantsAdmin() {
  const { data } = useApp();
  const [ouvert, setOuvert] = useState(false);
  const r = data.reglages;
  const f = (n: number | null) => (n === null ? 'à fixer' : fcfa(n));
  return (
    <Bloc icone="⚙️" titre="Montants et horaires">
      <div className="liste petit">
        <div>💰 Cotisation : <b>{f(r.montant_cotisation)}</b> par personne et par tour</div>
        <div>⏰ Retard jusqu'à {r.heure_limite.replace(':', 'h')} : <b>{f(r.amende_retard_1)}</b> · après : <b>{f(r.amende_retard_2)}</b></div>
        <div>🚫 2 absences de suite : <b>{f(r.amende_absences)}</b></div>
      </div>
      <button className="btn btn-secondaire" style={{ marginTop: 10 }} onClick={() => setOuvert(true)}>
        Modifier les montants
      </button>
      <ReglagesSheet ouvert={ouvert} onFermer={() => setOuvert(false)} />
    </Bloc>
  );
}

function PhotosAValider() {
  const { data } = useApp();
  const meta = useMetaPhotos();
  const liste = data.membres.filter((m) => photoEnAttente(meta, m.id));
  if (liste.length === 0) return null;
  return (
    <Bloc icone="📷" titre={`Photos de profil à valider (${liste.length})`} ton="corail" id="photos-a-valider">
      <p className="texte-doux petit">Vérifie que c'est bien la bonne personne : la photo apparaîtra partout dans l'application.</p>
      <div className="liste">
        {liste.map((m) => (
          <PhotoProposee key={m.id} membre={m} />
        ))}
      </div>
    </Bloc>
  );
}

function ReglageOuverture() {
  const [v, setV] = useState(lireReglageOuverture());
  const choix: [ReglageOuverture, string][] = [
    ['son', '🔊 Avec son'],
    ['muet', '🔇 Sans son'],
    ['non', 'Désactivée'],
  ];
  return (
    <div className="champ" style={{ marginTop: 14 }}>
      <span className="label">🎬 Animation à l'ouverture (sur ce téléphone)</span>
      <div className="choix">
        {choix.map(([k, l]) => (
          <button
            key={k}
            className={`puce ${v === k ? 'active' : ''}`}
            onClick={() => {
              ecrireReglageOuverture(k);
              setV(k);
            }}
          >
            {l}
          </button>
        ))}
        <button className="puce" onClick={() => window.dispatchEvent(new Event('tdf-revoir-ouverture'))}>
          ▶ Revoir
        </button>
      </div>
    </div>
  );
}

/** Double vérification : à chaque connexion, code à 4 chiffres + question secrète + code reçu par e-mail. */
function DoubleVerification({ onFermer, compteId }: { onFermer: () => void; compteId: string }) {
  const [etat, setEtat] = useState<{ active: boolean; email: string | null; question: string | null } | null>(null);
  const [email, setEmail] = useState('');
  const [envoye, setEnvoye] = useState<string | null>(null);
  const [otp, setOtp] = useState('');
  const [question, setQuestion] = useState('');
  const [reponse, setReponse] = useState('');
  const [attente, setAttente] = useState(false);
  useEffect(() => {
    etatSecurite()
      .then(setEtat)
      .catch((e) => toast((e as Error).message, 'error'));
  }, []);
  const agir = async (fn: () => Promise<void>) => {
    setAttente(true);
    try {
      await fn();
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setAttente(false);
    }
  };
  return (
    <Panneau ouvert onFermer={onFermer} titre="🔐 Double vérification">
      {!etat ? (
        <p className="texte-doux">Chargement…</p>
      ) : etat.active ? (
        <>
          <p className="bloc-vide">
            ✅ Active. À chaque connexion, on te demande ton code à 4 chiffres, la réponse à ta question et un code envoyé à <b>{etat.email}</b>. Ta session dure 8 heures.
          </p>
          <p className="petit">
            <b>Ta question :</b> {etat.question}
          </p>
          <p className="texte-doux petit">
            Pour changer d'e-mail ou de question, ou si tu ne reçois plus les codes : dans le classeur Google, menu 🌺 Tour de famille &gt; Désactiver la double vérification,
            puis active-la de nouveau ici.
          </p>
        </>
      ) : !envoye ? (
        <>
          <p className="texte-doux">
            Une protection en plus : à chaque connexion, en plus de ton code à 4 chiffres, on te demandera la réponse à une question secrète et un code envoyé sur ton e-mail.
          </p>
          <Champ label="Mon adresse e-mail">
            <input className="input" type="email" inputMode="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="prenom@gmail.com" />
          </Champ>
          <button
            className="btn btn-primaire btn-large"
            disabled={attente || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())}
            onClick={() => agir(async () => setEnvoye(await envoyerCodeActivation(email)))}
          >
            {attente ? 'Envoi…' : 'Recevoir un code'}
          </button>
        </>
      ) : (
        <>
          <Champ label={`Code reçu à ${envoye} (6 chiffres)`} aide="Regarde aussi dans les spams. Le code est valable 10 minutes.">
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
          <Champ label="Ma question secrète" aide="Une question dont toi seule connais la réponse (pas une date d'anniversaire que tout le monde connaît).">
            <input className="input" value={question} onChange={(e) => setQuestion(e.target.value)} placeholder="Ex. : Le surnom que me donnait ma grand-mère ?" />
          </Champ>
          <Champ label="Ma réponse" aide="Majuscules et accents ne comptent pas.">
            <input className="input" autoComplete="off" value={reponse} onChange={(e) => setReponse(e.target.value)} />
          </Champ>
          <button
            className="btn btn-primaire btn-large"
            disabled={attente || otp.length !== 6 || question.trim().length < 5 || reponse.trim().length < 2}
            onClick={() =>
              agir(async () => {
                await activerSecurite(compteId, otp, question, reponse);
                toast('Double vérification activée 🔐');
                onFermer();
              })
            }
          >
            {attente ? 'Activation…' : 'Activer'}
          </button>
          <button className="btn btn-fantome" onClick={() => setEnvoye(null)}>
            Changer d'adresse
          </button>
        </>
      )}
    </Panneau>
  );
}

/** Nouveau code secret à 4 chiffres (pour soi, ou donné par l'administratrice). */
function NouveauCode({ ouvert, onFermer, compteId, pour }: { ouvert: boolean; onFermer: () => void; compteId: string; pour: string }) {
  const [pin, setPin] = useState('');
  const [attente, setAttente] = useState(false);
  return (
    <Panneau ouvert={ouvert} onFermer={onFermer} titre="🔒 Nouveau code secret">
      <Champ label={`Nouveau code pour ${pour} (4 chiffres)`} aide={pour === 'toi' ? undefined : 'Donne-lui ce code par téléphone. Elle pourra le changer ensuite.'}>
        <input className="input code-input" inputMode="numeric" maxLength={4} value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 4))} placeholder="••••" />
      </Champ>
      <button
        className="btn btn-primaire btn-large"
        disabled={pin.length !== 4 || attente}
        onClick={async () => {
          setAttente(true);
          try {
            await changerCodeSecret(compteId, pin);
            toast('Nouveau code enregistré 🔒');
            setPin('');
            onFermer();
          } catch (e) {
            toast((e as Error).message, 'error');
          } finally {
            setAttente(false);
          }
        }}
      >
        Enregistrer le code
      </button>
    </Panneau>
  );
}

export function ChoixPoste({ valeur, onChange }: { valeur: Poste | null; onChange: (p: Poste | null) => void }) {
  return (
    <div className="choix">
      <button className={`puce ${valeur === null ? 'active' : ''}`} onClick={() => onChange(null)}>
        Non, je suis membre
      </button>
      {POSTES.map((p) => (
        <button key={p} className={`puce ${valeur === p ? 'active' : ''}`} onClick={() => onChange(p)}>
          {POSTE_LABEL[p]}
        </button>
      ))}
    </div>
  );
}

function Validations() {
  const { data } = useApp();
  const enAttente = data.comptes.filter((c) => c.poste_demande && !(c.poste === c.poste_demande && c.poste_valide) && !c.est_admin);
  const [tous, setTous] = useState(false);
  const [edite, setEdite] = useState<Compte | null>(null);
  const [codePour, setCodePour] = useState<Compte | null>(null);
  const nomDe = (c: Compte) => (c.membre_id ? data.membres.find((m) => m.id === c.membre_id)?.nom : null) ?? c.nom;
  const maj = (c: Compte, patch: Partial<Compte>, message: string) => mutate({ kind: 'update', table: 'comptes', key: { id: c.id }, patch }, { message });
  /** Qui occupe déjà cette place (titulaire ou remplaçante) de ce poste. */
  const occupante = (p: Poste, r: Rang, sauf: string) => {
    const x = data.comptes.find((o) => o.id !== sauf && o.poste === p && o.poste_valide && (o.rang ?? 'titulaire') === r);
    return x ? nomDe(x) : null;
  };
  return (
    <Bloc icone="✅" titre="Inscriptions au bureau à valider" ton={enAttente.length ? 'corail' : undefined}>
      {enAttente.length === 0 ? (
        <Vide>Aucune inscription en attente 🎉</Vide>
      ) : (
        <div className="liste">
          {enAttente.map((c) => (
            <div className="ligne" key={c.id} style={{ alignItems: 'flex-start' }}>
              <Avatar nom={nomDe(c)} taille={40} />
              <div className="corps">
                <div className="nom">{nomDe(c)}</div>
                <div className="detail">
                  Demande : {POSTE_LABEL[c.poste_demande!]}
                  {c.telephone ? ` · ${c.telephone}` : ''}
                  {!c.membre_id ? ' · pas encore reliée à un nom' : ''}
                </div>
                {RANGS.every((r) => occupante(c.poste_demande!, r, c.id)) && (
                  <div className="detail montant-corail">Les deux places sont prises : retire d'abord quelqu'un de ce poste (« Voir tous les comptes »).</div>
                )}
                <div className="rangee" style={{ marginTop: 6 }}>
                  {RANGS.map((r) => {
                    const prise = occupante(c.poste_demande!, r, c.id);
                    return (
                      <button
                        key={r}
                        className="btn btn-vert btn-petit"
                        disabled={!!prise}
                        title={prise ? `Place prise par ${prise}` : undefined}
                        onClick={() => maj(c, { poste: c.poste_demande, poste_valide: true, rang: r }, `${nomDe(c)} validée : ${posteComplet(c.poste_demande!, r)}`)}
                      >
                        {rangLabel(c.poste_demande!, r)}
                      </button>
                    );
                  })}
                  <button className="btn btn-rouge btn-petit" onClick={() => maj(c, { poste_demande: null, poste: null, poste_valide: false }, 'Demande refusée')}>
                    Refuser
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
      <button className="lien" onClick={() => setTous(!tous)}>
        {tous ? 'Masquer les comptes' : `Voir tous les comptes (${data.comptes.length})`}
      </button>
      {tous && (
        <div className="liste">
          {data.comptes.map((c) => (
            <button className="ligne cliquable" key={c.id} onClick={() => setEdite(c)}>
              <Avatar nom={nomDe(c)} taille={36} />
              <div className="corps">
                <div className="nom">{nomDe(c)}</div>
                <div className="detail">
                  {c.est_admin ? 'Administratrice' : c.poste && c.poste_valide ? posteComplet(c.poste, c.rang) : 'Membre'}
                  {c.telephone ? ` · ${c.telephone}` : ''}
                </div>
              </div>
              <span className="btn-crayon">✏️</span>
            </button>
          ))}
        </div>
      )}
      <Panneau ouvert={!!edite} onFermer={() => setEdite(null)} titre={edite ? nomDe(edite) : ''}>
        {edite && (
          <>
            <div className="champ">
              <span className="label">Poste au bureau</span>
              <ChoixPoste
                valeur={edite.poste_valide ? edite.poste : null}
                onChange={(p) => {
                  // la place libre : titulaire d'abord, sinon remplaçante
                  const r: Rang | null = p ? (RANGS.find((x) => !occupante(p, x, edite.id)) ?? 'titulaire') : null;
                  if (maj(edite, { poste: p, poste_demande: p, poste_valide: !!p, rang: r }, p ? `Poste attribué : ${posteComplet(p, r)}` : 'Poste retiré')) setEdite(null);
                }}
              />
            </div>
            {edite.poste && edite.poste_valide && (
              <div className="champ">
                <span className="label">Place</span>
                <div className="choix">
                  {RANGS.map((r) => {
                    const prise = occupante(edite.poste!, r, edite.id);
                    return (
                      <button
                        key={r}
                        className={`puce ${(edite.rang ?? 'titulaire') === r ? 'active' : ''}`}
                        disabled={!!prise}
                        onClick={() => {
                          if (maj(edite, { rang: r }, `${nomDe(edite)} : ${posteComplet(edite.poste!, r)}`)) setEdite(null);
                        }}
                      >
                        {rangLabel(edite.poste!, r)}
                        {prise ? ` · ${prise}` : ''}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
            <div className="champ">
              <span className="label">Nom dans la liste de la famille</span>
              <select
                className="input"
                value={edite.membre_id ?? ''}
                onChange={(e) => {
                  maj(edite, { membre_id: e.target.value || null }, 'Compte relié');
                  setEdite(null);
                }}
              >
                <option value="">Non reliée</option>
                {trierMembres(data.membres).map((m) => (
                  <option key={m.id} value={m.id} disabled={data.comptes.some((c) => c.membre_id === m.id && c.id !== edite.id)}>
                    {m.nom}
                  </option>
                ))}
              </select>
            </div>
            {backendMode() !== 'demo' && (
              <button
                className="btn btn-secondaire"
                onClick={() => {
                  setCodePour(edite);
                  setEdite(null);
                }}
              >
                🔒 Donner un nouveau code secret
              </button>
            )}
            {!edite.est_admin && (
              <button
                className="btn btn-secondaire"
                onClick={() => {
                  maj(edite, { est_admin: true }, 'Administratrice ajoutée');
                  setEdite(null);
                }}
              >
                Nommer administratrice
              </button>
            )}
          </>
        )}
      </Panneau>
      {codePour && <NouveauCode ouvert onFermer={() => setCodePour(null)} compteId={codePour.id} pour={nomDe(codePour)} />}
    </Bloc>
  );
}

function MembreSheet({ ouvert, onFermer, membre }: { ouvert: boolean; onFermer: () => void; membre?: Membre | null }) {
  const { data } = useApp();
  const [nom, setNom] = useState('');
  const [tel, setTel] = useState('');
  const [entree, setEntree] = useState('');
  const [init, setInit] = useState<string | null>(null);
  const cle = ouvert ? (membre?.id ?? 'nouveau') : null;
  // « depuis le début » : avant le premier tour
  const premier = toursActifs(data)[0]?.date;
  const debut = premier && premier < aujourdhui() ? premier : aujourdhui();
  if (cle !== init) {
    setInit(cle);
    setNom(membre?.nom ?? '');
    setTel(membre?.telephone ?? '');
    setEntree(membre?.date_entree ?? debut);
  }
  const enregistrer = () => {
    const n = nom.trim().replace(/\s+/g, ' ');
    if (!n || !entree) return;
    const ok = membre
      ? mutate({ kind: 'update', table: 'membres', key: { id: membre.id }, patch: { nom: n, telephone: tel.trim() || null, date_entree: entree } }, { message: 'Enregistré 💛' })
      : mutate(
          { kind: 'insert', table: 'membres', row: { id: uuid(), nom: n, telephone: tel.trim() || null, couleur: couleurAleatoire(n), active: true, date_entree: entree, date_sortie: null, created_at: new Date().toISOString() } },
          { message: `${n} ajoutée à la famille 🌸` },
        );
    if (ok) {
      if (membre) onFermer();
      else {
        setNom('');
        setTel('');
      }
    }
  };
  return (
    <Panneau ouvert={ouvert} onFermer={onFermer} titre={membre ? 'Modifier une membre' : 'Ajouter une membre'}>
      {!membre && <p className="texte-doux petit">Elle apparaîtra automatiquement dans toutes les séances suivantes. Pas besoin qu'elle ait un smartphone.</p>}
      <Champ label="Prénom et nom">
        <input className="input" value={nom} onChange={(e) => setNom(e.target.value)} autoFocus={!membre} />
      </Champ>
      <Champ label="Téléphone (facultatif)">
        <input className="input" type="tel" inputMode="tel" value={tel} onChange={(e) => setTel(e.target.value)} placeholder="+221 77 123 45 67" />
      </Champ>
      <Champ label="Arrivée dans le tour de famille">
        <div className="choix">
          <button type="button" className={`puce ${entree === debut ? 'active' : ''}`} onClick={() => setEntree(debut)}>
            Depuis le début
          </button>
        </div>
        <input className="input" type="date" value={entree} max={aujourdhui()} onChange={(e) => setEntree(e.target.value)} aria-label="Date d'arrivée" />
        {premier && entree > premier && (
          <span className="aide">
            Arrivée en cours de route : celles qui ont déjà reçu avant le {dateCourte(entree)} ne cotiseront pas pour elle à son tour (elle n'a pas cotisé pour elles).
          </span>
        )}
      </Champ>
      <button className="btn btn-primaire btn-large" disabled={!nom.trim() || !entree} onClick={enregistrer}>
        {membre ? 'Enregistrer' : 'Ajouter'}
      </button>
      {membre && (
        <>
          <div className="separateur" />
          {membre.active ? (
            <button
              className="btn btn-secondaire"
              onClick={() => {
                if (mutate({ kind: 'update', table: 'membres', key: { id: membre.id }, patch: { active: false, date_sortie: aujourdhui() } }, { message: `${membre.nom} est désactivée. Son historique est conservé.` })) onFermer();
              }}
            >
              Désactiver (elle ne fait plus partie du tour)
            </button>
          ) : (
            <button
              className="btn btn-vert"
              onClick={() => {
                if (mutate({ kind: 'update', table: 'membres', key: { id: membre.id }, patch: { active: true, date_sortie: null } }, { message: `${membre.nom} est de retour 🌸` })) onFermer();
              }}
            >
              Réactiver
            </button>
          )}
        </>
      )}
    </Panneau>
  );
}

const TABLE_LABEL: Record<string, string> = {
  membres: 'Membres',
  comptes: 'Comptes',
  tours: 'Tours',
  presences: 'Présences',
  cotisations: 'Cotisations',
  amendes: 'Amendes',
  demandes: 'Demandes',
  annonces: 'Annonces',
  reglages: 'Réglages',
};
const ACTION_LABEL: Record<string, string> = {
  insert: 'ajout',
  upsert: 'enregistrement',
  update: 'modification',
  commencer_seance: 'début de séance',
  terminer_tour: 'fin de séance',
};

function resume(j: JournalEntry): string {
  const n = j.nouvelle ?? {};
  const a = j.ancienne ?? {};
  if (j.action === 'update' && j.ancienne) {
    const champs = Object.keys(n).filter((k) => JSON.stringify(n[k]) !== JSON.stringify(a[k]) && !['updated_at'].includes(k));
    return champs.map((k) => `${k} : ${fmt(a[k])} → ${fmt(n[k])}`).join(' · ');
  }
  const parts = Object.entries(n)
    .filter(([k, v]) => v !== null && !['id', 'created_at', 'updated_at', 'saisie_par', 'couleur', 'tour_id', 'membre_id'].includes(k))
    .slice(0, 5)
    .map(([k, v]) => `${k} : ${fmt(v)}`);
  return parts.join(' · ');
}

function fmt(v: unknown): string {
  if (v === null || v === undefined) return '—';
  if (typeof v === 'boolean') return v ? 'oui' : 'non';
  const s = typeof v === 'string' ? v : JSON.stringify(v);
  return s.length > 40 ? s.slice(0, 40) + '…' : s;
}

function JournalSheet({ ouvert, onFermer }: { ouvert: boolean; onFermer: () => void }) {
  const [liste, setListe] = useState<JournalEntry[] | null>(null);
  const [charge, setCharge] = useState(false);
  if (ouvert && !charge) {
    setCharge(true);
    loadJournal()
      .then(setListe)
      .catch(() => {
        setListe([]);
        toast('Impossible de charger le journal sans connexion.', 'error');
      });
  }
  if (!ouvert && charge) {
    setCharge(false);
    setListe(null);
  }
  return (
    <Panneau ouvert={ouvert} onFermer={onFermer} titre="📖 Journal des modifications">
      <p className="texte-doux petit">Qui a fait quoi, et quand. Les 500 dernières modifications.</p>
      {liste === null && <p>Chargement…</p>}
      {liste?.length === 0 && <Vide>Aucune modification enregistrée pour l'instant.</Vide>}
      <div className="liste">
        {liste?.map((j) => (
          <div className="ligne" key={j.id} style={{ alignItems: 'flex-start' }}>
            <div className="corps">
              <div className="nom">
                {j.auteur_nom ?? 'Système'} · {ACTION_LABEL[j.action] ?? j.action} · {TABLE_LABEL[j.table_nom] ?? j.table_nom}
              </div>
              <div className="detail">{dateHeure(j.created_at)}</div>
              <div className="detail" style={{ wordBreak: 'break-word' }}>
                {resume(j)}
              </div>
            </div>
          </div>
        ))}
      </div>
    </Panneau>
  );
}

function ExportBouton() {
  const { data } = useApp();
  const [enCours, setEnCours] = useState(false);
  return (
    <button
      className="btn btn-peche btn-large"
      disabled={enCours}
      onClick={async () => {
        setEnCours(true);
        try {
          let journal: JournalEntry[] = [];
          try {
            journal = await loadJournal(true);
          } catch {
            /* export sans journal si hors ligne */
          }
          telecharger(xlsx(classeur(data, journal)), `tour-de-famille-${aujourdhui()}${backendMode() === 'demo' ? '-demo' : ''}.xlsx`);
          toast('Export Excel téléchargé 📥');
        } finally {
          setEnCours(false);
        }
      }}
    >
      📥 Exporter tout (Excel)
    </button>
  );
}
