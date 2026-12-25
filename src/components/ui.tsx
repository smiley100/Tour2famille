import { useMetaPhotos, usePhoto } from '../data/photos';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { initiales } from '../lib/format';
import type { Membre } from '../lib/types';
import { dismiss, onToasts, type Toast } from '../data/toast';

export function Avatar({ membre, nom, couleur, taille = 44 }: { membre?: Membre | null; nom?: string; couleur?: string; taille?: number }) {
  const n = membre?.nom ?? nom ?? '?';
  const meta = useMetaPhotos();
  const photo = usePhoto(membre && meta['membre:' + membre.id] ? 'membre:' + membre.id : null);
  return (
    <span
      className="avatar"
      aria-hidden
      style={{ width: taille, height: taille, background: membre?.couleur ?? couleur ?? '#F9C6D3', fontSize: taille * 0.38 }}
    >
      {photo ? <img src={photo} alt="" className="avatar-photo" /> : initiales(n)}
    </span>
  );
}

export function Pastille({ ton, children }: { ton: 'rouge' | 'rouge-fonce' | 'corail' | 'sauge' | 'sauge-doux' | 'gris' | 'rose' | 'peche'; children: ReactNode }) {
  return <span className={`pastille p-${ton}`}>{children}</span>;
}

export function Bloc({
  icone,
  titre,
  ton,
  action,
  children,
  id,
  repliable = false,
  ouvertParDefaut = false,
  nombre,
}: {
  icone?: string;
  titre: string;
  ton?: 'rouge' | 'corail';
  action?: ReactNode;
  children: ReactNode;
  id?: string;
  /** Repliée : seul le titre s'affiche (avec le nombre d'éléments) ; on touche pour ouvrir. */
  repliable?: boolean;
  ouvertParDefaut?: boolean;
  nombre?: number;
}) {
  const [ouvert, setOuvert] = useState(!repliable || ouvertParDefaut);
  const titreH2 = (
    <h2>
      {icone && <span aria-hidden>{icone}</span>}
      {titre}
      {nombre !== undefined && <span className={`compteur-bloc ${nombre > 0 && ton ? 'vif' : ''}`}>{nombre}</span>}
    </h2>
  );
  return (
    <section id={id} className={`carte ${ton === 'rouge' ? 'alerte-rouge' : ton === 'corail' ? 'alerte-corail' : ''} ${repliable && !ouvert ? 'repliee' : ''}`}>
      <div className="carte-titre">
        {repliable ? (
          <button className="bloc-entete" aria-expanded={ouvert} onClick={() => setOuvert(!ouvert)}>
            {titreH2}
            <span className="chevron" aria-hidden>
              ▾
            </span>
          </button>
        ) : (
          titreH2
        )}
        {ouvert && action}
      </div>
      {ouvert && children}
    </section>
  );
}

/** Une longue liste n'affiche que ses premiers éléments, avec « Voir les autres ». */
export function ListeCourte({ limite = 5, children, quoi = '' }: { limite?: number; children: ReactNode[]; quoi?: string }) {
  const [tout, setTout] = useState(false);
  const reste = children.length - limite;
  return (
    <>
      {tout || reste <= 0 ? children : children.slice(0, limite)}
      {reste > 0 && (
        <button className="lien voir-plus" onClick={() => setTout(!tout)}>
          {tout ? 'Réduire ▴' : reste === 1 ? 'Voir le reste ▾' : `Voir les ${reste} autres${quoi ? ' ' + quoi : ''} ▾`}
        </button>
      )}
    </>
  );
}

/** Recherche par nom, sans tenir compte des accents ni des majuscules. */
export function correspond(nom: string, q: string): boolean {
  const n = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  return n(nom).includes(n(q.trim()));
}

export function Vide({ children }: { children: ReactNode }) {
  return <p className="bloc-vide">{children}</p>;
}

/** Panneau qui glisse depuis le bas de l'écran (tous les formulaires s'ouvrent ici). */
export function Panneau({ ouvert, onFermer, titre, children }: { ouvert: boolean; onFermer: () => void; titre: string; children: ReactNode }) {
  useEffect(() => {
    if (!ouvert) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onFermer();
    window.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [ouvert, onFermer]);
  if (!ouvert) return null;
  return createPortal(
    <>
      <div className="voile" onClick={onFermer} />
      <div className="panneau" role="dialog" aria-modal aria-label={titre}>
        <div className="panneau-poignee" />
        <div className="panneau-tete">
          <h2>{titre}</h2>
          <button className="fermer" onClick={onFermer} aria-label="Fermer">
            ✕
          </button>
        </div>
        <div className="panneau-corps">{children}</div>
      </div>
    </>,
    document.body,
  );
}

export function Champ({ label, aide, children }: { label: string; aide?: string; children: ReactNode }) {
  return (
    <label className="champ">
      <span className="label">{label}</span>
      {children}
      {aide && <span className="aide">{aide}</span>}
    </label>
  );
}

export function Toasts() {
  const [liste, setListe] = useState<Toast[]>([]);
  useEffect(() => onToasts(setListe), []);
  return (
    <div className="toasts" aria-live="polite">
      {liste.map((t) => (
        <div key={t.id} className={`toast ${t.tone}`} onClick={() => dismiss(t.id)}>
          <span>{t.tone === 'error' ? '⚠️' : t.tone === 'success' ? '💛' : 'ℹ️'}</span>
          <span>{t.text}</span>
          {t.action && (
            <button
              className="btn btn-secondaire btn-petit"
              onClick={(e) => {
                e.stopPropagation();
                t.action!.run();
                dismiss(t.id);
              }}
            >
              {t.action.label}
            </button>
          )}
        </div>
      ))}
    </div>
  );
}

/** Petite pluie de confettis 🎉 */
export function confettis() {
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
  const c = document.createElement('canvas');
  c.className = 'confettis';
  c.width = window.innerWidth * devicePixelRatio;
  c.height = window.innerHeight * devicePixelRatio;
  document.body.appendChild(c);
  const ctx = c.getContext('2d')!;
  const couleurs = ['#E26D8A', '#FFB570', '#8DBF9E', '#7A3E65', '#FCE5A4', '#F9C6D3'];
  const W = c.width;
  const H = c.height;
  const parts = Array.from({ length: 140 }, () => ({
    x: W / 2 + (Math.random() - 0.5) * W * 0.3,
    y: H * 0.35,
    vx: (Math.random() - 0.5) * 26 * devicePixelRatio,
    vy: (-Math.random() * 22 - 8) * devicePixelRatio,
    r: (Math.random() * 6 + 4) * devicePixelRatio,
    c: couleurs[Math.floor(Math.random() * couleurs.length)],
    a: Math.random() * Math.PI,
    rond: Math.random() > 0.5,
  }));
  const debut = performance.now();
  const frame = (t: number) => {
    ctx.clearRect(0, 0, W, H);
    for (const p of parts) {
      p.vy += 0.6 * devicePixelRatio;
      p.vx *= 0.985;
      p.x += p.vx;
      p.y += p.vy;
      p.a += 0.15;
      ctx.fillStyle = p.c;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.a);
      if (p.rond) {
        ctx.beginPath();
        ctx.arc(0, 0, p.r / 2, 0, Math.PI * 2);
        ctx.fill();
      } else ctx.fillRect(-p.r / 2, -p.r / 4, p.r, p.r / 2);
      ctx.restore();
    }
    if (t - debut < 2800) requestAnimationFrame(frame);
    else c.remove();
  };
  requestAnimationFrame(frame);
}

/** Appui long (pour corriger une erreur de clic). */
export function useAppuiLong(onLong: () => void, ms = 550) {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stop = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };
  return {
    onPointerDown: () => {
      stop();
      timer.current = setTimeout(() => {
        onLong();
        navigator.vibrate?.(30);
      }, ms);
    },
    onPointerUp: stop,
    onPointerLeave: stop,
    onPointerCancel: stop,
    onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
  };
}
