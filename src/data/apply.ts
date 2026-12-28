import { MOTIF_CADUQUE, amendeRetard, analyseAbsences, estHote, participants } from '../lib/rules';
import { heure, uuid } from '../lib/base';
import { TABLE_KEYS, type Amende, type Data, type Op, type Presence, type TableName, type Tour } from '../lib/types';

export interface ApplyCtx {
  compteId: string | null;
  now: string; // ISO
}

type Row = Record<string, unknown>;

function matches(row: Row, key: Row): boolean {
  return Object.entries(key).every(([k, v]) => row[k] === v);
}

export function keyOf(table: TableName, row: Row): Row {
  const key: Row = {};
  for (const k of TABLE_KEYS[table]) key[k] = row[k];
  return key;
}

function listOf(data: Data, table: TableName): Row[] {
  return data[table] as unknown as Row[];
}

function withList(data: Data, table: TableName, list: Row[]): Data {
  return { ...data, [table]: list } as Data;
}

/**
 * Applique une écriture à une copie des données. Reproduit aussi les effets que le serveur
 * calcule lui-même (amende de retard, date de décision…), pour un affichage immédiat, même hors ligne.
 * Ces effets sont recalculés par le serveur : la version du serveur fait foi.
 */
export function applyOp(data: Data, op: Op, ctx: ApplyCtx): Data {
  switch (op.kind) {
    case 'insert':
    case 'upsert': {
      if (op.table === 'reglages') {
        const r = { ...data.reglages, ...(op.row as object) };
        return afterWrite({ ...data, reglages: r }, 'reglages', data.reglages as unknown as Row, r as unknown as Row, ctx);
      }
      const key = keyOf(op.table, op.row);
      const list = listOf(data, op.table);
      const idx = list.findIndex((r) => matches(r, key));
      let next: Row[];
      if (idx >= 0) {
        if (op.kind === 'insert') return data; // déjà là (renvoi après coupure réseau)
        next = [...list];
        next[idx] = { ...list[idx], ...op.row };
      } else {
        const row = { ...defaults(op.table, ctx), ...op.row };
        // deux téléphones hors ligne peuvent programmer « le tour n°6 » en même temps : le second devient le n°7
        if (op.table === 'tours' && data.tours.some((t) => t.statut !== 'annule' && t.numero === row.numero)) {
          row.numero = Math.max(0, ...data.tours.map((t) => t.numero)) + 1;
        }
        next = [...list, row];
      }
      return afterWrite(withList(data, op.table, next), op.table, idx >= 0 ? list[idx] : null, op.row, ctx);
    }
    case 'update': {
      if (op.table === 'reglages') {
        const r = { ...data.reglages, ...(op.patch as object) };
        return afterWrite({ ...data, reglages: r }, 'reglages', data.reglages as unknown as Row, r as unknown as Row, ctx);
      }
      const list = listOf(data, op.table);
      const idx = list.findIndex((r) => matches(r, op.key));
      if (idx < 0) return data;
      const next = [...list];
      const before = list[idx];
      let after: Row = { ...before, ...op.patch };
      if (op.table === 'demandes' && op.patch.statut && op.patch.statut !== before.statut) {
        after = { ...after, decidee_par: ctx.compteId, date_decision: ctx.now };
      }
      next[idx] = after;
      return afterWrite(withList(data, op.table, next), op.table, before, after, ctx);
    }
    case 'rpc':
      if (op.fn === 'commencer_seance') return commencerSeance(data, op.args.p_tour, ctx);
      if (op.fn === 'terminer_tour') return terminerTour(data, op.args.p_tour, ctx);
      return data;
  }
}

function defaults(table: TableName, ctx: ApplyCtx): Row {
  switch (table) {
    case 'amendes':
      return { payee: false, annulee: false, date_paiement: null, motif_annulation: null, tour_id: null, saisie_par: ctx.compteId, created_at: ctx.now, moyen: null };
    case 'demandes':
      return { statut: 'en_attente', decidee_par: null, date_decision: null, commentaire: null, tours: [], created_at: ctx.now };
    case 'cotisations':
      return { saisie_par: ctx.compteId, date_paiement: null, pour_hote: null, moyen: null, complement: null, complement_pour: null, date_complement: null, moyen_complement: null };
    case 'presences':
      return { heure_arrivee: null, updated_at: ctx.now };
    case 'annonces':
      return { archivee: false, created_at: ctx.now };
    case 'comptages':
      return { commentaire: null, saisie_par: ctx.compteId, created_at: ctx.now, montant_especes_attendu: null, montant_especes_compte: null, montant_mobile_attendu: null, montant_mobile_compte: null };
    case 'membres':
      return { active: true, date_sortie: null, created_at: ctx.now };
    case 'caisse':
      return { motif: null, membre_id: null, appel_id: null, annulee: false, motif_annulation: null, saisie_par: ctx.compteId, created_at: ctx.now };
    case 'appels':
      return { dispensees: [], annulee: false, motif_annulation: null, saisie_par: ctx.compteId, created_at: ctx.now };
    case 'tours':
      return { statut: 'a_venir', programme_ambiance: null, compte_rendu: null, montant_cotisation_applique: null, motif_annulation: null, created_at: ctx.now };
    case 'comptes':
      return { poste: null, poste_valide: false, rang: null, est_admin: false, created_at: ctx.now };
    default:
      return {};
  }
}

function afterWrite(data: Data, table: TableName, before: Row | null, after: Row, ctx: ApplyCtx): Data {
  if (table === 'presences') {
    return syncAmendesAbsences(syncAmendeRetard(data, after.tour_id as string, after.membre_id as string, ctx), ctx);
  }
  // Une permission acceptée (ou retirée) : les amendes « 2 absences » qui ne tiennent plus sont annulées
  if (table === 'demandes' || table === 'tours') data = syncAmendesAbsences(data, ctx);
  // L'heure du tour ou ses hôtes changent : les retards déjà notés sont recalculés (une hôte n'a pas de retard), sauf tour terminé ou annulé
  const change = (k: string) => before && before[k] !== after[k];
  if (table === 'tours' && (change('heure_debut') || change('hote_1') || change('hote_2')) && (after.statut === 'a_venir' || after.statut === 'en_cours')) {
    return recalculerRetards(data, after.id as string, ctx);
  }
  // Les montants ou l'heure limite changent : on recalcule les séances en cours (les tours terminés gardent leurs amendes)
  if (table === 'reglages' && before && ['heure_debut', 'heure_limite', 'amende_retard_1', 'amende_retard_2'].some((k) => before[k] !== after[k])) {
    return data.tours.filter((t) => t.statut === 'en_cours').reduce((d, t) => recalculerRetards(d, t.id, ctx), data);
  }
  return data;
}

/**
 * Une amende « 2 absences de suite » pas encore payée dont la règle ne s'applique plus (permission acceptée après coup,
 * présence corrigée) est annulée, avec la raison. Une amende déjà payée n'est pas touchée (à rembourser à la main).
 */
export function syncAmendesAbsences(data: Data, _ctx: ApplyCtx): Data {
  const aVerifier = data.amendes.filter((a) => a.type === 'absences' && !a.payee && !a.annulee && a.tour_id);
  if (aVerifier.length === 0) return data;
  const cas = analyseAbsences(data).cas;
  const tiennent = new Set(cas.map((c) => c.membre_id + '/' + c.tour.id));
  const caduques = new Set(aVerifier.filter((a) => !tiennent.has(a.membre_id + '/' + a.tour_id)).map((a) => a.id));
  if (caduques.size === 0) return data;
  return {
    ...data,
    amendes: data.amendes.map((a) => (caduques.has(a.id) ? { ...a, annulee: true, motif_annulation: MOTIF_CADUQUE } : a)),
  };
}

function recalculerRetards(data: Data, tourId: string, ctx: ApplyCtx): Data {
  return data.presences.filter((p) => p.tour_id === tourId).reduce((d, p) => syncAmendeRetard(d, tourId, p.membre_id, ctx), data);
}

/** Même logique que le déclencheur SQL `calc_amende_retard`. */
export function syncAmendeRetard(data: Data, tourId: string, membreId: string, ctx: ApplyCtx): Data {
  const tour = data.tours.find((t) => t.id === tourId);
  const p = data.presences.find((x) => x.tour_id === tourId && x.membre_id === membreId);
  if (!tour || !p) return data;
  const montant =
    estHote(tour, membreId) || p.statut !== 'presente' ? 0 : amendeRetard(p.heure_arrivee, tour.heure_debut, data.reglages);
  const idx = data.amendes.findIndex((a) => a.tour_id === tourId && a.membre_id === membreId && a.type === 'retard' && !a.annulee);
  const existing = idx >= 0 ? data.amendes[idx] : null;
  if (existing?.payee) return data;
  const motif = `Retard : arrivée à ${heure(p.heure_arrivee)}`;
  const amendes = [...data.amendes];
  if (montant === 0) {
    if (!existing) return data;
    amendes[idx] = { ...existing, annulee: true, motif_annulation: "Heure d'arrivée corrigée" };
  } else if (existing) {
    if (existing.montant === montant && existing.motif === motif) return data;
    amendes[idx] = { ...existing, montant, motif };
  } else {
    // le même identifiant sur le téléphone et sur le serveur (chacun la calcule de son côté) : on peut la régler
    // tout de suite après l'avoir vue apparaître, sans attendre le rechargement
    const deja = data.amendes.filter((x) => x.tour_id === tourId && x.membre_id === membreId && x.type === 'retard').length;
    let id = `retard-${tourId}-${membreId}-${deja + 1}`;
    if (data.amendes.some((x) => x.id === id)) id = uuid();
    const a: Amende = {
      id,
      membre_id: membreId,
      tour_id: tourId,
      type: 'retard',
      montant,
      motif,
      payee: false,
      date_paiement: null,
      annulee: false,
      motif_annulation: null,
      saisie_par: ctx.compteId,
      created_at: ctx.now,
      moyen: null,
    };
    amendes.push(a);
  }
  return { ...data, amendes };
}

function setTour(data: Data, tourId: string, patch: Partial<Tour>): Data {
  return { ...data, tours: data.tours.map((t) => (t.id === tourId ? { ...t, ...patch } : t)) };
}

function upsertPresence(data: Data, p: Presence): Data {
  const idx = data.presences.findIndex((x) => x.tour_id === p.tour_id && x.membre_id === p.membre_id);
  const presences = [...data.presences];
  if (idx >= 0) presences[idx] = p;
  else presences.push(p);
  return { ...data, presences };
}

/** Même logique que la fonction SQL `commencer_seance`. */
export function commencerSeance(data: Data, tourId: string, ctx: ApplyCtx): Data {
  const tour = data.tours.find((t) => t.id === tourId);
  if (!tour || tour.statut === 'termine' || tour.statut === 'annule') return data;
  let d = tour.statut === 'a_venir' ? setTour(data, tourId, { statut: 'en_cours' }) : data;
  for (const h of [tour.hote_1, tour.hote_2]) {
    if (!h) continue;
    if (d.presences.some((p) => p.tour_id === tourId && p.membre_id === h)) continue;
    d = upsertPresence(d, { tour_id: tourId, membre_id: h, statut: 'presente', heure_arrivee: tour.heure_debut, updated_at: ctx.now });
  }
  return d;
}

/** Même logique que la fonction SQL `terminer_tour`. */
export function terminerTour(data: Data, tourId: string, ctx: ApplyCtx): Data {
  const tour = data.tours.find((t) => t.id === tourId);
  if (!tour || tour.statut === 'termine' || tour.statut === 'annule') return data;
  let d = data;
  for (const m of participants(data, tour)) {
    const p = d.presences.find((x) => x.tour_id === tourId && x.membre_id === m.id);
    if (estHote(tour, m.id)) {
      if (!p?.statut) d = upsertPresence(d, { tour_id: tourId, membre_id: m.id, statut: 'presente', heure_arrivee: tour.heure_debut, updated_at: ctx.now });
    } else if (!p?.statut) {
      d = upsertPresence(d, { tour_id: tourId, membre_id: m.id, statut: 'absente', heure_arrivee: null, updated_at: ctx.now });
    }
  }
  return setTour(d, tourId, {
    statut: 'termine',
    montant_cotisation_applique: tour.montant_cotisation_applique ?? data.reglages.montant_cotisation,
  });
}
