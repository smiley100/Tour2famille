import { useState } from 'react';
import { Avatar, Bloc, Champ, Panneau, Pastille, Vide } from '../components/ui';
import { EnTete } from '../components/EnTete';
import { TirageSheet } from './Tirage';
import { binome, useApp } from '../data/hooks';
import { mutate } from '../data/store';
import { aller } from '../lib/nav';
import { aujourdhui, compteARebours, dateTitre, fcfa, heure } from '../lib/format';
import {
  aCotise,
  amendeRetard,
  anneesDisponibles,
  cagnotte,
  estHote,
  participants,
  presenceDe,
  trierTours,
} from '../lib/rules';
import type { StatutTour, Tour } from '../lib/types';

export const STATUT_TOUR: Record<StatutTour, { label: string; ton: 'rose' | 'peche' | 'gris' | 'sauge' }> = {
  a_venir: { label: 'À venir', ton: 'rose' },
  en_cours: { label: 'En cours', ton: 'peche' },
  termine: { label: 'Terminé', ton: 'gris' },
  annule: { label: 'Annulé', ton: 'gris' },
};

/** Le bouton « Commencer la séance » s'affiche le jour du tour (ou après, si elle n'a pas été lancée). */
export function seanceOuvrable(t: Tour): boolean {
  if (t.statut === 'en_cours') return true;
  if (t.statut !== 'a_venir') return false;
  return t.date <= aujourdhui(); // le jour J, pas avant (le serveur le vérifie aussi)
}

export function Tours() {
  const { data, droits } = useApp();
  const annees = anneesDisponibles(data);
  const [annee, setAnnee] = useState<number | null>(null);
  const [tirage, setTirage] = useState(false);
  const tours = trierTours(data.tours)
    .reverse()
    .filter((t) => !annee || t.date.startsWith(String(annee)));
  const aVenir = data.tours.some((t) => t.statut === 'a_venir' || t.statut === 'en_cours');

  return (
    <>
      <EnTete titre="Les tours 📅" sous={`${data.tours.filter((t) => t.statut === 'termine').length} tour(s) terminé(s)`} />
      <div className="contenu remonte">
        {droits.presidence && (
          <button className={`btn ${aVenir ? 'btn-secondaire' : 'btn-primaire'} btn-large`} onClick={() => setTirage(true)}>
            🎲 Tirer au sort le prochain binôme
          </button>
        )}
        {annees.length > 1 && (
          <div className="puces">
            <button className={`puce ${annee === null ? 'active' : ''}`} onClick={() => setAnnee(null)}>
              Toutes
            </button>
            {annees.map((a) => (
              <button key={a} className={`puce ${annee === a ? 'active' : ''}`} onClick={() => setAnnee(a)}>
                {a}
              </button>
            ))}
          </div>
        )}
        {tours.length === 0 && (
          <div className="carte">
            <Vide>Aucun tour pour l'instant. Le premier tour aura lieu en janvier 2027 🌸</Vide>
          </div>
        )}
        {tours.map((t) => (
          <CarteTour key={t.id} t={t} />
        ))}
      </div>
      <TirageSheet ouvert={tirage} onFermer={() => setTirage(false)} />
    </>
  );
}

function CarteTour({ t }: { t: Tour }) {
  const { data, droits } = useApp();
  const s = STATUT_TOUR[t.statut];
  const ouvrable = seanceOuvrable(t);
  return (
    <div className="carte" style={t.statut === 'termine' || t.statut === 'annule' ? { opacity: 0.92 } : undefined}>
      <button className="ligne cliquable" style={{ background: 'none', padding: 0 }} onClick={() => aller(`tours/${t.id}`)}>
        <div className="corps">
          <div className="rangee" style={{ alignItems: 'center' }}>
            <h3 style={{ flex: 1 }}>Tour n°{t.numero}</h3>
            <Pastille ton={s.ton}>{s.label}</Pastille>
          </div>
          <div className="gras">
            {dateTitre(t.date)}
          </div>
          <div className="detail">
            🏠 Chez {binome(data, t)}
            {t.statut === 'a_venir' && ` · ${compteARebours(t.date)}`}
          </div>
        </div>
        <span aria-hidden style={{ fontSize: '1.4rem', color: 'var(--rose)' }}>
          ›
        </span>
      </button>
      {ouvrable && (
        <div style={{ marginTop: 12 }}>
          {droits.secretariat || droits.tresorerie ? (
            <button className="btn btn-primaire btn-large" onClick={() => aller(`seance/${t.id}`)}>
              {t.statut === 'en_cours' ? '▶️ Reprendre la séance' : '▶️ Commencer la séance'}
            </button>
          ) : (
            t.statut === 'en_cours' && (
              <button className="btn btn-secondaire btn-large" onClick={() => aller(`seance/${t.id}`)}>
                👀 Suivre la séance en direct
              </button>
            )
          )}
        </div>
      )}
    </div>
  );
}

/** La fiche d'un tour : tout au même endroit. */
export function FicheTour({ id }: { id: string }) {
  const { data, droits } = useApp();
  const t = data.tours.find((x) => x.id === id);
  const [edition, setEdition] = useState<null | 'infos' | 'ambiance' | 'compte_rendu'>(null);
  if (!t) {
    return (
      <div className="plein">
        <div className="plein-inner">
          <EnTete titre="Tour introuvable" gauche={<button className="retour" onClick={() => aller('tours')}>←</button>} />
        </div>
      </div>
    );
  }
  const c = cagnotte(data, t);
  const pers = participants(data, t);
  const s = STATUT_TOUR[t.statut];
  return (
    <div className="plein">
      <div className="plein-inner">
        <EnTete
          titre={`Tour n°${t.numero}`}
          sous={<span>{dateTitre(t.date)}</span>}
          gauche={
            <button className="retour" onClick={() => aller('tours')} aria-label="Retour aux tours">
              ←
            </button>
          }
        />
        <div className="contenu remonte">
          <section className="carte">
            <div className="carte-titre">
              <h2>🏠 Chez {binome(data, t, false)}</h2>
              {droits.presidence && (
                <button className="btn-crayon" onClick={() => setEdition('infos')} aria-label="Modifier la date, l'heure, le lieu ou les hôtes du tour">
                  ✏️ Modifier
                </button>
              )}
            </div>
            <div className="liste">
              <div className="rangee" style={{ alignItems: 'center' }}>
                <Pastille ton={s.ton}>{s.label}</Pastille>
                {t.statut === 'a_venir' && <span className="gras">{compteARebours(t.date)}</span>}
              </div>
              {t.lieu && <div>📍 {t.lieu}</div>}
              <div>⏰ Arrivée à {heure(t.heure_debut)}</div>
              {t.statut === 'annule' && t.motif_annulation && <div>❌ Annulé : {t.motif_annulation}</div>}
              <div className="chiffres">
                <div className="chiffre">
                  <b>{fcfa(c.montant)}</b>
                  <span>par personne</span>
                </div>
                <div className="chiffre">
                  <b>{fcfa(c.prevu)}</b>
                  <span>cagnotte</span>
                </div>
                <div className="chiffre">
                  <b>{c.egal ? fcfa(c.parHote[0]?.prevu ?? null) : c.parHote.map((h) => fcfa(h.prevu)).join(' / ')}</b>
                  <span>par hôte</span>
                </div>
              </div>
              {seanceOuvrable(t) && (droits.secretariat || droits.tresorerie || t.statut === 'en_cours') && (
                <button className="btn btn-primaire btn-large" onClick={() => aller(`seance/${t.id}`)}>
                  {droits.secretariat || droits.tresorerie
                    ? t.statut === 'en_cours'
                      ? '▶️ Reprendre la séance'
                      : '▶️ Commencer la séance'
                    : '👀 Suivre la séance en direct'}
                </button>
              )}
            </div>
          </section>

          <Bloc icone="🎶" titre="Programme d'ambiance" action={droits.ambiance && <button className="btn-crayon" onClick={() => setEdition('ambiance')}>✏️ Modifier</button>}>
            {t.programme_ambiance ? <p className="pre">{t.programme_ambiance}</p> : <Vide>Le programme sera bientôt annoncé 🎉</Vide>}
          </Bloc>

          <Bloc icone="🙋🏾‍♀️" titre="Présences">
            {t.statut === 'a_venir' ? (
              <Vide>Les présences seront notées le jour du tour.</Vide>
            ) : (
              <div className="liste">
                {pers.map((m) => {
                  const p = presenceDe(data, t.id, m.id);
                  const hote = estHote(t, m.id);
                  const am = p?.statut === 'presente' && !hote ? amendeRetard(p.heure_arrivee, t.heure_debut, data.reglages) : 0;
                  const enregistree = data.amendes.find((a) => a.tour_id === t.id && a.membre_id === m.id && a.type === 'retard' && !a.annulee);
                  return (
                    <div className="ligne" key={m.id}>
                      <Avatar membre={m} taille={36} />
                      <div className="corps">
                        <div className="nom">{m.nom}</div>
                        <div className="detail">
                          {hote
                            ? '🏠 Hôte'
                            : p?.statut === 'presente'
                              ? `Arrivée à ${heure(p.heure_arrivee)}`
                              : p?.statut === 'absente'
                                ? 'Absente'
                                : 'Pas encore arrivée'}
                        </div>
                      </div>
                      {am > 0 && <span className="pastille p-corail">{fcfa(enregistree?.montant ?? am)}</span>}
                      {p?.statut === 'presente' && am === 0 && <span className="pastille p-sauge-doux">Là ✓</span>}
                      {p?.statut === 'absente' && <span className="pastille p-gris">Absente</span>}
                    </div>
                  );
                })}
              </div>
            )}
          </Bloc>

          <Bloc icone="💰" titre="Cotisations">
            <p className="gras" style={{ marginBottom: 8 }}>
              {c.payees} / {c.cotisantes.length} ont cotisé · {fcfa(c.encaisse)} sur {fcfa(c.prevu)}
            </p>
            {t.statut === 'a_venir' ? (
              <Vide>Les cotisations seront cochées le jour du tour.</Vide>
            ) : (
              <div className="liste">
                {c.cotisantes.map((m) => {
                  const ok = aCotise(data, t.id, m.id);
                  return (
                    <div className="ligne" key={m.id}>
                      <Avatar membre={m} taille={36} />
                      <div className="corps nom">{m.nom}</div>
                      {ok ? <span className="pastille p-sauge">Payé ✓</span> : <span className="pastille p-corail">Pas encore</span>}
                    </div>
                  );
                })}
              </div>
            )}
          </Bloc>

          <Bloc icone="📝" titre="Compte rendu" action={droits.secretariat && <button className="btn-crayon" onClick={() => setEdition('compte_rendu')}>✏️ Modifier</button>}>
            {t.compte_rendu ? <p className="pre">{t.compte_rendu}</p> : <Vide>Pas encore de compte rendu.</Vide>}
          </Bloc>
        </div>
      </div>
      <EditionTexte
        ouvert={edition === 'ambiance' || edition === 'compte_rendu'}
        onFermer={() => setEdition(null)}
        tour={t}
        champ={edition === 'compte_rendu' ? 'compte_rendu' : 'programme_ambiance'}
      />
      <EditionInfos ouvert={edition === 'infos'} onFermer={() => setEdition(null)} tour={t} />
    </div>
  );
}

function EditionTexte({ ouvert, onFermer, tour, champ }: { ouvert: boolean; onFermer: () => void; tour: Tour; champ: 'programme_ambiance' | 'compte_rendu' }) {
  const [texte, setTexte] = useState('');
  const [init, setInit] = useState(false);
  if (ouvert && !init) {
    setTexte(tour[champ] ?? '');
    setInit(true);
  }
  if (!ouvert && init) setInit(false);
  const titre = champ === 'compte_rendu' ? 'Compte rendu' : "Programme d'ambiance";
  return (
    <Panneau ouvert={ouvert} onFermer={onFermer} titre={titre}>
      <Champ label={titre} aide={champ === 'programme_ambiance' ? 'Repas, thème, animation…' : undefined}>
        <textarea className="input" value={texte} onChange={(e) => setTexte(e.target.value)} />
      </Champ>
      <button
        className="btn btn-primaire btn-large"
        onClick={() => {
          if (mutate({ kind: 'update', table: 'tours', key: { id: tour.id }, patch: { [champ]: texte.trim() || null } }, { message: 'Enregistré 💛' })) onFermer();
        }}
      >
        Enregistrer
      </button>
    </Panneau>
  );
}

function EditionInfos({ ouvert, onFermer, tour }: { ouvert: boolean; onFermer: () => void; tour: Tour }) {
  const { data } = useApp();
  const [f, setF] = useState({ date: '', heure_debut: '', lieu: '', hote_1: '', hote_2: '' });
  const [init, setInit] = useState(false);
  const [annuler, setAnnuler] = useState(false);
  const [motif, setMotif] = useState('');
  const [annonce, setAnnonce] = useState<string | null>(null);
  if (ouvert && !init) {
    setAnnonce(null);
    setF({ date: tour.date, heure_debut: tour.heure_debut, lieu: tour.lieu ?? '', hote_1: tour.hote_1 ?? '', hote_2: tour.hote_2 ?? '' });
    setAnnuler(false);
    setMotif('');
    setInit(true);
  }
  if (!ouvert && init) setInit(false);
  const actives = data.membres.filter((m) => m.active || m.id === tour.hote_1 || m.id === tour.hote_2).sort((a, b) => a.nom.localeCompare(b.nom, 'fr'));
  const modifiable = tour.statut !== 'annule';
  return (
    <Panneau ouvert={ouvert} onFermer={onFermer} titre={`Tour n°${tour.numero}`}>
      {annonce !== null ? (
        <div className="liste">
          <p className="gras">C'est enregistré 💛 Préviens la famille :</p>
          <textarea className="input" rows={5} value={annonce} onChange={(e) => setAnnonce(e.target.value)} />
          <a className="btn btn-vert btn-large" href={`https://wa.me/?text=${encodeURIComponent(annonce)}`} target="_blank" rel="noopener noreferrer" onClick={() => setTimeout(onFermer, 300)}>
            📲 Envoyer sur WhatsApp
          </a>
          <button className="btn btn-fantome" onClick={onFermer}>
            Plus tard
          </button>
        </div>
      ) : (
        <>
          <Champ label="Date">
            <input className="input" type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} />
          </Champ>
          <Champ label="Heure d'arrivée">
            <input className="input" type="time" value={f.heure_debut} onChange={(e) => setF({ ...f, heure_debut: e.target.value })} />
          </Champ>
          <Champ label="Lieu">
            <input className="input" value={f.lieu} onChange={(e) => setF({ ...f, lieu: e.target.value })} />
          </Champ>
          {(['hote_1', 'hote_2'] as const).map((k, i) => (
            <Champ key={k} label={`Hôte ${i + 1}`}>
              <select className="input" value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })}>
                {actives.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.nom}
                  </option>
                ))}
              </select>
            </Champ>
          ))}
          <button
            className="btn btn-primaire btn-large"
            disabled={!f.date || f.hote_1 === f.hote_2}
            onClick={() => {
              const change = f.date !== tour.date || f.heure_debut !== tour.heure_debut || (f.lieu.trim() || null) !== (tour.lieu ?? null);
              const ok = mutate(
                { kind: 'update', table: 'tours', key: { id: tour.id }, patch: { date: f.date, heure_debut: f.heure_debut, lieu: f.lieu.trim() || null, hote_1: f.hote_1, hote_2: f.hote_2 } },
                { message: 'Tour mis à jour 💛' },
              );
              if (!ok) return;
              if (!change) return onFermer();
              // Proposer de prévenir la famille du changement
              const nouveau = { ...tour, date: f.date, heure_debut: f.heure_debut, lieu: f.lieu.trim() || null, hote_1: f.hote_1, hote_2: f.hote_2 };
              setAnnonce(
                `📅 Changement pour le tour n°${tour.numero} de la tontine :\n` +
                  `${dateTitre(nouveau.date)}${nouveau.heure_debut ? ` à ${heure(nouveau.heure_debut)}` : ''}\n` +
                  (nouveau.lieu ? `📍 ${nouveau.lieu}\n` : '') +
                  `🏠 Hôtes : ${binome(data, nouveau, false)}` +
                  (f.date !== tour.date ? `\n(au lieu du ${dateTitre(tour.date).toLowerCase()})` : ''),
              );
            }}
          >
            Enregistrer
          </button>
          {modifiable && tour.statut === 'a_venir' && (
            <>
              <div className="separateur" />
              {!annuler ? (
                <button className="btn btn-fantome" onClick={() => setAnnuler(true)}>
                  Annuler ce tour…
                </button>
              ) : (
                <div className="carte douce liste">
                  <Champ label="Pourquoi le tour est-il annulé ?">
                    <input className="input" value={motif} onChange={(e) => setMotif(e.target.value)} />
                  </Champ>
                  <button
                    className="btn btn-rouge"
                    disabled={!motif.trim()}
                    onClick={() => {
                      if (mutate({ kind: 'update', table: 'tours', key: { id: tour.id }, patch: { statut: 'annule', motif_annulation: motif.trim() } }, { message: 'Tour annulé (il reste dans l’historique).' })) onFermer();
                    }}
                  >
                    Confirmer l'annulation
                  </button>
                </div>
              )}
            </>
          )}
        </>
      )}
    </Panneau>
  );
}
