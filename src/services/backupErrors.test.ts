import { AuthApiError, AuthRetryableFetchError } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';

import { backupErrorMessage } from './backupErrors';

describe('backupErrorMessage', () => {
  it('maps the login errors by code', () => {
    expect(
      backupErrorMessage(new AuthApiError('Token has expired or is invalid', 403, 'otp_expired')),
    ).toBe('Código incorrecto o vencido.');
    expect(
      backupErrorMessage(new AuthApiError('Signups not allowed for otp', 422, 'otp_disabled')),
    ).toBe('Ese email no tiene acceso.');
    expect(backupErrorMessage(new AuthApiError('wait', 429, 'over_email_send_rate_limit'))).toBe(
      'Espera un minuto antes de pedir otro código.',
    );
  });

  it('treats failed requests as no connection', () => {
    expect(backupErrorMessage(new AuthRetryableFetchError('Failed to fetch', 0))).toBe(
      'Sin conexión con el servidor. Intenta otra vez.',
    );
    // PostgREST returns network failures as an error with status 0 and an empty code.
    expect(backupErrorMessage({ code: '', message: 'TypeError: Failed to fetch', status: 0 })).toBe(
      'Sin conexión con el servidor. Intenta otra vez.',
    );
  });

  it('maps a paused project, an invalid session, and anything else', () => {
    expect(backupErrorMessage({ status: 540 })).toMatch(/pausa/);
    expect(backupErrorMessage({ code: '42501', status: 403 })).toMatch(/permiso sobre la tabla/);
    expect(backupErrorMessage({ code: 'PGRST301', status: 401 })).toMatch(/sesión no es válida/);
    expect(backupErrorMessage(new Error('boom'))).toBe('No se pudo. Intenta otra vez.');
    expect(backupErrorMessage(undefined)).toBe('No se pudo. Intenta otra vez.');
  });
});
