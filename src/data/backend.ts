import type { Data, JournalEntry, Op, TableName } from '../lib/types';

export class BackendError extends Error {
  /** true : l'écriture est refusée (droits, données invalides) — inutile de réessayer. */
  permanent: boolean;
  constructor(message: string, permanent: boolean) {
    super(message);
    this.permanent = permanent;
  }
}

export interface Backend {
  mode: 'demo' | 'sheets';
  loadAll(): Promise<Data>;
  run(op: Op): Promise<void>;
  /** Envoie plusieurs écritures d'un coup ; renvoie pour chacune null (acceptée) ou le motif du refus. */
  runBatch?(ops: Op[]): Promise<(string | null)[]>;
  subscribe(onChange: (table: TableName | 'journal') => void): () => void;
  /** Les dernières entrées du journal (toutes si `tout`). */
  loadJournal(tout?: boolean): Promise<JournalEntry[]>;
  /** Photos : date de la dernière version de chacune, connue au dernier chargement. */
  photosMeta?(): Record<string, string>;
  /** L'image (adresse « data: » ou lien) de la dernière version. */
  photo?(cle: string): Promise<string | null>;
  envoyerPhoto?(cle: string, donnees: string): Promise<void>;
  /** Plusieurs photos d'un coup (les photos de profil). */
  photosLot?(cles: string[]): Promise<Record<string, string | null>>;
  /** Un membre, sans compte, propose sa photo de profil. */
  proposerPhoto?(membreId: string, donnees: string): Promise<void>;
  /** L'administratrice accepte ou refuse la photo proposée. */
  deciderPhoto?(membreId: string, accepter: boolean): Promise<void>;
}
