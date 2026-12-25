import { useState } from 'react';
import { bureau, useApp } from '../data/hooks';
import { POSTES, POSTE_ICON, POSTE_LABEL, POSTE_ROLE, rangLabel } from '../lib/types';
import { telLien } from '../lib/format';
import { Avatar } from './ui';

/** Les responsables du bureau, une ligne par personne, avec un bouton « Appeler ». Les postes vides tiennent sur une ligne. */
export function Contacts({ details = false }: { details?: boolean }) {
  const { data } = useApp();
  const [roles, setRoles] = useState(false);
  const b = bureau(data);
  const vides = POSTES.filter((p) => b[p].length === 0);
  return (
    <div className="liste">
      {POSTES.flatMap((p) =>
        b[p].map((r) => (
          <div className="ligne" key={r.compteId}>
            <Avatar nom={r.nom} membre={data.membres.find((m) => m.nom === r.nom)} taille={38} />
            <div className="corps">
              <div className="nom ellipsis">{r.nom}</div>
              <div className="detail">
                {POSTE_ICON[p]} {p === 'presidence' ? rangLabel(p, r.rang) : `${POSTE_LABEL[p]} · ${rangLabel(p, r.rang).toLowerCase()}`}
              </div>
            </div>
            {r.telephone && (
              <a className="btn btn-appel btn-petit" href={telLien(r.telephone)} aria-label={`Appeler ${r.nom}`}>
                📞
              </a>
            )}
          </div>
        )),
      )}
      {vides.length > 0 && (
        <p className="texte-doux petit">
          {vides.length === POSTES.length ? 'Personne n’est encore validée au bureau.' : `Pas encore de responsable : ${vides.map((p) => POSTE_LABEL[p]).join(', ')}.`}
        </p>
      )}
      {details && (
        <>
          <button className="lien" onClick={() => setRoles(!roles)}>
            {roles ? 'Masquer le rôle des postes ▴' : 'À quoi sert chaque poste ? ▾'}
          </button>
          {roles && (
            <div className="liste">
              {POSTES.map((p) => (
                <p key={p} className="petit">
                  <b>
                    {POSTE_ICON[p]} {POSTE_LABEL[p]}
                  </b>{' '}
                  : {POSTE_ROLE[p]}
                </p>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
