import { useMemo, useState } from 'react';
import { Avatar, Bloc, Champ, ListeCourte, Panneau, Pastille, Vide, correspond } from '../components/ui';
import { EnTete } from '../components/EnTete';
import { CotisationsNonVersees, DemandesRecentes, HistoriqueAmendes, LigneAmende, libelleTour } from './Accueil';
import { useApp } from '../data/hooks';
import { ComptageArgent } from './Comptage';
import { AppelsNonVerses, VueCaisseFamille } from './CaisseFamille';
import { mutate } from '../data/store';
import { aller } from '../lib/nav';
import { dateCourte, fcfa, uuid } from '../lib/format';
import { analyseAbsences, cotisationsDues, rattrapage, nomMembre, soldeCaisse, soldeMembre, trierMembres, trierTours, type CasAbsences } from '../lib/rules';
import type { Amende, Membre, Moyen } from '../lib/types';

type Vue = 'membres' | 'amendes' | 'demandes' | 'caisse';

export function Caisse({ vue: vueInitiale }: { vue?: string }) {
  const { data, droits } = useApp();
  const vue: Vue = vueInitiale === 'amendes' || vueInitiale === 'demandes' || vueInitiale === 'caisse' ? vueInitiale : 'membres';
  const [sheet, setSheet] = useState<null | 'reglages' | 'demande' | 'amende' | 'comptage'>(null);
  // le tour en cours, sinon le dernier terminé
  const tourACompter = trierTours(data.tours.filter((t) => t.statut === 'en_cours'))[0] ?? trierTours(data.tours.filter((t) => t.statut === 'termine')).at(-1) ?? null;
  const [membre, setMembre] = useState<Membre | null>(null);
  const [filtreAmendes, setFiltreAmendes] = useState<'dues' | 'toutes'>('toutes');
  const [annee, setAnnee] = useState<number | null>(null);
  const [q, setQ] = useState('');

  const calc = useMemo(() => {
    const cotDues = cotisationsDues(data);
    const soldes = trierMembres(data.membres).map((m) => ({ m, s: soldeMembre(data, m.id, cotDues) }));
    const caisse = soldeCaisse(data).total;
    const reste = soldes.reduce((s, x) => s + x.s.du, 0);
    const aFixer = soldes.reduce((s, x) => s + x.s.aFixer, 0);
    const cas = analyseAbsences(data).cas.filter((c) => !c.amende);
    return { cotDues, soldes, caisse, reste, aFixer, cas };
  }, [data]);

  const anneesAmendes = [...new Set(data.amendes.map((a) => Number(a.created_at.slice(0, 4))))].sort((a, b) => b - a);
  const amendes = [...data.amendes]
    .filter((a) => (filtreAmendes === 'dues' ? !a.payee && !a.annulee : true))
    .filter((a) => !annee || a.created_at.startsWith(String(annee)))
    .sort((a, b) => (a.created_at < b.created_at ? 1 : -1));

  return (
    <>
      <EnTete titre="La caisse 💰" sous="Cotisations, amendes et demandes" />
      <div className="contenu remonte">
        <div className="grand-total">
          <button className="carte cliquable" onClick={() => aller('caisse/caisse')} aria-label="Voir la caisse de la famille">
            <b className="montant-vert">{fcfa(calc.caisse)}</b>
            <span className="petit gras texte-doux">💰 Dans la caisse de la famille</span>
          </button>
          <div className="carte">
            <b className={calc.reste ? 'montant-corail' : 'montant-vert'}>{fcfa(calc.reste)}</b>
            <span className="petit gras texte-doux">Reste à encaisser{calc.aFixer ? ` (+ ${calc.aFixer} à fixer)` : ''}</span>
          </div>
        </div>

        {droits.tresorerie && tourACompter && (
          <button className="btn btn-primaire btn-large" onClick={() => setSheet('comptage')}>
            💵 Compter l'argent · tour n°{tourACompter.numero}
          </button>
        )}
        {droits.tresorerie && (
          <div className="rangee">
            <button className="btn btn-secondaire btn-petit" onClick={() => setSheet('demande')}>
              ✉️ Demande
            </button>
            <button className="btn btn-secondaire btn-petit" onClick={() => setSheet('amende')}>
              + Amende
            </button>
            <button className="btn btn-secondaire btn-petit" onClick={() => setSheet('reglages')}>
              ⚙️ Réglages
            </button>
          </div>
        )}

        {droits.tresorerie && (
          <Bloc icone="🚪" titre="Absences répétées à confirmer" ton={calc.cas.length ? 'rouge' : undefined}>
            {calc.cas.length === 0 ? <Vide>Aucun cas à confirmer 🎉</Vide> : <div className="liste">{calc.cas.map((c) => <CasAConfirmer key={c.membre_id + c.tour.id} c={c} onReglages={() => setSheet('reglages')} />)}</div>}
          </Bloc>
        )}

        <div className="segments" role="tablist">
          {(
            [
              ['membres', 'Par membre'],
              ['amendes', 'Amendes'],
              ['demandes', 'Demandes'],
              ['caisse', 'Caisse'],
            ] as [Vue, string][]
          ).map(([k, l]) => (
            <button key={k} role="tab" aria-selected={vue === k} className={vue === k ? 'active' : ''} onClick={() => aller(`caisse/${k}`)}>
              {l}
            </button>
          ))}
        </div>

        {vue === 'membres' && (
          <section className="carte">
            <p className="texte-doux petit" style={{ marginBottom: 10 }}>
              Celles qui doivent de l'argent sont en premier. Touchez un nom pour voir le détail.
            </p>
            <div className="liste">
              {calc.soldes.length > 8 && <input className="input" placeholder="🔍 Chercher un nom" value={q} onChange={(e) => setQ(e.target.value)} />}
              <ListeCourte limite={q ? 50 : 8} quoi="membres">{calc.soldes
                .filter((x) => (x.m.active || x.s.du > 0 || x.s.paye > 0) && correspond(x.m.nom, q))
                .sort((a, b) => Number(b.s.du > 0 || b.s.aFixer > 0) - Number(a.s.du > 0 || a.s.aFixer > 0))
                .map(({ m, s }) => (
                  <button key={m.id} className="ligne cliquable" onClick={() => setMembre(m)}>
                    <Avatar membre={m} taille={40} />
                    <div className="corps">
                      <div className="nom ellipsis">{m.nom}</div>
                      <div className="detail">A payé {fcfa(s.paye)}</div>
                    </div>
                    <div className="droite">
                      {s.du > 0 || s.aFixer > 0 ? (
                        <>
                          <div className="montant-corail">{s.du > 0 ? fcfa(s.du) : 'à fixer'}</div>
                          <Pastille ton="corail">Doit</Pastille>
                        </>
                      ) : (
                        <Pastille ton="sauge">À jour ✓</Pastille>
                      )}
                    </div>
                  </button>
                ))}</ListeCourte>
            </div>
          </section>
        )}

        {vue === 'amendes' && (
          <section className="carte liste">
            <div className="puces">
              <button className={`puce ${filtreAmendes === 'toutes' ? 'active' : ''}`} onClick={() => setFiltreAmendes('toutes')}>
                Tout l'historique
              </button>
              <button className={`puce ${filtreAmendes === 'dues' ? 'active' : ''}`} onClick={() => setFiltreAmendes('dues')}>
                Non payées
              </button>
              {anneesAmendes.length > 1 &&
                [null, ...anneesAmendes].map((a) => (
                  <button key={String(a)} className={`puce ${annee === a ? 'active' : ''}`} onClick={() => setAnnee(a)}>
                    {a ?? 'Toutes années'}
                  </button>
                ))}
            </div>
            {amendes.length === 0 ? (
              <Vide>Aucune amende ici 🌸</Vide>
            ) : (
              <ListeCourte limite={10} quoi="amendes">
                {amendes.map((a) => (
                  <LigneAmende key={a.id} a={a} actions={droits.tresorerie && <ActionsAmende a={a} />} />
                ))}
              </ListeCourte>
            )}
          </section>
        )}

        {vue === 'caisse' && <VueCaisseFamille />}

        {vue === 'demandes' && (
          <section className="carte">
            <DemandesRecentes actions={droits.tresorerie ? (id) => <ActionsDemande id={id} /> : undefined} />
          </section>
        )}
      </div>

      <DetailMembre m={membre} onFermer={() => setMembre(null)} />
      <ReglagesSheet ouvert={sheet === 'reglages'} onFermer={() => setSheet(null)} />
      {tourACompter && <ComptageArgent tour={tourACompter} ouvert={sheet === 'comptage'} onFermer={() => setSheet(null)} />}
      <DemandeSheet ouvert={sheet === 'demande'} onFermer={() => setSheet(null)} />
      <AmendeSheet ouvert={sheet === 'amende'} onFermer={() => setSheet(null)} />
    </>
  );
}

function CasAConfirmer({ c, onReglages }: { c: CasAbsences; onReglages: () => void }) {
  const { data } = useApp();
  const [refus, setRefus] = useState(false);
  const [motif, setMotif] = useState('');
  const montant = data.reglages.amende_absences;
  const ligne = (extra: Partial<Amende>) => ({
    id: uuid(),
    membre_id: c.membre_id,
    tour_id: c.tour.id,
    type: 'absences',
    montant,
    motif: `2 absences consécutives (${dateCourte(c.tours[0].date)} et ${dateCourte(c.tours[1].date)})`,
    payee: false,
    annulee: false,
    created_at: new Date().toISOString(),
    ...extra,
  });
  return (
    <div className="ligne" style={{ alignItems: 'flex-start' }}>
      <Avatar membre={data.membres.find((m) => m.id === c.membre_id)} />
      <div className="corps liste" style={{ gap: 6 }}>
        <div>
          <div className="nom">{nomMembre(data, c.membre_id)}</div>
          <div className="detail">
            Absente aux tours n°{c.tours[0].numero} ({dateCourte(c.tours[0].date)}) et n°{c.tours[1].numero} ({dateCourte(c.tours[1].date)}) sans permission acceptée.
          </div>
        </div>
        {montant === null ? (
          <>
            <p className="petit gras montant-rouge">Le montant de cette amende n'est pas encore fixé.</p>
            <button className="btn btn-secondaire btn-petit" onClick={onReglages}>
              ⚙️ Fixer le montant
            </button>
          </>
        ) : (
          <button className="btn btn-rouge btn-petit" onClick={() => mutate({ kind: 'insert', table: 'amendes', row: ligne({}) }, { message: 'Amende appliquée. Le compteur repart de zéro.' })}>
            Appliquer l'amende ({fcfa(montant)})
          </button>
        )}
        {!refus ? (
          <button className="btn btn-fantome btn-petit" onClick={() => setRefus(true)}>
            Ne pas appliquer…
          </button>
        ) : (
          <div className="liste">
            <input className="input" placeholder="Pourquoi ? (obligatoire)" value={motif} onChange={(e) => setMotif(e.target.value)} />
            <button
              className="btn btn-secondaire btn-petit"
              disabled={!motif.trim()}
              onClick={() => mutate({ kind: 'insert', table: 'amendes', row: ligne({ annulee: true, motif_annulation: motif.trim() }) }, { message: 'Noté : amende non appliquée.' })}
            >
              Confirmer
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

function ActionsAmende({ a }: { a: Amende }) {
  const [annuler, setAnnuler] = useState(false);
  const [motif, setMotif] = useState('');
  if (a.annulee) return null;
  const maj = (patch: Partial<Amende>, message: string) => mutate({ kind: 'update', table: 'amendes', key: { id: a.id }, patch }, { message });
  return (
    <div className="rangee" style={{ marginTop: 6 }}>
      {!a.payee && a.montant === null ? (
        <span className="texte-doux petit">Montant à fixer avant de l’encaisser</span>
      ) : !a.payee ? (
        <>
          <button className="btn btn-vert btn-petit" onClick={() => maj({ payee: true, moyen: 'especes', date_paiement: new Date().toISOString() }, 'Amende réglée en espèces ✓')}>
            💵 Payée
          </button>
          <button className="btn btn-vert btn-petit" onClick={() => maj({ payee: true, moyen: 'mobile_money', date_paiement: new Date().toISOString() }, 'Amende réglée par mobile money ✓')}>
            📱 Payée
          </button>
        </>
      ) : (
        <button className="btn btn-fantome btn-petit" onClick={() => maj({ payee: false, date_paiement: null }, 'Paiement retiré')}>
          Annuler le paiement
        </button>
      )}
      {!a.payee &&
        (!annuler ? (
          <button className="btn btn-fantome btn-petit" onClick={() => setAnnuler(true)}>
            Annuler l'amende…
          </button>
        ) : (
          <div className="liste" style={{ width: '100%' }}>
            <input className="input" placeholder="Motif de l'annulation" value={motif} onChange={(e) => setMotif(e.target.value)} />
            <button className="btn btn-secondaire btn-petit" disabled={!motif.trim()} onClick={() => maj({ annulee: true, motif_annulation: motif.trim() }, 'Amende annulée (elle reste dans l’historique)')}>
              Confirmer l'annulation
            </button>
          </div>
        ))}
    </div>
  );
}

function ActionsDemande({ id }: { id: string }) {
  const { data } = useApp();
  const d = data.demandes.find((x) => x.id === id);
  if (!d) return null;
  const decider = (statut: 'acceptee' | 'refusee' | 'en_attente') =>
    mutate({ kind: 'update', table: 'demandes', key: { id }, patch: { statut } }, { message: statut === 'acceptee' ? 'Demande acceptée ✓' : statut === 'refusee' ? 'Demande refusée' : 'Demande remise en attente' });
  if (d.statut !== 'en_attente') {
    return (
      <button className="btn btn-fantome btn-petit" onClick={() => decider('en_attente')}>
        Revenir sur la décision
      </button>
    );
  }
  return (
    <div className="rangee" style={{ marginTop: 6 }}>
      <button className="btn btn-vert btn-petit" onClick={() => decider('acceptee')}>
        Accepter
      </button>
      <button className="btn btn-rouge btn-petit" onClick={() => decider('refusee')}>
        Refuser
      </button>
    </div>
  );
}

function DetailMembre({ m, onFermer }: { m: Membre | null; onFermer: () => void }) {
  const { data, droits } = useApp();
  if (!m) return null;
  const s = soldeMembre(data, m.id);
  return (
    <Panneau ouvert={!!m} onFermer={onFermer} titre={m.nom}>
      <div className="grand-total">
        <div className="carte">
          <b className={s.du ? 'montant-corail' : 'montant-vert'}>{fcfa(s.du)}</b>
          <span className="petit gras texte-doux">doit{s.aFixer ? ` (+ ${s.aFixer} à fixer)` : ''}</span>
        </div>
        <div className="carte">
          <b className="montant-vert">{fcfa(s.paye)}</b>
          <span className="petit gras texte-doux">a déjà payé</span>
        </div>
      </div>
      <h3>Cotisations non versées</h3>
      <CotisationsNonVersees dues={s.cotisationsDues} />
      {droits.tresorerie && s.cotisationsDues.length > 0 && (
        <div className="liste">
          {s.cotisationsDues.map((c) => {
            // la cotisation complétée : les hôtes déjà payées + celles à qui elle doit encore sa part
            const payer = (moyen: Moyen) =>
              mutate(
                { kind: 'upsert', table: 'cotisations', row: rattrapage(data, c.tour, m.id, moyen, new Date().toISOString()) },
                { message: `Cotisation du tour n°${c.tour.numero} enregistrée 💰 (à remettre aux hôtes)` },
              );
            return (
              <div className="rangee" key={c.tour.id}>
                <span className="petit gras" style={{ flex: 1 }}>
                  Tour n°{c.tour.numero} · {fcfa(c.montant)} ({c.hotes.map((h) => nomMembre(data, h).split(' ')[0]).join(' et ')})
                </span>
                <button className="btn btn-vert btn-petit" onClick={() => payer('especes')}>
                  💵 Payée
                </button>
                <button className="btn btn-vert btn-petit" onClick={() => payer('mobile_money')}>
                  📱 Payée
                </button>
              </div>
            );
          })}
        </div>
      )}
      <h3>Appels à cotiser non versés</h3>
      <AppelsNonVerses m={m} />
      <h3>Amendes non payées</h3>
      {s.amendesDues.length === 0 ? <Vide>Aucune amende en attente 🎉</Vide> : <div className="liste">{s.amendesDues.map((a) => <LigneAmende key={a.id} a={a} actions={droits.tresorerie && <ActionsAmende a={a} />} />)}</div>}
      <h3>Historique de ses amendes</h3>
      <HistoriqueAmendes membreId={m.id} />
    </Panneau>
  );
}

export function ReglagesSheet({ ouvert, onFermer }: { ouvert: boolean; onFermer: () => void }) {
  const { data } = useApp();
  const r = data.reglages;
  const [f, setF] = useState<Record<string, string>>({});
  const [init, setInit] = useState(false);
  if (ouvert && !init) {
    setF({
      heure_debut: r.heure_debut,
      heure_limite: r.heure_limite,
      amende_retard_1: String(r.amende_retard_1),
      amende_retard_2: String(r.amende_retard_2),
      montant_cotisation: r.montant_cotisation === null ? '' : String(r.montant_cotisation),
      amende_absences: r.amende_absences === null ? '' : String(r.amende_absences),
    });
    setInit(true);
  }
  if (!ouvert && init) setInit(false);
  const num = (v: string) => (v.trim() === '' ? null : Math.max(0, Math.round(Number(v.replace(/\s/g, '')))));
  const champNum = (k: string, label: string, aide?: string) => (
    <Champ label={label} aide={aide}>
      <input className="input" inputMode="numeric" value={f[k] ?? ''} onChange={(e) => setF({ ...f, [k]: e.target.value.replace(/[^\d\s]/g, '') })} placeholder="Laisser vide si pas encore fixé" />
    </Champ>
  );
  return (
    <Panneau ouvert={ouvert} onFermer={onFermer} titre="⚙️ Réglages">
      <p className="texte-doux petit">Un changement s'applique aux prochains tours. Les amendes déjà enregistrées ne changent pas.</p>
      {champNum('montant_cotisation', 'Cotisation par personne et par tour (FCFA)')}
      {champNum('amende_absences', 'Amende pour 2 absences consécutives (FCFA)')}
      <div className="separateur" />
      <Champ label="Heure de début">
        <input className="input" type="time" value={f.heure_debut ?? ''} onChange={(e) => setF({ ...f, heure_debut: e.target.value })} />
      </Champ>
      {champNum('amende_retard_1', 'Amende pour un retard jusqu’à la limite (FCFA)')}
      <Champ label="Heure limite du premier palier">
        <input className="input" type="time" value={f.heure_limite ?? ''} onChange={(e) => setF({ ...f, heure_limite: e.target.value })} />
      </Champ>
      {champNum('amende_retard_2', 'Amende après l’heure limite (FCFA)')}
      <button
        className="btn btn-primaire btn-large"
        disabled={!f.heure_debut || !f.heure_limite || f.heure_limite <= f.heure_debut}
        onClick={() => {
          const ok = mutate(
            {
              kind: 'update',
              table: 'reglages',
              key: { id: 1 },
              patch: {
                heure_debut: f.heure_debut,
                heure_limite: f.heure_limite,
                amende_retard_1: num(f.amende_retard_1) ?? 0,
                amende_retard_2: num(f.amende_retard_2) ?? 0,
                montant_cotisation: num(f.montant_cotisation),
                amende_absences: num(f.amende_absences),
              },
            },
            { message: 'Réglages enregistrés. Les règles de l’Accueil sont à jour 💛' },
          );
          if (ok) onFermer();
        }}
      >
        Enregistrer
      </button>
    </Panneau>
  );
}

function ChoixMembre({ valeur, onChange }: { valeur: string; onChange: (id: string) => void }) {
  const { data } = useApp();
  return (
    <select className="input" value={valeur} onChange={(e) => onChange(e.target.value)}>
      <option value="">Choisir une personne…</option>
      {trierMembres(data.membres.filter((m) => m.active)).map((m) => (
        <option key={m.id} value={m.id}>
          {m.nom}
        </option>
      ))}
    </select>
  );
}

function DemandeSheet({ ouvert, onFermer }: { ouvert: boolean; onFermer: () => void }) {
  const { data } = useApp();
  const [membreId, setMembreId] = useState('');
  const [type, setType] = useState<'permission' | 'autre'>('permission');
  const [tours, setTours] = useState<string[]>([]);
  const [motif, setMotif] = useState('');
  const choixTours = trierTours(data.tours.filter((t) => t.statut !== 'annule')).reverse().slice(0, 6).reverse();
  const reset = () => {
    setMembreId('');
    setType('permission');
    setTours([]);
    setMotif('');
  };
  const enregistrer = (statut: 'en_attente' | 'acceptee' | 'refusee') => {
    const id = uuid();
    const ops = [{ kind: 'insert' as const, table: 'demandes' as const, row: { id, membre_id: membreId, type, tours, motif: motif.trim(), statut: 'en_attente', created_at: new Date().toISOString() } }];
    const all = statut === 'en_attente' ? ops : [...ops, { kind: 'update' as const, table: 'demandes' as const, key: { id }, patch: { statut } }];
    if (mutate(all, { message: statut === 'en_attente' ? 'Demande enregistrée' : statut === 'acceptee' ? 'Demande enregistrée et acceptée ✓' : 'Demande enregistrée et refusée' })) {
      reset();
      onFermer();
    }
  };
  return (
    <Panneau ouvert={ouvert} onFermer={onFermer} titre="✉️ Enregistrer une demande">
      <Champ label="Qui fait la demande ?">
        <ChoixMembre valeur={membreId} onChange={setMembreId} />
      </Champ>
      <div className="champ">
        <span className="label">Type</span>
        <div className="choix">
          <button className={`puce ${type === 'permission' ? 'active' : ''}`} onClick={() => setType('permission')}>
            Permission d'absence
          </button>
          <button className={`puce ${type === 'autre' ? 'active' : ''}`} onClick={() => setType('autre')}>
            Autre demande
          </button>
        </div>
      </div>
      <div className="champ">
        <span className="label">Tour(s) concerné(s)</span>
        {choixTours.length === 0 ? (
          <span className="aide">Aucun tour programmé pour l'instant.</span>
        ) : (
          <div className="choix">
            {choixTours.map((t) => (
              <button key={t.id} className={`puce ${tours.includes(t.id) ? 'active' : ''}`} onClick={() => setTours(tours.includes(t.id) ? tours.filter((x) => x !== t.id) : [...tours, t.id])}>
                {libelleTour(data, t.id)}
              </button>
            ))}
          </div>
        )}
      </div>
      <Champ label="Motif">
        <textarea className="input" style={{ minHeight: 80 }} value={motif} onChange={(e) => setMotif(e.target.value)} placeholder="Ex. : voyage, maladie, cérémonie…" />
      </Champ>
      <button className="btn btn-primaire btn-large" disabled={!membreId || (type === 'permission' && tours.length === 0)} onClick={() => enregistrer('en_attente')}>
        Enregistrer (en attente)
      </button>
      <div className="rangee">
        <button className="btn btn-vert" disabled={!membreId || (type === 'permission' && tours.length === 0)} onClick={() => enregistrer('acceptee')}>
          Enregistrer et accepter
        </button>
        <button className="btn btn-rouge" disabled={!membreId || (type === 'permission' && tours.length === 0)} onClick={() => enregistrer('refusee')}>
          Enregistrer et refuser
        </button>
      </div>
    </Panneau>
  );
}

function AmendeSheet({ ouvert, onFermer }: { ouvert: boolean; onFermer: () => void }) {
  const { data } = useApp();
  const [membreId, setMembreId] = useState('');
  const [montant, setMontant] = useState('');
  const [motif, setMotif] = useState('');
  const [tourId, setTourId] = useState('');
  const tours = trierTours(data.tours.filter((t) => t.statut !== 'annule')).reverse();
  const m = Number(montant.replace(/\s/g, ''));
  return (
    <Panneau ouvert={ouvert} onFermer={onFermer} titre="+ Amende « autre »">
      <Champ label="Personne">
        <ChoixMembre valeur={membreId} onChange={setMembreId} />
      </Champ>
      <Champ label="Montant (FCFA)">
        <input className="input" inputMode="numeric" value={montant} onChange={(e) => setMontant(e.target.value.replace(/[^\d\s]/g, ''))} />
      </Champ>
      <Champ label="Motif">
        <input className="input" value={motif} onChange={(e) => setMotif(e.target.value)} placeholder="Ex. : cotisation non versée" />
      </Champ>
      <Champ label="Tour (facultatif)">
        <select className="input" value={tourId} onChange={(e) => setTourId(e.target.value)}>
          <option value="">Aucun</option>
          {tours.map((t) => (
            <option key={t.id} value={t.id}>
              {libelleTour(data, t.id)}
            </option>
          ))}
        </select>
      </Champ>
      <button
        className="btn btn-primaire btn-large"
        disabled={!membreId || !m || !motif.trim()}
        onClick={() => {
          const ok = mutate(
            { kind: 'insert', table: 'amendes', row: { id: uuid(), membre_id: membreId, tour_id: tourId || null, type: 'autre', montant: m, motif: motif.trim(), payee: false, annulee: false, created_at: new Date().toISOString() } },
            { message: 'Amende enregistrée' },
          );
          if (ok) {
            setMembreId('');
            setMontant('');
            setMotif('');
            setTourId('');
            onFermer();
          }
        }}
      >
        Enregistrer l'amende
      </button>
    </Panneau>
  );
}
