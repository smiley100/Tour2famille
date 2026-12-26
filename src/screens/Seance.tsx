import { useEffect, useMemo, useRef, useState } from 'react';
import { ComptageArgent } from './Comptage';
import { Avatar, Champ, Panneau, confettis, useAppuiLong } from '../components/ui';
import { StatutReseau } from '../components/EnTete';
import { binome, useApp } from '../data/hooks';
import { mutate } from '../data/store';
import { toast } from '../data/toast';
import { aller } from '../lib/nav';
import { aujourdhui, dateTitre, fcfa, heure, heureMaintenant, prenom } from '../lib/format';
import { aCotise, amendeRetard, analyseAbsences, attenduDe, caisseOuverte, cagnotte, dispenses, estHote, participants, partsTexte, permissionAcceptee, presenceDe, nomMembre, texteDispense } from '../lib/rules';
import { MOYEN_LABEL, type Membre, type Moyen, type Tour } from '../lib/types';

type Filtre = 'toutes' | 'attente' | 'cotisation';

export function Seance({ id }: { id: string }) {
  const { data, droits } = useApp();
  const t = data.tours.find((x) => x.id === id);
  const [filtre, setFiltre] = useState<Filtre>('toutes');
  const [correction, setCorrection] = useState<Membre | null>(null);
  const [fin, setFin] = useState(false);
  const [compter, setCompter] = useState(false);
  const lance = useRef(false);
  const etaitComplete = useRef<boolean | null>(null);
  const peutLancer = droits.secretariat || droits.tresorerie || droits.presidence;

  const ouverte = !!t && caisseOuverte(t, aujourdhui());
  useEffect(() => {
    if (t && ouverte && t.statut === 'a_venir' && peutLancer && !lance.current) {
      lance.current = true;
      mutate({ kind: 'rpc', fn: 'commencer_seance', args: { p_tour: t.id } }, { message: 'La séance commence ! Les hôtes sont notées présentes 🏠' });
    }
  }, [t, peutLancer, ouverte]);

  const calc = useMemo(() => {
    if (!t) return null;
    const pers = participants(data, t);
    const risqueAvant = new Set(analyseAbsences(data, t.id).aRisque.map((r) => r.membre_id));
    return { pers, risqueAvant, cag: cagnotte(data, t) };
  }, [data, t]);

  useEffect(() => {
    if (!calc) return;
    if (etaitComplete.current === false && calc.cag.complete) {
      confettis();
      toast('La cagnotte est complète ! Bravo la famille 🎉');
    }
    etaitComplete.current = calc.cag.complete;
  }, [calc]);

  if (!t || !calc) {
    return (
      <div className="plein">
        <div className="plein-inner contenu" style={{ paddingTop: 40 }}>
          <p>Ce tour est introuvable.</p>
          <button className="btn btn-secondaire" onClick={() => aller('tours')}>
            Retour
          </button>
        </div>
      </div>
    );
  }

  const { pers, risqueAvant, cag } = calc;
  if (!ouverte) {
    return (
      <div className="plein">
        <div className="plein-inner contenu" style={{ paddingTop: 40 }}>
          <p className="bloc-vide">
            📅 La séance et la caisse s'ouvrent le jour du tour : <b>{dateTitre(t.date)}</b>.<br />
            Rien ne peut être coché ni encaissé avant.
          </p>
          <button className="btn btn-secondaire" onClick={() => aller(`tours/${t.id}`)}>
            Retour au tour
          </button>
        </div>
      </div>
    );
  }
  const presentes = pers.filter((m) => presenceDe(data, t.id, m.id)?.statut === 'presente').length;
  const lecture = t.statut === 'termine' || t.statut === 'annule';
  const visibles = pers.filter((m) => {
    if (filtre === 'attente') return !presenceDe(data, t.id, m.id)?.statut;
    if (filtre === 'cotisation') return !estHote(t, m.id) && !aCotise(data, t.id, m.id);
    return true;
  });

  return (
    <div className="plein">
      <div className="plein-inner">
        <div className="seance-tete wax">
          <div className="entete-ligne">
            <button className="retour" onClick={() => aller(`tours/${t.id}`)} aria-label="Retour">
              ←
            </button>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div className="gras ellipsis">
                Tour n°{t.numero} · chez {binome(data, t)}
              </div>
              <div className="petit" style={{ opacity: 0.9 }}>
                {dateTitre(t.date)}
              </div>
            </div>
            <StatutReseau />
          </div>
          <div className="compteur" aria-live="polite">
            {presentes} / {pers.length} présentes · {fcfa(cag.encaisse, 'cotisation à fixer')}
          </div>
          <div className="barre" aria-hidden>
            <div style={{ width: `${pers.length ? (presentes / pers.length) * 100 : 0}%` }} />
          </div>
          <div className="petit gras" style={{ marginTop: 8 }}>
            💰 {cag.payees} / {cag.cotisantes.length} ont cotisé · à remettre : {partsTexte(data, cag, 'recu', (n) => fcfa(n))}
            {cag.manque !== null && cag.manque > 0 && ` · il manque ${fcfa(cag.manque)}`}
            {cag.complete && ' · cagnotte complète 🎉'}
          </div>
        </div>

        <div className="contenu" style={{ marginTop: 14 }}>
          {lecture && <p className="bloc-vide">Cette séance est terminée. Les corrections se font depuis la fiche du tour ou la Caisse.</p>}
          {!lecture && !droits.secretariat && !droits.tresorerie && <p className="bloc-vide">👀 Vous suivez la séance en direct.</p>}
          <div className="puces">
            {(
              [
                ['toutes', `Toutes (${pers.length})`],
                ['attente', `Pas encore cochées (${pers.filter((m) => !presenceDe(data, t.id, m.id)?.statut).length})`],
                ['cotisation', `N'ont pas cotisé (${cag.cotisantes.length - cag.payees})`],
              ] as [Filtre, string][]
            ).map(([k, l]) => (
              <button key={k} className={`puce ${filtre === k ? 'active' : ''}`} onClick={() => setFiltre(k)}>
                {l}
              </button>
            ))}
          </div>
          {visibles.length === 0 && <p className="bloc-vide">Tout le monde est coché ici 🎉</p>}
          {visibles.map((m) => (
            <LigneSeance key={m.id} t={t} m={m} risque={risqueAvant.has(m.id)} lecture={lecture} onCorriger={() => setCorrection(m)} />
          ))}
        </div>

        {droits.tresorerie && t.statut !== 'annule' && (
          <button className="btn btn-secondaire btn-large" style={{ marginTop: 12 }} onClick={() => setCompter(true)}>
            💵 Compter l'argent
          </button>
        )}

        {!lecture && (droits.secretariat || droits.tresorerie || droits.presidence) && (
          <div className="seance-pied">
            <div>
              <button className="btn btn-primaire btn-large" onClick={() => setFin(true)}>
                🏁 Terminer la séance
              </button>
            </div>
          </div>
        )}
      </div>
      <Correction t={t} m={correction} onFermer={() => setCorrection(null)} />
      <Recap t={t} ouvert={fin} onFermer={() => setFin(false)} />
      <ComptageArgent tour={t} ouvert={compter} onFermer={() => setCompter(false)} />
    </div>
  );
}

function LigneSeance({ t, m, risque, lecture, onCorriger }: { t: Tour; m: Membre; risque: boolean; lecture: boolean; onCorriger: () => void }) {
  const { data, droits } = useApp();
  const hote = estHote(t, m.id);
  const pReel = presenceDe(data, t.id, m.id);
  // Les hôtes sont toujours présentes, même avant le début officiel de la séance
  const p = hote ? { ...(pReel ?? { tour_id: t.id, membre_id: m.id, updated_at: '' }), statut: 'presente' as const, heure_arrivee: pReel?.heure_arrivee ?? t.heure_debut } : pReel;
  const cotise = aCotise(data, t.id, m.id);
  const amende = p?.statut === 'presente' && !hote ? amendeRetard(p.heure_arrivee, t.heure_debut, data.reglages) : 0;
  const deuxieme = p?.statut === 'absente' && risque && !permissionAcceptee(data, m.id, t.id);
  const sec = droits.secretariat && !lecture;
  const tres = droits.tresorerie && !lecture;
  const appuiLong = useAppuiLong(() => sec && p?.statut && !hote && onCorriger());
  const cot = data.cotisations.find((c) => c.tour_id === t.id && c.membre_id === m.id && c.payee);
  const disp = dispenses(data, t, m.id);
  const du = attenduDe(data, t, m.id);
  // elle n'a cotisé que pour une hôte, sans raison : elle doit encore la part de l'autre
  const cag = cot ? cagnotte(data, t) : null;
  const manque = cag ? cag.partsManquantes.filter((x) => x.membre_id === m.id) : [];
  const demiPart = cag?.montant == null ? null : cag.montant / 2;
  const [detail, setDetail] = useState(false);

  const marquer = (statut: 'presente' | 'absente') => {
    const h = heureMaintenant();
    mutate({ kind: 'upsert', table: 'presences', row: { tour_id: t.id, membre_id: m.id, statut, heure_arrivee: statut === 'presente' ? h : null } });
    navigator.vibrate?.(15);
    if (statut === 'presente') {
      const a = amendeRetard(h, t.heure_debut, data.reglages);
      if (a > 0) toast(`${m.nom} arrivée à ${heure(h)} : amende de retard de ${fcfa(a)}`, 'info');
    } else if (risque && !permissionAcceptee(data, m.id, t.id)) {
      toast(`${m.nom} : 2ᵉ absence de suite, amende pour absences répétées`, 'error');
    }
  };

  // Paiement rapide : ce qu'elle doit (les deux hôtes, ou seulement celle dont elle n'est pas dispensée)
  const cotiser = (moyen: Moyen) => {
    const pourHote = disp.length === 1 ? (disp[0].hote === t.hote_1 ? t.hote_2 : t.hote_1) : null;
    if (mutate({ kind: 'upsert', table: 'cotisations', row: { tour_id: t.id, membre_id: m.id, montant: du, payee: true, pour_hote: pourHote, moyen, date_paiement: new Date().toISOString() } }))
      navigator.vibrate?.(15);
  };

  let statut: string;
  if (hote) statut = '🏠 Hôte · présente';
  else if (p?.statut === 'presente') statut = `Là ✓ à ${heure(p.heure_arrivee)}${amende ? ` · retard ${fcfa(amende)}` : ''}`;
  else if (p?.statut === 'absente') statut = deuxieme ? '⚠️ 2ᵉ absence : amende' : 'Absente';
  else statut = 'Pas encore arrivée';

  return (
    <div className={`seance-ligne ${deuxieme ? 'rouge' : !p?.statut ? 'attente' : ''}`} {...appuiLong}>
      <div className="rangee" style={{ alignItems: 'center', flexWrap: 'nowrap' }}>
        <Avatar membre={m} taille={44} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="nom gras ellipsis">{m.nom}</div>
          <div className={`petit gras ${deuxieme ? 'montant-rouge' : amende ? 'montant-corail' : p?.statut === 'presente' ? 'montant-vert' : 'texte-doux'}`}>{statut}</div>
          {disp.map((d) => (
            <div className="petit texte-doux" key={d.hote}>
              {texteDispense(data, d)}
            </div>
          ))}
          {cot?.pour_hote && <div className="petit texte-doux">Seulement pour {prenom(nomMembre(data, cot.pour_hote))}</div>}
          {manque.map((x) => (
            <div className="petit gras montant-corail" key={x.hote}>
              ⚠️ Doit encore {fcfa(demiPart)} à {prenom(nomMembre(data, x.hote))}
            </div>
          ))}
        </div>
        {amende > 0 && <span className="pastille p-corail">{fcfa(amende)}</span>}
        {sec && p?.statut && !hote && (
          <button className="btn-crayon" onClick={onCorriger} aria-label={`Corriger la présence de ${m.nom}`}>
            ✏️ Corriger
          </button>
        )}
      </div>
      <div className="seance-boutons">
        {!p?.statut ? (
          sec ? (
            <div className="rangee" style={{ flexWrap: 'nowrap', gap: 6 }}>
              <button className="btn btn-la" style={{ flex: 1.3, padding: '8px 6px' }} onClick={() => marquer('presente')}>
                Là ✓
              </button>
              <button className="btn btn-absente" style={{ flex: 1, padding: '8px 6px' }} onClick={() => marquer('absente')}>
                Absente
              </button>
            </div>
          ) : (
            <div className="btn statut-abs" style={{ cursor: 'default' }}>
              ⏳ Pas encore là
            </div>
          )
        ) : (
          <div className={`btn ${p.statut === 'presente' ? 'statut-la' : `statut-abs ${deuxieme ? 'rouge' : ''}`}`} style={{ cursor: 'default' }}>
            {p.statut === 'presente' ? 'Là ✓' : deuxieme ? '2ᵉ absence' : 'Absente'}
          </div>
        )}
        {hote ? (
          <div className="btn statut-abs" style={{ cursor: 'default', fontSize: '0.9rem' }}>
            Reçoit la cagnotte
          </div>
        ) : du === 0 && !cotise ? (
          <div className="btn statut-abs" style={{ cursor: 'default', fontSize: '0.85rem' }}>
            Rien à verser (réciprocité)
          </div>
        ) : tres && !cotise ? (
          <div className="rangee" style={{ flexWrap: 'nowrap', gap: 4 }}>
            <button className="btn btn-cotise" style={{ flex: 1, padding: '8px 4px' }} onClick={() => cotiser('especes')} aria-label={`${m.nom} a cotisé en espèces`}>
              💵 {du === null ? 'Espèces' : fcfa(du)}
            </button>
            <button className="btn btn-cotise" style={{ flex: 1, padding: '8px 4px' }} onClick={() => cotiser('mobile_money')} aria-label={`${m.nom} a cotisé par mobile money`}>
              📱 Mobile
            </button>
            <button className="btn btn-cotise" style={{ padding: '8px 6px' }} onClick={() => setDetail(true)} aria-label={`Autre choix pour la cotisation de ${m.nom}`}>
              ⋯
            </button>
          </div>
        ) : tres ? (
          <button className="btn btn-cotise fait" onClick={() => setDetail(true)} aria-pressed>
            {cot?.moyen === 'mobile_money' ? '📱' : '💵'} A cotisé ✓
          </button>
        ) : (
          <div className={`btn ${cotise ? 'btn-cotise fait' : 'statut-abs'}`} style={{ cursor: 'default' }}>
            {cotise ? `${cot?.moyen === 'mobile_money' ? '📱' : '💵'} A cotisé` : 'Pas encore cotisé'}
          </div>
        )}
      </div>
      {tres && <DetailCotisation t={t} m={m} ouvert={detail} onFermer={() => setDetail(false)} />}
    </div>
  );
}

/** La cotisation en détail : pour qui (les deux hôtes ou une seule), comment (espèces ou mobile money), ou la retirer. */
function DetailCotisation({ t, m, ouvert, onFermer }: { t: Tour; m: Membre; ouvert: boolean; onFermer: () => void }) {
  const { data } = useApp();
  const disp = dispenses(data, t, m.id);
  const cot = data.cotisations.find((c) => c.tour_id === t.id && c.membre_id === m.id && c.payee);
  const montant = cagnotte(data, t).montant;
  const hotes = [t.hote_1, t.hote_2].filter((h): h is string => !!h);
  const defaut = cot ? cot.pour_hote ?? 'deux' : disp.length === 1 ? (hotes.find((h) => h !== disp[0].hote) ?? 'deux') : 'deux';
  const [pour, setPour] = useState<string>(defaut);
  const [moyen, setMoyen] = useState<Moyen>(cot?.moyen ?? 'especes');
  const [vu, setVu] = useState(false);
  if (ouvert && !vu) {
    setVu(true);
    setPour(defaut);
    setMoyen(cot?.moyen ?? 'especes');
  }
  if (!ouvert && vu) setVu(false);
  const part = montant === null ? null : montant / (hotes.length || 1);
  const somme = montant === null ? null : pour === 'deux' ? montant : part;
  const enregistrer = () => {
    const ok = mutate(
      { kind: 'upsert', table: 'cotisations', row: { tour_id: t.id, membre_id: m.id, montant: somme, payee: true, pour_hote: pour === 'deux' ? null : pour, moyen, date_paiement: cot?.date_paiement ?? new Date().toISOString() } },
      { message: `Cotisation de ${m.nom} : ${fcfa(somme)} ✓` },
    );
    if (ok) onFermer();
  };
  const retirer = () => {
    if (mutate({ kind: 'update', table: 'cotisations', key: { tour_id: t.id, membre_id: m.id }, patch: { payee: false, date_paiement: null } }, { message: `Cotisation de ${m.nom} retirée` })) onFermer();
  };
  return (
    <Panneau ouvert={ouvert} onFermer={onFermer} titre={`💰 Cotisation de ${m.nom}`}>
      {disp.map((d) => (
        <p className="bloc-vide petit" key={d.hote}>
          {texteDispense(data, d, true)}.
        </p>
      ))}
      <div className="champ">
        <span className="label">Pour qui ?</span>
        <div className="choix">
          <button className={`puce ${pour === 'deux' ? 'active' : ''}`} onClick={() => setPour('deux')}>
            Les deux hôtes · {fcfa(montant)}
          </button>
          {hotes.map((h) => (
            <button key={h} className={`puce ${pour === h ? 'active' : ''}`} onClick={() => setPour(h)}>
              Seulement {prenom(nomMembre(data, h))} · {fcfa(part)}
            </button>
          ))}
        </div>
        {pour !== 'deux' && !disp.some((d) => d.hote !== pour) && (
          <span className="aide montant-corail">
            ⚠️ Ne pas cotiser pour {prenom(nomMembre(data, hotes.find((h) => h !== pour) ?? ''))} sans raison n'est pas admis : {prenom(m.nom)} lui devra {fcfa(part)}. Si
            elle ne la règle pas avant son propre tour, {prenom(nomMembre(data, hotes.find((h) => h !== pour) ?? ''))} ne cotisera pas pour elle.
          </span>
        )}
      </div>
      <div className="champ">
        <span className="label">Comment ?</span>
        <div className="choix">
          {(['especes', 'mobile_money'] as Moyen[]).map((x) => (
            <button key={x} className={`puce ${moyen === x ? 'active' : ''}`} onClick={() => setMoyen(x)}>
              {MOYEN_LABEL[x]}
            </button>
          ))}
        </div>
      </div>
      <button className="btn btn-primaire btn-large" onClick={enregistrer}>
        Enregistrer {fcfa(somme)}
      </button>
      {cot && (
        <button className="btn btn-fantome" onClick={retirer}>
          Retirer : elle n'a pas payé
        </button>
      )}
    </Panneau>
  );
}

function Correction({ t, m, onFermer }: { t: Tour; m: Membre | null; onFermer: () => void }) {
  const { data } = useApp();
  const p = m ? presenceDe(data, t.id, m.id) : undefined;
  const [h, setH] = useState('');
  const [pour, setPour] = useState<string | null>(null);
  if (m && pour !== m.id) {
    setPour(m.id);
    setH(p?.heure_arrivee ?? heureMaintenant());
  }
  if (!m && pour) setPour(null);
  if (!m) return null;
  const ecrire = (row: Record<string, unknown>, message: string) => {
    if (mutate({ kind: 'upsert', table: 'presences', row: { tour_id: t.id, membre_id: m.id, ...row } }, { message })) onFermer();
  };
  const apercu = amendeRetard(h, t.heure_debut, data.reglages);
  return (
    <Panneau ouvert={!!m} onFermer={onFermer} titre={`Corriger : ${m.nom}`}>
      <p className="texte-doux petit">Chaque correction est inscrite dans le journal des modifications.</p>
      <Champ label="Heure d'arrivée" aide={apercu ? `Amende de retard : ${fcfa(apercu)}` : "À l'heure : pas d'amende"}>
        <input className="input" type="time" value={h} onChange={(e) => setH(e.target.value)} />
      </Champ>
      <button className="btn btn-vert btn-large" disabled={!h} onClick={() => ecrire({ statut: 'presente', heure_arrivee: h }, `Heure corrigée : ${heure(h)}`)}>
        ✓ Présente à {heure(h)}
      </button>
      <div className="rangee">
        {p?.statut !== 'absente' && (
          <button className="btn btn-secondaire" onClick={() => ecrire({ statut: 'absente', heure_arrivee: null }, `${m.nom} notée absente`)}>
            Noter absente
          </button>
        )}
        <button className="btn btn-secondaire" onClick={() => ecrire({ statut: null, heure_arrivee: null }, `${m.nom} : remise en « pas encore arrivée »`)}>
          ↩︎ Annuler la coche
        </button>
      </div>
    </Panneau>
  );
}

function Recap({ t, ouvert, onFermer }: { t: Tour; ouvert: boolean; onFermer: () => void }) {
  const { data } = useApp();
  if (!ouvert) return null;
  const pers = participants(data, t);
  const pres = pers.filter((m) => presenceDe(data, t.id, m.id)?.statut === 'presente');
  const abs = pers.filter((m) => presenceDe(data, t.id, m.id)?.statut === 'absente');
  const non = pers.filter((m) => !presenceDe(data, t.id, m.id)?.statut && !estHote(t, m.id));
  const retards = pres
    .filter((m) => !estHote(t, m.id))
    .map((m) => ({ m, a: amendeRetard(presenceDe(data, t.id, m.id)!.heure_arrivee, t.heure_debut, data.reglages), h: presenceDe(data, t.id, m.id)!.heure_arrivee }))
    .filter((x) => x.a > 0);
  const totalAmendes = retards.reduce((s, x) => s + x.a, 0);
  const cag = cagnotte(data, t);
  return (
    <Panneau ouvert={ouvert} onFermer={onFermer} titre="🏁 Récapitulatif de la séance">
      <div className="grand-total">
        <div className="carte">
          <b className="montant-vert">{pres.length}</b>présentes
        </div>
        <div className="carte">
          <b>{abs.length + non.length}</b>absentes
        </div>
        <div className="carte">
          <b className="montant-corail">{retards.length}</b>retards
        </div>
        <div className="carte">
          <b className="montant-corail">{fcfa(totalAmendes)}</b>amendes du jour
        </div>
      </div>
      <div className="carte">
        <b>Cotisations : {fcfa(cag.encaisse, 'montant à fixer')}</b>
        <div className="texte-doux petit">
          {cag.payees} / {cag.cotisantes.length} ont cotisé · à remettre : {partsTexte(data, cag, 'recu', (n) => fcfa(n))}
          {!cag.complete && cag.prevu !== null && ` (prévu : ${partsTexte(data, cag, 'prevu', (n) => fcfa(n))})`}
          {cag.manque ? ` · il manque ${fcfa(cag.manque)}` : ''}
        </div>
      </div>
      {retards.length > 0 && (
        <div className="liste">
          <h3>Retards</h3>
          {retards.map(({ m, a, h }) => (
            <div className="ligne" key={m.id}>
              <Avatar membre={m} taille={34} />
              <div className="corps nom">
                {m.nom} <span className="texte-doux petit">· {heure(h)}</span>
              </div>
              <div className="droite montant-corail">{fcfa(a)}</div>
            </div>
          ))}
        </div>
      )}
      {non.length > 0 && (
        <p className="bloc-vide" style={{ background: 'var(--corail-soft)', color: 'var(--corail-fonce)' }}>
          {non.length} personne{non.length > 1 ? 's ne sont' : " n'est"} pas cochée{non.length > 1 ? 's' : ''} ({non.map((m) => m.nom).join(', ')}) : elle
          {non.length > 1 ? 's seront notées absentes' : ' sera notée absente'}.
        </p>
      )}
      <button
        className="btn btn-primaire btn-large"
        onClick={() => {
          if (mutate({ kind: 'rpc', fn: 'terminer_tour', args: { p_tour: t.id } })) {
            confettis();
            toast(`Tour n°${t.numero} terminé. Merci à toutes ! 💛`);
            onFermer();
            aller(`tours/${t.id}`);
          }
        }}
      >
        ✓ Terminer la séance
      </button>
      <button className="btn btn-fantome" onClick={onFermer}>
        Continuer la séance
      </button>
    </Panneau>
  );
}
