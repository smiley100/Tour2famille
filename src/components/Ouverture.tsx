import { useEffect, useState } from 'react';
import { jouerOuverture } from '../lib/son';

export type ReglageOuverture = 'son' | 'muet' | 'non';
const CLE = 'tdf-ouverture';
export const lireReglageOuverture = (): ReglageOuverture => (localStorage.getItem(CLE) as ReglageOuverture | null) ?? 'son';
export const ecrireReglageOuverture = (v: ReglageOuverture) => localStorage.setItem(CLE, v);

const COULEURS = ['#E26D8A', '#F6B73C', '#8DBF9E', '#F0806B', '#7AB8E8', '#C9506F', '#2F8F83', '#F9C6D3', '#B38BD9', '#FFD8B5'];
const DUREE = 3100;

/** L'animation d'ouverture : la famille arrive en cercle, le cercle tourne, la fleur s'ouvre. Touchez pour passer. */
export function Ouverture({ onFin }: { onFin: () => void }) {
  const [sortie, setSortie] = useState(false);
  useEffect(() => {
    const reglage = lireReglageOuverture();
    const arret = reglage === 'son' ? jouerOuverture() : () => {};
    const t1 = setTimeout(() => setSortie(true), DUREE - 500);
    const t2 = setTimeout(onFin, DUREE);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
      arret();
    };
  }, [onFin]);
  const passer = () => {
    setSortie(true);
    setTimeout(onFin, 250);
  };
  return (
    <div className={`ouverture ${sortie ? 'sortie' : ''}`} onClick={passer} role="presentation" aria-hidden>
      <div className="ouverture-halo" />
      <svg className="ouverture-scene" viewBox="-120 -120 240 240">
        <g className="ouverture-cercle">
          {COULEURS.map((c, i) => (
            <g key={i} transform={`rotate(${i * 36})`}>
              <circle className="ouverture-point" r="9" fill={c} style={{ animationDelay: `${100 + i * 95}ms, 1150ms` }} />
            </g>
          ))}
        </g>
        <g className="ouverture-fleur">
          {[0, 72, 144, 216, 288].map((a, i) => (
            <g key={a} transform={`rotate(${a})`}>
              <g className="ouverture-petale" style={{ animationDelay: `${1380 + i * 35}ms` }}>
                <ellipse cx="0" cy="-38" rx="26" ry="40" fill="#E26D8A" />
                <ellipse cx="0" cy="-32" rx="11" ry="26" fill="#F0806B" opacity="0.75" />
              </g>
            </g>
          ))}
          <circle className="ouverture-coeur" r="13" />
          {[0, 60, 120, 180, 240, 300].map((a) => (
            <circle key={a} className="ouverture-pollen" r="3" cx={Math.cos((a * Math.PI) / 180) * 8} cy={Math.sin((a * Math.PI) / 180) * 8} />
          ))}
        </g>
        <circle className="ouverture-onde" r="40" />
        {/* la famille, de nouveau réunie autour de la fleur */}
        {COULEURS.map((c, i) => (
          <g key={i} transform={`rotate(${i * 36 + 18})`}>
            <circle className="ouverture-autour" cx="0" cy="-104" r="6" fill={c} style={{ animationDelay: `${1950 + i * 40}ms` }} />
          </g>
        ))}
      </svg>
      <div className="ouverture-titre">
        <div className="ouverture-nom">Tour de famille</div>
        <div className="ouverture-sous">nos tours · notre famille</div>
      </div>
    </div>
  );
}
