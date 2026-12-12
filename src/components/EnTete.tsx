import type { ReactNode } from 'react';
import { useStore } from '../data/store';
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
