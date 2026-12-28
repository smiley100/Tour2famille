import { useState } from 'react';
import { Avatar, Bloc, Champ, ListeCourte, Panneau, Pastille, Vide } from '../components/ui';
import { useApp } from '../data/hooks';
import { mutate } from '../data/store';
import { aller } from '../lib/nav';
import { aujourdhui, dateCourte, fcfa, uuid } from '../lib/format';
import { historiqueCaisse, nomMembre, soldeCaisse, suiviAppel, trierMembres, versementAppel } from '../lib/rules';
import type { Appel, Membre, MouvementCaisse, Moyen } from '../lib/types';

/**
 * La caisse de la famille : les amendes, les appels à cotiser et les dons y entrent ; les dépenses en sortent.
 * (Les cotisations d'un tour, elles, appartiennent aux hôtes.) Tout le monde voit le solde et l'historique ;
 * seule la trésorerie (et l'administratrice) enregistre.
 */

const maintenant = () => new Date().toISOString();

/** Le résumé, pour l'Accueil : le solde, et l'appel en cours. */
export function ResumeCaisse() {
  const { data } = useApp();
  const s = soldeCaisse(data);
  const enCours = (data.appels ?? []).filter((a) => !a.annulee && suiviAppel(data, a).restantes.length > 0);
  return (
    <Bloc icone="💰" titre="Caisse de la famille" repliable ouvertParDefaut>
      <button className="ligne cliquable" onClick={() => aller('caisse/caisse')} aria-label="Voir la caisse de la famille">
        <div className="corps">
          <div className="nom">
            Dans la caisse : <b className={s.total > 0 ? 'montant-vert' : 'texte-doux'}>{fcfa(s.total)}</b>
          </div>
          <div className="detail">Amendes, appels à cotiser et dons, moins les dépenses. Touche pour voir le détail.</div>
        </div>
      </button>
      {enCours.map((a) => {
        const x = suiviAppel(data, a);
        return (
          <div className="detail" key={a.id} style={{ marginTop: 4 }}>
            📣 Appel « {a.motif} » : {fcfa(a.montant)} par personne · {x.versees.length}/{x.concernees.length} ont versé
          </div>
        );
      })}
    </Bloc>
  );
}

/** L'onglet « Caisse de la famille » de la Caisse. */
export function VueCaisseFamille() {
  const { data, droits } = useApp();
  const [sheet, setSheet] = useState<null | 'appel' | 'entree' | 'sortie'>(null);
  const s = soldeCaisse(data);
  const appels = [...(data.appels ?? [])].sort((a, b) => (a.date < b.date ? 1 : -1));
  const ouverts = appels.filter((a) => !a.annulee);
  const histo = historiqueCaisse(data);
  return (
    <>
      <section className="carte">
        <div className="comptage-ligne">
          <span>💰 Dans la caisse</span>
          <b className="montant-vert" data-testid="solde-caisse">
            {fcfa(s.total)}
          </b>
        </div>
        <div className="texte-doux petit">
          💵 En espèces {fcfa(s.especes)} · 📱 Par mobile money {fcfa(s.mobile)}
        </div>
        <div className="texte-doux petit" style={{ marginTop: 4 }}>
          Amendes réglées {fcfa(s.amendes)} + versements (appels, dons) {fcfa(s.entrees)} − dépenses {fcfa(s.sorties)}
        </div>
        <p className="texte-doux petit" style={{ marginTop: 6 }}>
          Les cotisations d’un tour appartiennent aux hôtes. Les amendes et ce qui est versé en dehors des tours appartiennent à la caisse.
        </p>
        {droits.tresorerie && (
          <div className="rangee" style={{ marginTop: 8 }}>
            <button className="btn btn-secondaire btn-petit" onClick={() => setSheet('appel')}>
              📣 Appel à cotiser
            </button>
            <button className="btn btn-secondaire btn-petit" onClick={() => setSheet('entree')}>
              + Entrée
            </button>
            <button className="btn btn-secondaire btn-petit" onClick={() => setSheet('sortie')}>
              − Dépense
            </button>
          </div>
        )}
      </section>

      <Bloc icone="📣" titre="Appels à cotiser" nombre={ouverts.filter((a) => suiviAppel(data, a).restantes.length > 0).length}>
        {appels.length === 0 ? <Vide>Aucun appel à cotiser pour l’instant.</Vide> : <div className="liste">{appels.map((a) => <CarteAppel key={a.id} a={a} />)}</div>}
      </Bloc>

      <Bloc icone="🧾" titre="Historique de la caisse">
        {histo.length === 0 ? (
          <Vide>Rien n’est encore entré dans la caisse.</Vide>
        ) : (
          <div className="liste">
            <ListeCourte limite={10} quoi="mouvements">
              {histo.map((l) => (
                <LigneMouvement key={l.id} l={l} />
              ))}
            </ListeCourte>
          </div>
        )}
      </Bloc>

      <AppelSheet ouvert={sheet === 'appel'} onFermer={() => setSheet(null)} />
      <MouvementSheet sens="entree" ouvert={sheet === 'entree'} onFermer={() => setSheet(null)} />
      <MouvementSheet sens="sortie" ouvert={sheet === 'sortie'} onFermer={() => setSheet(null)} solde={s.total} />
    </>
  );
}

function LigneMouvement({ l }: { l: ReturnType<typeof historiqueCaisse>[number] }) {
  const { data, droits } = useApp();
  const [annuler, setAnnuler] = useState(false);
  const [motif, setMotif] = useState('');
  const m = l.mouvement;
  const qui = l.membre_id ? data.membres.find((x) => x.id === l.membre_id) : undefined;
  return (
    <div className="ligne" style={m?.annulee ? { opacity: 0.55 } : undefined}>
      {qui ? <Avatar membre={qui} taille={36} /> : <span className="gros">{l.montant < 0 ? '🛍️' : '💰'}</span>}
      <div className="corps">
        <div className="nom ellipsis">{l.libelle}</div>
        <div className="detail">
          {dateCourte(l.jour)}
          {qui ? ` · ${qui.nom}` : ''} · {l.moyen === 'mobile_money' ? '📱' : '💵'}
        </div>
        {m?.annulee && <div className="detail">Annulé : {m.motif_annulation}</div>}
        {droits.tresorerie && m && !m.annulee && (
          <div className="rangee" style={{ marginTop: 4 }}>
            {!annuler ? (
              <button className="btn btn-fantome btn-petit" onClick={() => setAnnuler(true)}>
                Annuler…
              </button>
            ) : (
              <>
                <input className="input" placeholder="Pourquoi ? (obligatoire)" value={motif} onChange={(e) => setMotif(e.target.value)} />
                <button
                  className="btn btn-secondaire btn-petit"
                  disabled={!motif.trim()}
                  onClick={() => mutate({ kind: 'update', table: 'caisse', key: { id: m.id }, patch: { annulee: true, motif_annulation: motif.trim() } }, { message: 'Mouvement annulé (il reste dans le journal)' })}
                >
                  Confirmer l’annulation
                </button>
              </>
            )}
          </div>
        )}
      </div>
      <div className="droite">
        <div className={m?.annulee ? 'texte-doux' : l.montant < 0 ? 'montant-corail' : 'montant-vert'}>
          {l.montant < 0 ? '− ' : '+ '}
          {fcfa(Math.abs(l.montant))}
        </div>
        {m?.annulee && <Pastille ton="gris">Annulé</Pastille>}
      </div>
    </div>
  );
}

/** Un appel à cotiser : qui a versé, qui doit encore, qui est dispensée. */
function CarteAppel({ a }: { a: Appel }) {
  const { data, droits } = useApp();
  const [annuler, setAnnuler] = useState(false);
  const [motif, setMotif] = useState('');
  const [voir, setVoir] = useState(false);
  const x = suiviAppel(data, a);
  const verser = (m: Membre, moyen: Moyen) =>
    mutate(
      { kind: 'insert', table: 'caisse', row: { id: uuid(), sens: 'entree', montant: a.montant, motif: null, membre_id: m.id, appel_id: a.id, moyen, date_paiement: maintenant(), annulee: false } },
      { message: `${m.nom} a versé ${fcfa(a.montant)} pour « ${a.motif} » 💰` },
    );
  const dispenser = (m: Membre, oui: boolean) =>
    mutate(
      { kind: 'update', table: 'appels', key: { id: a.id }, patch: { dispensees: oui ? [...(a.dispensees ?? []), m.id] : (a.dispensees ?? []).filter((y) => y !== m.id) } },
      { message: oui ? `${m.nom} est dispensée de cet appel` : `${m.nom} doit de nouveau verser pour cet appel` },
    );
  return (
    <div className="carte douce" data-testid={`appel-${a.id}`}>
      <div className="tete-nom">
        <b>📣 {a.motif}</b>
        {a.annulee ? <Pastille ton="gris">Annulé</Pastille> : x.restantes.length === 0 ? <Pastille ton="sauge">Complet ✓</Pastille> : <Pastille ton="corail">En cours</Pastille>}
      </div>
      <div className="detail">
        {fcfa(a.montant)} par personne · demandé le {dateCourte(a.date)}
      </div>
      <div className="detail gras">
        {x.versees.length}/{x.concernees.length} ont versé · {fcfa(x.recu)} sur {fcfa(x.attendu)}
      </div>
      {a.annulee && a.motif_annulation && <div className="detail">Annulé : {a.motif_annulation}</div>}
      {!a.annulee && x.restantes.length > 0 && (
        <div className="detail" style={{ marginTop: 4 }}>
          Doivent encore : {x.restantes.map((m) => m.nom).join(', ')}
        </div>
      )}
      {x.dispensees.length > 0 && <div className="detail">Dispensées : {x.dispensees.map((m) => m.nom).join(', ')}</div>}
      {droits.tresorerie && !a.annulee && (
        <>
          <button className="lien" style={{ marginTop: 6 }} onClick={() => setVoir(!voir)}>
            {voir ? 'Masquer ▴' : 'Noter les versements ▾'}
          </button>
          {voir && (
            <div className="liste" style={{ marginTop: 6 }}>
              {trierMembres([...x.concernees, ...x.dispensees]).map((m) => {
                const v = versementAppel(data, a.id, m.id);
                const dispensee = (a.dispensees ?? []).includes(m.id);
                return (
                  <div className="ligne" key={m.id} data-testid={`appel-ligne-${m.id}`}>
                    <Avatar membre={m} taille={32} />
                    <div className="corps">
                      <div className="nom ellipsis">{m.nom}</div>
                      <div className="detail">{v ? `A versé ✓ ${v.moyen === 'mobile_money' ? '📱' : '💵'} le ${dateCourte(v.date_paiement)}` : dispensee ? 'Dispensée' : 'Pas encore versé'}</div>
                    </div>
                    {!v && !dispensee && (
                      <div className="rangee" style={{ flexWrap: 'nowrap', gap: 4 }}>
                        <button className="btn btn-vert btn-petit" onClick={() => verser(m, 'especes')} aria-label={`${m.nom} a versé en espèces`}>
                          💵
                        </button>
                        <button className="btn btn-vert btn-petit" onClick={() => verser(m, 'mobile_money')} aria-label={`${m.nom} a versé par mobile money`}>
                          📱
                        </button>
                        <button className="btn btn-fantome btn-petit" onClick={() => dispenser(m, true)} aria-label={`Dispenser ${m.nom}`}>
                          Dispenser
                        </button>
                      </div>
                    )}
                    {!v && dispensee && (
                      <button className="btn btn-fantome btn-petit" onClick={() => dispenser(m, false)}>
                        Retirer la dispense
                      </button>
                    )}
                  </div>
                );
              })}
              <p className="texte-doux petit">Un versement noté par erreur s’annule dans l’historique de la caisse (avec le motif).</p>
            </div>
          )}
          {!annuler ? (
            <button className="btn btn-fantome btn-petit" style={{ marginTop: 6 }} onClick={() => setAnnuler(true)}>
              Annuler l’appel…
            </button>
          ) : (
            <div className="liste" style={{ marginTop: 6 }}>
              <input className="input" placeholder="Pourquoi ? (obligatoire)" value={motif} onChange={(e) => setMotif(e.target.value)} />
              <p className="texte-doux petit">Ce qui a déjà été versé reste dans la caisse.</p>
              <button
                className="btn btn-secondaire btn-petit"
                disabled={!motif.trim()}
                onClick={() => mutate({ kind: 'update', table: 'appels', key: { id: a.id }, patch: { annulee: true, motif_annulation: motif.trim() } }, { message: 'Appel annulé' })}
              >
                Confirmer l’annulation
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function AppelSheet({ ouvert, onFermer }: { ouvert: boolean; onFermer: () => void }) {
  const { data } = useApp();
  const [motif, setMotif] = useState('');
  const [montant, setMontant] = useState('');
  const m = Number(montant.replace(/\s/g, ''));
  const date = aujourdhui();
  const nb = data.membres.filter((x) => x.active).length;
  return (
    <Panneau ouvert={ouvert} onFermer={onFermer} titre="📣 Appel à cotiser pour la caisse">
      <p className="texte-doux petit">Chaque membre de la famille d’aujourd’hui devra verser ce montant à la caisse. Tu pourras dispenser quelqu’un ensuite.</p>
      <Champ label="Pourquoi ?">
        <input className="input" value={motif} onChange={(e) => setMotif(e.target.value)} placeholder="Ex. : cadeau de mariage, décès, remplir la caisse" />
      </Champ>
      <Champ label="Montant par personne (FCFA)" aide={m > 0 ? `Pour ${nb} personnes : ${fcfa(m * nb)} au total.` : undefined}>
        <input className="input" inputMode="numeric" value={montant} onChange={(e) => setMontant(e.target.value.replace(/[^\d\s]/g, ''))} />
      </Champ>
      <button
        className="btn btn-primaire btn-large"
        disabled={!motif.trim() || !(m > 0)}
        onClick={() => {
          if (mutate({ kind: 'insert', table: 'appels', row: { id: uuid(), motif: motif.trim(), montant: m, date, dispensees: [], annulee: false } }, { message: 'Appel à cotiser lancé 📣' })) {
            setMotif('');
            setMontant('');
            onFermer();
          }
        }}
      >
        Lancer l’appel
      </button>
    </Panneau>
  );
}

function MouvementSheet({ sens, ouvert, onFermer, solde }: { sens: MouvementCaisse['sens']; ouvert: boolean; onFermer: () => void; solde?: number }) {
  const { data } = useApp();
  const [motif, setMotif] = useState('');
  const [montant, setMontant] = useState('');
  const [membreId, setMembreId] = useState('');
  const [moyen, setMoyen] = useState<Moyen>('especes');
  const m = Number(montant.replace(/\s/g, ''));
  const trop = sens === 'sortie' && solde !== undefined && m > solde;
  return (
    <Panneau ouvert={ouvert} onFermer={onFermer} titre={sens === 'entree' ? '+ Entrée dans la caisse' : '− Dépense de la caisse'}>
      <p className="texte-doux petit">
        {sens === 'entree'
          ? 'Un don, ou de l’argent versé à la caisse en dehors d’un tour. (Pour un appel à cotiser, note les versements dans l’appel.)'
          : `L’argent qui sort de la caisse. Tout le monde verra la dépense et son motif. Dans la caisse : ${fcfa(solde ?? 0)}.`}
      </p>
      <Champ label={sens === 'entree' ? 'D’où vient l’argent ?' : 'À quoi sert l’argent ?'}>
        <input className="input" value={motif} onChange={(e) => setMotif(e.target.value)} placeholder={sens === 'entree' ? 'Ex. : don de tante Awa' : 'Ex. : cadeau de mariage de Mariama'} />
      </Champ>
      <Champ label="Montant (FCFA)" aide={trop ? `La caisse n’a que ${fcfa(solde ?? 0)}.` : undefined}>
        <input className="input" inputMode="numeric" value={montant} onChange={(e) => setMontant(e.target.value.replace(/[^\d\s]/g, ''))} />
      </Champ>
      <Champ label={sens === 'entree' ? 'Qui a versé ? (facultatif)' : 'Remis à (facultatif)'}>
        <select className="input" value={membreId} onChange={(e) => setMembreId(e.target.value)}>
          <option value="">Personne en particulier</option>
          {trierMembres(data.membres.filter((x) => x.active)).map((x) => (
            <option key={x.id} value={x.id}>
              {x.nom}
            </option>
          ))}
        </select>
      </Champ>
      <div className="champ">
        <span className="label">Comment ?</span>
        <div className="choix">
          <button className={`puce ${moyen === 'especes' ? 'active' : ''}`} onClick={() => setMoyen('especes')}>
            💵 Espèces
          </button>
          <button className={`puce ${moyen === 'mobile_money' ? 'active' : ''}`} onClick={() => setMoyen('mobile_money')}>
            📱 Mobile money
          </button>
        </div>
      </div>
      <button
        className="btn btn-primaire btn-large"
        disabled={!motif.trim() || !(m > 0) || trop}
        onClick={() => {
          const ok = mutate(
            { kind: 'insert', table: 'caisse', row: { id: uuid(), sens, montant: m, motif: motif.trim(), membre_id: membreId || null, appel_id: null, moyen, date_paiement: maintenant(), annulee: false } },
            { message: sens === 'entree' ? `${fcfa(m)} entrés dans la caisse 💰` : `Dépense de ${fcfa(m)} enregistrée` },
          );
          if (ok) {
            setMotif('');
            setMontant('');
            setMembreId('');
            onFermer();
          }
        }}
      >
        {sens === 'entree' ? 'Enregistrer l’entrée' : 'Enregistrer la dépense'}
      </button>
    </Panneau>
  );
}

/** Pour la fiche d'une membre : ses appels à cotiser non versés, avec les boutons de la trésorerie. */
export function AppelsNonVerses({ m }: { m: Membre }) {
  const { data, droits } = useApp();
  const dus = (data.appels ?? []).filter((a) => !a.annulee && suiviAppel(data, a).restantes.some((x) => x.id === m.id));
  if (dus.length === 0) return <Vide>Aucun appel à cotiser en attente 🎉</Vide>;
  return (
    <div className="liste">
      {dus.map((a) => (
        <div className="rangee" key={a.id}>
          <span className="petit gras" style={{ flex: 1 }}>
            📣 {a.motif} · {fcfa(a.montant)}
          </span>
          {droits.tresorerie && (
            <>
              <button
                className="btn btn-vert btn-petit"
                onClick={() =>
                  mutate({ kind: 'insert', table: 'caisse', row: { id: uuid(), sens: 'entree', montant: a.montant, motif: null, membre_id: m.id, appel_id: a.id, moyen: 'especes', date_paiement: maintenant(), annulee: false } }, { message: `Versement de ${nomMembre(data, m.id)} noté 💰` })
                }
              >
                💵 Versé
              </button>
              <button
                className="btn btn-vert btn-petit"
                onClick={() =>
                  mutate({ kind: 'insert', table: 'caisse', row: { id: uuid(), sens: 'entree', montant: a.montant, motif: null, membre_id: m.id, appel_id: a.id, moyen: 'mobile_money', date_paiement: maintenant(), annulee: false } }, { message: `Versement de ${nomMembre(data, m.id)} noté 💰` })
                }
              >
                📱 Versé
              </button>
            </>
          )}
        </div>
      ))}
    </div>
  );
}
