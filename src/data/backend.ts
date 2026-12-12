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
  mode: 'demo' | 'supabase';
  loadAll(): Promise<Data>;
  run(op: Op): Promise<void>;
  subscribe(onChange: (table: TableName | 'journal') => void): () => void;
  /** Les dernières entrées du journal (toutes si `tout`). */
  loadJournal(tout?: boolean): Promise<JournalEntry[]>;
}
