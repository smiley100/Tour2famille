import { fcfa, heure } from './format';
import { TABLE_KEYS, type Data, type Op, type TableName } from './types';

/**
 * Deux téléphones du bureau qui font la même chose en même temps (la titulaire et son adjointe, la trésorière
 * et l'administratrice…). Le serveur traite les écritures une par une, mais chaque téléphone écrit d'après ce
 * qu'il voyait : sans précaution, la dernière arrivée écraserait la première sans que personne le sache
 * (une heure d'arrivée, un moyen de paiement, une dispense, une décision sur une demande).
 *
 * Alors chaque modification emporte « ce que je voyais » (`attendu`) : les champs qu'elle change, et ceux dont
 * elle dépend (on ne règle pas une amende dont le montant vient de changer). Le serveur compare :
 *  - rien n'a changé depuis : il écrit ;
 *  - quelqu'un a déjà fait exactement la même chose : rien à faire, ce n'est pas une erreur ;
 *  - quelqu'un a fait autre chose : il refuse, dit qui et ce qui est noté maintenant. Rien n'est écrasé.
 * Un téléphone d'une ancienne version (sans `attendu`) écrit comme avant.
 */

/** Les champs dont une modification dépend, en plus de ceux qu'elle change. */
const CONTEXTE: Partial<Record<TableName, string[]>> = {
  presences: ['statut', 'heure_arrivee'],
  cotisations: ['payee', 'montant', 'pour_hote', 'complement'],
  amendes: ['montant', 'payee', 'annulee'],
  demandes: ['statut'],
  tours: ['statut', 'date', 'hote_1', 'hote_2'],
  caisse: ['annulee'],
  appels: ['annulee', 'dispensees'],
  membres: ['active'],
};

type Ligne = Record<string, unknown>;

function ligneDe(data: Data, table: TableName, cle: Ligne): Ligne | undefined {
  if (table === 'reglages') return data.reglages as unknown as Ligne;
  const liste = data[table] as unknown as Ligne[];
  return liste.find((r) => TABLE_KEYS[table].every((k) => r[k] === cle[k]));
}

const pareil = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

function champsDe(op: Op): string[] {
  if (op.kind === 'rpc' || op.kind === 'insert') return [];
  const ecrits = Object.keys(op.kind === 'update' ? op.patch : op.row).filter((k) => !TABLE_KEYS[op.table].includes(k));
  return [...new Set([...ecrits, ...(CONTEXTE[op.table] ?? [])])];
}

/** Sur le téléphone, au moment d'écrire : ce qu'il voit de la ligne (null : elle n'existe pas encore pour lui). */
export function avecAttendu(data: Data, op: Op): Op {
  if (op.kind === 'rpc') return op;
  if (op.kind === 'insert') {
    // un comptage se fait en voyant le dernier comptage du tour : deux comptages en même temps se signalent
    if (op.table === 'comptages') {
      const dernier = (data.comptages ?? []).filter((c) => c.tour_id === op.row.tour_id).sort((a, b) => (a.created_at < b.created_at ? 1 : -1))[0];
      return { ...op, attendu: { _dernier: dernier?.id ?? null } };
    }
    return op;
  }
  const cle = op.kind === 'update' ? op.key : op.row;
  const ligne = ligneDe(data, op.table, cle);
  if (!ligne) return { ...op, attendu: null };
  const attendu: Ligne = {};
  for (const k of champsDe(op)) if (k in ligne) attendu[k] = ligne[k] ?? null;
  return { ...op, attendu };
}

/**
 * Sur le serveur, avant d'écrire : la ligne a-t-elle changé depuis que le téléphone l'a vue ?
 * `qui` donne le nom de la dernière personne qui a modifié cette ligne (le journal), si on le sait.
 */
export function conflitConcurrent(data: Data, op: Op, qui: (table: TableName, ligne: Ligne) => string | null): string | null {
  if (op.kind === 'rpc' || !('attendu' in op) || op.attendu === undefined) return null;
  if (op.kind === 'insert') {
    if (op.table !== 'comptages') return null;
    const vu = (op.attendu as Ligne | null)?._dernier ?? null;
    const dernier = (data.comptages ?? []).filter((c) => c.tour_id === op.row.tour_id).sort((a, b) => (a.created_at < b.created_at ? 1 : -1))[0];
    if ((dernier?.id ?? null) === vu || !dernier) return null;
    return `Un comptage de ce tour vient d’être enregistré par ${qui('comptages', dernier as unknown as Ligne) ?? 'quelqu’un du bureau'} (espèces ${fcfa(dernier.montant_especes_compte)}, mobile money ${fcfa(dernier.montant_mobile_compte)}). Regarde-le avant d’en refaire un : le tien n’a pas été enregistré.`;
  }
  const cle = op.kind === 'update' ? op.key : op.row;
  const ligne = ligneDe(data, op.table, cle);
  const nouveau: Ligne = op.kind === 'update' ? op.patch : op.row;
  const attendu = op.attendu as Ligne | null;

  if (!ligne) {
    // le téléphone modifie une ligne que le serveur n'a pas : rien ne serait écrit, sans que personne le sache
    if (op.kind === 'update' && op.table !== 'reglages') return 'Cette ligne n’existe pas (ou plus) sur le serveur : rien n’a été modifié. L’écran se met à jour, regarde ce qui est noté et refais si besoin.';
    return null;
  }
  let different = false;
  if (attendu === null) {
    // le téléphone créait la ligne ; quelqu'un l'a créée entre-temps : pareil, rien à faire ; sinon, conflit
    different = Object.keys(nouveau).some((k) => !TABLE_KEYS[op.table].includes(k) && k in ligne && !pareil(ligne[k], nouveau[k]));
  } else {
    // seulement les champs que ce geste change ou dont il dépend (le reste de « attendu » est ignoré)
    for (const k of champsDe(op)) {
      if (!(k in attendu) || !(k in ligne)) continue;
      const vu = attendu[k];
      if (pareil(ligne[k], vu)) continue;
      // changé par quelqu'un d'autre : c'est un conflit, sauf s'il a mis exactement ce que je voulais mettre
      if (k in nouveau && pareil(ligne[k], nouveau[k])) continue;
      different = true;
    }
  }
  if (!different) return null;
  const d = decrire(data, op.table, ligne);
  return `${d[0].toUpperCase() + d.slice(1)}, par ${qui(op.table, ligne) ?? 'quelqu’un du bureau'}. Ta modification n’a pas été faite, pour ne rien écraser : regarde ce qui est noté maintenant et refais-la si besoin.`;
}

/** Ce qui est noté maintenant, en mots simples. */
function decrire(data: Data, table: TableName, l: Ligne): string {
  const nom = (id: unknown) => data.membres.find((m) => m.id === id)?.nom ?? 'cette personne';
  const moyen = (m: unknown) => (m === 'mobile_money' ? 'par mobile money' : 'en espèces');
  switch (table) {
    case 'presences':
      return `${nom(l.membre_id)} est déjà notée ${l.statut === 'presente' ? `là à ${heure(String(l.heure_arrivee ?? ''))}` : l.statut === 'absente' ? 'absente' : 'sans statut'}`;
    case 'cotisations':
      return l.payee ? `la cotisation de ${nom(l.membre_id)} est déjà notée : ${fcfa(l.montant as number)} ${moyen(l.moyen)}${l.pour_hote ? ` (pour ${nom(l.pour_hote)} seulement)` : ''}` : `la cotisation de ${nom(l.membre_id)} a été modifiée (pas payée pour l’instant)`;
    case 'amendes':
      return l.annulee
        ? `cette amende de ${nom(l.membre_id)} est déjà annulée${l.motif_annulation ? ` (« ${l.motif_annulation} »)` : ''}`
        : l.payee
          ? `cette amende de ${nom(l.membre_id)} est déjà notée réglée : ${fcfa(l.montant as number)} ${moyen(l.moyen)}`
          : `cette amende de ${nom(l.membre_id)} a été modifiée : ${fcfa(l.montant as number)}, pas encore réglée`;
    case 'demandes':
      return `la demande de ${nom(l.membre_id)} est déjà ${l.statut === 'acceptee' ? 'acceptée' : l.statut === 'refusee' ? 'refusée' : 'en attente'}`;
    case 'tours':
      return `le tour n°${l.numero} a été modifié (${String(l.date ?? '').split('-').reverse().join('/')}, ${l.statut === 'annule' ? 'annulé' : l.statut === 'termine' ? 'terminé' : l.statut === 'en_cours' ? 'en cours' : 'à venir'})`;
    case 'caisse':
      return l.annulee ? 'ce mouvement de la caisse est déjà annulé' : 'ce mouvement de la caisse a été modifié';
    case 'appels':
      return l.annulee ? 'cet appel à cotiser est déjà annulé' : `cet appel à cotiser a été modifié (dispensées : ${((l.dispensees as string[]) ?? []).map(nom).join(', ') || 'aucune'})`;
    case 'membres':
      return `la fiche de ${String(l.nom ?? '')} a été modifiée`;
    case 'reglages':
      return 'les réglages ont été modifiés';
    default:
      return 'cela a été modifié juste avant toi';
  }
}
