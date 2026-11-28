import { createClient, type SupabaseClient } from '@supabase/supabase-js';

import { type BackupStore, createBackupService } from './backup';

const url: string | undefined = import.meta.env.VITE_SUPABASE_URL;
const publishableKey: string | undefined = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;

/** null when the env vars are missing: backup is off and the rest of the app works as before. */
export const supabase: SupabaseClient | null =
  url && publishableKey ? createClient(url, publishableKey) : null;

/**
 * `backups` table. RLS limits every query to the signed-in user, and `user_id` defaults to them.
 * Errors keep the HTTP status: 0 means the request never reached Supabase (see backupErrors.ts).
 */
export function createSupabaseBackupStore(client: SupabaseClient): BackupStore {
  return {
    async put(date, snapshot) {
      const { error, status } = await client
        .from('backups')
        .upsert(
          { backup_date: date, data: snapshot, updated_at: new Date().toISOString() },
          { onConflict: 'user_id,backup_date' },
        );
      if (error) throw Object.assign(error, { status });
    },

    async list() {
      const { data, error, status } = await client
        .from('backups')
        .select('backup_date')
        .order('backup_date', { ascending: false });
      if (error) throw Object.assign(error, { status });
      return data.map((row: { backup_date: string }) => row.backup_date);
    },

    async get(date) {
      const { data, error, status } = await client
        .from('backups')
        .select('data')
        .eq('backup_date', date)
        .single();
      if (error) throw Object.assign(error, { status });
      return (data as { data: unknown }).data;
    },
  };
}

/** null when backup is off (no env vars). */
export const backupService = supabase
  ? createBackupService(createSupabaseBackupStore(supabase))
  : null;
