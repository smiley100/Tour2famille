const NBSP = ' ';

/** 2500 → « 2 500 FCFA » (espace insécable pour les milliers). */
export function fcfa(n: number | null | undefined, aFixer = 'à fixer'): string {
  if (n === null || n === undefined || Number.isNaN(n)) return aFixer;
  const s = Math.round(n)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, NBSP);
  return `${s}${NBSP}FCFA`;
}

function parseDate(iso: string): Date {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d, 12));
}

const fmtLong = new Intl.DateTimeFormat('fr-FR', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});
const fmtShort = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long', timeZone: 'UTC' });
const fmtShortYear = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

/** « dimanche 10 janvier 2027 » */
export function dateLongue(iso: string | null | undefined): string {
  if (!iso) return '';
  return fmtLong.format(parseDate(iso));
}

/** « Dimanche 10 janvier 2027 » (majuscule initiale) */
export function dateTitre(iso: string | null | undefined): string {
  const d = dateLongue(iso);
  return d.charAt(0).toUpperCase() + d.slice(1);
}

/** « 10 janvier » */
export function dateCourte(iso: string | null | undefined): string {
  if (!iso) return '';
  return fmtShort.format(parseDate(iso));
}

/** « 10 janv. 2027 » */
export function dateAbregee(iso: string | null | undefined): string {
  if (!iso) return '';
  return fmtShortYear.format(parseDate(iso));
}

/** Date et heure d'un horodatage : « 10 janv. 2027 à 13h05 » (heure de Dakar). */
export function dateHeure(ts: string | null | undefined): string {
  if (!ts) return '';
  const d = new Date(ts);
  const date = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Africa/Dakar' }).format(d);
  const h = new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Dakar' }).format(d);
  return `${date} à ${h.replace(':', 'h')}`;
}

/** « 13:05 » → « 13h05 » */
export function heure(hhmm: string | null | undefined): string {
  if (!hhmm) return '';
  const [h, m] = hhmm.split(':');
  return `${Number(h)}h${m}`;
}

/** Date du jour à Dakar, AAAA-MM-JJ. */
export function aujourdhui(now = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Dakar', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
  return parts; // en-CA donne déjà AAAA-MM-JJ
}

/** Heure actuelle à Dakar, HH:MM. */
export function heureMaintenant(now = new Date()): string {
  return new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Africa/Dakar' }).format(now);
}

export function joursEntre(a: string, b: string): number {
  return Math.round((parseDate(b).getTime() - parseDate(a).getTime()) / 86400000);
}

/** « Aujourd'hui », « Demain », « Dans 6 jours », « Il y a 2 jours » */
export function compteARebours(date: string, today = aujourdhui()): string {
  const n = joursEntre(today, date);
  if (n === 0) return "C'est aujourd'hui !";
  if (n === 1) return 'Demain';
  if (n > 1) return `Dans ${n} jours`;
  if (n === -1) return 'Hier';
  return `Il y a ${-n} jours`;
}

export function ajouterJours(iso: string, n: number): string {
  const d = parseDate(iso);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function annee(iso: string): number {
  return Number(iso.slice(0, 4));
}

export function prenom(nom: string): string {
  return nom.trim().split(/\s+/)[0] ?? nom;
}

export function initiales(nom: string): string {
  const parts = nom.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 1).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

/** Nombre au pluriel simple : pluriel(2, 'absence') → « 2 absences » */
export function pluriel(n: number, mot: string, motPluriel = mot + 's'): string {
  return `${n} ${n > 1 ? motPluriel : mot}`;
}

export function telLien(tel: string | null | undefined): string {
  if (!tel) return '';
  return 'tel:' + tel.replace(/[^\d+]/g, '');
}

export const COULEURS_AVATAR = [
  '#F9C6D3', '#FFD8B5', '#FCE5A4', '#CFE8D5', '#C9E4F2', '#DCCEF2', '#F6CBE7', '#FFCFC4', '#D7EBC3', '#C8D9F5',
];

export function couleurAleatoire(seed?: string): string {
  if (seed) {
    let h = 0;
    for (const c of seed) h = (h * 31 + c.charCodeAt(0)) >>> 0;
    return COULEURS_AVATAR[h % COULEURS_AVATAR.length];
  }
  return COULEURS_AVATAR[Math.floor(Math.random() * COULEURS_AVATAR.length)];
}

export function uuid(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}
