import { useState } from 'react';
import { Avatar, Champ, Panneau, Pastille } from '../components/ui';
import { binome, useApp } from '../data/hooks';
import { mutate } from '../data/store';
import { fcfa, uuid } from '../lib/format';
import { attenduDe, attenduSeance, cagnotte, ecartComptage, nomCompte, nomMembre, texteDispense, totauxComptage } from '../lib/rules';
import type { Moyen, Tour } from '../lib/types';

const nombre = (v: string) => (v.trim() === '' ? null : Number(v.replace(/\s/g, '')));
const heureDe = (iso: string) =>
  new Date(iso).toLocaleTimeString('fr-FR', {
    hour: '2-digit',
    minute: '2-digit',
  });

function Verdict({ attendu, compte, quoi }: { attendu: number; compte: number | null; quoi: 'especes' | 'mobile' }) {
  if (compte === null) return null;
  const { ecart, verdict } = ecartComptage(attendu, compte);
  if (verdict === 'ok') return <div className="comptage-verdict ok">✅ Le compte est bon</div>;
  if (verdict === 'manque')
    return (
      <div className="comptage-verdict manque">
        🔴 Il manque <b>{fcfa(-ecart)}</b>
        <div className="petit">
          {quoi === 'especes'
            ? 'Quelqu’un a peut-être été cochée « espèces » sans avoir donné l’argent, ou a payé par transfert. Revois la liste ci-dessous.'
            : 'Un transfert n’est peut-être pas encore arrivé, ou quelqu’un a été cochée « mobile money » au lieu d’« espèces ».'}
        </div>
      </div>
    );
  return (
    <div className="comptage-verdict surplus">
      🟠 Il y a <b>{fcfa(ecart)}</b> en trop
      <div className="petit">
        {quoi === 'especes'
          ? 'Quelqu’un a peut-être payé sans être cochée, ou une amende réglée n’a pas été notée.'
          : 'Quelqu’un a peut-être envoyé un transfert sans être cochée « mobile money ».'}
      </div>
    </div>
  );
}

const icone = (moyen: Moyen | null | undefined) => (moyen === 'mobile_money' ? '📱' : '💵');

/** Pour la trésorerie : comparer l'argent attendu avec l'argent réellement compté, puis garder une trace du comptage. */
export function ComptageArgent({ ouvert, onFermer, tour }: { ouvert: boolean; onFermer: () => void; tour: Tour }) {
  const { data, droits } = useApp();
  const [esp, setEsp] = useState('');
  const [mob, setMob] = useState('');
  const [commentaire, setCommentaire] = useState('');
  const att = attenduSeance(data, tour);
  const cag = cagnotte(data, tour);
  const vEsp = nombre(esp);
  const vMob = att.mobile > 0 || mob ? nombre(mob) : 0;
  const cot = (id: string) => data.cotisations.find((c) => c.tour_id === tour.id && c.membre_id === id && c.payee);
  const payees = cag.cotisantes.filter((m) => cot(m.id));
  const nonPayees = cag.cotisantes.filter((m) => !cot(m.id) && attenduDe(data, tour, m.id) !== 0);
  // chaque transfert compté à cette séance (cotisation du tour, dette d'un ancien tour, amende)
  const viaMobile = att.detail.filter((e) => e.moyen === 'mobile_money');
  const anciens = (data.comptages ?? []).filter((c) => c.tour_id === tour.id).sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
  const saisie = (set: (v: string) => void) => (e: React.ChangeEvent<HTMLInputElement>) => set(e.target.value.replace(/[^\d\s]/g, ''));

  const enregistrer = () => {
    if (vEsp === null || vMob === null) return;
    const ok = mutate(
      {
        kind: 'insert',
        table: 'comptages',
        row: {
          id: uuid(),
          tour_id: tour.id,
          montant_cotisations_attendu: att.cotisations ?? 0,
          montant_cotisations_compte: null,
          montant_amendes_attendu: att.amendes,
          montant_amendes_compte: null,
          montant_especes_attendu: att.especes,
          montant_especes_compte: vEsp,
          montant_mobile_attendu: att.mobile,
          montant_mobile_compte: vMob,
          commentaire: commentaire.trim() || null,
          created_at: new Date().toISOString(),
        },
      },
      { message: 'Comptage enregistré 💰 (il est noté au journal)' },
    );
    if (ok) {
      setEsp('');
      setMob('');
      setCommentaire('');
      onFermer();
    }
  };

  return (
    <Panneau ouvert={ouvert} onFermer={onFermer} titre="💵 Compter l'argent">
      <p className="texte-doux petit">Compte les billets, puis regarde l'historique des transferts (Wave, Orange Money…) : l'appli compare avec ce qui a été coché.</p>

      <div className="carte douce">
        <div className="comptage-ligne">
          <span>💵 Espèces attendues</span>
          <b>{fcfa(att.especes)}</b>
        </div>
        <div className="texte-doux petit">
          Cotisations {fcfa(att.cotisationsEspeces)}
          {att.amendesEspeces > 0 && ` + amendes ${fcfa(att.amendesEspeces)}`}
          {att.rattrapagesEspeces > 0 && ` + dettes d'anciens tours ${fcfa(att.rattrapagesEspeces)}`}
          {att.caisseEspeces > 0 && ` + versements à la caisse ${fcfa(att.caisseEspeces)}`}
        </div>
        <Champ label="Billets et pièces comptés (FCFA)">
          <input className="input input-gros" inputMode="numeric" value={esp} onChange={saisie(setEsp)} placeholder="Ex. 25 000" />
        </Champ>
        <Verdict attendu={att.especes} compte={vEsp} quoi="especes" />
      </div>

      <div className="carte douce" style={{ marginTop: 10 }}>
        <div className="comptage-ligne">
          <span>📱 Mobile money attendu</span>
          <b>{fcfa(att.mobile)}</b>
        </div>
        <div className="texte-doux petit">
          {viaMobile.length === 0
            ? 'Personne n’a été cochée « mobile money ».'
            : viaMobile
                .map((e) => `${e.quoi === 'amende' ? 'amende ' : e.quoi === 'caisse' ? 'caisse ' : e.tour_id !== tour.id ? 'dette ' : ''}${e.membre_id ? nomMembre(data, e.membre_id) : e.mouvement?.motif ?? ''} (${fcfa(e.montant)})`)
                .join(' · ')}
        </div>
        <Champ label="Reçu sur le téléphone (FCFA)">
          <input className="input input-gros" inputMode="numeric" value={mob} onChange={saisie(setMob)} placeholder={att.mobile ? 'Ex. 5 000' : '0'} />
        </Champ>
        {(att.mobile > 0 || mob !== '') && <Verdict attendu={att.mobile} compte={nombre(mob)} quoi="mobile" />}
      </div>

      <div className="carte douce" style={{ marginTop: 10 }}>
        <div className="comptage-ligne">
          <span>🏠 À remettre aux hôtes</span>
          <b>{fcfa(cag.encaisse)}</b>
        </div>
        {cag.parHote.map((h) => (
          <div className="comptage-ligne" key={h.id}>
            <span>{nomMembre(data, h.id)}</span>
            <b className="montant-vert">{fcfa(h.recu)}</b>
          </div>
        ))}
        <div className="texte-doux petit">Les amendes et les versements à la caisse (appels, dons) restent dans la caisse de la famille.</div>
        {att.rattrapages.length > 0 && (
          <div className="petit" style={{ marginTop: 6 }}>
            <b>Dettes d'anciens tours réglées depuis la dernière séance</b> (à remettre aux hôtes de ces tours) :
            <ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>
              {att.rattrapages.map((x) => {
                const t = data.tours.find((y) => y.id === x.tour_id)!;
                return (
                  <li key={x.tour_id + x.membre_id}>
                    {nomMembre(data, x.membre_id)} · tour n°{t.numero} ·{' '}
                    {x.versementsDuJour.map((v) => `${fcfa(v.montant)} ${icone(v.moyen)} → ${v.pour.length === 2 ? binome(data, t) : v.pour.map((h) => nomMembre(data, h)).join(', ')}`).join(' · ')}
                  </li>
                );
              })}
            </ul>
          </div>
        )}
        {cag.dispenses.length > 0 && (
          <ul className="petit texte-doux" style={{ margin: '6px 0 0', paddingLeft: 18 }}>
            {cag.dispenses.map((d) => (
              <li key={d.membre + d.hote}>{texteDispense(data, d, true)}</li>
            ))}
          </ul>
        )}
      </div>

      <details className="comptage-details">
        <summary>
          Qui a payé, qui n'a pas payé <Pastille ton="peche">{nonPayees.length} pas encore</Pastille>
        </summary>
        <div className="liste" style={{ marginTop: 8 }}>
          {payees.map((m) => {
            const c = cot(m.id)!;
            return (
              <div className="ligne" key={m.id}>
                <Avatar membre={m} taille={30} />
                <div className="corps">
                  <div className="nom">{m.nom}</div>
                  {c.pour_hote && <div className="texte-doux petit">seulement pour {nomMembre(data, c.pour_hote)}</div>}
                </div>
                <div className="droite montant-vert">
                  {icone(c.moyen)} {fcfa(c.montant ?? cag.montant)}
                </div>
              </div>
            );
          })}
          {nonPayees.map((m) => (
            <div className="ligne" key={m.id}>
              <Avatar membre={m} taille={30} />
              <div className="corps nom">{m.nom}</div>
              <div className="droite montant-corail">pas encore · {fcfa(attenduDe(data, tour, m.id))}</div>
            </div>
          ))}
        </div>
      </details>

      {droits.tresorerie && (
        <>
          <Champ label="Commentaire (facultatif)">
            <input className="input" value={commentaire} onChange={(e) => setCommentaire(e.target.value)} placeholder="Ex. Awa paiera demain" />
          </Champ>
          <button className="btn btn-primaire btn-large" disabled={vEsp === null || vMob === null} onClick={enregistrer}>
            Enregistrer ce comptage
          </button>
        </>
      )}

      {anciens.length > 0 && (
        <div className="liste" style={{ marginTop: 14 }}>
          <h3>Comptages déjà faits pour ce tour</h3>
          {anciens.map((c) => {
            const t = totauxComptage(c);
            const { ecart, verdict } = ecartComptage(t.attendu, t.compte);
            return (
              <div className="ligne" key={c.id}>
                <div className="corps">
                  <div className="nom">
                    {fcfa(t.compte)} comptés sur {fcfa(t.attendu)}
                  </div>
                  <div className="texte-doux petit">
                    {c.montant_especes_compte !== null && c.montant_especes_compte !== undefined && `💵 ${fcfa(c.montant_especes_compte)} · 📱 ${fcfa(c.montant_mobile_compte)} · `}
                    {heureDe(c.created_at)} · {nomCompte(data, c.saisie_par) || 'trésorerie'}
                    {c.commentaire ? ` · « ${c.commentaire} »` : ''}
                  </div>
                </div>
                <div className={`droite ${verdict === 'ok' ? 'montant-vert' : 'montant-corail'}`}>
                  {verdict === 'ok' ? '✅' : verdict === 'manque' ? `− ${fcfa(-ecart)}` : `+ ${fcfa(ecart)}`}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </Panneau>
  );
}
