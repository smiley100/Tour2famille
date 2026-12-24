import { useState } from 'react';
import { Avatar, Champ, Panneau, Pastille } from '../components/ui';
import { useApp } from '../data/hooks';
import { mutate } from '../data/store';
import { fcfa, uuid } from '../lib/format';
import { aCotise, attenduSeance, cagnotte, ecartComptage, estHote, nomCompte, nomMembre } from '../lib/rules';
import type { Tour } from '../lib/types';

const nombre = (v: string) => (v.trim() === '' ? null : Number(v.replace(/\s/g, '')));
const heureDe = (iso: string) =>
  new Date(iso).toLocaleTimeString('fr-FR', {
    hour: '2-digit',
    minute: '2-digit',
  });

function Verdict({ attendu, compte, quoi }: { attendu: number; compte: number | null; quoi: 'cotisations' | 'amendes' }) {
  if (compte === null) return null;
  const { ecart, verdict } = ecartComptage(attendu, compte);
  if (verdict === 'ok') return <div className="comptage-verdict ok">✅ Le compte est bon</div>;
  if (verdict === 'manque')
    return (
      <div className="comptage-verdict manque">
        🔴 Il manque <b>{fcfa(-ecart)}</b>
        <div className="petit">
          {quoi === 'cotisations'
            ? 'Quelqu’un a peut-être été cochée « payé » sans avoir donné l’argent. Revois la liste ci-dessous.'
            : 'Une amende a peut-être été marquée réglée sans que l’argent soit donné.'}
        </div>
      </div>
    );
  return (
    <div className="comptage-verdict surplus">
      🟠 Il y a <b>{fcfa(ecart)}</b> en trop
      <div className="petit">
        {quoi === 'cotisations'
          ? 'Quelqu’un a peut-être payé sans être cochée. Regarde la liste « Pas encore cochées ».'
          : 'Une amende a peut-être été payée sans être marquée réglée.'}
      </div>
    </div>
  );
}

/** Pour la trésorerie : comparer l'argent attendu avec l'argent réellement compté, puis garder une trace du comptage. */
export function ComptageArgent({ ouvert, onFermer, tour }: { ouvert: boolean; onFermer: () => void; tour: Tour }) {
  const { data, droits } = useApp();
  const [cot, setCot] = useState('');
  const [am, setAm] = useState('');
  const [commentaire, setCommentaire] = useState('');
  const att = attenduSeance(data, tour);
  const cag = cagnotte(data, tour);
  const cotAtt = att.cotisations ?? 0;
  const vCot = nombre(cot);
  const vAm = att.amendes > 0 || am ? nombre(am) : 0;
  const payees = cag.cotisantes.filter((m) => aCotise(data, tour.id, m.id));
  const nonPayees = cag.cotisantes.filter((m) => !aCotise(data, tour.id, m.id) && !estHote(tour, m.id));
  const anciens = (data.comptages ?? []).filter((c) => c.tour_id === tour.id).sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
  const saisie = (set: (v: string) => void) => (e: React.ChangeEvent<HTMLInputElement>) => set(e.target.value.replace(/[^\d\s]/g, ''));

  const enregistrer = () => {
    if (vCot === null || vAm === null) return;
    const ok = mutate(
      {
        kind: 'insert',
        table: 'comptages',
        row: {
          id: uuid(),
          tour_id: tour.id,
          montant_cotisations_attendu: cotAtt,
          montant_cotisations_compte: vCot,
          montant_amendes_attendu: att.amendes,
          montant_amendes_compte: vAm,
          commentaire: commentaire.trim() || null,
          created_at: new Date().toISOString(),
        },
      },
      { message: 'Comptage enregistré 💰 (il est noté au journal)' },
    );
    if (ok) {
      setCot('');
      setAm('');
      setCommentaire('');
      onFermer();
    }
  };

  return (
    <Panneau ouvert={ouvert} onFermer={onFermer} titre="💵 Compter l'argent">
      <p className="texte-doux petit">Compte les billets et les pièces, écris le total : l'appli le compare à ce qui a été coché « payé ».</p>

      <div className="carte douce">
        <div className="comptage-ligne">
          <span>Cotisations cochées « payé »</span>
          <b>{fcfa(att.cotisations, 'montant à fixer')}</b>
        </div>
        <div className="texte-doux petit">
          {payees.length} / {cag.cotisantes.length} personnes
          {att.prevu !== null && ` · ${fcfa(att.prevu)} si tout le monde cotise`}
        </div>
        <Champ label="Argent des cotisations compté (FCFA)">
          <input className="input input-gros" inputMode="numeric" value={cot} onChange={saisie(setCot)} placeholder="Ex. 25 000" />
        </Champ>
        <Verdict attendu={cotAtt} compte={vCot} quoi="cotisations" />
      </div>

      <div className="carte douce" style={{ marginTop: 10 }}>
        <div className="comptage-ligne">
          <span>Amendes réglées ce jour-là</span>
          <b>{fcfa(att.amendes)}</b>
        </div>
        <div className="texte-doux petit">
          {att.amendesPayees.length === 0
            ? 'Aucune amende réglée ce jour-là.'
            : att.amendesPayees.map((a) => `${nomMembre(data, a.membre_id)} (${fcfa(a.montant)})`).join(' · ')}
        </div>
        <Champ label="Argent des amendes compté (FCFA)">
          <input className="input input-gros" inputMode="numeric" value={am} onChange={saisie(setAm)} placeholder={att.amendes ? 'Ex. 500' : '0'} />
        </Champ>
        {(att.amendes > 0 || am !== '') && <Verdict attendu={att.amendes} compte={nombre(am)} quoi="amendes" />}
      </div>

      <details className="comptage-details">
        <summary>
          Qui a payé, qui n'a pas payé <Pastille ton="peche">{nonPayees.length} pas encore</Pastille>
        </summary>
        <div className="liste" style={{ marginTop: 8 }}>
          {payees.map((m) => (
            <div className="ligne" key={m.id}>
              <Avatar membre={m} taille={30} />
              <div className="corps nom">{m.nom}</div>
              <div className="droite montant-vert">
                ✓ {fcfa(data.cotisations.find((c) => c.tour_id === tour.id && c.membre_id === m.id)?.montant ?? cag.montant)}
              </div>
            </div>
          ))}
          {nonPayees.map((m) => (
            <div className="ligne" key={m.id}>
              <Avatar membre={m} taille={30} />
              <div className="corps nom">{m.nom}</div>
              <div className="droite montant-corail">pas encore</div>
            </div>
          ))}
        </div>
      </details>

      {droits.tresorerie && (
        <>
          <Champ label="Commentaire (facultatif)">
            <input className="input" value={commentaire} onChange={(e) => setCommentaire(e.target.value)} placeholder="Ex. Awa paiera demain" />
          </Champ>
          <button className="btn btn-primaire btn-large" disabled={vCot === null || vAm === null} onClick={enregistrer}>
            Enregistrer ce comptage
          </button>
        </>
      )}

      {anciens.length > 0 && (
        <div className="liste" style={{ marginTop: 14 }}>
          <h3>Comptages déjà faits pour ce tour</h3>
          {anciens.map((c) => {
            const { ecart, verdict } = ecartComptage(
              c.montant_cotisations_attendu + c.montant_amendes_attendu,
              c.montant_cotisations_compte + c.montant_amendes_compte,
            );
            return (
              <div className="ligne" key={c.id}>
                <div className="corps">
                  <div className="nom">
                    {fcfa(c.montant_cotisations_compte + c.montant_amendes_compte)} comptés sur{' '}
                    {fcfa(c.montant_cotisations_attendu + c.montant_amendes_attendu)}
                  </div>
                  <div className="texte-doux petit">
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
