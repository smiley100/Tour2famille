import type { ReactNode } from 'react';
import { effacerRefus, useStore } from '../data/store';
import { toast } from '../data/toast';
import { dateHeure } from '../lib/format';

export function StatutReseau() {
  const { online, pending, lastSync } = useStore();
  let txt = '✓ À jour';
  let info = lastSync ? `Données à jour (${dateHeure(lastSync)}).` : 'Données à jour.';
  if (!online) {
    txt = pending ? `📴 Hors ligne · ${pending} à envoyer` : '📴 Hors ligne';
    info = `Pas de réseau : vous voyez les dernières données connues${lastSync ? ` (${dateHeure(lastSync)})` : ''}. Vos coches sont gardées et seront envoyées dès le retour du réseau.`;
  } else if (pending) {
    txt = `⏳ Envoi (${pending})`;
    info = 'Vos modifications sont en cours d’envoi.';
  }
  return (
    <button className="statut-reseau" onClick={() => toast(info, 'info')} aria-label={info}>
      {txt}
    </button>
  );
}

export function EnTete({ titre, sous, gauche, droite }: { titre: string; sous?: ReactNode; gauche?: ReactNode; droite?: ReactNode }) {
  return (
    <header className="entete wax">
      <div className="entete-ligne">
        {gauche}
        <div style={{ flex: 1, minWidth: 0 }}>
          <h1>{titre}</h1>
          {sous && <div className="sous">{sous}</div>}
        </div>
        {droite ?? <StatutReseau />}
      </div>
    </header>
  );
}

/** Les modifications que le serveur a refusées après coup (par ex. envoyées hors ligne) : on ne les laisse pas passer en silence. */
export function BandeauRefus() {
  const { refus } = useStore();
  if (refus.length === 0) return null;
  return (
    <div className="bandeau-refus" role="alert">
      <b>⚠️ {refus.length === 1 ? 'Une modification n’a pas été enregistrée' : `${refus.length} modifications n’ont pas été enregistrées`}</b>
      <ul>
        {refus.slice(0, 5).map((r) => (
          <li key={r.id}>
            {r.message} <span className="texte-doux">({dateHeure(r.at)})</span>
          </li>
        ))}
      </ul>
      <div className="petit">Vérifie et refais-la si besoin. Les autres modifications sont bien enregistrées.</div>
      <button className="btn btn-secondaire btn-petit" onClick={effacerRefus}>
        J’ai compris
      </button>
    </div>
  );
}
