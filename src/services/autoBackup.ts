import type { SupabaseClient } from '@supabase/supabase-js';

import { db as defaultDb, type AppDatabase } from '../db/db';
import type { BackupService } from './backup';

type Auth = Pick<SupabaseClient['auth'], 'onAuthStateChange'>;

/**
 * Backs up without the user doing anything, only while signed in:
 * on app open and sign-in, when the connection comes back, and a few seconds after each change.
 * Returns a function that stops it.
 */
export function startAutoBackup(
  auth: Auth,
  backup: BackupService,
  db: AppDatabase = defaultDb,
  connection: EventTarget = window,
): () => void {
  let signedIn = false;

  // A failed upload is not an error here: the next open, sign-in or `online` event retries it.
  const uploadNow = (): void => {
    if (signedIn) backup.upload().catch(() => {});
  };
  const onChange = (): void => {
    if (signedIn) backup.schedule();
  };

  const { data } = auth.onAuthStateChange((event, session) => {
    signedIn = session !== null;
    // INITIAL_SESSION = app open with a saved session. SIGNED_IN can repeat on tab focus: one extra upsert, harmless.
    // setTimeout: Supabase calls inside this callback can deadlock the auth lock.
    if (event === 'INITIAL_SESSION' || event === 'SIGNED_IN') setTimeout(uploadNow, 0);
  });

  const tables = [db.movements, db.accounts, db.recurring] as const;
  for (const table of tables) {
    table.hook('creating', onChange);
    table.hook('updating', onChange);
    table.hook('deleting', onChange);
  }
  connection.addEventListener('online', uploadNow);

  return () => {
    data.subscription.unsubscribe();
    for (const table of tables) {
      table.hook('creating').unsubscribe(onChange);
      table.hook('updating').unsubscribe(onChange);
      table.hook('deleting').unsubscribe(onChange);
    }
    connection.removeEventListener('online', uploadNow);
  };
}
