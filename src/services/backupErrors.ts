import { isAuthRetryableFetchError } from '@supabase/supabase-js';

// Codes from https://supabase.com/docs/guides/auth/debugging/error-codes and the supabase/auth
// source (otp.go, verify.go), checked 2026-11-28 against supabase-js 2.119.2.
const MESSAGES: Record<string, string> = {
  // verifyOtp answers a wrong code, an expired code and an unknown email the same way.
  otp_expired: 'Código incorrecto o vencido.',
  // signInWithOtp with shouldCreateUser: false and an email that has no user.
  otp_disabled: 'Ese email no tiene acceso.',
  email_address_not_authorized: 'Ese email no tiene acceso.',
  user_banned: 'Ese email no tiene acceso.',
  email_address_invalid: 'Email no válido.',
  validation_failed: 'Revisa el email o el código.',
  // Usually the 60 s gap per user between codes.
  over_email_send_rate_limit: 'Espera un minuto antes de pedir otro código.',
  over_request_rate_limit: 'Demasiados intentos. Espera unos minutos.',
  // PostgREST: no grant on the table (or RLS denied the row). A setup problem, not the session.
  '42501': 'El servidor no dio permiso sobre la tabla de backups. Revisa su configuración.',
  // PostgREST: the JWT is invalid.
  PGRST301: 'Tu sesión no es válida. Cierra sesión y vuelve a entrar.',
  PGRST303: 'Tu sesión no es válida. Cierra sesión y vuelve a entrar.',
};

/** Spanish message for an error from Supabase Auth or from the backups table. */
export function backupErrorMessage(error: unknown): string {
  const { code, status } = (error ?? {}) as { code?: string; status?: number };
  // status 0: fetch failed (offline, DNS). Auth also uses it for 5xx it would retry.
  if (navigator.onLine === false || isAuthRetryableFetchError(error) || status === 0) {
    return 'Sin conexión con el servidor. Intenta otra vez.';
  }
  if (status === 540) return 'El proyecto de Supabase está en pausa. Reactívalo en el panel.';
  // Logged so the real code can be read in the browser console when the message is generic.
  console.warn('Backup error', error);
  return (code && MESSAGES[code]) || 'No se pudo. Intenta otra vez.';
}
