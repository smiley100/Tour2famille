import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { BackendError, type Backend } from './backend';
import { DEFAULT_REGLAGES, EMPTY_DATA, type Data, type JournalEntry, type Op, type TableName } from '../lib/types';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

export const supabaseConfigured = !!(url && key && !url.includes('xxxxxxxx'));

let client: SupabaseClient | null = null;
export function supabase(): SupabaseClient {
  if (!client) {
    client = createClient(url!, key!, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
    });
  }
  return client;
}

const TABLES: Exclude<TableName, 'reglages'>[] = [
  'membres',
  'comptes',
  'tours',
  'presences',
  'cotisations',
  'amendes',
  'demandes',
  'annonces',
];

const PAGE = 1000;

async function fetchAllRows(table: string): Promise<unknown[]> {
  const rows: unknown[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase().from(table).select('*').range(from, from + PAGE - 1);
    if (error) throw new BackendError(error.message, false);
    rows.push(...(data ?? []));
    if (!data || data.length < PAGE) break;
  }
  return rows;
}

function isPermanent(err: { code?: string; message?: string; status?: number } | null): boolean {
  if (!err) return false;
  const code = err.code ?? '';
  // 42501 : droits insuffisants (RLS) ; 23xxx : contrainte ; 22xxx : donnée invalide ; PGRST : requête invalide
  return code === '42501' || code.startsWith('23') || code.startsWith('22') || code.startsWith('PGRST') || code === 'P0001';
}

function onConflictFor(table: TableName): string {
  return table === 'presences' || table === 'cotisations' ? 'tour_id,membre_id' : 'id';
}

export function createSupabaseBackend(): Backend {
  return {
    mode: 'supabase',
    async loadAll(): Promise<Data> {
      const results = await Promise.all(TABLES.map((t) => fetchAllRows(t)));
      const { data: reg, error } = await supabase().from('reglages').select('*').eq('id', 1).maybeSingle();
      if (error) throw new BackendError(error.message, false);
      const data = { ...EMPTY_DATA } as Record<string, unknown>;
      TABLES.forEach((t, i) => (data[t] = results[i]));
      data.reglages = normalizeReglages(reg ?? DEFAULT_REGLAGES);
      const d = data as unknown as Data;
      d.tours = d.tours.map((t) => ({ ...t, heure_debut: hhmm(t.heure_debut) ?? '13:00' }));
      d.presences = d.presences.map((p) => ({ ...p, heure_arrivee: hhmm(p.heure_arrivee) }));
      return d;
    },
    async run(op: Op): Promise<void> {
      const sb = supabase();
      let res: { error: { code?: string; message: string } | null };
      if (op.kind === 'insert') {
        res = await sb.from(op.table).insert(op.row);
        if (res.error?.code === '23505') return; // déjà enregistré (renvoi après coupure)
      } else if (op.kind === 'upsert') {
        res = await sb.from(op.table).upsert(op.row, { onConflict: onConflictFor(op.table) });
      } else if (op.kind === 'update') {
        let q = sb.from(op.table).update(op.patch);
        for (const [k, v] of Object.entries(op.key)) q = q.eq(k, v as string);
        res = await q;
      } else {
        res = await sb.rpc(op.fn, op.args);
      }
      if (res.error) throw new BackendError(res.error.message, isPermanent(res.error));
    },
    subscribe(onChange) {
      const channel = supabase().channel('tour-de-famille');
      for (const t of [...TABLES, 'reglages'] as TableName[]) {
        channel.on('postgres_changes', { event: '*', schema: 'public', table: t }, () => onChange(t));
      }
      channel.subscribe();
      return () => {
        supabase().removeChannel(channel);
      };
    },
    async loadJournal(tout = false): Promise<JournalEntry[]> {
      const rows: JournalEntry[] = [];
      for (let from = 0; ; from += PAGE) {
        const { data, error } = await supabase()
          .from('journal')
          .select('*')
          .order('id', { ascending: false })
          .range(from, from + (tout ? PAGE : 500) - 1);
        if (error) throw new BackendError(error.message, false);
        rows.push(...((data ?? []) as JournalEntry[]));
        if (!tout || !data || data.length < PAGE) break;
      }
      return rows;
    },
  };
}

function hhmm(v: string | null | undefined): string | null {
  if (!v) return null;
  return v.slice(0, 5);
}

function normalizeReglages(r: Record<string, unknown> | typeof DEFAULT_REGLAGES) {
  const x = r as Record<string, unknown>;
  return {
    id: 1,
    heure_debut: hhmm(x.heure_debut as string) ?? '13:00',
    heure_limite: hhmm(x.heure_limite as string) ?? '13:30',
    amende_retard_1: Number(x.amende_retard_1 ?? 250),
    amende_retard_2: Number(x.amende_retard_2 ?? 500),
    montant_cotisation: x.montant_cotisation === null || x.montant_cotisation === undefined ? null : Number(x.montant_cotisation),
    amende_absences: x.amende_absences === null || x.amende_absences === undefined ? null : Number(x.amende_absences),
  };
}
