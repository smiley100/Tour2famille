import { useMemo, useRef, useState } from 'react';
import { Avatar, Bloc, Champ, ListeCourte, Panneau, Pastille, Vide } from '../components/ui';
import { EnTete } from '../components/EnTete';
import { BandeauInstaller } from '../components/Installer';
import { Contacts } from '../components/Contacts';
import { TirageSheet } from './Tirage';
import { QuiEsTuSheet } from './Bienvenue';
import { ResumeCaisse } from './CaisseFamille';
import { binome, useApp } from '../data/hooks';
import { mutate } from '../data/store';
import { envoyerPhoto, useMetaPhotos, usePhoto } from '../data/photos';
import { toast } from '../data/toast';
import { reduireImage } from '../lib/image';
import { peutChangerPhoto, photoEnAttente } from '../lib/perms';
import { aller } from '../lib/nav';
import { compteARebours, dateAbregee, dateCourte, dateHeure, dateTitre, fcfa, heure, prenom, uuid } from '../lib/format';
import {
  amendesDues,
  analyseAbsences,
  cagnotte,
  cotisationsDues,
  nomMembre,
  permissionEnAttente,
  prochainTour,
  soldeMembre,
  type CotisationDue,
} from '../lib/rules';
import type { Amende, Data, Tour } from '../lib/types';

export function libelleTour(data: Data, tourId: string | null): string {
  if (!tourId) return '';
  const t = data.tours.find((x) => x.id === tourId);
  return t ? `Tour n°${t.numero} (${dateCourte(t.date)})` : '';
}

export const STATUT_DEMANDE = {
  en_attente: { label: 'En attente', ton: 'peche' as const },
  acceptee: { label: 'Acceptée', ton: 'sauge' as const },
  refusee: { label: 'Refusée', ton: 'rouge' as const },
};

export function Accueil() {
  const { data, moi, droits, me } = useApp();
  const [annonceOuverte, setAnnonceOuverte] = useState(false);
  const [tirageOuvert, setTirageOuvert] = useState(false);

  const calc = useMemo(() => {
    const prochain = prochainTour(data);
    const abs = analyseAbsences(data);
    const cotDues = cotisationsDues(data);
    const amDues = amendesDues(data);
    return { prochain, abs, cotDues, amDues };
  }, [data]);
  const { prochain, abs, cotDues, amDues } = calc;
  const r = data.reglages;

  // Personnes ayant atteint 2 absences : cas à confirmer ou amende « absences » non réglée
  const amendesAbsencesDues = abs.cas.filter((c) => !c.amende || (!c.amende.annulee && !c.amende.payee));

  return (
    <>
      <EnTete
        titre="Tour de famille"
        sous={moi ? `Bonjour ${prenom(moi.nom)} 💛` : me ? `Bonjour ${prenom(me.nom)} 💛` : 'Bienvenue 💛'}
      />
      <div className="contenu remonte">
        <PhotoFamille />
        <BandeauInstaller />
        <MaSituation />
        {droits.admin && <RappelPhotos />}

        {/* 1. Prochain tour */}
        <ProchainTour tour={prochain} onTirage={() => setTirageOuvert(true)} />

        {/* La caisse de la famille : tout le monde voit combien il y a */}
        <ResumeCaisse />

        {/* 2. Annonces : la dernière, en entier */}
        <Bloc
          icone="📣"
          titre="Annonces"
          action={
            droits.communication && (
              <button className="btn-crayon" onClick={() => setAnnonceOuverte(true)}>
                + Publier
              </button>
            )
          }
        >
          <Annonces limite={2} />
        </Bloc>

        <h2 className="sous-titre-accueil">En un coup d'œil</h2>
        <p className="texte-doux petit" style={{ margin: '-4px 4px 4px' }}>
          Touche une rubrique pour l'ouvrir.
        </p>

        {/* 2. À risque d'amende */}
        <Bloc icone="⚠️" titre="À risque d'amende" ton="rouge" id="risque" repliable nombre={amendesAbsencesDues.length + abs.aRisque.filter((x) => !amendesAbsencesDues.some((c) => c.membre_id === x.membre_id)).length}>
          {amendesAbsencesDues.length === 0 && abs.aRisque.length === 0 ? (
            <Vide>Personne n'est à risque 🎉</Vide>
          ) : (
            <div className="liste">
              {amendesAbsencesDues.map((c) => {
                const encore = abs.aRisque.find((x) => x.membre_id === c.membre_id);
                return (
                  <div className="ligne" key={c.membre_id + c.tour.id}>
                    <Avatar membre={data.membres.find((m) => m.id === c.membre_id)} />
                    <div className="corps">
                      <div className="tete-nom">
                        <span className="nom">{nomMembre(data, c.membre_id)}</span>
                        <Pastille ton="rouge-fonce">Amende due</Pastille>
                      </div>
                      <div className="detail">
                        Absente le {dateCourte(c.tours[0].date)} et le {dateCourte(c.tours[1].date)}, sans permission acceptée
                      </div>
                      <div className="detail gras montant-rouge">
                        Amende : {fcfa(c.amende?.montant ?? r.amende_absences, 'montant à fixer')}
                        {!c.amende && ' · à confirmer par la trésorerie'}
                      </div>
                      {encore && (
                        <div className="detail gras montant-rouge">
                          ⚠️ Absente aussi le {dateCourte(encore.tour.date)} : nouvelle amende si absente {prochain ? `le ${dateCourte(prochain.date)}` : 'au prochain tour'}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
              {abs.aRisque
                .filter((x) => !amendesAbsencesDues.some((c) => c.membre_id === x.membre_id))
                .map((x) => (
                  <div className="ligne" key={x.membre_id}>
                    <Avatar membre={data.membres.find((m) => m.id === x.membre_id)} />
                    <div className="corps">
                      <div className="tete-nom">
                        <span className="nom">{nomMembre(data, x.membre_id)}</span>
                        <Pastille ton="rouge">1 absence sur 2</Pastille>
                      </div>
                      <div className="detail">Absente le {dateCourte(x.tour.date)}</div>
                      <div className="detail gras montant-rouge">
                        {prochain
                          ? `Amende si absente le ${dateCourte(prochain.date)} : ${fcfa(r.amende_absences, 'montant à fixer')}`
                          : `Amende si absente au prochain tour : ${fcfa(r.amende_absences, 'montant à fixer')}`}
                      </div>
                      {permissionEnAttente(data, x.membre_id) && <div className="detail gras">⏳ Demande en cours d'examen</div>}
                    </div>
                  </div>
                ))}
            </div>
          )}
        </Bloc>

        {/* 3. Cotisations non versées */}
        <Bloc icone="💸" titre="Cotisations non versées" ton="corail" repliable nombre={cotDues.length}>
          <CotisationsNonVersees dues={cotDues} />
        </Bloc>

        {/* 4. Amendes non payées */}
        <Bloc icone="🧾" titre="Amendes non payées" ton="corail" repliable nombre={amDues.length}>
          <AmendesNonPayees amendes={amDues} />
        </Bloc>

        {/* 5. Règles */}
        <Bloc icone="📌" titre="Les règles de la tontine" repliable>
          <div className="regles">
            <div className="regle">
              <span className="ico">⏰</span>
              <b>Après {heure(r.heure_debut)}</b>
              <span>Amende de {fcfa(r.amende_retard_1)}</span>
            </div>
            <div className="regle">
              <span className="ico">🏃🏾‍♀️</span>
              <b>Après {heure(r.heure_limite)}</b>
              <span>Amende de {fcfa(r.amende_retard_2)}</span>
            </div>
            <div className="regle large">
              <span className="ico">🚪</span>
              <b>2 absences de suite sans permission acceptée</b>
              <span>Amende : {fcfa(r.amende_absences, 'montant à fixer')}</span>
            </div>
            <div className="regle">
              <span className="ico">✉️</span>
              <b>Une permission ?</b>
              <span>On la demande à la trésorerie, qui accepte ou refuse.</span>
            </div>
            <div className="regle">
              <span className="ico">💰</span>
              <b>Cotisation</b>
              <span>{fcfa(r.montant_cotisation, 'Montant à fixer')} par tour</span>
            </div>
          </div>
        </Bloc>

        {/* 6. Historique des amendes */}
        <Bloc icone="📜" titre="Historique des amendes" repliable>
          <HistoriqueAmendes limite={5} />
          <button className="lien" onClick={() => aller('caisse/amendes')}>
            Voir tout l'historique →
          </button>
        </Bloc>

        {/* 7. Demandes */}
        <Bloc icone="📨" titre="Demandes et décisions" repliable nombre={data.demandes.filter((d) => d.statut === 'en_attente').length}>
          <DemandesRecentes limite={5} />
        </Bloc>


        {/* 9. Contacts */}
        <Bloc icone="📞" titre="Une erreur ? Appelle le bureau" repliable>
          <p className="texte-doux petit" style={{ marginBottom: 10 }}>
            Si quelque chose vous semble faux, appelez la responsable du poste concerné.
          </p>
          <Contacts />
        </Bloc>
      </div>

      <AnnonceSheet ouvert={annonceOuverte} onFermer={() => setAnnonceOuverte(false)} />
      <TirageSheet ouvert={tirageOuvert} onFermer={() => setTirageOuvert(false)} />
    </>
  );
}

function RappelPhotos() {
  const { data } = useApp();
  const meta = useMetaPhotos();
  const n = data.membres.filter((m) => photoEnAttente(meta, m.id)).length;
  if (!n) return null;
  return (
    <button className="banniere doit" style={{ width: '100%', textAlign: 'left', font: 'inherit' }} onClick={() => aller('famille')}>
      <span className="gros">📷</span>
      <div>
        <b>{n === 1 ? '1 photo de profil' : `${n} photos de profil`}</b> à valider · onglet Famille
      </div>
    </button>
  );
}

/** La photo de famille, en haut de l'accueil. Rangée dans le classeur, jamais dans le code public. */
function PhotoFamille() {
  const { me } = useApp();
  const src = usePhoto('famille');
  const peut = !peutChangerPhoto(me, 'famille');
  const [envoi, setEnvoi] = useState(false);
  const [grande, setGrande] = useState(false);
  const champ = useRef<HTMLInputElement>(null);
  if (!src && !peut) return null;
  const choisir = async (f: File | undefined) => {
    if (!f) return;
    setEnvoi(true);
    try {
      await envoyerPhoto('famille', await reduireImage(f));
      toast('Photo de famille enregistrée 📸');
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setEnvoi(false);
      if (champ.current) champ.current.value = '';
    }
  };
  return (
    <section className="photo-famille">
      {src ? (
        <button className="photo-image" onClick={() => setGrande(true)} aria-label="Agrandir la photo de famille">
          <img src={src} alt="Notre famille" />
        </button>
      ) : (
        <button className="photo-vide" onClick={() => champ.current?.click()} disabled={envoi}>
          <span style={{ fontSize: 34 }}>📷</span>
          Ajouter la photo de famille
        </button>
      )}
      {src && peut && (
        <button className="photo-changer" onClick={() => champ.current?.click()} disabled={envoi}>
          📷 Changer
        </button>
      )}
      {envoi && <div className="photo-envoi">Envoi de la photo…</div>}
      <input ref={champ} type="file" accept="image/*" hidden onChange={(e) => void choisir(e.target.files?.[0])} />
      <Panneau ouvert={grande} onFermer={() => setGrande(false)} titre="Notre famille 💛">
        {src && <img src={src} alt="Notre famille" style={{ width: '100%', borderRadius: 16 }} />}
      </Panneau>
    </section>
  );
}

function MaSituation() {
  const { data, moi } = useApp();
  const [qui, setQui] = useState(false);
  if (!moi) {
    return (
      <div className="banniere doit">
        <span className="gros">👋</span>
        <div>
          Touche ton nom pour voir ta situation personnelle.{' '}
          <button className="lien" onClick={() => setQui(true)}>
            Qui es-tu ?
          </button>
        </div>
        <QuiEsTuSheet ouvert={qui} onFermer={() => setQui(false)} />
      </div>
    );
  }
  const abs = analyseAbsences(data);
  const prochain = prochainTour(data);
  const risque = abs.aRisque.find((x) => x.membre_id === moi.id);
  const amendeAbs = abs.cas.find((c) => c.membre_id === moi.id && (!c.amende || (!c.amende.annulee && !c.amende.payee)));
  const solde = soldeMembre(data, moi.id);
  const messages: { ton: 'risque' | 'doit'; texte: string }[] = [];
  if (risque) {
    messages.push({
      ton: 'risque',
      texte: `Tu as 1 absence : viens au prochain tour${prochain ? ` (${dateCourte(prochain.date)})` : ''} pour éviter l'amende.`,
    });
  }
  if (amendeAbs && !amendeAbs.amende) messages.push({ ton: 'risque', texte: "Tu as manqué 2 tours de suite sans permission : une amende va s'appliquer." });
  if (solde.du > 0 || solde.aFixer > 0) {
    const parts: string[] = [];
    const am = solde.amendesDues.reduce((s, a) => s + (a.montant ?? 0), 0);
    const co = solde.cotisationsDues.reduce((s, c) => s + (c.montant ?? 0), 0);
    if (solde.amendesDues.length) parts.push(`${fcfa(am)} d'amendes`);
    if (solde.cotisationsDues.length) parts.push(`${solde.cotisationsDues.length} cotisation${solde.cotisationsDues.length > 1 ? 's' : ''}${co ? ` (${fcfa(co)})` : ''}`);
    for (const a of solde.appelsDus) parts.push(`${fcfa(a.montant)} pour l’appel « ${a.motif} »`);
    messages.push({ ton: 'doit', texte: `Tu dois ${parts.length > 1 ? parts.slice(0, -1).join(', ') + ' et ' + parts.at(-1) : parts[0]}.` });
  }
  if (messages.length === 0) {
    return (
      <div className="banniere ok">
        <span className="gros">🌸</span>
        <div>Tout est en ordre, merci ! 💛</div>
      </div>
    );
  }
  const ton = messages.some((m) => m.ton === 'risque') ? 'risque' : 'doit';
  return (
    <div className={`banniere ${ton}`} role="status">
      <span className="gros">{ton === 'risque' ? '⚠️' : '💸'}</span>
      <div>
        {messages.length === 1 ? (
          messages[0].texte
        ) : (
          <>
            Ma situation :
            <ul>
              {messages.map((m) => (
                <li key={m.texte}>{m.texte}</li>
              ))}
            </ul>
          </>
        )}
      </div>
    </div>
  );
}

function ProchainTour({ tour, onTirage }: { tour: Tour | null; onTirage: () => void }) {
  const { data, droits } = useApp();
  if (!tour) {
    return (
      <section className="carte prochain">
        <div className="prochain-haut wax">
          <h2>Prochain tour</h2>
          <p style={{ marginTop: 6 }}>Pas encore programmé. La présidence va bientôt tirer au sort le prochain binôme 🎲</p>
        </div>
        {droits.presidence && (
          <div className="prochain-bas">
            <button className="btn btn-primaire btn-large" onClick={onTirage}>
              🎲 Tirer au sort le prochain binôme
            </button>
          </div>
        )}
      </section>
    );
  }
  const c = cagnotte(data, tour);
  return (
    <section className="carte prochain" aria-label="Prochain tour">
      <div className="prochain-haut wax">
        <span className="rebours">{tour.statut === 'en_cours' ? '🎉 Séance en cours' : compteARebours(tour.date)}</span>
        <div className="date">{dateTitre(tour.date)}</div>
        <h2>Chez {binome(data, tour)}</h2>
      </div>
      <div className="prochain-bas">
        {tour.lieu && (
          <div className="info-ligne">
            <span className="ico">📍</span>
            <span>{tour.lieu}</span>
          </div>
        )}
        <div className="info-ligne">
          <span className="ico">⏰</span>
          <span>
            Arrivée à <b>{heure(tour.heure_debut)}</b> (amende après {heure(tour.heure_debut)})
          </span>
        </div>
        <div className="chiffres">
          <div className="chiffre">
            <b>{fcfa(c.montant)}</b>
            <span>par personne</span>
          </div>
          <div className="chiffre">
            <b>{fcfa(c.prevu)}</b>
            <span>cagnotte prévue</span>
          </div>
          <div className="chiffre">
            <b>{c.egal ? fcfa(c.parHote[0]?.prevu ?? null) : c.parHote.map((h) => fcfa(h.prevu)).join(' / ')}</b>
            <span>pour chaque hôte</span>
          </div>
        </div>
        <div className="rangee">
          {tour.statut === 'en_cours' && (
            <button className="btn btn-primaire" onClick={() => aller(`seance/${tour.id}`)}>
              {droits.secretariat || droits.tresorerie ? 'Ouvrir la séance' : 'Suivre la séance en direct'}
            </button>
          )}
          <button className="btn btn-secondaire" onClick={() => aller(`tours/${tour.id}`)}>
            Voir le tour
          </button>
        </div>
      </div>
    </section>
  );
}

export function CotisationsNonVersees({ dues, membreId }: { dues: CotisationDue[]; membreId?: string }) {
  const { data } = useApp();
  const liste = membreId ? dues.filter((d) => d.membre_id === membreId) : dues;
  if (liste.length === 0) return <Vide>Toutes les cotisations sont versées 🎉</Vide>;
  const parTour = new Map<string, CotisationDue[]>();
  for (const d of liste) parTour.set(d.tour.id, [...(parTour.get(d.tour.id) ?? []), d]);
  return (
    <div className="liste">
      {[...parTour.values()].map((items) => {
        const t = items[0].tour;
        const total = items.some((d) => d.montant === null) ? null : items.reduce((s, d) => s + (d.montant ?? 0), 0);
        return (
          <div key={t.id} className="liste">
            <div className="gras" style={{ color: 'var(--corail-fonce)' }}>
              Tour n°{t.numero} · {dateAbregee(t.date)} · il manque {total === null ? `${items.length} cotisation${items.length > 1 ? 's' : ''} (montant à fixer)` : fcfa(total)} pour{' '}
              {(() => {
                const hotes = new Set(items.flatMap((d) => d.hotes));
                return hotes.size === [t.hote_1, t.hote_2].filter(Boolean).length ? binome(data, t) : [...hotes].map((h) => nomMembre(data, h).split(' ')[0]).join(' & ');
              })()}
            </div>
            <ListeCourte limite={4} quoi="personnes">{items.map((d) => (
              <div className="ligne" key={d.membre_id}>
                <Avatar membre={data.membres.find((m) => m.id === d.membre_id)} taille={38} />
                <div className="corps">
                  <div className="nom">{nomMembre(data, d.membre_id)}</div>
                  <div className="detail">
                    {d.hotes.length === [t.hote_1, t.hote_2].filter(Boolean).length
                      ? `Cotisation du tour n°${t.numero}`
                      : `Part de ${d.hotes.map((h) => nomMembre(data, h).split(' ')[0]).join(' et ')} (tour n°${t.numero})`}
                  </div>
                </div>
                <div className="droite">
                  <span className="montant-corail">{fcfa(d.montant)}</span>
                  <Pastille ton="corail">Non versée</Pastille>
                </div>
              </div>
            ))}</ListeCourte>
          </div>
        );
      })}
    </div>
  );
}

function AmendesNonPayees({ amendes }: { amendes: Amende[] }) {
  const { data } = useApp();
  if (amendes.length === 0) return <Vide>Aucune amende en attente 🎉</Vide>;
  const parPersonne = new Map<string, number>();
  for (const a of amendes) parPersonne.set(a.membre_id, (parPersonne.get(a.membre_id) ?? 0) + (a.montant ?? 0));
  const totaux = [...parPersonne.entries()].sort((a, b) => b[1] - a[1]);
  return (
    <div className="liste">
      <ListeCourte limite={4} quoi="amendes">
        {amendes.map((a) => (
          <LigneAmende key={a.id} a={a} />
        ))}
      </ListeCourte>
      <div className="separateur" />
      <h3>Total dû par personne</h3>
      <ListeCourte limite={5} quoi="personnes">{totaux.map(([id, total]) => (
        <div className="ligne" key={id}>
          <Avatar membre={data.membres.find((m) => m.id === id)} taille={36} />
          <div className="corps nom">{nomMembre(data, id)}</div>
          <div className="droite montant-rouge">{fcfa(total)}</div>
        </div>
      ))}</ListeCourte>
    </div>
  );
}

export function motifAmende(a: Amende): string {
  if (a.type === 'absences') return a.motif || '2 absences consécutives sans permission';
  return a.motif || (a.type === 'retard' ? 'Retard' : 'Autre');
}

export function LigneAmende({ a, actions }: { a: Amende; actions?: React.ReactNode }) {
  const { data } = useApp();
  const statut = a.annulee ? (
    <Pastille ton="gris">Annulée</Pastille>
  ) : a.payee ? (
    <Pastille ton="sauge">Payée ✓</Pastille>
  ) : (
    <Pastille ton="corail">Non payée</Pastille>
  );
  return (
    <div className="ligne" style={a.annulee ? { opacity: 0.6 } : undefined}>
      <Avatar membre={data.membres.find((m) => m.id === a.membre_id)} taille={38} />
      <div className="corps">
        <div className="nom">{nomMembre(data, a.membre_id)}</div>
        <div className="detail">
          {motifAmende(a)}
          {a.tour_id && ` · ${libelleTour(data, a.tour_id)}`}
        </div>
        {a.annulee && a.motif_annulation && <div className="detail">Annulée : {a.motif_annulation}</div>}
        {actions}
      </div>
      <div className="droite">
        <div className={a.payee ? 'montant-vert' : a.annulee ? 'texte-doux' : 'montant-corail'}>{fcfa(a.montant, 'à fixer')}</div>
        {statut}
      </div>
    </div>
  );
}

export function HistoriqueAmendes({ limite, membreId }: { limite?: number; membreId?: string }) {
  const { data } = useApp();
  let liste = data.amendes.filter((a) => !a.annulee && (!membreId || a.membre_id === membreId));
  liste = [...liste].sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
  if (limite) liste = liste.slice(0, limite);
  if (liste.length === 0) return <Vide>Aucune amende pour l'instant 🌸</Vide>;
  return (
    <div className="liste">
      <ListeCourte limite={limite ?? 5} quoi="amendes">
        {liste.map((a) => (
          <LigneAmende key={a.id} a={a} />
        ))}
      </ListeCourte>
    </div>
  );
}

export function DemandesRecentes({ limite, actions }: { limite?: number; actions?: (id: string) => React.ReactNode }) {
  const { data } = useApp();
  let liste = [...data.demandes].sort((a, b) => {
    if ((a.statut === 'en_attente') !== (b.statut === 'en_attente')) return a.statut === 'en_attente' ? -1 : 1;
    return a.created_at < b.created_at ? 1 : -1;
  });
  if (limite) liste = liste.slice(0, limite);
  if (liste.length === 0) return <Vide>Aucune demande pour l'instant.</Vide>;
  return (
    <div className="liste">
      <ListeCourte limite={limite ?? 8} quoi="demandes">{liste.map((d) => {
        const s = STATUT_DEMANDE[d.statut];
        return (
          <div className="ligne" key={d.id}>
            <Avatar membre={data.membres.find((m) => m.id === d.membre_id)} taille={38} />
            <div className="corps">
              <div className="nom">{nomMembre(data, d.membre_id)}</div>
              <div className="detail">
                {d.type === 'permission' ? "Permission d'absence" : 'Demande'}
                {d.tours.length > 0 && ' · ' + d.tours.map((t) => libelleTour(data, t)).join(', ')}
              </div>
              {d.motif && <div className="detail">« {d.motif} »</div>}
              <div className="detail">
                {d.statut === 'en_attente'
                  ? `Reçue le ${dateHeure(d.created_at)}`
                  : `Décision le ${dateHeure(d.date_decision)}${d.commentaire ? ` · ${d.commentaire}` : ''}`}
              </div>
              {actions?.(d.id)}
            </div>
            <Pastille ton={s.ton}>{s.label}</Pastille>
          </div>
        );
      })}</ListeCourte>
    </div>
  );
}

export function Annonces({ limite }: { limite?: number }) {
  const { data, droits } = useApp();
  let liste = data.annonces.filter((a) => !a.archivee).sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
  if (limite) liste = liste.slice(0, limite);
  if (liste.length === 0) return <Vide>Pas d'annonce pour le moment.</Vide>;
  return (
    <div className="liste">
      {liste.map((a) => (
        <div className="carte douce" key={a.id} style={{ padding: 14 }}>
          <p className="pre">{a.texte}</p>
          <div className="rangee" style={{ alignItems: 'center', marginTop: 8 }}>
            <span className="texte-doux petit" style={{ flex: 1 }}>
              {a.auteur ? `${a.auteur} · ` : ''}
              {dateHeure(a.created_at)}
            </span>
            {droits.communication && (
              <button
                className="btn-crayon"
                onClick={() => mutate({ kind: 'update', table: 'annonces', key: { id: a.id }, patch: { archivee: true } }, { message: 'Annonce retirée (elle reste dans le journal).' })}
              >
                Retirer
              </button>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

function AnnonceSheet({ ouvert, onFermer }: { ouvert: boolean; onFermer: () => void }) {
  const { me, moi } = useApp();
  const [texte, setTexte] = useState('');
  return (
    <Panneau ouvert={ouvert} onFermer={onFermer} titre="Nouvelle annonce">
      <Champ label="Message pour toute la famille">
        <textarea className="input" value={texte} onChange={(e) => setTexte(e.target.value)} placeholder="Ex. : Le prochain tour aura lieu chez…" />
      </Champ>
      <button
        className="btn btn-primaire btn-large"
        disabled={!texte.trim()}
        onClick={() => {
          const ok = mutate(
            { kind: 'insert', table: 'annonces', row: { id: uuid(), texte: texte.trim(), auteur: moi ? prenom(moi.nom) : me?.nom ?? null, archivee: false, created_at: new Date().toISOString() } },
            { message: 'Annonce publiée 📣' },
          );
          if (ok) {
            setTexte('');
            onFermer();
          }
        }}
      >
        Publier
      </button>
    </Panneau>
  );
}
