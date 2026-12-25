import { bureau, useApp } from '../data/hooks';
import { POSTES, POSTE_ICON, POSTE_LABEL, POSTE_ROLE, rangLabel } from '../lib/types';
import { telLien } from '../lib/format';
import { Avatar } from './ui';

/** Les responsables de chaque poste, avec un bouton « Appeler ». */
export function Contacts({ details = false }: { details?: boolean }) {
  const { data } = useApp();
  const b = bureau(data);
  return (
    <div className="liste">
      {POSTES.map((p) => (
        <div key={p} className="carte douce" style={{ padding: 12 }}>
          <h3>
            {POSTE_ICON[p]} {POSTE_LABEL[p]}
          </h3>
          {details && <p className="texte-doux petit">{POSTE_ROLE[p]}</p>}
          <div className="liste" style={{ marginTop: 8 }}>
            {b[p].length === 0 && <p className="texte-doux petit">Personne n'est encore validée à ce poste.</p>}
            {b[p].map((r) => (
              <div className="ligne" key={r.compteId} style={{ background: 'var(--card)' }}>
                <Avatar nom={r.nom} couleur={data.membres.find((m) => m.nom === r.nom)?.couleur} taille={38} />
                <div className="corps">
                  <div className="nom ellipsis">{r.nom}</div>
                  <div className="detail">
                    {rangLabel(p, r.rang)} · {r.telephone ?? 'pas de numéro'}
                  </div>
                </div>
                {r.telephone && (
                  <a className="btn btn-appel" href={telLien(r.telephone)}>
                    📞 Appeler
                  </a>
                )}
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
