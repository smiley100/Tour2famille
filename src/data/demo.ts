import { applyOp, commencerSeance, terminerTour } from './apply';
import { BackendError, type Backend } from './backend';
import { ajouterJours, aujourdhui, COULEURS_AVATAR } from '../lib/format';
import { conflitInteret, peutChangerPhoto, peutEcrire } from '../lib/perms';
import { cassePar } from '../lib/coherence';
import { EMPTY_DATA } from '../lib/types';
import type { Annonce, Appel, Compte, Data, Demande, JournalEntry, Membre, MouvementCaisse, Op, Poste, TableName, Tour } from '../lib/types';

const DB_KEY = 'tdf-demo-db-v2'; // v2 : avec la caisse de la famille
const JOURNAL_KEY = 'tdf-demo-journal-v1';
export const PERSONA_KEY = 'tdf-demo-persona';
const PHOTOS_KEY = 'tdf-demo-photos';

const NOMS = [
  'Awa Diop', 'Fatou Sarr', 'Mariama Ba', 'Khady Fall', 'Ndeye Gueye', 'Aminata Sow', 'Coumba Diallo',
  'Sokhna Mbaye', 'Astou Faye', 'Bineta Ndour', 'Rama Seck', 'Dior Cissé', 'Yacine Thiam', 'Nafi Kane',
  'Seynabou Diouf', 'Adja Niang', 'Maïmouna Touré', 'Penda Sy', 'Rokhaya Camara', 'Oumou Wade',
];

export interface Persona {
  id: string;
  label: string;
  poste: Poste | null;
  admin?: boolean;
}

export const PERSONAS: Persona[] = [
  { id: 'c-membre', label: 'Membre (lecture seule)', poste: null },
  { id: 'c-presidence', label: 'Présidence', poste: 'presidence' },
  { id: 'c-secretariat', label: 'Secrétariat', poste: 'secretariat' },
  { id: 'c-tresorerie', label: 'Trésorerie', poste: 'tresorerie' },
  { id: 'c-ambiance', label: 'Ambiance', poste: 'ambiance' },
  { id: 'c-communication', label: 'Communication', poste: 'communication' },
  { id: 'c-admin', label: 'Administratrice', poste: null, admin: true },
];

function dernierDimanche(avant: string): string {
  // recule jusqu'au dimanche
  let d = avant;
  for (let i = 0; i < 7; i++) {
    if (new Date(d + 'T12:00:00Z').getUTCDay() === 0) return d;
    d = ajouterJours(d, -1);
  }
  return d;
}

export function seed(): Data {
  const today = aujourdhui();
  const now = new Date().toISOString();
  const debut = ajouterJours(today, -200);
  const membres: Membre[] = NOMS.map((nom, i) => ({
    id: `m${i + 1}`,
    nom,
    telephone: i === 19 ? null : `+221 77 ${String(100 + i * 7).padStart(3, '0')} ${String(10 + i * 3).padStart(2, '0')} ${String(20 + i).padStart(2, '0')}`,
    couleur: COULEURS_AVATAR[i % COULEURS_AVATAR.length],
    active: true,
    date_entree: debut,
    date_sortie: null,
    created_at: now,
  }));
  const id = (nom: string) => membres.find((m) => m.nom.startsWith(nom))!.id;

  const compte = (cid: string, nom: string, poste: Poste | null, admin = false, demande: Poste | null = poste): Compte => ({
    id: cid,
    membre_id: id(nom),
    nom,
    telephone: membres.find((m) => m.id === id(nom))!.telephone,
    email: null,
    poste_demande: demande,
    poste: admin ? null : poste,
    poste_valide: !!poste,
    rang: poste && !admin ? 'titulaire' : null,
    est_admin: admin,
    created_at: now,
  });
  const comptes: Compte[] = [
    compte('c-membre', 'Bineta', null),
    compte('c-presidence', 'Mariama', 'presidence'),
    compte('c-secretariat', 'Khady', 'secretariat'),
    compte('c-tresorerie', 'Ndeye', 'tresorerie'),
    compte('c-ambiance', 'Sokhna', 'ambiance'),
    compte('c-communication', 'Astou', 'communication'),
    compte('c-admin', 'Rokhaya', null, true),
    { ...compte('c-pres2', 'Aminata', 'presidence'), rang: 'adjoint' },
    { ...compte('c-tres2', 'Coumba', 'tresorerie'), rang: 'adjoint' },
    { ...compte('c-penda', 'Penda', null, false, 'tresorerie'), poste_valide: false },
  ];

  const dernier = dernierDimanche(ajouterJours(today, -8));
  const dates = [ajouterJours(dernier, -84), ajouterJours(dernier, -56), ajouterJours(dernier, -28), dernier];
  // le prochain tour est aujourd'hui : on peut essayer la séance (la caisse ne s'ouvre que le jour J)
  const prochain = today;
  const hotes: [string, string][] = [
    [id('Awa'), id('Fatou')],
    [id('Mariama'), id('Khady')],
    [id('Ndeye'), id('Aminata')],
    [id('Coumba'), id('Sokhna')],
    [id('Oumou'), id('Bineta')],
  ];
  // Oumou est arrivée entre le tour n°2 et le tour n°3 : à son tour, celles qui avaient déjà reçu avant ne cotisent pas pour elle
  membres[membres.findIndex((m) => m.id === id('Oumou'))].date_entree = ajouterJours(dates[1], 7);
  const lieux = ['Chez Awa, Sicap Liberté', 'Chez Mariama, Mermoz', 'Chez Ndeye, Ouakam', 'Chez Coumba, Point E', 'Chez Oumou, Grand Yoff'];
  const tours: Tour[] = [...dates, prochain].map((date, i) => ({
    id: `t${i + 1}`,
    numero: i + 1,
    date,
    heure_debut: '13:00',
    lieu: lieux[i],
    hote_1: hotes[i][0],
    hote_2: hotes[i][1],
    statut: 'a_venir',
    programme_ambiance: i === 4 ? 'Thiéboudiène et bissap 🍹\nThème : tenue wax\nAnimation : quiz sur la famille' : i < 4 ? 'Yassa poulet, jus de bouye et sabar 🥁' : null,
    compte_rendu: i < 4 ? 'Belle rencontre dans la bonne humeur. Les cotisations ont été remises aux hôtes.' : null,
    montant_cotisation_applique: null,
    motif_annulation: null,
    created_at: now,
  }));

  const annonces: Annonce[] = [
    { id: 'a1', texte: 'Bienvenue sur notre application du tour de famille ! Toutes les infos sont sur l’Accueil 💛', auteur: 'Astou', archivee: false, created_at: ajouterJours(today, -60) + 'T10:00:00Z' },
    { id: 'a2', texte: 'Prochain tour : pensez à venir en tenue wax 🌺. On commence à 13h00 pile !', auteur: 'Astou', archivee: false, created_at: ajouterJours(today, -3) + 'T18:30:00Z' },
  ];

  const demandes: Demande[] = [
    { id: 'd1', membre_id: id('Seynabou'), type: 'permission', tours: ['t4'], motif: 'Mariage de ma cousine à Thiès', statut: 'acceptee', decidee_par: 'c-tresorerie', date_decision: ajouterJours(dernier, -5) + 'T09:00:00Z', commentaire: null, created_at: ajouterJours(dernier, -9) + 'T09:00:00Z' },
    { id: 'd2', membre_id: id('Dior'), type: 'permission', tours: ['t4'], motif: 'Demandée le jour même', statut: 'refusee', decidee_par: 'c-tresorerie', date_decision: dernier + 'T12:00:00Z', commentaire: 'Demande trop tardive', created_at: dernier + 'T11:00:00Z' },
    { id: 'd3', membre_id: id('Nafi'), type: 'permission', tours: ['t5'], motif: 'Voyage à Ziguinchor', statut: 'en_attente', decidee_par: null, date_decision: null, commentaire: null, created_at: ajouterJours(today, -2) + 'T15:00:00Z' },
  ];

  let data: Data = {
    membres,
    comptes,
    tours,
    presences: [],
    cotisations: [],
    amendes: [],
    demandes,
    annonces,
    comptages: [],
    caisse: [],
    appels: [],
    reglages: { id: 1, heure_debut: '13:00', heure_limite: '13:30', amende_retard_1: 250, amende_retard_2: 500, montant_cotisation: 2500, amende_absences: null },
  };
  const ctx = { compteId: 'c-secretariat', now };

  // Scénario des 4 tours passés
  const absentes: Record<number, string[]> = {
    0: [id('Rama')],
    1: [id('Dior')],
    2: [id('Dior'), id('Adja')],
    3: [id('Dior'), id('Yacine'), id('Nafi'), id('Seynabou')],
  };
  const retards: Record<number, Record<string, string>> = {
    0: { [id('Rama')]: '', [id('Penda')]: '13:10' },
    1: { [id('Penda')]: '13:45', [id('Bineta')]: '13:05' },
    2: { [id('Yacine')]: '13:20' },
    3: { [id('Penda')]: '13:25', [id('Adja')]: '13:40' },
  };
  const nonCotise: Record<number, string[]> = { 2: [id('Adja')], 3: [id('Yacine'), id('Nafi'), id('Penda')] };

  tours.slice(0, 4).forEach((t, i) => {
    data = commencerSeance(data, t.id, ctx);
    for (const m of membres) {
      if (m.id === t.hote_1 || m.id === t.hote_2 || m.date_entree > t.date) continue;
      const abs = absentes[i]?.includes(m.id);
      const h = retards[i]?.[m.id] || `12:${String(40 + ((m.id.length * 7 + i * 3) % 20)).padStart(2, '0')}`;
      data = applyOp(data, { kind: 'upsert', table: 'presences', row: { tour_id: t.id, membre_id: m.id, statut: abs ? 'absente' : 'presente', heure_arrivee: abs ? null : h } }, ctx);
      if (!nonCotise[i]?.includes(m.id)) {
        // Au tour n°4, Bineta ne cotise que pour Coumba : elle doit sa part à Sokhna. Si elle ne la règle pas, au tour de Bineta, Sokhna ne cotisera pas pour elle (compensation)
        const seulement = i === 3 && m.id === id('Bineta') ? id('Coumba') : null;
        const moyen = membres.indexOf(m) % 3 === 0 ? 'mobile_money' : 'especes';
        data = applyOp(
          data,
          { kind: 'upsert', table: 'cotisations', row: { tour_id: t.id, membre_id: m.id, montant: seulement ? 1250 : 2500, payee: true, pour_hote: seulement, moyen, date_paiement: t.date + 'T13:30:00Z' } },
          ctx,
        );
      }
    }
    data = terminerTour(data, t.id, ctx);
  });
  // Quelques amendes de retard déjà réglées
  data = {
    ...data,
    amendes: data.amendes.map((a) => (a.tour_id === 't1' || (a.tour_id === 't2' && a.membre_id === id('Bineta')) ? { ...a, payee: true, date_paiement: a.created_at } : a)),
  };
  // La caisse de la famille : un appel à cotiser (versé au tour n°4 par presque toutes), puis une dépense
  const dateAppel = ajouterJours(dates[2], 3);
  const appel: Appel = { id: 'ap1', motif: 'Cadeau de mariage de Mariama', montant: 1000, date: dateAppel, dispensees: [id('Seynabou')], annulee: false, motif_annulation: null, saisie_par: 'c-tresorerie', created_at: dateAppel + 'T09:00:00Z' };
  const pasEncore = [id('Dior'), id('Nafi'), id('Yacine')];
  const versements: MouvementCaisse[] = membres
    .filter((m) => m.date_entree <= dateAppel && !appel.dispensees.includes(m.id) && !pasEncore.includes(m.id))
    .map((m, i) => ({ id: `cv${i + 1}`, sens: 'entree', montant: 1000, motif: null, membre_id: m.id, appel_id: 'ap1', moyen: i % 3 === 0 ? 'mobile_money' : 'especes', date_paiement: dernier + 'T14:00:00Z', annulee: false, motif_annulation: null, saisie_par: 'c-tresorerie', created_at: dernier + 'T14:00:00Z' }));
  const depense: MouvementCaisse = { id: 'cd1', sens: 'sortie', montant: 8000, motif: 'Achat du cadeau de mariage de Mariama (pagne et bijoux)', membre_id: null, appel_id: null, moyen: 'especes', date_paiement: ajouterJours(dernier, 2) + 'T11:00:00Z', annulee: false, motif_annulation: null, saisie_par: 'c-tresorerie', created_at: ajouterJours(dernier, 2) + 'T11:00:00Z' };
  return { ...data, appels: [appel], caisse: [...versements, depense] };
}

function load(): Data {
  try {
    const raw = localStorage.getItem(DB_KEY);
    if (raw) return { ...EMPTY_DATA, ...JSON.parse(raw) } as Data;
  } catch {
    /* données démo illisibles : on repart de zéro */
  }
  const d = seed();
  localStorage.setItem(DB_KEY, JSON.stringify(d));
  return d;
}

export function resetDemo() {
  localStorage.removeItem(DB_KEY);
  localStorage.removeItem(JOURNAL_KEY);
  localStorage.removeItem('tdf-snapshot-demo');
  localStorage.removeItem('tdf-outbox-demo');
  localStorage.removeItem(PHOTOS_KEY);
  localStorage.removeItem('tdf-photo-demo-famille');
}

export function currentPersona(): Persona {
  const id = localStorage.getItem(PERSONA_KEY);
  return PERSONAS.find((p) => p.id === id) ?? PERSONAS[0];
}

type Listener = (t: TableName | 'journal') => void;

export function createDemoBackend(): Backend {
  const listeners = new Set<Listener>();
  const emit = (t: TableName | 'journal') => listeners.forEach((l) => l(t));
  window.addEventListener('storage', (e) => {
    if (e.key === DB_KEY) emit('tours');
  });

  return {
    mode: 'demo',
    async loadAll() {
      return load();
    },
    async run(op: Op) {
      await new Promise((r) => setTimeout(r, 120));
      const db = load();
      const me = db.comptes.find((c) => c.id === currentPersona().id) ?? null;
      const refus = peutEcrire(me, op) ?? conflitInteret(db, me, op);
      if (refus) throw new BackendError(refus, true);
      const ctx = { compteId: me?.id ?? null, now: new Date().toISOString() };
      const next = applyOp(db, op, ctx); // reproduit aussi les déclencheurs du serveur
      const casse = cassePar(db, next, aujourdhui());
      if (casse) throw new BackendError(casse, true);
      localStorage.setItem(DB_KEY, JSON.stringify(next));
      const journal: JournalEntry[] = JSON.parse(localStorage.getItem(JOURNAL_KEY) || '[]');
      journal.unshift({
        id: Date.now(),
        auteur_id: me?.id ?? null,
        auteur_nom: me?.nom ?? 'Système',
        action: op.kind === 'rpc' ? op.fn : op.kind,
        table_nom: op.kind === 'rpc' ? 'tours' : op.table,
        ligne_id: op.kind === 'rpc' ? op.args.p_tour : String(op.kind === 'update' ? Object.values(op.key).join('/') : (op.row.id ?? `${op.row.tour_id}/${op.row.membre_id}`)),
        ancienne: null,
        nouvelle: op.kind === 'update' ? op.patch : op.kind === 'rpc' ? op.args : op.row,
        created_at: ctx.now,
      });
      localStorage.setItem(JOURNAL_KEY, JSON.stringify(journal.slice(0, 500)));
      emit(op.kind === 'rpc' ? 'tours' : op.table);
    },
    photosMeta() {
      const p = JSON.parse(localStorage.getItem(PHOTOS_KEY) || '{}') as Record<string, { maj: string }>;
      return { famille: 'demo', ...Object.fromEntries(Object.entries(p).map(([k, v]) => [k, v.maj])) };
    },
    async photo(cle) {
      const p = JSON.parse(localStorage.getItem(PHOTOS_KEY) || '{}') as Record<string, { donnees: string }>;
      if (p[cle]) return p[cle].donnees;
      return cle === 'famille' ? import.meta.env.BASE_URL + 'demo-famille.svg' : null;
    },
    async proposerPhoto(membreId, donnees) {
      const p = JSON.parse(localStorage.getItem(PHOTOS_KEY) || '{}');
      p['proposition:' + membreId] = { maj: new Date().toISOString(), donnees };
      try {
        localStorage.setItem(PHOTOS_KEY, JSON.stringify(p));
      } catch {
        throw new BackendError('Photo trop lourde pour la démonstration.', true);
      }
    },
    async deciderPhoto(membreId, accepter) {
      const me = load().comptes.find((c) => c.id === currentPersona().id) ?? null;
      const refus = peutChangerPhoto(me, 'membre:' + membreId);
      if (refus) throw new BackendError(refus, true);
      const p = JSON.parse(localStorage.getItem(PHOTOS_KEY) || '{}');
      const maj = new Date(Date.now() + 1).toISOString();
      if (accepter) p['membre:' + membreId] = { maj, donnees: p['proposition:' + membreId]?.donnees };
      else p['refus:' + membreId] = { maj, donnees: '-' };
      localStorage.setItem(PHOTOS_KEY, JSON.stringify(p));
    },
    async envoyerPhoto(cle, donnees) {
      const me = load().comptes.find((c) => c.id === currentPersona().id) ?? null;
      const refus = peutChangerPhoto(me, cle);
      if (refus) throw new BackendError(refus, true);
      const p = JSON.parse(localStorage.getItem(PHOTOS_KEY) || '{}');
      p[cle] = { maj: new Date().toISOString(), donnees };
      try {
        localStorage.setItem(PHOTOS_KEY, JSON.stringify(p));
      } catch {
        throw new BackendError('Photo trop lourde pour la démonstration.', true);
      }
    },
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    async loadJournal() {
      return JSON.parse(localStorage.getItem(JOURNAL_KEY) || '[]');
    },
  };
}
