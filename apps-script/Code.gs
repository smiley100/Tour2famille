/**
 * 🌺 Tour de famille : le « gardien » du classeur Google Sheets.
 *
 * NE PAS MODIFIER À LA MAIN : ce fichier est fabriqué par « npm run build:script »
 * à partir de src/server/ (les mêmes règles que l'application, testées).
 *
 * Installation : voir le README (Extensions > Apps Script, coller ce fichier, menu « Tour de famille > Installer »).
 */
"use strict";
var TDF = (() => {
  var __defProp = Object.defineProperty;
  var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
  var __getOwnPropNames = Object.getOwnPropertyNames;
  var __hasOwnProp = Object.prototype.hasOwnProperty;
  var __export = (target, all) => {
    for (var name in all)
      __defProp(target, name, { get: all[name], enumerable: true });
  };
  var __copyProps = (to, from, except, desc) => {
    if (from && typeof from === "object" || typeof from === "function") {
      for (let key of __getOwnPropNames(from))
        if (!__hasOwnProp.call(to, key) && key !== except)
          __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
    }
    return to;
  };
  var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

  // src/server/appsscript.ts
  var appsscript_exports = {};
  __export(appsscript_exports, {
    afficherCode: () => afficherCode,
    debloquer: () => debloquer,
    desactiverDoubleVerification: () => desactiverDoubleVerification,
    doGet: () => doGet,
    doPost: () => doPost,
    installer: () => installer,
    nouveauCode: () => nouveauCode,
    nouveauCodeSecret: () => nouveauCodeSecret,
    onOpen: () => onOpen,
    sauvegarde: () => sauvegarde
  });

  // src/lib/rules.ts
  function minutes(hhmm) {
    if (!hhmm) return 0;
    const [h, m] = hhmm.split(":").map(Number);
    return h * 60 + (m || 0);
  }
  function amendeRetard(arrivee, heureDebutTour, r) {
    if (!arrivee) return 0;
    const debut = minutes(heureDebutTour || r.heure_debut);
    const limite = debut + (minutes(r.heure_limite) - minutes(r.heure_debut));
    const a = minutes(arrivee);
    if (a <= debut) return 0;
    if (a <= limite) return r.amende_retard_1;
    return r.amende_retard_2;
  }
  function trierTours(tours) {
    return [...tours].sort((a, b) => a.date === b.date ? a.numero - b.numero : a.date < b.date ? -1 : 1);
  }
  function toursTermines(data) {
    return trierTours(data.tours.filter((t) => t.statut === "termine"));
  }
  function estHote(tour, membreId) {
    return !!tour && (tour.hote_1 === membreId || tour.hote_2 === membreId);
  }
  function membreALaDate(m, date) {
    return m.date_entree <= date && (m.date_sortie === null || m.date_sortie > date) && (m.active || m.date_sortie !== null);
  }
  function participants(data, tour) {
    const parId = new Map(data.membres.map((m) => [m.id, m]));
    if (tour.statut === "termine") {
      const ids = new Set(data.presences.filter((p) => p.tour_id === tour.id && p.statut).map((p) => p.membre_id));
      for (const c of data.cotisations) if (c.tour_id === tour.id && c.payee) ids.add(c.membre_id);
      for (const h of [tour.hote_1, tour.hote_2]) if (h) ids.add(h);
      return trierMembres([...ids].map((id) => parId.get(id)).filter((m) => !!m));
    }
    const liste = data.membres.filter((m) => membreALaDate(m, tour.date) || estHote(tour, m.id));
    return trierMembres(liste);
  }
  function trierMembres(ms) {
    return [...ms].sort((a, b) => a.nom.localeCompare(b.nom, "fr"));
  }
  function permissionAcceptee(data, membreId, tourId) {
    return data.demandes.some(
      (d) => d.membre_id === membreId && d.type === "permission" && d.statut === "acceptee" && d.tours.includes(tourId)
    );
  }
  var MOTIF_CADUQUE = "La règle ne s’applique plus (permission acceptée ou présence corrigée)";
  function analyseAbsences(data, avantTourId) {
    var _a, _b;
    let termines = toursTermines(data);
    if (avantTourId) {
      const cible = data.tours.find((t) => t.id === avantTourId);
      if (cible) termines = termines.filter((t) => t.id !== cible.id && (t.date < cible.date || t.date === cible.date && t.numero < cible.numero));
    }
    const presIndex = /* @__PURE__ */ new Map();
    for (const p of data.presences) presIndex.set(p.tour_id + "/" + p.membre_id, p);
    const cas = [];
    const aRisque = [];
    for (const m of data.membres) {
      let serie = [];
      for (const t of termines) {
        const p = presIndex.get(t.id + "/" + m.id);
        const hote = estHote(t, m.id);
        if (!p && !hote) continue;
        if (hote || (p == null ? void 0 : p.statut) === "presente") {
          serie = [];
          continue;
        }
        if ((p == null ? void 0 : p.statut) !== "absente") continue;
        if (permissionAcceptee(data, m.id, t.id)) {
          serie = [];
          continue;
        }
        serie.push(t);
        if (serie.length === 2) {
          const toutes = data.amendes.filter((a) => a.type === "absences" && a.membre_id === m.id && a.tour_id === t.id);
          const amende = (_b = (_a = toutes.find((a) => !a.annulee)) != null ? _a : toutes.find((a) => a.motif_annulation !== MOTIF_CADUQUE)) != null ? _b : null;
          cas.push({ membre_id: m.id, tours: serie, tour: t, amende });
          serie = [];
        }
      }
      if (serie.length === 1 && m.active) aRisque.push({ membre_id: m.id, tour: serie[0] });
    }
    return { cas, aRisque };
  }
  function montantCotisation(data, tour) {
    var _a;
    if (!tour) return data.reglages.montant_cotisation;
    return (_a = tour.montant_cotisation_applique) != null ? _a : data.reglages.montant_cotisation;
  }
  function versements(data, c) {
    var _a, _b, _c, _d, _e;
    const t = data.tours.find((x) => x.id === c.tour_id);
    const total = (_b = (_a = c.montant) != null ? _a : montantCotisation(data, t)) != null ? _b : 0;
    const complement = c.complement && c.date_complement ? c.complement : 0;
    const res = [{ jour: ((_c = c.date_paiement) != null ? _c : "").slice(0, 10), montant: total - complement, moyen: (_d = c.moyen) != null ? _d : "especes" }];
    if (complement) res.push({ jour: c.date_complement.slice(0, 10), montant: complement, moyen: (_e = c.moyen_complement) != null ? _e : "especes" });
    return res;
  }
  function soldeCaisse(data) {
    var _a;
    const s = { total: 0, especes: 0, mobile: 0, amendes: 0, entrees: 0, sorties: 0 };
    const ajouter = (montant, moyen) => {
      s.total += montant;
      if (moyen === "mobile_money") s.mobile += montant;
      else s.especes += montant;
    };
    for (const a of data.amendes) {
      if (!a.payee || a.annulee || !a.montant) continue;
      s.amendes += a.montant;
      ajouter(a.montant, a.moyen);
    }
    for (const m of (_a = data.caisse) != null ? _a : []) {
      if (m.annulee || !m.montant) continue;
      if (m.sens === "entree") {
        s.entrees += m.montant;
        ajouter(m.montant, m.moyen);
      } else {
        s.sorties += m.montant;
        ajouter(-m.montant, m.moyen);
      }
    }
    return s;
  }
  function seanceDeComptage(data, jour2) {
    var _a;
    return (_a = trierTours(data.tours.filter((t) => t.statut !== "annule")).find((t) => t.date >= jour2)) != null ? _a : null;
  }
  function dejaCompte(data, moment) {
    var _a;
    if (!moment) return null;
    const s = seanceDeComptage(data, moment.slice(0, 10));
    return s && ((_a = data.comptages) != null ? _a : []).some((c) => c.tour_id === s.id && c.created_at >= moment) ? s : null;
  }

  // src/lib/base.ts
  function heure(hhmm) {
    if (!hhmm) return "";
    const [h, m] = hhmm.split(":");
    return `${Number(h)}h${m}`;
  }
  function uuid() {
    if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
    return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
      const r = Math.random() * 16 | 0;
      return (c === "x" ? r : r & 3 | 8).toString(16);
    });
  }

  // src/lib/types.ts
  var POSTES = ["presidence", "secretariat", "tresorerie", "ambiance", "communication"];
  var POSTE_LABEL = {
    presidence: "Présidence",
    secretariat: "Secrétariat",
    tresorerie: "Trésorerie",
    ambiance: "Ambiance",
    communication: "Communication"
  };
  function rangLabel(poste, rang) {
    const r = rang != null ? rang : "titulaire";
    if (poste === "presidence") return r === "titulaire" ? "Présidente" : "Vice-présidente";
    return r === "titulaire" ? "Titulaire" : "Remplaçante";
  }
  function posteComplet(poste, rang) {
    if (poste === "presidence") return rangLabel(poste, rang);
    return `${POSTE_LABEL[poste]} (${rangLabel(poste, rang).toLowerCase()})`;
  }
  var DEFAULT_REGLAGES = {
    id: 1,
    heure_debut: "13:00",
    heure_limite: "13:30",
    amende_retard_1: 250,
    amende_retard_2: 500,
    montant_cotisation: null,
    amende_absences: null
  };
  var EMPTY_DATA = {
    membres: [],
    comptes: [],
    tours: [],
    presences: [],
    cotisations: [],
    amendes: [],
    demandes: [],
    annonces: [],
    comptages: [],
    caisse: [],
    appels: [],
    reglages: DEFAULT_REGLAGES
  };
  var TABLE_KEYS = {
    membres: ["id"],
    comptes: ["id"],
    tours: ["id"],
    presences: ["tour_id", "membre_id"],
    cotisations: ["tour_id", "membre_id"],
    amendes: ["id"],
    demandes: ["id"],
    annonces: ["id"],
    comptages: ["id"],
    caisse: ["id"],
    appels: ["id"],
    reglages: ["id"]
  };

  // src/data/apply.ts
  function matches(row, key) {
    return Object.entries(key).every(([k, v]) => row[k] === v);
  }
  function keyOf(table, row) {
    const key = {};
    for (const k of TABLE_KEYS[table]) key[k] = row[k];
    return key;
  }
  function listOf(data, table) {
    return data[table];
  }
  function withList(data, table, list) {
    return { ...data, [table]: list };
  }
  function applyOp(data, op, ctx) {
    switch (op.kind) {
      case "insert":
      case "upsert": {
        if (op.table === "reglages") {
          const r = { ...data.reglages, ...op.row };
          return afterWrite({ ...data, reglages: r }, "reglages", data.reglages, r, ctx);
        }
        const key = keyOf(op.table, op.row);
        const list = listOf(data, op.table);
        const idx = list.findIndex((r) => matches(r, key));
        let next;
        if (idx >= 0) {
          if (op.kind === "insert") return data;
          next = [...list];
          next[idx] = { ...list[idx], ...op.row };
        } else {
          const row = { ...defaults(op.table, ctx), ...op.row };
          if (op.table === "tours" && data.tours.some((t) => t.statut !== "annule" && t.numero === row.numero)) {
            row.numero = Math.max(0, ...data.tours.map((t) => t.numero)) + 1;
          }
          next = [...list, row];
        }
        return afterWrite(withList(data, op.table, next), op.table, idx >= 0 ? list[idx] : null, op.row, ctx);
      }
      case "update": {
        if (op.table === "reglages") {
          const r = { ...data.reglages, ...op.patch };
          return afterWrite({ ...data, reglages: r }, "reglages", data.reglages, r, ctx);
        }
        const list = listOf(data, op.table);
        const idx = list.findIndex((r) => matches(r, op.key));
        if (idx < 0) return data;
        const next = [...list];
        const before = list[idx];
        let after = { ...before, ...op.patch };
        if (op.table === "demandes" && op.patch.statut && op.patch.statut !== before.statut) {
          after = { ...after, decidee_par: ctx.compteId, date_decision: ctx.now };
        }
        next[idx] = after;
        return afterWrite(withList(data, op.table, next), op.table, before, after, ctx);
      }
      case "rpc":
        if (op.fn === "commencer_seance") return commencerSeance(data, op.args.p_tour, ctx);
        if (op.fn === "terminer_tour") return terminerTour(data, op.args.p_tour, ctx);
        return data;
    }
  }
  function defaults(table, ctx) {
    switch (table) {
      case "amendes":
        return { payee: false, annulee: false, date_paiement: null, motif_annulation: null, tour_id: null, saisie_par: ctx.compteId, created_at: ctx.now, moyen: null };
      case "demandes":
        return { statut: "en_attente", decidee_par: null, date_decision: null, commentaire: null, tours: [], created_at: ctx.now };
      case "cotisations":
        return { saisie_par: ctx.compteId, date_paiement: null, pour_hote: null, moyen: null, complement: null, complement_pour: null, date_complement: null, moyen_complement: null };
      case "presences":
        return { heure_arrivee: null, updated_at: ctx.now };
      case "annonces":
        return { archivee: false, created_at: ctx.now };
      case "comptages":
        return { commentaire: null, saisie_par: ctx.compteId, created_at: ctx.now, montant_especes_attendu: null, montant_especes_compte: null, montant_mobile_attendu: null, montant_mobile_compte: null };
      case "membres":
        return { active: true, date_sortie: null, created_at: ctx.now };
      case "caisse":
        return { motif: null, membre_id: null, appel_id: null, annulee: false, motif_annulation: null, saisie_par: ctx.compteId, created_at: ctx.now };
      case "appels":
        return { dispensees: [], annulee: false, motif_annulation: null, saisie_par: ctx.compteId, created_at: ctx.now };
      case "tours":
        return { statut: "a_venir", programme_ambiance: null, compte_rendu: null, montant_cotisation_applique: null, motif_annulation: null, created_at: ctx.now };
      case "comptes":
        return { poste: null, poste_valide: false, rang: null, est_admin: false, created_at: ctx.now };
      default:
        return {};
    }
  }
  function afterWrite(data, table, before, after, ctx) {
    if (table === "presences") {
      return syncAmendesAbsences(syncAmendeRetard(data, after.tour_id, after.membre_id, ctx), ctx);
    }
    if (table === "demandes" || table === "tours") data = syncAmendesAbsences(data, ctx);
    const change = (k) => before && before[k] !== after[k];
    if (table === "tours" && (change("heure_debut") || change("hote_1") || change("hote_2")) && (after.statut === "a_venir" || after.statut === "en_cours")) {
      return recalculerRetards(data, after.id, ctx);
    }
    if (table === "reglages" && before && ["heure_debut", "heure_limite", "amende_retard_1", "amende_retard_2"].some((k) => before[k] !== after[k])) {
      return data.tours.filter((t) => t.statut === "en_cours").reduce((d, t) => recalculerRetards(d, t.id, ctx), data);
    }
    return data;
  }
  function syncAmendesAbsences(data, _ctx) {
    const aVerifier = data.amendes.filter((a) => a.type === "absences" && !a.payee && !a.annulee && a.tour_id);
    if (aVerifier.length === 0) return data;
    const cas = analyseAbsences(data).cas;
    const tiennent = new Set(cas.map((c) => c.membre_id + "/" + c.tour.id));
    const caduques = new Set(aVerifier.filter((a) => !tiennent.has(a.membre_id + "/" + a.tour_id)).map((a) => a.id));
    if (caduques.size === 0) return data;
    return {
      ...data,
      amendes: data.amendes.map((a) => caduques.has(a.id) ? { ...a, annulee: true, motif_annulation: MOTIF_CADUQUE } : a)
    };
  }
  function recalculerRetards(data, tourId, ctx) {
    return data.presences.filter((p) => p.tour_id === tourId).reduce((d, p) => syncAmendeRetard(d, tourId, p.membre_id, ctx), data);
  }
  function syncAmendeRetard(data, tourId, membreId, ctx) {
    const tour = data.tours.find((t) => t.id === tourId);
    const p = data.presences.find((x) => x.tour_id === tourId && x.membre_id === membreId);
    if (!tour || !p) return data;
    const montant = estHote(tour, membreId) || p.statut !== "presente" ? 0 : amendeRetard(p.heure_arrivee, tour.heure_debut, data.reglages);
    const idx = data.amendes.findIndex((a) => a.tour_id === tourId && a.membre_id === membreId && a.type === "retard" && !a.annulee);
    const existing = idx >= 0 ? data.amendes[idx] : null;
    if (existing == null ? void 0 : existing.payee) return data;
    const motif = `Retard : arrivée à ${heure(p.heure_arrivee)}`;
    const amendes = [...data.amendes];
    if (montant === 0) {
      if (!existing) return data;
      amendes[idx] = { ...existing, annulee: true, motif_annulation: "Heure d'arrivée corrigée" };
    } else if (existing) {
      if (existing.montant === montant && existing.motif === motif) return data;
      amendes[idx] = { ...existing, montant, motif };
    } else {
      const deja = data.amendes.filter((x) => x.tour_id === tourId && x.membre_id === membreId && x.type === "retard").length;
      let id = `retard-${tourId}-${membreId}-${deja + 1}`;
      if (data.amendes.some((x) => x.id === id)) id = uuid();
      const a = {
        id,
        membre_id: membreId,
        tour_id: tourId,
        type: "retard",
        montant,
        motif,
        payee: false,
        date_paiement: null,
        annulee: false,
        motif_annulation: null,
        saisie_par: ctx.compteId,
        created_at: ctx.now,
        moyen: null
      };
      amendes.push(a);
    }
    return { ...data, amendes };
  }
  function setTour(data, tourId, patch) {
    return { ...data, tours: data.tours.map((t) => t.id === tourId ? { ...t, ...patch } : t) };
  }
  function upsertPresence(data, p) {
    const idx = data.presences.findIndex((x) => x.tour_id === p.tour_id && x.membre_id === p.membre_id);
    const presences = [...data.presences];
    if (idx >= 0) presences[idx] = p;
    else presences.push(p);
    return { ...data, presences };
  }
  function commencerSeance(data, tourId, ctx) {
    const tour = data.tours.find((t) => t.id === tourId);
    if (!tour || tour.statut === "termine" || tour.statut === "annule") return data;
    let d = tour.statut === "a_venir" ? setTour(data, tourId, { statut: "en_cours" }) : data;
    for (const h of [tour.hote_1, tour.hote_2]) {
      if (!h) continue;
      if (d.presences.some((p) => p.tour_id === tourId && p.membre_id === h)) continue;
      d = upsertPresence(d, { tour_id: tourId, membre_id: h, statut: "presente", heure_arrivee: tour.heure_debut, updated_at: ctx.now });
    }
    return d;
  }
  function terminerTour(data, tourId, ctx) {
    var _a;
    const tour = data.tours.find((t) => t.id === tourId);
    if (!tour || tour.statut === "termine" || tour.statut === "annule") return data;
    let d = data;
    for (const m of participants(data, tour)) {
      const p = d.presences.find((x) => x.tour_id === tourId && x.membre_id === m.id);
      if (estHote(tour, m.id)) {
        if (!(p == null ? void 0 : p.statut)) d = upsertPresence(d, { tour_id: tourId, membre_id: m.id, statut: "presente", heure_arrivee: tour.heure_debut, updated_at: ctx.now });
      } else if (!(p == null ? void 0 : p.statut)) {
        d = upsertPresence(d, { tour_id: tourId, membre_id: m.id, statut: "absente", heure_arrivee: null, updated_at: ctx.now });
      }
    }
    return setTour(d, tourId, {
      statut: "termine",
      montant_cotisation_applique: (_a = tour.montant_cotisation_applique) != null ? _a : data.reglages.montant_cotisation
    });
  }

  // src/lib/perms.ts
  function droits(c) {
    const admin = !!(c == null ? void 0 : c.est_admin);
    const has = (p) => admin || !!c && c.poste === p && c.poste_valide;
    const d = {
      admin,
      presidence: has("presidence"),
      secretariat: has("secretariat"),
      tresorerie: has("tresorerie"),
      ambiance: has("ambiance"),
      communication: has("communication")
    };
    return { ...d, bureau: Object.values(d).some(Boolean) };
  }
  var CHAMPS_PRESIDENCE = ["numero", "date", "heure_debut", "lieu", "hote_1", "hote_2", "statut", "motif_annulation", "montant_cotisation_applique"];
  function peutEcrire(c, op) {
    const d = droits(c);
    if (!c) return "Connectez-vous pour modifier.";
    if (op.kind !== "rpc" && op.table === "comptages" && op.kind !== "insert") return "Un comptage ne se modifie pas : refais un nouveau comptage.";
    if (d.admin) return null;
    const refus = (poste) => `Seule la ${poste} peut faire cette modification.`;
    if (op.kind === "rpc") return d.presidence || d.secretariat || d.tresorerie ? null : refus("présidence, le secrétariat ou la trésorerie");
    switch (op.table) {
      case "membres":
        return d.secretariat ? null : refus("secrétariat");
      case "presences":
        return d.secretariat ? null : refus("secrétariat");
      case "cotisations":
      case "amendes":
      case "demandes":
      case "reglages":
        return d.tresorerie ? null : refus("trésorerie");
      case "comptages":
      case "caisse":
      case "appels":
        return d.tresorerie ? null : refus("trésorerie");
      case "annonces":
        return d.communication ? null : refus("communication");
      case "comptes": {
        const row = op.kind === "update" ? { ...op.patch, id: op.key.id } : op.row;
        if (row.id !== c.id) return "Seule l'administratrice peut modifier les comptes des autres.";
        if ("poste" in row || "poste_valide" in row || "est_admin" in row || "rang" in row) return "Seule l'administratrice valide les postes du bureau.";
        if (op.kind !== "update" || Object.keys(op.patch).some((k) => k !== "poste_demande" && k !== "membre_id"))
          return "Seule l’administratrice peut modifier ce compte (ton numéro est celui de ton inscription).";
        return null;
      }
      case "tours": {
        if (op.kind !== "update") return d.presidence ? null : refus("présidence");
        const champs = Object.keys(op.patch);
        if (champs.some((k) => CHAMPS_PRESIDENCE.includes(k)) && !d.presidence) return refus("présidence");
        if (champs.includes("programme_ambiance") && !d.ambiance) return refus("équipe d'ambiance");
        if (champs.includes("compte_rendu") && !d.secretariat) return refus("secrétariat");
        return null;
      }
    }
    return null;
  }
  function conflitInteret(data, c, op) {
    var _a, _b, _c, _d;
    const place = placeOccupee(data, op);
    if (place) return place;
    if (op.kind === "update" && op.table === "comptes" && op.patch.membre_id && data.comptes.some((x) => x.id !== op.key.id && x.membre_id === op.patch.membre_id))
      return "Ce nom est déjà relié à un autre compte du bureau.";
    if (!c || c.est_admin || op.kind === "rpc") return null;
    const verrou = paiementVerrouille(data, op);
    if (verrou) return verrou;
    const moi = c.membre_id;
    const ligne = (table, id) => data[table].find((x) => x.id === id);
    if (op.table === "amendes") {
      const cible = op.kind === "update" ? (_a = ligne("amendes", op.key.id)) == null ? void 0 : _a.membre_id : op.row.membre_id;
      const touche = op.kind === "update" ? "annulee" in op.patch || "montant" in op.patch : op.row.annulee === true;
      if (moi && cible === moi && touche) return "Tu ne peux pas annuler ou changer ta propre amende : demande à l’administratrice.";
    }
    if (op.table === "caisse") {
      const x = op.kind === "update" ? data.caisse.find((y) => y.id === op.key.id) : void 0;
      const cible = op.kind === "update" ? x == null ? void 0 : x.membre_id : op.row.membre_id;
      if (moi && cible === moi) {
        if (op.kind === "update") return "Tu ne peux pas annuler un mouvement de la caisse qui te concerne : demande à l’administratrice.";
        if (op.row.sens === "sortie") return "Une dépense de la caisse à ton nom : l’administratrice s’en charge.";
      }
    }
    if (op.table === "appels" && op.kind === "update" && "dispensees" in op.patch && moi) {
      const avant = (_c = (_b = data.appels.find((y) => y.id === op.key.id)) == null ? void 0 : _b.dispensees) != null ? _c : [];
      const apres = Array.isArray(op.patch.dispensees) ? op.patch.dispensees : [];
      if (avant.includes(moi) !== apres.includes(moi)) return "Tu ne peux pas te dispenser toi-même d’un appel à cotiser : demande à l’administratrice.";
    }
    if (op.table === "demandes") {
      const cible = op.kind === "update" ? (_d = ligne("demandes", op.key.id)) == null ? void 0 : _d.membre_id : op.row.membre_id;
      const decide = op.kind === "update" ? "statut" in op.patch : !!op.row.statut && op.row.statut !== "en_attente";
      if (moi && cible === moi && decide) return "Tu ne peux pas décider de ta propre demande : l’administratrice s’en charge.";
    }
    if (op.table === "comptes" && op.kind === "update" && "poste_demande" in op.patch) {
      const actuel = data.comptes.find((x) => x.id === op.key.id);
      if (actuel && (actuel.poste_demande || actuel.poste_valide) && op.patch.poste_demande !== actuel.poste_demande)
        return "Tu as déjà demandé ton poste : seule l’administratrice peut le changer.";
    }
    if (op.table === "comptes" && op.kind === "update" && "membre_id" in op.patch) {
      const actuel = data.comptes.find((x) => x.id === op.key.id);
      if ((actuel == null ? void 0 : actuel.membre_id) && op.patch.membre_id !== actuel.membre_id) return "Ton compte est déjà relié à ton nom : seule l’administratrice peut le changer.";
    }
    return null;
  }
  function paiementVerrouille(data, op) {
    if (op.kind === "rpc" || op.table !== "amendes" && op.table !== "cotisations" && op.table !== "caisse") return null;
    const msg = (s) => `Ce paiement est déjà dans le comptage de la séance n°${s.numero} (${s.date.split("-").reverse().join("/")}) : seule l’administratrice peut le retirer ou le changer.`;
    if (op.table === "caisse") {
      if (op.kind !== "update") return null;
      const x = data.caisse.find((y) => y.id === op.key.id);
      if (!x || x.sens !== "entree" || x.annulee || !op.patch.annulee) return null;
      const s = dejaCompte(data, x.date_paiement);
      return s ? msg(s) : null;
    }
    if (op.table === "amendes") {
      if (op.kind !== "update") return null;
      const a = data.amendes.find((x) => x.id === op.key.id);
      if (!(a == null ? void 0 : a.payee)) return null;
      const touche = op.patch.payee !== void 0 && !op.patch.payee || ["montant", "moyen", "date_paiement", "annulee", "membre_id"].some((k) => k in op.patch && op.patch[k] !== a[k]);
      const s = touche ? dejaCompte(data, a.date_paiement) : null;
      return s ? msg(s) : null;
    }
    const cle = op.kind === "update" ? op.key : op.kind === "insert" || op.kind === "upsert" ? op.row : null;
    if (!cle) return null;
    const avant = data.cotisations.find((x) => x.tour_id === cle.tour_id && x.membre_id === cle.membre_id);
    if (!(avant == null ? void 0 : avant.payee)) return null;
    const apres = { ...avant, ...op.kind === "update" ? op.patch : op.row };
    const apresV = apres.payee ? versements(data, apres) : [];
    for (const [v, moment] of versements(data, avant).map((v2, i) => [v2, i === 0 ? avant.date_paiement : avant.date_complement])) {
      const s = dejaCompte(data, moment);
      if (s && !apresV.some((w) => w.jour === v.jour && w.montant === v.montant && w.moyen === v.moyen)) return msg(s);
    }
    return null;
  }
  function placeOccupee(data, op) {
    var _a, _b;
    if (op.kind !== "update" || op.table !== "comptes") return null;
    const avant = data.comptes.find((x) => x.id === op.key.id);
    if (!avant) return null;
    const apres = { ...avant, ...op.patch };
    if (!apres.poste || !apres.poste_valide) return null;
    const rang = (_a = apres.rang) != null ? _a : "titulaire";
    const autre = data.comptes.find((x) => {
      var _a2;
      return x.id !== apres.id && x.poste === apres.poste && x.poste_valide && ((_a2 = x.rang) != null ? _a2 : "titulaire") === rang;
    });
    if (!autre) return null;
    const nom = autre.membre_id && ((_b = data.membres.find((m) => m.id === autre.membre_id)) == null ? void 0 : _b.nom) || autre.nom;
    return `${nom} occupe déjà cette place (${posteComplet(apres.poste, rang)}). Retire-lui d'abord ce poste.`;
  }
  function peutChangerPhoto(c, cle) {
    if (!c) return "Connecte-toi au bureau pour changer la photo.";
    if (cle.startsWith("membre:")) {
      return c.est_admin ? null : "Seule l’administratrice valide les photos des membres.";
    }
    if (cle === "famille") {
      if (c.est_admin || c.poste_valide && (c.poste === "communication" || c.poste === "presidence")) return null;
      return "Seules la communication, la présidence et l’administratrice changent la photo de famille.";
    }
    return "Photo inconnue.";
  }
  function photoEnAttente(meta, membreId) {
    var _a;
    const p = meta["proposition:" + membreId];
    if (!p) return false;
    const fait = (_a = [meta["membre:" + membreId], meta["refus:" + membreId]].filter(Boolean).sort().at(-1)) != null ? _a : "";
    return p > fait;
  }

  // src/lib/coherence.ts
  var DATE = /^\d{4}-\d{2}-\d{2}$/;
  var MOMENT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;
  function problemes(d) {
    var _a, _b, _c, _d, _e, _f, _g, _h, _i, _j, _k, _l, _m, _n, _o, _p, _q, _r;
    const res = [];
    const p = (cle, message) => res.push({ cle, message });
    const membres = new Map(d.membres.map((m) => [m.id, m]));
    const tours = new Map(d.tours.map((t) => [t.id, t]));
    const nomMembre = (id) => {
      var _a2;
      return id && ((_a2 = membres.get(id)) == null ? void 0 : _a2.nom) || "cette personne";
    };
    const noms = /* @__PURE__ */ new Map();
    for (const m of d.membres) {
      if (!((_a = m.nom) == null ? void 0 : _a.trim())) p(`membre-nom:${m.id}`, "Chaque membre doit avoir un nom.");
      const n = String((_b = m.nom) != null ? _b : "").trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
      if (m.active && noms.has(n)) p(`membre-double:${n}`, `Il y a déjà une membre qui s'appelle ${m.nom} : ajoute un nom de famille ou un surnom pour les distinguer.`);
      if (m.active) noms.set(n, m.id);
      if (m.active && m.date_sortie) p(`membre-sortie:${m.id}`, `${m.nom} est active mais a une date de sortie.`);
      if (!DATE.test((_c = m.date_entree) != null ? _c : "")) p(`membre-entree:${m.id}`, `La date d'arrivée de ${m.nom} est invalide.`);
      else if (m.date_sortie && m.date_sortie < m.date_entree) p(`membre-entree:${m.id}`, `${m.nom} ne peut pas partir avant d'être arrivée.`);
    }
    if (d.comptes.length > 0 && !d.comptes.some((c) => c.est_admin)) p("admin", "Il faut toujours une administratrice.");
    const relies = /* @__PURE__ */ new Map();
    const places = /* @__PURE__ */ new Map();
    for (const c of d.comptes) {
      if (c.membre_id) {
        if (relies.has(c.membre_id)) p(`compte-nom:${c.membre_id}`, `${nomMembre(c.membre_id)} est reliée à deux comptes du bureau.`);
        relies.set(c.membre_id, c.id);
        if (!membres.has(c.membre_id)) p(`compte-membre:${c.id}`, "Un compte est relié à un nom qui n’existe pas.");
      }
      if (c.poste_valide && !c.poste) p(`compte-poste:${c.id}`, "Un poste validé doit être un vrai poste.");
      if (c.poste_valide && !c.membre_id) p(`compte-relie:${c.id}`, `Relie d'abord le compte « ${c.nom} » à un nom de la liste de la famille, puis valide son poste.`);
      const m = c.membre_id ? d.membres.find((x) => x.id === c.membre_id) : void 0;
      if (m && !m.active && (c.poste_valide || c.est_admin))
        p(`compte-inactive:${c.id}`, c.est_admin ? `${m.nom} est administratrice : nomme d'abord une autre administratrice et retire-lui ce rôle.` : `${m.nom} a un poste au bureau : retire-le d'abord (« Voir tous les comptes »).`);
      if (c.poste && c.poste_valide) {
        const k = `${c.poste}/${(_d = c.rang) != null ? _d : "titulaire"}`;
        if (places.has(k)) p(`place:${k}`, "Deux personnes occupent la même place au bureau.");
        places.set(k, c.id);
      }
    }
    const numeros = /* @__PURE__ */ new Map();
    for (const t of d.tours) {
      if (!DATE.test((_e = t.date) != null ? _e : "")) p(`tour-date:${t.id}`, `La date du tour n°${t.numero} est invalide.`);
      if (t.hote_1 && t.hote_1 === t.hote_2) p(`tour-hotes:${t.id}`, `Les deux hôtes du tour n°${t.numero} sont la même personne.`);
      for (const h of [t.hote_1, t.hote_2]) if (h && !membres.has(h)) p(`tour-hote:${t.id}:${h}`, `Un hôte du tour n°${t.numero} n'est pas dans la liste de la famille.`);
      if (t.statut !== "annule") {
        if (numeros.has(t.numero)) p(`tour-numero:${t.numero}`, `Il y a déjà un tour n°${t.numero}.`);
        numeros.set(t.numero, t.id);
      }
    }
    for (const x of d.presences) {
      const t = tours.get(x.tour_id);
      if (!t) p(`presence-tour:${x.tour_id}/${x.membre_id}`, "Une présence est notée pour un tour qui n’existe pas.");
      if (!membres.has(x.membre_id)) p(`presence-membre:${x.tour_id}/${x.membre_id}`, "Une présence est notée pour une personne qui n’existe pas.");
      if (x.statut === "presente" && x.heure_arrivee && !/^([01]\d|2[0-3]):[0-5]\d/.test(x.heure_arrivee)) p(`presence-heure:${x.tour_id}/${x.membre_id}`, "Heure d’arrivée invalide.");
    }
    for (const c of d.cotisations) {
      const t = tours.get(c.tour_id);
      if (!t) p(`cot-tour:${c.tour_id}/${c.membre_id}`, "Une cotisation est notée pour un tour qui n’existe pas.");
      if (!membres.has(c.membre_id)) p(`cot-membre:${c.tour_id}/${c.membre_id}`, "Une cotisation est notée pour une personne qui n’existe pas.");
      if (c.payee && !MOMENT.test((_f = c.date_paiement) != null ? _f : "")) p(`cot-date:${c.tour_id}/${c.membre_id}`, "Une cotisation versée doit avoir sa date de paiement.");
      if (c.payee && c.date_complement && c.date_complement < ((_g = c.date_paiement) != null ? _g : "")) p(`cot-date-complement:${c.tour_id}/${c.membre_id}`, "Le complément ne peut pas être versé avant la cotisation.");
    }
    const actives = /* @__PURE__ */ new Map();
    for (const a of d.amendes) {
      if (!membres.has(a.membre_id)) p(`amende-membre:${a.id}`, "Une amende est notée pour une personne qui n’existe pas.");
      if (a.tour_id && !tours.has(a.tour_id)) p(`amende-tour:${a.id}`, "Une amende est rattachée à un tour qui n’existe pas.");
      if (a.payee && a.annulee) p(`amende-payee-annulee:${a.id}`, "Une amende payée ne peut pas être annulée : rembourse-la d’abord (retire le paiement).");
      if (a.payee && a.montant === null) p(`amende-sans-montant:${a.id}`, "On ne peut pas encaisser une amende dont le montant n’est pas fixé.");
      if (a.payee && !MOMENT.test((_h = a.date_paiement) != null ? _h : "")) p(`amende-date:${a.id}`, "Une amende payée doit avoir sa date de paiement.");
      if (a.montant !== null && !(Number.isFinite(a.montant) && a.montant > 0)) p(`amende-montant:${a.id}`, "Le montant d’une amende doit être un nombre positif.");
      if (!a.annulee && a.tour_id && (a.type === "retard" || a.type === "absences")) {
        const k = `${a.type}/${a.tour_id}/${a.membre_id}`;
        if (actives.has(k)) p(`amende-double:${k}`, `${nomMembre(a.membre_id)} a déjà une amende ${a.type === "retard" ? "de retard" : "d'absences"} pour ce tour.`);
        actives.set(k, a.id);
      }
    }
    for (const x of d.demandes) {
      if (!membres.has(x.membre_id)) p(`demande-membre:${x.id}`, "Une demande est faite au nom d’une personne qui n’existe pas.");
      for (const t of x.tours) if (!tours.has(t)) p(`demande-tour:${x.id}:${t}`, "Une demande porte sur un tour qui n’existe pas.");
    }
    for (const c of (_i = d.comptages) != null ? _i : []) if (!tours.has(c.tour_id)) p(`comptage-tour:${c.id}`, "Un comptage est rattaché à un tour qui n’existe pas.");
    const appels = new Map(((_j = d.appels) != null ? _j : []).map((a) => [a.id, a]));
    for (const a of (_k = d.appels) != null ? _k : []) {
      if (!String((_l = a.motif) != null ? _l : "").trim()) p(`appel-motif:${a.id}`, "Un appel à cotiser doit dire pourquoi (le motif).");
      if (!(Number.isInteger(a.montant) && a.montant > 0)) p(`appel-montant:${a.id}`, "Le montant d’un appel à cotiser doit être un nombre entier de FCFA, positif.");
      if (!DATE.test((_m = a.date) != null ? _m : "")) p(`appel-date:${a.id}`, "La date de l’appel à cotiser est invalide.");
      for (const m of (_n = a.dispensees) != null ? _n : []) if (!membres.has(m)) p(`appel-dispense:${a.id}:${m}`, "Une personne dispensée de l’appel n’existe pas.");
    }
    const versees = /* @__PURE__ */ new Set();
    for (const x of (_o = d.caisse) != null ? _o : []) {
      if (x.sens !== "entree" && x.sens !== "sortie") p(`caisse-sens:${x.id}`, "Un mouvement de la caisse est une entrée ou une sortie.");
      if (!(Number.isInteger(x.montant) && x.montant > 0)) p(`caisse-montant:${x.id}`, "Le montant doit être un nombre entier de FCFA, positif.");
      if (x.moyen !== "especes" && x.moyen !== "mobile_money") p(`caisse-moyen:${x.id}`, "Dis si l’argent est en espèces ou par mobile money.");
      if (!MOMENT.test((_p = x.date_paiement) != null ? _p : "")) p(`caisse-date:${x.id}`, "Un mouvement de la caisse doit avoir sa date.");
      if (x.membre_id && !membres.has(x.membre_id)) p(`caisse-membre:${x.id}`, "Ce mouvement de la caisse est noté au nom d’une personne qui n’existe pas.");
      const appel = x.appel_id ? appels.get(x.appel_id) : void 0;
      if (x.appel_id && !appel) p(`caisse-appel:${x.id}`, "Ce versement répond à un appel à cotiser qui n’existe pas.");
      if (!x.appel_id && !String((_q = x.motif) != null ? _q : "").trim()) p(`caisse-motif:${x.id}`, x.sens === "sortie" ? "Une dépense doit dire à quoi sert l’argent (le motif)." : "Une entrée doit dire d’où vient l’argent (le motif).");
      if (appel && x.sens === "sortie") p(`caisse-appel-sortie:${x.id}`, "Une dépense ne répond pas à un appel à cotiser.");
      if (appel && x.sens === "entree" && !x.annulee) {
        const m = x.membre_id ? membres.get(x.membre_id) : void 0;
        if (!m) p(`caisse-appel-qui:${x.id}`, "Un versement pour un appel à cotiser doit dire qui a versé.");
        else {
          if (!membreALaDate(m, appel.date)) p(`caisse-appel-hors:${x.id}`, `${m.nom} ne faisait pas partie de la famille au moment de l’appel « ${appel.motif} ».`);
          if (((_r = appel.dispensees) != null ? _r : []).includes(m.id)) p(`caisse-appel-dispense:${appel.id}:${m.id}`, `${m.nom} est dispensée de l’appel « ${appel.motif} » : annule d’abord son versement, ou retire la dispense.`);
          const k = appel.id + "/" + m.id;
          if (versees.has(k)) p(`caisse-appel-double:${k}`, `${m.nom} a déjà versé pour l’appel « ${appel.motif} ».`);
          versees.add(k);
        }
        if (x.montant !== appel.montant) p(`caisse-appel-montant:${x.id}`, `L’appel « ${appel.motif} » est de ${appel.montant} FCFA par personne.`);
      }
    }
    const r = d.reglages;
    if (r.heure_limite <= r.heure_debut) p("reglages-heures", "L’heure limite doit être après l’heure de début.");
    if (r.amende_retard_2 < r.amende_retard_1) p("reglages-retard", "L’amende après l’heure limite doit être au moins égale à la première.");
    if (r.montant_cotisation !== null && r.montant_cotisation % 2 !== 0) p("reglages-pair", "La cotisation est partagée en deux parts égales entre les hôtes : choisis un montant pair (par ex. 2 500 ou 3 000).");
    return res;
  }
  var SUITE = {
    a_venir: ["a_venir", "en_cours", "termine", "annule"],
    en_cours: ["en_cours", "termine", "annule"],
    termine: ["termine"],
    annule: ["annule"]
  };
  function transitionsInterdites(avant, apres, aujourdhui) {
    var _a, _b, _c, _d, _e, _f, _g, _h, _i, _j;
    const res = [];
    const toursAvant = new Map(avant.tours.map((t) => [t.id, t]));
    const avantJourJ = (t) => !!aujourdhui && t.date > aujourdhui;
    const jourJ = (t) => ({ cle: `jour-j:${t.id}`, message: `La séance et la caisse du tour n°${t.numero} s'ouvrent le jour du tour (${t.date.split("-").reverse().join("/")}).` });
    for (const t of apres.tours) {
      const a = toursAvant.get(t.id);
      if (a && a.statut === "a_venir" && t.statut !== "a_venir" && t.statut !== "annule" && avantJourJ(t)) res.push(jourJ(t));
      if (a && !SUITE[a.statut].includes(t.statut)) {
        res.push({
          cle: `tour-statut:${t.id}`,
          message: a.statut === "termine" ? `Le tour n°${t.numero} est terminé : il ne peut plus changer d'état. Les corrections se font sur les présences et la caisse.` : a.statut === "annule" ? `Le tour n°${t.numero} est annulé : il ne peut pas reprendre. Programme un nouveau tour.` : `Le tour n°${t.numero} ne peut pas passer de « ${a.statut} » à « ${t.statut} ».`
        });
      }
      if (a && (a.hote_1 !== t.hote_1 || a.hote_2 !== t.hote_2)) {
        for (const h of [t.hote_1, t.hote_2])
          if (h && apres.presences.some((p) => p.tour_id === t.id && p.membre_id === h && p.statut === "absente"))
            res.push({ cle: `hote-absente:${t.id}`, message: `${(_b = (_a = apres.membres.find((m) => m.id === h)) == null ? void 0 : _a.nom) != null ? _b : "Cette personne"} est notée absente au tour n°${t.numero} : elle ne peut pas en être l'hôte.` });
      }
      if (a && a.statut === "termine" && (a.hote_1 !== t.hote_1 || a.hote_2 !== t.hote_2)) {
        res.push({ cle: `tour-hotes-fige:${t.id}`, message: `Le tour n°${t.numero} est terminé : ses hôtes ne changent plus.` });
      }
    }
    const amendesAvant = new Map(avant.amendes.map((x) => [x.id, x]));
    for (const x of apres.amendes) {
      const a = amendesAvant.get(x.id);
      if ((a == null ? void 0 : a.payee) && x.payee && a.montant !== x.montant) res.push({ cle: `amende-montant:${x.id}`, message: "Cette amende est déjà payée : son montant ne change plus." });
      if (a && a.membre_id !== x.membre_id) res.push({ cle: `amende-personne:${x.id}`, message: "Une amende ne change pas de personne : annule-la et crée la bonne." });
    }
    const membresAvant = new Map(avant.membres.map((m) => [m.id, m]));
    for (const m of apres.membres) {
      const a = membresAvant.get(m.id);
      if ((a == null ? void 0 : a.active) && !m.active) {
        const t = apres.tours.find((x) => (x.statut === "a_venir" || x.statut === "en_cours") && estHote(x, m.id));
        if (t) res.push({ cle: `membre-hote:${m.id}`, message: `${m.nom} reçoit le tour n°${t.numero} : change d'abord les hôtes de ce tour.` });
      }
    }
    const toursApres = new Map(apres.tours.map((t) => [t.id, t]));
    const nom = (id) => {
      var _a2, _b2;
      return (_b2 = (_a2 = apres.membres.find((m) => m.id === id)) == null ? void 0 : _a2.nom) != null ? _b2 : "cette personne";
    };
    const presAvant = new Map(avant.presences.map((x) => [`${x.tour_id}/${x.membre_id}`, JSON.stringify(x)]));
    for (const x of apres.presences) {
      if (presAvant.get(`${x.tour_id}/${x.membre_id}`) === JSON.stringify(x)) continue;
      const t = toursApres.get(x.tour_id);
      if (!t) continue;
      if (avantJourJ(t)) res.push(jourJ(t));
      if (t.statut === "annule") res.push({ cle: `presence-annule:${t.id}`, message: `Le tour n°${t.numero} est annulé : on n'y note plus de présence.` });
      if (x.statut === "absente" && estHote(t, x.membre_id)) res.push({ cle: `presence-hote:${t.id}`, message: `${nom(x.membre_id)} reçoit ce tour : elle ne peut pas être notée absente.` });
    }
    const cotAvant = new Map(avant.cotisations.map((x) => [`${x.tour_id}/${x.membre_id}`, JSON.stringify(x)]));
    for (const x of apres.cotisations) {
      if (cotAvant.get(`${x.tour_id}/${x.membre_id}`) === JSON.stringify(x) || !x.payee) continue;
      const t = toursApres.get(x.tour_id);
      if (!t) continue;
      if (t.statut === "annule") res.push({ cle: `cot-annule:${t.id}`, message: `Le tour n°${t.numero} est annulé : on n'y encaisse plus de cotisation.` });
      if (avantJourJ(t)) res.push(jourJ(t));
      if (x.pour_hote && !estHote(t, x.pour_hote)) res.push({ cle: `cot-pour:${t.id}`, message: `${nom(x.pour_hote)} ne reçoit pas le tour n°${t.numero} : on ne peut pas cotiser « seulement pour elle ».` });
      const m = (_c = t.montant_cotisation_applique) != null ? _c : apres.reglages.montant_cotisation;
      const nb = [t.hote_1, t.hote_2].filter(Boolean).length || 1;
      const attendu = m === null ? null : x.pour_hote ? m / nb : m;
      if (attendu !== null && x.montant !== null && x.montant !== attendu)
        res.push({ cle: `cot-montant:${t.id}`, message: `La cotisation du tour n°${t.numero} est de ${m} FCFA (${m / nb} pour chaque hôte) : ${x.montant} ne correspond pas.` });
      if (x.moyen && x.moyen !== "especes" && x.moyen !== "mobile_money") res.push({ cle: `cot-moyen:${t.id}`, message: "Moyen de paiement inconnu." });
      if (estHote(t, x.membre_id)) res.push({ cle: `cot-hote:${t.id}`, message: `${nom(x.membre_id)} reçoit ce tour : elle ne cotise pas, elle reçoit.` });
      const qui = apres.membres.find((m2) => m2.id === x.membre_id);
      const notee = apres.presences.some((p) => p.tour_id === t.id && p.membre_id === x.membre_id && p.statut);
      if (qui && !membreALaDate(qui, t.date) && !notee)
        res.push({ cle: `cot-hors:${t.id}`, message: `${qui.nom} ne faisait pas partie de la famille le jour du tour n°${t.numero} : elle n'y cotise pas.` });
      if (x.complement !== null && x.complement !== void 0) {
        const ok = !!x.complement_pour && estHote(t, x.complement_pour) && !!x.date_complement && !x.pour_hote && (m === null || x.complement === m / nb);
        if (!ok) res.push({ cle: `cot-complement:${t.id}`, message: `Le complément de cotisation du tour n°${t.numero} doit être la part d'une hôte (${m === null ? "" : m / nb + " FCFA"}), qui complète la cotisation.` });
        if (x.moyen_complement && x.moyen_complement !== "especes" && x.moyen_complement !== "mobile_money") res.push({ cle: `cot-moyen:${t.id}`, message: "Moyen de paiement inconnu." });
      }
    }
    const caisseAvant = new Map(((_d = avant.caisse) != null ? _d : []).map((x) => [x.id, x]));
    for (const x of (_e = apres.caisse) != null ? _e : []) {
      const a = caisseAvant.get(x.id);
      if (!a) {
        const appel = x.appel_id ? ((_f = apres.appels) != null ? _f : []).find((y) => y.id === x.appel_id) : void 0;
        if ((appel == null ? void 0 : appel.annulee) && !x.annulee) res.push({ cle: `caisse-appel-annule:${x.id}`, message: `L’appel « ${appel.motif} » est annulé : on n’y verse plus.` });
        continue;
      }
      const change = ["sens", "montant", "motif", "membre_id", "appel_id", "moyen", "date_paiement"].some((k) => a[k] !== x[k]);
      if (change) res.push({ cle: `caisse-fige:${x.id}`, message: "Un mouvement de la caisse ne se modifie pas : annule-le (avec le motif) et refais le bon." });
      if (a.annulee && !x.annulee) res.push({ cle: `caisse-desannule:${x.id}`, message: "Un mouvement annulé le reste : refais-en un nouveau." });
      if (!a.annulee && x.annulee && !String((_g = x.motif_annulation) != null ? _g : "").trim()) res.push({ cle: `caisse-motif-annulation:${x.id}`, message: "Dis pourquoi tu annules ce mouvement." });
    }
    const appelsAvant = new Map(((_h = avant.appels) != null ? _h : []).map((x) => [x.id, x]));
    for (const x of (_i = apres.appels) != null ? _i : []) {
      const a = appelsAvant.get(x.id);
      if (!a) continue;
      if (a.montant !== x.montant || a.date !== x.date) res.push({ cle: `appel-fige:${x.id}`, message: "Le montant et la date d’un appel à cotiser ne changent plus : annule-le et fais-en un nouveau." });
      if (a.annulee && !x.annulee) res.push({ cle: `appel-desannule:${x.id}`, message: "Un appel annulé le reste : fais-en un nouveau." });
      if (!a.annulee && x.annulee && !String((_j = x.motif_annulation) != null ? _j : "").trim()) res.push({ cle: `appel-motif-annulation:${x.id}`, message: "Dis pourquoi tu annules cet appel." });
    }
    for (const x of doublons(avant, apres)) res.push(x);
    const soldeAvant = soldeCaisse(avant).total;
    const soldeApres = soldeCaisse(apres).total;
    if (soldeApres < 0 && soldeApres < soldeAvant)
      res.push({ cle: "caisse-negative", message: `La caisse de la famille n’a que ${Math.max(0, soldeAvant)} FCFA : cette sortie (ou ce remboursement) la mettrait à ${soldeApres} FCFA.` });
    const comptesAvant = new Map(avant.comptes.map((c) => [c.id, c]));
    for (const c of apres.comptes) {
      const a = comptesAvant.get(c.id);
      if ((a == null ? void 0 : a.est_admin) && !c.est_admin && !apres.comptes.some((x) => x.est_admin)) res.push({ cle: "admin-derniere", message: "Il faut toujours une administratrice." });
    }
    return res;
  }
  var norm = (s) => String(s != null ? s : "").trim().toLowerCase().replace(/\s+/g, " ");
  var jour = (s) => String(s != null ? s : "").slice(0, 10);
  function doublons(avant, apres) {
    var _a, _b;
    const res = [];
    const nomDe = (id) => {
      var _a2, _b2;
      return (_b2 = (_a2 = apres.membres.find((m) => m.id === id)) == null ? void 0 : _a2.nom) != null ? _b2 : "cette personne";
    };
    const nouvelles = (a = [], b = []) => {
      const ids = new Set(a.map((x) => x.id));
      return b.filter((x) => !ids.has(x.id));
    };
    for (const n of nouvelles(avant.amendes, apres.amendes)) {
      if (n.type === "absences" && n.tour_id) {
        const deja = avant.amendes.find((a) => a.type === "absences" && a.membre_id === n.membre_id && a.tour_id === n.tour_id && (!a.annulee || a.motif_annulation !== MOTIF_CADUQUE));
        if (deja) res.push({ cle: `doublon-amende:${n.id}`, message: `La décision sur l’amende d’absences de ${nomDe(n.membre_id)} est déjà prise (${deja.annulee ? "non appliquée" : "appliquée"}).` });
      }
      if (n.type === "autre" && !n.annulee) {
        const deja = avant.amendes.find((a) => {
          var _a2, _b2;
          return a.type === "autre" && !a.annulee && a.membre_id === n.membre_id && ((_a2 = a.tour_id) != null ? _a2 : null) === ((_b2 = n.tour_id) != null ? _b2 : null) && a.montant === n.montant && norm(a.motif) === norm(n.motif) && jour(a.created_at) === jour(n.created_at);
        });
        if (deja) res.push({ cle: `doublon-amende:${n.id}`, message: `Cette amende est déjà notée aujourd’hui pour ${nomDe(n.membre_id)} (${deja.montant} FCFA, « ${deja.motif} »). Si c’en est vraiment une deuxième, précise-le dans le motif.` });
      }
    }
    for (const n of nouvelles(avant.demandes, apres.demandes)) {
      const cle = (t) => [...t].sort().join(",");
      const deja = avant.demandes.find((d) => d.membre_id === n.membre_id && d.type === n.type && cle(d.tours) === cle(n.tours) && norm(d.motif) === norm(n.motif) && jour(d.created_at) === jour(n.created_at));
      if (deja) res.push({ cle: `doublon-demande:${n.id}`, message: `Cette demande de ${nomDe(n.membre_id)} est déjà enregistrée (${deja.statut === "acceptee" ? "acceptée" : deja.statut === "refusee" ? "refusée" : "en attente"}).` });
    }
    for (const n of nouvelles(avant.appels, apres.appels)) {
      const deja = ((_a = avant.appels) != null ? _a : []).find((a) => !a.annulee && a.date === n.date && norm(a.motif) === norm(n.motif));
      if (deja && !n.annulee) res.push({ cle: `doublon-appel:${n.id}`, message: `L’appel « ${deja.motif} » est déjà lancé aujourd’hui (${deja.montant} FCFA par personne).` });
    }
    for (const n of nouvelles(avant.caisse, apres.caisse)) {
      if (n.annulee || n.appel_id) continue;
      const deja = ((_b = avant.caisse) != null ? _b : []).find((m) => {
        var _a2, _b2;
        return !m.annulee && !m.appel_id && m.sens === n.sens && m.montant === n.montant && ((_a2 = m.membre_id) != null ? _a2 : null) === ((_b2 = n.membre_id) != null ? _b2 : null) && norm(m.motif) === norm(n.motif) && jour(m.date_paiement) === jour(n.date_paiement);
      });
      if (deja) res.push({ cle: `doublon-caisse:${n.id}`, message: `${n.sens === "sortie" ? "Cette dépense" : "Cette entrée"} est déjà notée aujourd’hui (${n.montant} FCFA, « ${deja.motif} »). Si c’en est vraiment une deuxième, précise-le dans le motif.` });
    }
    for (const n of nouvelles(avant.tours, apres.tours)) {
      if (n.statut === "annule") continue;
      const deja = avant.tours.find((t) => t.statut !== "annule" && t.date === n.date);
      if (deja) res.push({ cle: `doublon-tour:${n.id}`, message: `Le tour n°${deja.numero} est déjà programmé le ${deja.date.split("-").reverse().join("/")} (chez ${nomDe(deja.hote_1)} & ${nomDe(deja.hote_2)}).` });
    }
    for (const n of nouvelles(avant.annonces, apres.annonces)) {
      if (avant.annonces.some((a) => !a.archivee && norm(a.texte) === norm(n.texte))) res.push({ cle: `doublon-annonce:${n.id}`, message: "Cette annonce est déjà publiée." });
    }
    return res;
  }
  function cassePar(avant, apres, aujourdhui) {
    var _a, _b;
    const deja = new Set(problemes(avant).map((x) => x.cle));
    const nouveau = problemes(apres).find((x) => !deja.has(x.cle));
    if (nouveau) return nouveau.message;
    return (_b = (_a = transitionsInterdites(avant, apres, aujourdhui)[0]) == null ? void 0 : _a.message) != null ? _b : null;
  }

  // src/lib/format.ts
  var NBSP = " ";
  function fcfa(n, aFixer = "à fixer") {
    if (n === null || n === void 0 || Number.isNaN(n)) return aFixer;
    const s = Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, NBSP);
    return `${s}${NBSP}FCFA`;
  }
  var fmtLong = new Intl.DateTimeFormat("fr-FR", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC"
  });
  var fmtShort = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long", timeZone: "UTC" });
  var fmtShortYear = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

  // src/lib/concurrence.ts
  var CONTEXTE = {
    presences: ["statut", "heure_arrivee"],
    cotisations: ["payee", "montant", "pour_hote", "complement"],
    amendes: ["montant", "payee", "annulee"],
    demandes: ["statut"],
    tours: ["statut", "date", "hote_1", "hote_2"],
    caisse: ["annulee"],
    appels: ["annulee", "dispensees"],
    membres: ["active"]
  };
  function ligneDe(data, table, cle) {
    if (table === "reglages") return data.reglages;
    const liste = data[table];
    return liste.find((r) => TABLE_KEYS[table].every((k) => r[k] === cle[k]));
  }
  var pareil = (a, b) => JSON.stringify(a != null ? a : null) === JSON.stringify(b != null ? b : null);
  function champsDe(op) {
    var _a;
    if (op.kind === "rpc" || op.kind === "insert") return [];
    const ecrits = Object.keys(op.kind === "update" ? op.patch : op.row).filter((k) => !TABLE_KEYS[op.table].includes(k));
    return [.../* @__PURE__ */ new Set([...ecrits, ...(_a = CONTEXTE[op.table]) != null ? _a : []])];
  }
  function conflitConcurrent(data, op, qui) {
    var _a, _b, _c, _d, _e, _f;
    if (op.kind === "rpc" || !("attendu" in op) || op.attendu === void 0) return null;
    if (op.kind === "insert") {
      if (op.table !== "comptages") return null;
      const vu = (_b = (_a = op.attendu) == null ? void 0 : _a._dernier) != null ? _b : null;
      const dernier = ((_c = data.comptages) != null ? _c : []).filter((c) => c.tour_id === op.row.tour_id).sort((a, b) => a.created_at < b.created_at ? 1 : -1)[0];
      if (((_d = dernier == null ? void 0 : dernier.id) != null ? _d : null) === vu || !dernier) return null;
      return `Un comptage de ce tour vient d’être enregistré par ${(_e = qui("comptages", dernier)) != null ? _e : "quelqu’un du bureau"} (espèces ${fcfa(dernier.montant_especes_compte)}, mobile money ${fcfa(dernier.montant_mobile_compte)}). Regarde-le avant d’en refaire un : le tien n’a pas été enregistré.`;
    }
    const cle = op.kind === "update" ? op.key : op.row;
    const ligne = ligneDe(data, op.table, cle);
    const nouveau = op.kind === "update" ? op.patch : op.row;
    const attendu = op.attendu;
    if (!ligne) {
      if (op.kind === "update" && op.table !== "reglages") return "Cette ligne n’existe pas (ou plus) sur le serveur : rien n’a été modifié. L’écran se met à jour, regarde ce qui est noté et refais si besoin.";
      return null;
    }
    let different = false;
    if (attendu === null) {
      different = Object.keys(nouveau).some((k) => !TABLE_KEYS[op.table].includes(k) && k in ligne && !pareil(ligne[k], nouveau[k]));
    } else {
      for (const k of champsDe(op)) {
        if (!(k in attendu) || !(k in ligne)) continue;
        const vu = attendu[k];
        if (pareil(ligne[k], vu)) continue;
        if (k in nouveau && pareil(ligne[k], nouveau[k])) continue;
        different = true;
      }
    }
    if (!different) return null;
    const d = decrire(data, op.table, ligne);
    return `${d[0].toUpperCase() + d.slice(1)}, par ${(_f = qui(op.table, ligne)) != null ? _f : "quelqu’un du bureau"}. Ta modification n’a pas été faite, pour ne rien écraser : regarde ce qui est noté maintenant et refais-la si besoin.`;
  }
  function decrire(data, table, l) {
    var _a, _b, _c, _d;
    const nom = (id) => {
      var _a2, _b2;
      return (_b2 = (_a2 = data.membres.find((m) => m.id === id)) == null ? void 0 : _a2.nom) != null ? _b2 : "cette personne";
    };
    const moyen = (m) => m === "mobile_money" ? "par mobile money" : "en espèces";
    switch (table) {
      case "presences":
        return `${nom(l.membre_id)} est déjà notée ${l.statut === "presente" ? `là à ${heure(String((_a = l.heure_arrivee) != null ? _a : ""))}` : l.statut === "absente" ? "absente" : "sans statut"}`;
      case "cotisations":
        return l.payee ? `la cotisation de ${nom(l.membre_id)} est déjà notée : ${fcfa(l.montant)} ${moyen(l.moyen)}${l.pour_hote ? ` (pour ${nom(l.pour_hote)} seulement)` : ""}` : `la cotisation de ${nom(l.membre_id)} a été modifiée (pas payée pour l’instant)`;
      case "amendes":
        return l.annulee ? `cette amende de ${nom(l.membre_id)} est déjà annulée${l.motif_annulation ? ` (« ${l.motif_annulation} »)` : ""}` : l.payee ? `cette amende de ${nom(l.membre_id)} est déjà notée réglée : ${fcfa(l.montant)} ${moyen(l.moyen)}` : `cette amende de ${nom(l.membre_id)} a été modifiée : ${fcfa(l.montant)}, pas encore réglée`;
      case "demandes":
        return `la demande de ${nom(l.membre_id)} est déjà ${l.statut === "acceptee" ? "acceptée" : l.statut === "refusee" ? "refusée" : "en attente"}`;
      case "tours":
        return `le tour n°${l.numero} a été modifié (${String((_b = l.date) != null ? _b : "").split("-").reverse().join("/")}, ${l.statut === "annule" ? "annulé" : l.statut === "termine" ? "terminé" : l.statut === "en_cours" ? "en cours" : "à venir"})`;
      case "caisse":
        return l.annulee ? "ce mouvement de la caisse est déjà annulé" : "ce mouvement de la caisse a été modifié";
      case "appels":
        return l.annulee ? "cet appel à cotiser est déjà annulé" : `cet appel à cotiser a été modifié (dispensées : ${((_c = l.dispensees) != null ? _c : []).map(nom).join(", ") || "aucune"})`;
      case "membres":
        return `la fiche de ${String((_d = l.nom) != null ? _d : "")} a été modifiée`;
      case "reglages":
        return "les réglages ont été modifiés";
      default:
        return "cela a été modifié juste avant toi";
    }
  }

  // src/server/schema.ts
  var SCHEMA = {
    membres: [["id", "s"], ["nom", "s"], ["telephone", "s"], ["couleur", "s"], ["active", "b"], ["date_entree", "s"], ["date_sortie", "s"], ["created_at", "s"]],
    comptes: [["id", "s"], ["membre_id", "s"], ["nom", "s"], ["telephone", "s"], ["email", "s"], ["poste_demande", "s"], ["poste", "s"], ["poste_valide", "b"], ["est_admin", "b"], ["created_at", "s"], ["rang", "s"]],
    tours: [
      ["id", "s"],
      ["numero", "n"],
      ["date", "s"],
      ["heure_debut", "s"],
      ["lieu", "s"],
      ["hote_1", "s"],
      ["hote_2", "s"],
      ["statut", "s"],
      ["programme_ambiance", "s"],
      ["compte_rendu", "s"],
      ["montant_cotisation_applique", "n"],
      ["motif_annulation", "s"],
      ["created_at", "s"]
    ],
    presences: [["tour_id", "s"], ["membre_id", "s"], ["statut", "s"], ["heure_arrivee", "s"], ["updated_at", "s"]],
    cotisations: [
      ["tour_id", "s"],
      ["membre_id", "s"],
      ["montant", "n"],
      ["payee", "b"],
      ["date_paiement", "s"],
      ["saisie_par", "s"],
      ["pour_hote", "s"],
      ["moyen", "s"],
      ["complement", "n"],
      ["complement_pour", "s"],
      ["date_complement", "s"],
      ["moyen_complement", "s"]
    ],
    amendes: [
      ["id", "s"],
      ["membre_id", "s"],
      ["tour_id", "s"],
      ["type", "s"],
      ["montant", "n"],
      ["motif", "s"],
      ["payee", "b"],
      ["date_paiement", "s"],
      ["annulee", "b"],
      ["motif_annulation", "s"],
      ["saisie_par", "s"],
      ["created_at", "s"],
      ["moyen", "s"]
    ],
    demandes: [
      ["id", "s"],
      ["membre_id", "s"],
      ["type", "s"],
      ["tours", "j"],
      ["motif", "s"],
      ["statut", "s"],
      ["decidee_par", "s"],
      ["date_decision", "s"],
      ["commentaire", "s"],
      ["created_at", "s"]
    ],
    annonces: [["id", "s"], ["texte", "s"], ["auteur", "s"], ["archivee", "b"], ["created_at", "s"]],
    comptages: [
      ["id", "s"],
      ["tour_id", "s"],
      ["montant_cotisations_attendu", "n"],
      ["montant_cotisations_compte", "n"],
      ["montant_amendes_attendu", "n"],
      ["montant_amendes_compte", "n"],
      ["commentaire", "s"],
      ["saisie_par", "s"],
      ["created_at", "s"],
      ["montant_especes_attendu", "n"],
      ["montant_especes_compte", "n"],
      ["montant_mobile_attendu", "n"],
      ["montant_mobile_compte", "n"]
    ],
    caisse: [
      ["id", "s"],
      ["sens", "s"],
      ["montant", "n"],
      ["motif", "s"],
      ["membre_id", "s"],
      ["appel_id", "s"],
      ["moyen", "s"],
      ["date_paiement", "s"],
      ["annulee", "b"],
      ["motif_annulation", "s"],
      ["saisie_par", "s"],
      ["created_at", "s"]
    ],
    appels: [["id", "s"], ["motif", "s"], ["montant", "n"], ["date", "s"], ["dispensees", "j"], ["annulee", "b"], ["motif_annulation", "s"], ["saisie_par", "s"], ["created_at", "s"]],
    reglages: [["id", "n"], ["heure_debut", "s"], ["heure_limite", "s"], ["amende_retard_1", "n"], ["amende_retard_2", "n"], ["montant_cotisation", "n"], ["amende_absences", "n"]]
  };
  var JOURNAL_COLS = ["id", "created_at", "auteur_id", "auteur_nom", "action", "table_nom", "ligne_id", "ancienne", "nouvelle"];
  var PHOTOS_COLS = ["cle", "maj", "partie", "total", "donnees", "auteur"];
  var CODES_COLS = ["compte_id", "telephone", "sel", "hash", "created_at", "email", "question", "reponse"];
  var ENUMS = {
    "presences.statut": ["presente", "absente", null],
    "cotisations.moyen": ["especes", "mobile_money", null],
    "cotisations.moyen_complement": ["especes", "mobile_money", null],
    "amendes.moyen": ["especes", "mobile_money", null],
    "caisse.moyen": ["especes", "mobile_money", null],
    "caisse.sens": ["entree", "sortie"],
    "tours.statut": ["a_venir", "en_cours", "termine", "annule"],
    "amendes.type": ["retard", "absences", "autre"],
    "demandes.type": ["permission", "autre"],
    "demandes.statut": ["en_attente", "acceptee", "refusee"],
    "comptes.poste": ["presidence", "secretariat", "tresorerie", "ambiance", "communication", null],
    "comptes.rang": ["titulaire", "adjoint", null],
    "comptes.poste_demande": ["presidence", "secretariat", "tresorerie", "ambiance", "communication", null]
  };
  var SERVEUR_SEUL = ["saisie_par", "decidee_par", "date_decision"];
  var HEURES = ["heure_debut", "heure_limite", "heure_arrivee"];
  var OBLIGATOIRES = {
    membres: ["nom"],
    tours: ["numero", "date"],
    amendes: ["membre_id", "type"],
    demandes: ["membre_id"],
    annonces: ["texte"],
    comptages: ["tour_id", "montant_especes_compte", "montant_mobile_compte"],
    caisse: ["sens", "montant", "moyen", "date_paiement"],
    appels: ["motif", "montant", "date"]
  };
  function convertir(v, t) {
    if (t === "b") return v === true || v === "oui" || v === "TRUE" || v === "true" || v === 1;
    if (t === "j") {
      let x = v;
      if (typeof x === "string") {
        try {
          x = x ? JSON.parse(x) : [];
        } catch {
          x = [];
        }
      }
      return Array.isArray(x) ? x.filter((e) => typeof e === "string") : [];
    }
    if (v === null || v === void 0 || v === "") return null;
    if (t === "n") {
      const n = Number(v);
      return Number.isFinite(n) ? n : null;
    }
    if (v instanceof Date) return v.toISOString();
    return String(v).slice(0, 5e3);
  }
  function ligneDepuisCellules(table, cellules) {
    const row = {};
    SCHEMA[table].forEach(([c, t], i) => row[c] = convertir(cellules[i], t));
    return row;
  }
  function cellulesDepuisLigne(table, row) {
    return SCHEMA[table].map(([c, t]) => versCellule(row[c], t));
  }
  function versCellule(v, t) {
    if (v === null || v === void 0) return "";
    if (t === "b") return v ? "oui" : "non";
    if (t === "n") return typeof v === "number" ? v : Number(v);
    if (t === "j") return "'" + JSON.stringify(v);
    return "'" + String(v);
  }
  function cleDe(table, row) {
    return TABLE_KEYS[table].map((k) => {
      var _a;
      return String((_a = row[k]) != null ? _a : "");
    }).join("/");
  }
  function nettoyerChamps(table, src, partiel) {
    var _a;
    if (!src || typeof src !== "object" || Array.isArray(src)) return "Données invalides.";
    const cols = new Map(SCHEMA[table]);
    const out = {};
    for (const [k, v] of Object.entries(src)) {
      const t = cols.get(k);
      if (!t || SERVEUR_SEUL.includes(k)) continue;
      const val = convertir(v, t);
      if (t === "n" && val !== null && (k.startsWith("montant") || k.startsWith("amende_"))) {
        const n = val;
        if (n < 0 || n > 1e7 || !Number.isInteger(n)) return `Montant invalide pour ${k} : un nombre entier de FCFA, positif.`;
      }
      const e = ENUMS[`${table}.${k}`];
      if (e && !e.includes(val)) return `Valeur non autorisée pour ${k}.`;
      if (HEURES.includes(k) && val !== null && !/^([01]\d|2[0-3]):[0-5]\d/.test(String(val))) return `Heure invalide pour ${k}.`;
      out[k] = val;
    }
    for (const k of (_a = OBLIGATOIRES[table]) != null ? _a : []) {
      if (partiel ? k in out && (out[k] === null || out[k] === "") : out[k] === null || out[k] === void 0 || out[k] === "") return `Il manque : ${k}.`;
    }
    return out;
  }
  function nettoyerOp(op) {
    if (!op || typeof op !== "object") return "Écriture invalide.";
    const o = op;
    if (o.kind === "rpc") {
      const args = o.args;
      if (o.fn !== "commencer_seance" && o.fn !== "terminer_tour" || typeof (args == null ? void 0 : args.p_tour) !== "string") return "Action inconnue.";
      return { kind: "rpc", fn: o.fn, args: { p_tour: args.p_tour } };
    }
    const table = o.table;
    if (!(table in SCHEMA)) return "Table inconnue.";
    const cles = TABLE_KEYS[table];
    if (o.kind === "insert" || o.kind === "upsert") {
      if (table === "comptes") return "Les comptes se créent par l’inscription au bureau.";
      const row = nettoyerChamps(table, o.row, o.kind === "upsert");
      if (typeof row === "string") return row;
      if (table === "reglages") row.id = 1;
      if (cles.some((k) => row[k] === null || row[k] === void 0 || row[k] === "")) return "Identifiant manquant.";
      return avecAttenduNettoye({ kind: o.kind, table, row }, o.attendu);
    }
    if (o.kind === "update") {
      const key = o.key;
      if (!key || cles.some((k) => typeof key[k] !== "string" && typeof key[k] !== "number")) return "Identifiant manquant.";
      const patch = nettoyerChamps(table, o.patch, true);
      if (typeof patch === "string") return patch;
      for (const k of cles) delete patch[k];
      const k2 = {};
      for (const k of cles) k2[k] = table === "reglages" ? 1 : key[k];
      return avecAttenduNettoye({ kind: "update", table, key: k2, patch }, o.attendu);
    }
    return "Écriture invalide.";
  }
  function avecAttenduNettoye(op, brut) {
    if (op.kind === "rpc" || brut === void 0) return op;
    if (brut === null) return { ...op, attendu: null };
    if (typeof brut !== "object" || Array.isArray(brut)) return op;
    const cols = new Map(SCHEMA[op.table]);
    const attendu = {};
    for (const [k, v] of Object.entries(brut)) {
      if (k === "_dernier") attendu[k] = typeof v === "string" ? v : null;
      const t = cols.get(k);
      if (t) attendu[k] = convertir(v, t);
    }
    return { ...op, attendu };
  }
  function reglagesDepuis(o) {
    const x = o != null ? o : {};
    const n = (v, d) => typeof v === "number" ? v : d;
    return {
      id: 1,
      heure_debut: typeof x.heure_debut === "string" && x.heure_debut ? x.heure_debut.slice(0, 5) : "13:00",
      heure_limite: typeof x.heure_limite === "string" && x.heure_limite ? x.heure_limite.slice(0, 5) : "13:30",
      amende_retard_1: n(x.amende_retard_1, 250),
      amende_retard_2: n(x.amende_retard_2, 500),
      montant_cotisation: n(x.montant_cotisation, null),
      amende_absences: n(x.amende_absences, null)
    };
  }

  // src/server/core.ts
  var DUREE_SESSION = 2 * 365 * 24 * 3600 * 1e3;
  var DUREE_SESSION_PROTEGEE = 8 * 3600 * 1e3;
  var DUREE_CODE_MAIL = 600;
  var MAX_ECHECS = 5;
  var MAX_ECHECS_JOUR = 15;
  var DUREE_BLOCAGE = 6 * 3600;
  var MAX_OPS = 50;
  var err = (erreur, message) => ({ ok: false, erreur, message });
  function normaliserTel(t) {
    const d = String(t != null ? t : "").replace(/\D/g, "");
    return d.length > 9 ? d.slice(-9) : d;
  }
  function normaliserCode(c) {
    return String(c != null ? c : "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  }
  function egal(a, b) {
    if (a.length !== b.length) return false;
    let x = 0;
    for (let i = 0; i < a.length; i++) x |= a.charCodeAt(i) ^ b.charCodeAt(i);
    return x === 0;
  }
  function creerJeton(st, compteId, maintenant = Date.now(), duree = DUREE_SESSION) {
    const exp = String(maintenant + duree);
    return `${compteId}.${exp}.${st.hmac(compteId + "." + exp, st.propriete("SECRET"))}`;
  }
  function lireJeton(st, jeton) {
    if (typeof jeton !== "string") return null;
    const [id, exp, sig] = jeton.split(".");
    if (!id || !exp || !sig) return null;
    if (!egal(sig, st.hmac(id + "." + exp, st.propriete("SECRET")))) return null;
    if (Number(exp) < Date.now()) return null;
    return id;
  }
  function hashPin(st, sel, pin) {
    return st.sha256(sel + ":" + pin);
  }
  var pinValide = (p) => typeof p === "string" && /^\d{4}$/.test(p);
  function differences(avant, apres) {
    var _a;
    const res = [];
    for (const table of Object.keys(TABLE_KEYS)) {
      if (table === "reglages") {
        if (JSON.stringify(avant.reglages) !== JSON.stringify(apres.reglages)) {
          res.push({ table, avant: avant.reglages, apres: apres.reglages });
        }
        continue;
      }
      const idx = /* @__PURE__ */ new Map();
      const objs = /* @__PURE__ */ new Map();
      for (const r of avant[table]) {
        const k = cleDe(table, r);
        idx.set(k, JSON.stringify(r));
        objs.set(k, r);
      }
      for (const r of apres[table]) {
        const k = cleDe(table, r);
        const j = JSON.stringify(r);
        if (idx.get(k) !== j) res.push({ table, avant: (_a = objs.get(k)) != null ? _a : null, apres: r });
      }
    }
    return res;
  }
  function nomAuteur(data, c) {
    var _a;
    if (!c) return "Système";
    const m = c.membre_id ? data.membres.find((x) => x.id === c.membre_id) : null;
    return (_a = m == null ? void 0 : m.nom) != null ? _a : c.nom;
  }
  function enregistrer(st, avant, apres, auteur) {
    var _a;
    const diff = differences(avant, apres);
    if (diff.length === 0) return 0;
    const parTable = /* @__PURE__ */ new Map();
    for (const d of diff) parTable.set(d.table, [...(_a = parTable.get(d.table)) != null ? _a : [], d.apres]);
    for (const [t, lignes2] of parTable) st.ecrire(t, lignes2);
    const now = st.maintenant();
    const nom = nomAuteur(apres, auteur);
    st.journaliser(
      diff.map((d) => {
        var _a2;
        return {
          created_at: now,
          auteur_id: (_a2 = auteur == null ? void 0 : auteur.id) != null ? _a2 : null,
          auteur_nom: nom,
          action: d.avant ? "update" : "insert",
          table_nom: d.table,
          ligne_id: cleDe(d.table, d.apres),
          ancienne: d.avant,
          nouvelle: d.apres
        };
      })
    );
    st.nouvelleVersion();
    return diff.length;
  }
  function traiter(req, st) {
    try {
      if (!req || typeof req !== "object") return err("requete", "Demande invalide.");
      const r = req;
      if (r.action === "ping") return { ok: true, app: "tour-de-famille" };
      const attendu = normaliserCode(st.propriete("CODE_FAMILLE"));
      const bon = typeof r.empreinte === "string" ? egal(r.empreinte.toLowerCase(), st.sha256("tour-de-famille:" + attendu)) : egal(normaliserCode(r.code), attendu);
      if (!attendu || !bon) return err("code", "Le code de la famille est incorrect.");
      switch (r.action) {
        case "version":
          return { ok: true, version: st.version() };
        case "charger":
          return { ok: true, version: st.version(), data: st.lire(), photos: st.lirePhotos() };
        case "photo":
          return { ok: true, donnees: typeof r.cle === "string" ? st.lirePhoto(r.cle) : null };
        case "photos": {
          const cles = Array.isArray(r.cles) ? r.cles.filter((c) => typeof c === "string").slice(0, 40) : [];
          return { ok: true, photos: Object.fromEntries(cles.map((c) => [c, st.lirePhoto(c)])) };
        }
        case "photo_proposer":
          return st.verrou(() => proposerPhoto(st, r));
        case "photo_decider":
          return st.verrou(() => deciderPhoto(st, r));
        case "photo_envoyer":
          return st.verrou(() => envoyerPhoto(st, r));
        case "journal": {
          const id = lireJeton(st, r.jeton);
          if (!id) return err("session", "Connecte-toi au bureau pour lire le journal.");
          if (!st.lire().comptes.some((c) => c.id === id && c.est_admin)) return err("droits", "Seule l'administratrice peut lire le journal.");
          return { ok: true, journal: st.lireJournal(r.tout === true) };
        }
        case "connexion":
          return connexion(st, r);
        case "inscription":
          return st.verrou(() => inscription(st, r));
        case "pin":
          return st.verrou(() => changerPin(st, r));
        case "verification":
          return verification(st, r);
        case "securite":
          return st.verrou(() => securite(st, r));
        case "ecrire":
          return st.verrou(() => ecrire(st, r));
        default:
          return err("requete", "Action inconnue.");
      }
    } catch (e) {
      console.error(e);
      return err("serveur", "Le serveur a eu un problème. Réessaie dans un instant.");
    }
  }
  function connexion(st, r) {
    var _a;
    const tel = normaliserTel(r.telephone);
    const cle = "tel:" + tel;
    if (st.echecs("jour:" + cle) >= MAX_ECHECS_JOUR) return err("bloque", "Trop d’essais : ce numéro est bloqué pour 6 heures. Appelle l’administratrice.");
    if (st.echecs(cle) >= MAX_ECHECS) return err("bloque", "Trop d’essais. Attends 15 minutes ou appelle l’administratrice.");
    const code = st.lireCodes().find((c) => c.telephone === tel);
    if (!code || !pinValide(r.pin) || !egal(code.hash, hashPin(st, code.sel, r.pin))) {
      st.noterEchec(cle);
      st.noterEchec("jour:" + cle, DUREE_BLOCAGE);
      if (code && st.echecs("jour:" + cle) === MAX_ECHECS_JOUR) {
        st.journaliser([{ created_at: st.maintenant(), auteur_id: null, auteur_nom: "Système", action: "numéro bloqué 6 h (code secret)", table_nom: "comptes", ligne_id: code.compte_id, ancienne: null, nouvelle: null }]);
      }
      return err("identifiants", "Numéro ou code secret incorrect.");
    }
    st.effacerEchecs(cle);
    st.effacerEchecs("jour:" + cle);
    if (code.email) {
      envoyerCode(st, "connexion:" + code.compte_id, code.email, code.sel, "Ton code de connexion");
      const exp = String(Date.now() + DUREE_CODE_MAIL * 1e3);
      const defi = `${code.compte_id}.${exp}.${st.hmac("defi." + code.compte_id + "." + exp, st.propriete("SECRET"))}`;
      return { ok: true, etape: "verification", defi, question: (_a = code.question) != null ? _a : "", email: masquer(code.email) };
    }
    return { ok: true, compteId: code.compte_id, jeton: creerJeton(st, code.compte_id) };
  }
  function debloquerConnexions(st) {
    const codes = st.lireCodes();
    for (const c of codes) {
      for (const k of ["tel:" + c.telephone, "jour:tel:" + c.telephone, "verif:" + c.compte_id, "mail:" + c.compte_id]) st.effacerEchecs(k);
    }
    return codes.length;
  }
  function nouveauCodeSecretDepuisClasseur(st, telephone, pin) {
    var _a;
    const tel = normaliserTel(telephone);
    const code = st.lireCodes().find((c) => c.telephone === tel);
    if (!code) return err("donnees", "Aucun compte du bureau avec ce numéro.");
    if (!pinValide(pin)) return err("donnees", "Le code secret doit avoir 4 chiffres.");
    st.ecrireCode({ ...code, hash: hashPin(st, code.sel, pin), created_at: st.maintenant() });
    debloquerConnexions(st);
    const data = st.lire();
    const compte = (_a = data.comptes.find((c) => c.id === code.compte_id)) != null ? _a : null;
    st.journaliser([
      { created_at: st.maintenant(), auteur_id: null, auteur_nom: "Classeur (propriétaire)", action: "code secret changé", table_nom: "comptes", ligne_id: code.compte_id, ancienne: null, nouvelle: null }
    ]);
    return { ok: true, nom: compte ? nomAuteur(data, compte) : "" };
  }
  function masquer(email) {
    var _a;
    const [u, d] = email.split("@");
    return (u.length <= 2 ? (_a = u[0]) != null ? _a : "" : u.slice(0, 2)) + "•••@" + (d != null ? d : "");
  }
  function normaliserReponse(r) {
    let s = String(r != null ? r : "").toLowerCase();
    try {
      s = s.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    } catch {
    }
    return s.replace(/[^a-z0-9]+/g, " ").trim();
  }
  var hashReponse = (st, sel, rep) => st.sha256(sel + ":reponse:" + normaliserReponse(rep));
  function envoyerCode(st, cle, email, sel, objet, extra = {}) {
    const n = parseInt(st.sha256(st.hasard()).slice(0, 12), 16) % 1e6;
    const otp = String(n).padStart(6, "0");
    st.cacheEcrire("otp:" + cle, JSON.stringify({ hash: st.sha256(sel + ":otp:" + otp), ...extra }), DUREE_CODE_MAIL);
    st.envoyerMail(
      email,
      `🌺 Tour de famille : ${otp}`,
      `${objet} : ${otp}

Il est valable 10 minutes.

Si ce n’est pas toi qui essaies de te connecter, change ton code secret dans l’application (onglet Famille) : quelqu’un connaît ton numéro et ton code à 4 chiffres.`
    );
  }
  function lireCodeMail(st, cle) {
    const v = st.cacheLire("otp:" + cle);
    if (!v) return null;
    try {
      return JSON.parse(v);
    } catch {
      return null;
    }
  }
  var otpValide = (o) => typeof o === "string" && /^\d{6}$/.test(o.trim());
  function verification(st, r) {
    var _a;
    const [id, exp, sig] = String((_a = r.defi) != null ? _a : "").split(".");
    if (!id || !exp || !sig || !egal(sig, st.hmac("defi." + id + "." + exp, st.propriete("SECRET"))) || Number(exp) < Date.now()) {
      return err("expire", "Le code a expiré. Recommence la connexion.");
    }
    const cle = "verif:" + id;
    if (st.echecs(cle) >= MAX_ECHECS) return err("bloque", "Trop d’essais. Attends 15 minutes et recommence la connexion.");
    const code = st.lireCodes().find((c) => c.compte_id === id);
    const attendu = lireCodeMail(st, "connexion:" + id);
    if (!code || !attendu) return err("expire", "Le code a expiré. Recommence la connexion.");
    const bonCode = otpValide(r.otp) && egal(String(attendu.hash), st.sha256(code.sel + ":otp:" + String(r.otp).trim()));
    const bonneReponse = !!code.reponse && egal(code.reponse, hashReponse(st, code.sel, r.reponse));
    if (!bonCode || !bonneReponse) {
      st.noterEchec(cle);
      if (st.echecs(cle) >= MAX_ECHECS) st.cacheEffacer("otp:connexion:" + id);
      return err("identifiants", !bonCode ? "Le code reçu par e-mail est incorrect." : "La réponse à ta question secrète est incorrecte.");
    }
    st.effacerEchecs(cle);
    st.cacheEffacer("otp:connexion:" + id);
    return { ok: true, compteId: id, jeton: creerJeton(st, id, Date.now(), DUREE_SESSION_PROTEGEE) };
  }
  function securite(st, r) {
    var _a, _b, _c, _d;
    const id = lireJeton(st, r.jeton);
    if (!id) return err("session", "Reconnecte-toi au bureau.");
    const code = st.lireCodes().find((c) => c.compte_id === id);
    if (!code) return err("donnees", "Compte introuvable.");
    const active = !!code.email;
    if (r.etape === "etat") return { ok: true, active, email: active ? masquer(code.email) : null, question: (_a = code.question) != null ? _a : null };
    if (!st.lire().comptes.some((c) => c.id === id && c.est_admin)) return err("droits", "La double vérification est réservée à l'administratrice.");
    if (active) return err("deja", "La double vérification est déjà active. Pour la changer, désactive-la d’abord depuis le classeur Google (menu 🌺 Tour de famille).");
    if (r.etape === "envoyer") {
      const email = String((_b = r.email) != null ? _b : "").trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 200) return err("donnees", "Adresse e-mail invalide.");
      const cle = "mail:" + id;
      if (st.echecs(cle) >= MAX_ECHECS) return err("bloque", "Trop d’envois. Attends 15 minutes.");
      st.noterEchec(cle);
      envoyerCode(st, "activation:" + id, email, code.sel, "Ton code pour activer la double vérification", { email });
      return { ok: true, email: masquer(email) };
    }
    if (r.etape === "confirmer") {
      const question = String((_c = r.question) != null ? _c : "").trim().slice(0, 200);
      if (question.length < 5) return err("donnees", "Écris ta question secrète.");
      if (normaliserReponse(r.reponse).length < 2) return err("donnees", "Écris la réponse à ta question.");
      const cle = "verif:" + id;
      if (st.echecs(cle) >= MAX_ECHECS) return err("bloque", "Trop d’essais. Attends 15 minutes.");
      const attendu = lireCodeMail(st, "activation:" + id);
      if (!attendu) return err("expire", "Le code a expiré. Demande un nouveau code.");
      if (!otpValide(r.otp) || !egal(String(attendu.hash), st.sha256(code.sel + ":otp:" + String(r.otp).trim()))) {
        st.noterEchec(cle);
        return err("identifiants", "Le code reçu par e-mail est incorrect.");
      }
      st.cacheEffacer("otp:activation:" + id);
      st.effacerEchecs(cle);
      st.ecrireCode({ ...code, email: String(attendu.email), question, reponse: hashReponse(st, code.sel, r.reponse) });
      const data = st.lire();
      const compte = (_d = data.comptes.find((c) => c.id === id)) != null ? _d : null;
      st.journaliser([
        { created_at: st.maintenant(), auteur_id: id, auteur_nom: nomAuteur(data, compte), action: "double vérification activée", table_nom: "comptes", ligne_id: id, ancienne: null, nouvelle: null }
      ]);
      return { ok: true, jeton: creerJeton(st, id, Date.now(), DUREE_SESSION_PROTEGEE) };
    }
    return err("requete", "Étape inconnue.");
  }
  function inscription(st, r) {
    var _a, _b, _c, _d, _e;
    const tel = normaliserTel(r.telephone);
    if (tel.length < 7) return err("donnees", "Numéro de téléphone invalide.");
    if (!pinValide(r.pin)) return err("donnees", "Le code secret doit avoir 4 chiffres.");
    const poste = (_a = r.poste_demande) != null ? _a : null;
    if (poste !== null && !POSTES.includes(poste)) return err("donnees", "Poste inconnu.");
    const data = st.lire();
    const membre = typeof r.membre_id === "string" ? data.membres.find((m) => m.id === r.membre_id && m.active) : void 0;
    if (r.membre_id && !membre) return err("donnees", "Ce nom ne fait pas partie de la famille.");
    if (!membre && data.membres.some((m) => m.active)) return err("donnees", "Choisis ton nom dans la liste de la famille.");
    const nom = ((_c = membre == null ? void 0 : membre.nom) != null ? _c : String((_b = r.nom) != null ? _b : "")).trim().slice(0, 100);
    if (!nom) return err("donnees", "Indique ton nom.");
    if (st.lireCodes().some((c) => c.telephone === tel)) return err("existe", "Ce numéro a déjà un compte : utilise « J’ai déjà mon code ».");
    if (membre && data.comptes.some((c) => c.membre_id === membre.id)) return err("existe", `${membre.nom} a déjà un compte au bureau.`);
    const id = uuid();
    const now = st.maintenant();
    const compte = {
      id,
      membre_id: (_d = membre == null ? void 0 : membre.id) != null ? _d : null,
      nom,
      telephone: String((_e = r.telephone) != null ? _e : "").trim().slice(0, 30),
      email: null,
      poste_demande: poste,
      poste: null,
      poste_valide: false,
      rang: null,
      est_admin: !data.comptes.some((c) => c.est_admin),
      // le tout premier compte est l'administratrice
      created_at: now
    };
    const sel = uuid();
    st.ecrireCode({ compte_id: id, telephone: tel, sel, hash: hashPin(st, sel, r.pin), created_at: now });
    enregistrer(st, data, { ...data, comptes: [...data.comptes, compte] }, compte);
    return { ok: true, compteId: id, jeton: creerJeton(st, id), admin: compte.est_admin };
  }
  function changerPin(st, r) {
    var _a, _b, _c, _d, _e, _f;
    const auteurId = lireJeton(st, r.jeton);
    if (!auteurId) return err("session", "Reconnecte-toi au bureau.");
    const data = st.lire();
    const auteur = data.comptes.find((c) => c.id === auteurId);
    const cible = String((_a = r.compte_id) != null ? _a : auteurId);
    if (!auteur || cible !== auteurId && !auteur.est_admin) return err("droits", "Seule l'administratrice peut changer le code d'une autre personne.");
    if (!pinValide(r.pin)) return err("donnees", "Le code secret doit avoir 4 chiffres.");
    const code = st.lireCodes().find((c) => c.compte_id === cible);
    const compte = data.comptes.find((c) => c.id === cible);
    if (!compte) return err("donnees", "Compte introuvable.");
    const sel = uuid();
    st.ecrireCode({
      ...code,
      compte_id: cible,
      telephone: (_b = code == null ? void 0 : code.telephone) != null ? _b : normaliserTel(compte.telephone),
      sel: (_c = code == null ? void 0 : code.sel) != null ? _c : sel,
      hash: hashPin(st, (_d = code == null ? void 0 : code.sel) != null ? _d : sel, r.pin),
      created_at: st.maintenant()
    });
    st.effacerEchecs("tel:" + ((_e = code == null ? void 0 : code.telephone) != null ? _e : ""));
    st.effacerEchecs("jour:tel:" + ((_f = code == null ? void 0 : code.telephone) != null ? _f : ""));
    st.journaliser([
      { created_at: st.maintenant(), auteur_id: auteurId, auteur_nom: nomAuteur(data, auteur), action: "code secret changé", table_nom: "comptes", ligne_id: cible, ancienne: null, nouvelle: null }
    ]);
    return { ok: true };
  }
  var PHOTO_MAX = 6e5;
  var PHOTO_FORMAT = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+=*$/;
  var PORTRAIT_MAX = 15e4;
  function horodater(st, cles) {
    const meta = st.lirePhotos();
    const der = cles.map((c) => meta[c]).filter(Boolean).sort().at(-1);
    const t = st.maintenant();
    return der && t <= der ? new Date(Date.parse(der) + 1).toISOString() : t;
  }
  function proposerPhoto(st, r) {
    var _a;
    const data = st.lire();
    const membre = data.membres.find((m) => m.id === r.membre_id && m.active);
    if (!membre) return err("donnees", "Choisis d’abord ton nom.");
    const donnees = String((_a = r.donnees) != null ? _a : "");
    if (donnees.length > PORTRAIT_MAX) return err("donnees", "La photo est trop lourde.");
    if (!PHOTO_FORMAT.test(donnees)) return err("donnees", "Ce fichier n’est pas une photo.");
    const cle = "proposition:" + membre.id;
    if (st.echecs(cle) >= MAX_ECHECS) return err("bloque", "Trop d’envois. Attends 15 minutes.");
    st.noterEchec(cle);
    const maj = horodater(st, [cle, "membre:" + membre.id, "refus:" + membre.id]);
    st.ecrirePhoto(cle, donnees, maj, membre.nom);
    st.journaliser([{ created_at: maj, auteur_id: null, auteur_nom: membre.nom, action: "photo proposée", table_nom: "photos", ligne_id: membre.id, ancienne: null, nouvelle: null }]);
    st.nouvelleVersion();
    return { ok: true, maj };
  }
  function deciderPhoto(st, r) {
    var _a, _b;
    const id = lireJeton(st, r.jeton);
    if (!id) return err("session", "Reconnecte-toi au bureau (onglet Famille).");
    const data = st.lire();
    const compte = (_a = data.comptes.find((c) => c.id === id)) != null ? _a : null;
    const membreId = String((_b = r.membre_id) != null ? _b : "");
    const refus = peutChangerPhoto(compte, "membre:" + membreId);
    if (refus) return err("droits", refus);
    if (!photoEnAttente(st.lirePhotos(), membreId)) return err("donnees", "Aucune photo en attente pour ce membre.");
    const maj = horodater(st, ["proposition:" + membreId, "membre:" + membreId, "refus:" + membreId]);
    const nom = nomAuteur(data, compte);
    if (r.accepter === true) {
      const donnees = st.lirePhoto("proposition:" + membreId);
      if (!donnees) return err("donnees", "Photo introuvable.");
      st.ecrirePhoto("membre:" + membreId, donnees, maj, nom);
    } else {
      st.ecrirePhoto("refus:" + membreId, "-", maj, nom);
    }
    st.journaliser([
      { created_at: maj, auteur_id: id, auteur_nom: nom, action: r.accepter === true ? "photo validée" : "photo refusée", table_nom: "photos", ligne_id: membreId, ancienne: null, nouvelle: null }
    ]);
    st.nouvelleVersion();
    return { ok: true };
  }
  function envoyerPhoto(st, r) {
    var _a, _b, _c;
    const id = lireJeton(st, r.jeton);
    if (!id) return err("session", "Reconnecte-toi au bureau (onglet Famille).");
    const data = st.lire();
    const compte = (_a = data.comptes.find((c) => c.id === id)) != null ? _a : null;
    const cle = String((_b = r.cle) != null ? _b : "");
    const refus = peutChangerPhoto(compte, cle);
    if (refus) return err("droits", refus);
    const donnees = String((_c = r.donnees) != null ? _c : "");
    if (donnees.length > PHOTO_MAX) return err("donnees", "La photo est trop lourde.");
    if (!PHOTO_FORMAT.test(donnees)) return err("donnees", "Ce fichier n’est pas une photo.");
    const maj = st.maintenant();
    const nom = nomAuteur(data, compte);
    st.ecrirePhoto(cle, donnees, maj, nom);
    st.journaliser([{ created_at: maj, auteur_id: id, auteur_nom: nom, action: "photo changée", table_nom: "photos", ligne_id: cle, ancienne: null, nouvelle: null }]);
    st.nouvelleVersion();
    return { ok: true, maj };
  }
  function ecrire(st, r) {
    var _a, _b, _c;
    const compteId = lireJeton(st, r.jeton);
    if (!compteId) return err("session", "Reconnecte-toi au bureau (onglet Famille).");
    const avant = st.lire();
    const compte = (_a = avant.comptes.find((c) => c.id === compteId)) != null ? _a : null;
    if (!compte) return err("session", "Compte introuvable. Reconnecte-toi au bureau.");
    const ops = Array.isArray(r.ops) ? r.ops.slice(0, MAX_OPS) : [];
    let data = avant;
    const resultats = [];
    const ctx = { compteId, now: st.maintenant() };
    let journal = null;
    const dernierAuteur = (table, ligne) => {
      var _a2;
      journal != null ? journal : journal = st.lireJournal(false);
      const id = cleDe(table, ligne);
      let e;
      for (const x of journal) if (x.table_nom === table && x.ligne_id === id && (!e || x.created_at >= e.created_at)) e = x;
      if (!e) return null;
      return e.auteur_id === compteId ? "toi-même (depuis un autre téléphone)" : (_a2 = e.auteur_nom) != null ? _a2 : null;
    };
    for (const brut of ops) {
      const op = nettoyerOp(brut);
      if (typeof op === "string") {
        resultats.push(op);
        continue;
      }
      const refus = (_c = (_b = peutEcrire(compte, op)) != null ? _b : conflitInteret(data, compte, op)) != null ? _c : conflitConcurrent(data, op, dernierAuteur);
      if (refus) {
        resultats.push(refus);
        continue;
      }
      if (op.kind === "update" && op.table === "comptes" && !compte.est_admin) delete op.patch.telephone;
      const suivant = applyOp(data, op, ctx);
      const casse = cassePar(data, suivant, ctx.now.slice(0, 10));
      if (casse) {
        resultats.push(casse);
        continue;
      }
      data = suivant;
      resultats.push(null);
    }
    enregistrer(st, avant, data, compte);
    for (const c of data.comptes) {
      const a = avant.comptes.find((x) => x.id === c.id);
      if (a && a.telephone !== c.telephone && c.telephone) {
        const code = st.lireCodes().find((x) => x.compte_id === c.id);
        if (code) st.ecrireCode({ ...code, telephone: normaliserTel(c.telephone) });
      }
    }
    return { ok: true, resultats, version: st.version() };
  }

  // src/server/appsscript.ts
  var TABLES = Object.keys(SCHEMA);
  var DOSSIER_SAUVEGARDES = "Tour de famille - sauvegardes";
  function props() {
    return PropertiesService.getScriptProperties();
  }
  function classeur() {
    const id = props().getProperty("SPREADSHEET_ID");
    return id ? SpreadsheetApp.openById(id) : SpreadsheetApp.getActiveSpreadsheet();
  }
  function hex(bytes) {
    return bytes.map((b) => (b < 0 ? b + 256 : b).toString(16).padStart(2, "0")).join("");
  }
  function feuille(nom, entetes) {
    const ss = classeur();
    let f = ss.getSheetByName(nom);
    if (!f) {
      f = ss.insertSheet(nom);
      f.getRange(1, 1, 1, entetes.length).setValues([entetes]).setFontWeight("bold");
      f.setFrozenRows(1);
    }
    return f;
  }
  function lignes(f, n) {
    const der = f.getLastRow();
    if (der < 2) return [];
    return f.getRange(2, 1, der - 1, n).getValues();
  }
  var positions = /* @__PURE__ */ new Map();
  function stockageSheets() {
    const cache = CacheService.getScriptCache();
    let cachePhotos = null;
    const lignesPhotos = () => cachePhotos != null ? cachePhotos : cachePhotos = lignes(feuillePhotos(), 4);
    return {
      lire() {
        const data = { ...EMPTY_DATA };
        for (const t of TABLES) {
          const cols = SCHEMA[t].map((c) => c[0]);
          const f = feuille(t, cols);
          const rows = lignes(f, cols.length);
          const pos = /* @__PURE__ */ new Map();
          const objs = rows.map((cells, i) => {
            const o = ligneDepuisCellules(t, cells);
            pos.set(t === "reglages" ? "1" : cleDe(t, o), i + 2);
            return o;
          });
          positions.set(t, pos);
          if (t === "reglages") data.reglages = reglagesDepuis(objs[0]);
          else data[t] = objs.filter((o) => cleDe(t, o).replace(/\//g, "") !== "");
        }
        return data;
      },
      ecrire(t, rows) {
        const cols = SCHEMA[t];
        const f = feuille(t, cols.map((c) => c[0]));
        if (!positions.has(t)) {
          const pos0 = /* @__PURE__ */ new Map();
          lignes(f, cols.length).forEach((cells, i) => pos0.set(t === "reglages" ? "1" : cleDe(t, ligneDepuisCellules(t, cells)), i + 2));
          positions.set(t, pos0);
        }
        const pos = positions.get(t);
        const nouvelles = [];
        for (const r of rows) {
          const k = t === "reglages" ? "1" : cleDe(t, r);
          const vals = cellulesDepuisLigne(t, t === "reglages" ? { ...r, id: 1 } : r);
          const ligne = pos.get(k);
          if (ligne) f.getRange(ligne, 1, 1, cols.length).setValues([vals]);
          else {
            nouvelles.push(vals);
            pos.set(k, f.getLastRow() + nouvelles.length);
          }
        }
        if (nouvelles.length) f.getRange(f.getLastRow() + 1, 1, nouvelles.length, cols.length).setValues(nouvelles);
        positions.set(t, pos);
      },
      lireCodes() {
        const f = feuille("codes", CODES_COLS);
        return lignes(f, CODES_COLS.length).map((c) => ({
          compte_id: String(c[0]),
          telephone: String(c[1]),
          sel: String(c[2]),
          hash: String(c[3]),
          created_at: String(c[4]),
          email: c[5] ? String(c[5]) : "",
          question: c[6] ? String(c[6]) : "",
          reponse: c[7] ? String(c[7]) : ""
        }));
      },
      ecrireCode(c) {
        var _a, _b, _c;
        const f = feuille("codes", CODES_COLS);
        const rows = lignes(f, CODES_COLS.length);
        const i = rows.findIndex((r) => String(r[0]) === c.compte_id);
        const vals = [c.compte_id, c.telephone, c.sel, c.hash, c.created_at, (_a = c.email) != null ? _a : "", (_b = c.question) != null ? _b : "", (_c = c.reponse) != null ? _c : ""].map((v) => v ? "'" + v : "");
        if (i >= 0) f.getRange(i + 2, 1, 1, CODES_COLS.length).setValues([vals]);
        else f.appendRow(vals);
      },
      journaliser(entrees) {
        if (!entrees.length) return;
        const f = feuille("journal", JOURNAL_COLS);
        const debut = Math.max(1, f.getLastRow());
        const vals = entrees.map((e, i) => [
          debut + i,
          "'" + e.created_at,
          versCellule(e.auteur_id, "s"),
          versCellule(e.auteur_nom, "s"),
          versCellule(e.action, "s"),
          versCellule(e.table_nom, "s"),
          versCellule(e.ligne_id, "s"),
          e.ancienne ? "'" + JSON.stringify(e.ancienne) : "",
          e.nouvelle ? "'" + JSON.stringify(e.nouvelle) : ""
        ]);
        f.getRange(f.getLastRow() + 1, 1, vals.length, JOURNAL_COLS.length).setValues(vals);
      },
      lireJournal(tout) {
        const f = feuille("journal", JOURNAL_COLS);
        const der = f.getLastRow();
        if (der < 2) return [];
        const n = tout ? der - 1 : Math.min(500, der - 1);
        const rows = f.getRange(der - n + 1, 1, n, JOURNAL_COLS.length).getValues();
        const json2 = (v) => {
          try {
            return v ? JSON.parse(String(v)) : null;
          } catch {
            return null;
          }
        };
        return rows.reverse().map((r) => ({
          id: Number(r[0]),
          created_at: r[1] instanceof Date ? r[1].toISOString() : String(r[1]),
          auteur_id: r[2] ? String(r[2]) : null,
          auteur_nom: r[3] ? String(r[3]) : null,
          action: String(r[4]),
          table_nom: String(r[5]),
          ligne_id: r[6] ? String(r[6]) : null,
          ancienne: json2(r[7]),
          nouvelle: json2(r[8])
        }));
      },
      version: () => props().getProperty("VERSION") || "1",
      nouvelleVersion() {
        const v = String(Number(props().getProperty("VERSION") || "1") + 1);
        props().setProperty("VERSION", v);
        return v;
      },
      propriete: (n) => props().getProperty(n) || "",
      sha256: (s) => hex(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, s, Utilities.Charset.UTF_8)),
      hmac: (s, k) => hex(Utilities.computeHmacSha256Signature(s, k, Utilities.Charset.UTF_8)),
      echecs: (k) => Number(cache.get("echecs:" + k) || 0),
      noterEchec: (k, duree = 900) => cache.put("echecs:" + k, String(Number(cache.get("echecs:" + k) || 0) + 1), Math.min(duree, 21600)),
      effacerEchecs: (k) => cache.remove("echecs:" + k),
      verrou(fn) {
        const lock = LockService.getScriptLock();
        lock.waitLock(3e4);
        try {
          return fn();
        } finally {
          lock.releaseLock();
        }
      },
      maintenant: () => (/* @__PURE__ */ new Date()).toISOString(),
      cacheLire: (k) => cache.get("c:" + k),
      cacheEcrire: (k, v, sec) => cache.put("c:" + k, v, sec),
      cacheEffacer: (k) => cache.remove("c:" + k),
      hasard: () => Utilities.getUuid() + Utilities.getUuid(),
      envoyerMail: (a, sujet, texte) => MailApp.sendEmail(a, sujet, texte, { name: "Tour de famille" }),
      lirePhotos() {
        const res = {};
        for (const [cle, maj] of lignesPhotos()) {
          const k = String(cle);
          const m = maj instanceof Date ? maj.toISOString() : String(maj);
          if (k && (!res[k] || m > res[k])) res[k] = m;
        }
        return res;
      },
      lirePhoto(cle) {
        const f = feuillePhotos();
        const rows = lignesPhotos();
        const maj = this.lirePhotos()[cle];
        if (!maj) return null;
        const debut = rows.findIndex((r) => String(r[0]) === cle && (r[1] instanceof Date ? r[1].toISOString() : String(r[1])) === maj && Number(r[2]) === 0);
        if (debut < 0) return null;
        const total = Number(rows[debut][3]);
        const morceaux = f.getRange(debut + 2, 5, total, 1).getValues();
        return morceaux.map((m) => String(m[0])).join("");
      },
      ecrirePhoto(cle, donnees, maj, auteur) {
        const f = feuillePhotos();
        const n = Math.ceil(donnees.length / TAILLE_MORCEAU);
        const vals = Array.from({ length: n }, (_, i) => ["'" + cle, "'" + maj, i, n, "'" + donnees.slice(i * TAILLE_MORCEAU, (i + 1) * TAILLE_MORCEAU), versCellule(auteur, "s")]);
        f.getRange(f.getLastRow() + 1, 1, n, PHOTOS_COLS.length).setValues(vals);
        cachePhotos = null;
      }
    };
  }
  var TAILLE_MORCEAU = 45e3;
  function feuillePhotos() {
    const f = feuille("photos", PHOTOS_COLS);
    return f;
  }
  function json(o) {
    return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
  }
  function doPost(e) {
    var _a;
    let req = null;
    try {
      req = JSON.parse(((_a = e == null ? void 0 : e.postData) == null ? void 0 : _a.contents) || "null");
    } catch {
      return json({ ok: false, erreur: "requete", message: "Demande illisible." });
    }
    return json(traiter(req, stockageSheets()));
  }
  function doGet() {
    return json({ ok: true, app: "tour-de-famille", message: "Le gardien du Tour de famille fonctionne 🌺" });
  }
  function genererCode() {
    const alphabet = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
    const octets = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, Utilities.getUuid() + Utilities.getUuid());
    let s = "";
    for (let i = 0; i < 8; i++) s += alphabet[(octets[i] + 256) % alphabet.length];
    return s.slice(0, 4) + "-" + s.slice(4);
  }
  function installer() {
    const p = props();
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    p.setProperty("SPREADSHEET_ID", ss.getId());
    if (!p.getProperty("SECRET")) p.setProperty("SECRET", Utilities.getUuid() + Utilities.getUuid());
    if (!p.getProperty("CODE_FAMILLE")) p.setProperty("CODE_FAMILLE", genererCode());
    if (!p.getProperty("VERSION")) p.setProperty("VERSION", "1");
    for (const t of TABLES) {
      const cols = SCHEMA[t].map((c) => c[0]);
      feuille(t, cols).getRange(1, 1, 1, cols.length).setValues([cols]).setFontWeight("bold");
    }
    const reg = feuille("reglages", SCHEMA.reglages.map((c) => c[0]));
    if (reg.getLastRow() < 2) reg.appendRow(cellulesDepuisLigne("reglages", DEFAULT_REGLAGES));
    const codes = feuille("codes", CODES_COLS);
    codes.getRange(1, 1, 1, CODES_COLS.length).setValues([CODES_COLS]);
    codes.hideSheet();
    feuille("journal", JOURNAL_COLS);
    feuillePhotos().hideSheet();
    if (!ScriptApp.getProjectTriggers().some((t) => t.getHandlerFunction() === "sauvegarde")) {
      ScriptApp.newTrigger("sauvegarde").timeBased().everyDays(1).atHour(2).create();
    }
    ecrireLisezMoi();
    const feuille1 = ss.getSheetByName("Feuille 1") || ss.getSheetByName("Sheet1");
    if (feuille1 && feuille1.getLastRow() === 0 && ss.getSheets().length > 1) ss.deleteSheet(feuille1);
    const msg = `Installation terminée ✅

Code de la famille : ${p.getProperty("CODE_FAMILLE")}

Étape suivante : Déployer > Gérer les déploiements > ✏️ > Nouvelle version (ou Nouveau déploiement la première fois). Voir la feuille « Lisez-moi ».`;
    Logger.log(msg);
    try {
      ss.toast("Code de la famille : " + p.getProperty("CODE_FAMILLE") + " · détails dans la feuille « Lisez-moi »", "Installation terminée ✅", 20);
    } catch {
    }
  }
  function ecrireLisezMoi() {
    const ss = classeur();
    const f = ss.getSheetByName("Lisez-moi") || ss.insertSheet("Lisez-moi", 0);
    f.clear();
    const code = props().getProperty("CODE_FAMILLE");
    const lignesTxt = [
      ["🌺 Tour de famille"],
      [""],
      ["Code de la famille", code],
      ["Partage le lien de l’application SANS le code. Donne le code à part (de vive voix, ou en message à chaque personne) : chacune le tape une seule fois. S’il circule trop : menu 🌺 Tour de famille > Changer le code."],
      [""],
      ["Ce classeur est la base de données de l’application. Ne le partagez avec personne."],
      ["Ne modifiez pas les feuilles à la main : passez par l’application (tout est noté dans la feuille « journal »)."],
      ["Une copie complète est faite chaque nuit dans le dossier Drive « " + DOSSIER_SAUVEGARDES + " »."],
      ["Pour télécharger : Fichier > Télécharger > Microsoft Excel."]
    ];
    lignesTxt.forEach((l, i) => f.getRange(i + 1, 1, 1, l.length).setValues([l]));
    f.getRange(1, 1).setFontSize(18).setFontWeight("bold");
    f.getRange(3, 1, 1, 2).setFontWeight("bold").setFontSize(14);
    f.setColumnWidth(1, 220);
  }
  function sauvegarde() {
    const ss = classeur();
    const it = DriveApp.getFoldersByName(DOSSIER_SAUVEGARDES);
    const dossier = it.hasNext() ? it.next() : DriveApp.createFolder(DOSSIER_SAUVEGARDES);
    const jour2 = Utilities.formatDate(/* @__PURE__ */ new Date(), "Africa/Dakar", "yyyy-MM-dd");
    DriveApp.getFileById(ss.getId()).makeCopy("Sauvegarde tour de famille " + jour2, dossier);
    const limite = Date.now() - 60 * 24 * 3600 * 1e3;
    const fichiers = dossier.getFiles();
    while (fichiers.hasNext()) {
      const fi = fichiers.next();
      const d = fi.getDateCreated();
      if (d.getTime() < limite && d.getDate() !== 1) fi.setTrashed(true);
    }
  }
  function afficherCode() {
    alerte("Code de la famille : " + (props().getProperty("CODE_FAMILLE") || "(lancez d’abord « Installer »)"));
  }
  function nouveauCode() {
    props().setProperty("CODE_FAMILLE", genererCode());
    ecrireLisezMoi();
    afficherCode();
  }
  function desactiverDoubleVerification() {
    const f = classeur().getSheetByName("codes");
    if (!f || f.getLastRow() < 2) return alerte("Aucun compte n’a la double vérification.");
    const n = f.getLastRow() - 1;
    const plage = f.getRange(2, 6, n, 3);
    const actifs = plage.getValues().filter((r) => r[0]).length;
    plage.setValues(Array.from({ length: n }, () => ["", "", ""]));
    alerte(
      actifs ? `Double vérification désactivée (${actifs} compte${actifs > 1 ? "s" : ""}). La connexion se fait de nouveau avec le numéro et le code à 4 chiffres ; tu peux la réactiver dans l’application (onglet Famille).` : "Aucun compte n’avait la double vérification."
    );
  }
  function debloquer() {
    const n = debloquerConnexions(stockageSheets());
    alerte(`C'est débloqué ✅ (${n} compte${n > 1 ? "s" : ""} du bureau). Tu peux te reconnecter tout de suite.`);
  }
  function nouveauCodeSecret() {
    const ui = SpreadsheetApp.getUi();
    const t = ui.prompt("Nouveau code secret", "Numéro de téléphone du compte (ex. 77 123 45 67) :", ui.ButtonSet.OK_CANCEL);
    if (t.getSelectedButton() !== ui.Button.OK) return;
    const p = ui.prompt("Nouveau code secret", "Nouveau code à 4 chiffres :", ui.ButtonSet.OK_CANCEL);
    if (p.getSelectedButton() !== ui.Button.OK) return;
    const r = nouveauCodeSecretDepuisClasseur(stockageSheets(), t.getResponseText(), p.getResponseText().trim());
    alerte(r.ok ? `Nouveau code enregistré ✅${r.nom ? " pour " + r.nom : ""}. La connexion est débloquée.` : r.message);
  }
  function onOpen() {
    try {
      SpreadsheetApp.getUi().createMenu("🌺 Tour de famille").addItem("1. Installer", "installer").addItem("Afficher le code de la famille", "afficherCode").addItem("Sauvegarder maintenant", "sauvegarde").addSeparator().addItem("Changer le code de la famille", "nouveauCode").addItem("Débloquer les connexions (trop d’essais)", "debloquer").addItem("Nouveau code secret (code oublié)", "nouveauCodeSecret").addItem("Désactiver la double vérification", "desactiverDoubleVerification").addToUi();
    } catch {
    }
  }
  function alerte(msg) {
    try {
      SpreadsheetApp.getUi().alert(msg);
    } catch {
    }
  }
  return __toCommonJS(appsscript_exports);
})();

// Fonctions appelées par Google (application Web, menu, sauvegarde quotidienne)
function doGet(e) { return TDF.doGet(e); }
function doPost(e) { return TDF.doPost(e); }
function onOpen() { return TDF.onOpen(); }
function installer() { return TDF.installer(); }
function sauvegarde() { return TDF.sauvegarde(); }
function afficherCode() { return TDF.afficherCode(); }
function nouveauCode() { return TDF.nouveauCode(); }
function desactiverDoubleVerification() { return TDF.desactiverDoubleVerification(); }
function debloquer() { return TDF.debloquer(); }
function nouveauCodeSecret() { return TDF.nouveauCodeSecret(); }
