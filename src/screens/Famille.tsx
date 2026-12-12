import { useState } from 'react';
import { Avatar, Bloc, Champ, Panneau, Pastille, Vide } from '../components/ui';
import { EnTete } from '../components/EnTete';
import { Contacts } from '../components/Contacts';
import { useApp } from '../data/hooks';
import { backendMode, loadJournal, mutate } from '../data/store';
import { toast } from '../data/toast';
import { aujourdhui, couleurAleatoire, dateHeure, telLien, uuid } from '../lib/format';
import { classeur, telecharger, xlsx } from '../lib/export';
import { trierMembres } from '../lib/rules';
import { POSTES, POSTE_LABEL, type Compte, type JournalEntry, type Membre, type Poste } from '../lib/types';

export function Famille({ onDeconnexion }: { onDeconnexion?: () => void }) {
  const { data, droits } = useApp();
  const [ajout, setAjout] = useState(false);
  const [edition, setEdition] = useState<Membre | null>(null);
  const [journal, setJournal] = useState(false);
  const actives = trierMembres(data.membres.filter((m) => m.active));
  const anciennes = trierMembres(data.membres.filter((m) => !m.active));
  const relie = (id: string) => data.comptes.some((c) => c.membre_id === id);

  return (
    <>
      <EnTete titre="La famille 👭" sous={`${actives.length} membres`} />
      <div className="contenu remonte">
        <MonCompte onDeconnexion={onDeconnexion} />

        {droits.admin && <Validations />}

        <Bloc icone="👑" titre="Le bureau">
          <Contacts details />
        </Bloc>

        <Bloc
          icone="🌸"
          titre="Les membres du tour"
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
            {actives.map((m) => (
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
            ))}
          </div>
          {anciennes.length > 0 && (
            <>
              <h3 style={{ margin: '14px 0 8px' }}>Anciennes membres</h3>
              <div className="liste">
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
              </div>
            </>
          )}
        </Bloc>

        <Bloc icone="🗂️" titre="Transparence et sauvegarde">
          <div className="liste">
            <button className="btn btn-secondaire btn-large" onClick={() => setJournal(true)}>
              📖 Journal des modifications
            </button>
            {droits.admin && <ExportBouton />}
            <p className="texte-doux petit">Rien n'est jamais supprimé : les membres, tours et amendes sont archivés, et chaque modification est notée dans le journal.</p>
          </div>
        </Bloc>
      </div>

      <MembreSheet ouvert={ajout} onFermer={() => setAjout(false)} />
      <MembreSheet ouvert={!!edition} membre={edition} onFermer={() => setEdition(null)} />
      <JournalSheet ouvert={journal} onFermer={() => setJournal(false)} />
    </>
  );
}

function MonCompte({ onDeconnexion }: { onDeconnexion?: () => void }) {
  const { me, moi, data } = useApp();
  const [relier, setRelier] = useState(false);
  const [poste, setPoste] = useState(false);
  if (!me) return null;
  const statutPoste = me.est_admin
    ? 'Administratrice'
    : me.poste && me.poste_valide
      ? POSTE_LABEL[me.poste]
      : me.poste_demande
        ? `${POSTE_LABEL[me.poste_demande]} (en attente de validation)`
        : 'Membre';
  return (
    <section className="carte">
      <div className="ligne" style={{ background: 'none', padding: 0 }}>
        <Avatar membre={moi} nom={me.nom} taille={52} />
        <div className="corps">
          <div className="nom">{moi?.nom ?? me.nom}</div>
          <div className="detail">{statutPoste}</div>
        </div>
        {me.poste_demande && !me.poste_valide && !me.est_admin && <Pastille ton="peche">En attente</Pastille>}
      </div>
      <div className="rangee" style={{ marginTop: 12 }}>
        {!moi && (
          <button className="btn btn-primaire btn-petit" onClick={() => setRelier(true)}>
            Me relier à mon nom
          </button>
        )}
        {moi && (
          <button className="btn btn-secondaire btn-petit" onClick={() => setRelier(true)}>
            Changer de nom
          </button>
        )}
        {!me.est_admin && (
          <button className="btn btn-secondaire btn-petit" onClick={() => setPoste(true)}>
            {me.poste_demande ? 'Mon poste au bureau' : 'Je fais partie du bureau'}
          </button>
        )}
        {onDeconnexion && (
          <button className="btn btn-fantome btn-petit" onClick={onDeconnexion}>
            Se déconnecter
          </button>
        )}
      </div>
      <Panneau ouvert={relier} onFermer={() => setRelier(false)} titre="Qui es-tu dans la famille ?">
        <ChoixNom
          compte={me}
          onChoisi={(id) => {
            if (mutate({ kind: 'update', table: 'comptes', key: { id: me.id }, patch: { membre_id: id } }, { skipCheck: true, message: 'Ton compte est relié à ton nom 💛' })) setRelier(false);
          }}
        />
        {data.membres.length === 0 && <p className="texte-doux petit">La liste est vide : le secrétariat doit d'abord saisir les noms.</p>}
      </Panneau>
      <Panneau ouvert={poste} onFermer={() => setPoste(false)} titre="Mon poste au bureau">
        <p className="texte-doux">L'administratrice valide chaque poste. En attendant, tu as les mêmes droits qu'une membre.</p>
        <ChoixPoste
          valeur={me.poste_demande}
          onChange={(p) => {
            if (mutate({ kind: 'update', table: 'comptes', key: { id: me.id }, patch: { poste_demande: p } }, { skipCheck: true, message: p ? 'Demande envoyée à l’administratrice' : 'C’est noté' })) setPoste(false);
          }}
        />
      </Panneau>
    </section>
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

export function ChoixNom({ compte, onChoisi }: { compte: Compte | null; onChoisi: (membreId: string) => void }) {
  const { data } = useApp();
  const [q, setQ] = useState('');
  const pris = new Set(data.comptes.filter((c) => c.membre_id && c.id !== compte?.id).map((c) => c.membre_id));
  const liste = trierMembres(data.membres.filter((m) => m.active && m.nom.toLowerCase().includes(q.trim().toLowerCase())));
  return (
    <div className="liste">
      <input className="input" placeholder="🔍 Chercher mon nom" value={q} onChange={(e) => setQ(e.target.value)} />
      {liste.map((m) => (
        <button key={m.id} className="ligne cliquable" disabled={pris.has(m.id)} style={pris.has(m.id) ? { opacity: 0.5 } : undefined} onClick={() => onChoisi(m.id)}>
          <Avatar membre={m} taille={38} />
          <div className="corps nom">{m.nom}</div>
          {pris.has(m.id) ? <Pastille ton="gris">Déjà reliée</Pastille> : <span className="gras" style={{ color: 'var(--rose-dark)' }}>C'est moi</span>}
        </button>
      ))}
      {liste.length === 0 && <p className="texte-doux">Ton nom n'est pas dans la liste ? Appelle le secrétariat pour qu'il t'ajoute.</p>}
    </div>
  );
}

function Validations() {
  const { data } = useApp();
  const enAttente = data.comptes.filter((c) => c.poste_demande && !(c.poste === c.poste_demande && c.poste_valide) && !c.est_admin);
  const [tous, setTous] = useState(false);
  const [edite, setEdite] = useState<Compte | null>(null);
  const nomDe = (c: Compte) => (c.membre_id ? data.membres.find((m) => m.id === c.membre_id)?.nom : null) ?? c.nom;
  const maj = (c: Compte, patch: Partial<Compte>, message: string) => mutate({ kind: 'update', table: 'comptes', key: { id: c.id }, patch }, { message });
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
                <div className="rangee" style={{ marginTop: 6 }}>
                  <button className="btn btn-vert btn-petit" onClick={() => maj(c, { poste: c.poste_demande, poste_valide: true }, `${nomDe(c)} validée : ${POSTE_LABEL[c.poste_demande!]}`)}>
                    Valider
                  </button>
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
                  {c.est_admin ? 'Administratrice' : c.poste && c.poste_valide ? POSTE_LABEL[c.poste] : 'Membre'}
                  {c.email ? ` · ${c.email}` : ''}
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
                  maj(edite, { poste: p, poste_demande: p, poste_valide: !!p }, p ? `Poste attribué : ${POSTE_LABEL[p]}` : 'Poste retiré');
                  setEdite(null);
                }}
              />
            </div>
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
    </Bloc>
  );
}

function MembreSheet({ ouvert, onFermer, membre }: { ouvert: boolean; onFermer: () => void; membre?: Membre | null }) {
  const [nom, setNom] = useState('');
  const [tel, setTel] = useState('');
  const [init, setInit] = useState<string | null>(null);
  const cle = ouvert ? (membre?.id ?? 'nouveau') : null;
  if (cle !== init) {
    setInit(cle);
    setNom(membre?.nom ?? '');
    setTel(membre?.telephone ?? '');
  }
  const enregistrer = () => {
    const n = nom.trim().replace(/\s+/g, ' ');
    if (!n) return;
    const ok = membre
      ? mutate({ kind: 'update', table: 'membres', key: { id: membre.id }, patch: { nom: n, telephone: tel.trim() || null } }, { message: 'Enregistré 💛' })
      : mutate(
          { kind: 'insert', table: 'membres', row: { id: uuid(), nom: n, telephone: tel.trim() || null, couleur: couleurAleatoire(n), active: true, date_entree: aujourdhui(), date_sortie: null, created_at: new Date().toISOString() } },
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
      <button className="btn btn-primaire btn-large" disabled={!nom.trim()} onClick={enregistrer}>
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
