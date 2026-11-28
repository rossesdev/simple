import { type FormEvent, type ReactElement, useEffect, useState } from 'react';

import { Button } from '../../components/atoms/Button';
import { Input } from '../../components/atoms/Input';
import { Select } from '../../components/atoms/Select';
import { FormField } from '../../components/molecules/FormField';
import { ModalLayout } from '../../components/templates/ModalLayout';
import { formatDate } from '../../domain/format';
import { useSession } from '../../hooks/useSession';
import { backupErrorMessage as errorMessage } from '../../services/backupErrors';
import { backupService, supabase } from '../../services/supabase';

/** Cloud backup at the end of the Accounts screen. Hidden when Supabase is not configured. */
export function BackupSection(): ReactElement | null {
  const session = useSession();
  if (!supabase || !backupService || session === undefined) return null;
  return (
    <section className="mt-10 flex flex-col gap-3">
      <h2 className="text-body font-medium">Backup en la nube</h2>
      {session ? <SignedIn email={session.user.email ?? ''} /> : <SignIn />}
    </section>
  );
}

function SignIn(): ReactElement {
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [codeSent, setCodeSent] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function handleSubmit(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (busy) return;
    setError('');
    setBusy(true);
    try {
      const { error: authError } = codeSent
        ? await supabase!.auth.verifyOtp({ email, token: code.trim(), type: 'email' })
        : await supabase!.auth.signInWithOtp({
            email: email.trim(),
            options: { shouldCreateUser: false },
          });
      if (authError) throw authError;
      // After verifyOtp the session arrives through useSession and this form unmounts.
      if (!codeSent) setCodeSent(true);
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form noValidate onSubmit={handleSubmit} className="flex flex-col gap-3">
      <p className="text-label text-ink-muted">
        Guarda una copia diaria de tus movimientos y saldos. La API key de Groq no se sube.
      </p>
      {codeSent ? (
        <FormField label={`Código enviado a ${email}`} error={error}>
          <Input
            inputMode="numeric"
            autoComplete="one-time-code"
            hasError={Boolean(error)}
            className="font-mono"
            value={code}
            onChange={(event) => setCode(event.target.value)}
          />
        </FormField>
      ) : (
        <FormField label="Email" error={error}>
          <Input
            type="email"
            autoComplete="email"
            hasError={Boolean(error)}
            value={email}
            onChange={(event) => setEmail(event.target.value)}
          />
        </FormField>
      )}
      <Button variant="primary" type="submit">
        {busy ? 'Un momento…' : codeSent ? 'Entrar' : 'Enviar código'}
      </Button>
      {codeSent && (
        <Button
          onClick={() => {
            setCodeSent(false);
            setCode('');
            setError('');
          }}
        >
          Usar otro email
        </Button>
      )}
    </form>
  );
}

function SignedIn({ email }: { email: string }): ReactElement {
  const [dates, setDates] = useState<string[]>();
  const [selected, setSelected] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);

  function showDates(list: string[]): void {
    setDates(list);
    setSelected((current) => (list.includes(current) ? current : (list[0] ?? '')));
  }

  const refresh = async (): Promise<void> => showDates(await backupService!.list());

  useEffect(() => {
    backupService!.list().then(
      (list) => {
        setDates(list);
        setSelected(list[0] ?? '');
      },
      (caught: unknown) => setError(errorMessage(caught)),
    );
  }, []);

  async function run(action: () => Promise<string>): Promise<void> {
    if (busy) return;
    setBusy(true);
    setMessage('');
    setError('');
    try {
      setMessage(await action());
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  }

  const uploadNow = (): Promise<void> =>
    run(async () => {
      const uploaded = await backupService!.upload();
      await refresh();
      return uploaded ? 'Backup guardado.' : 'Aún no hay movimientos para guardar.';
    });

  const restore = (): Promise<void> =>
    run(async () => {
      setConfirming(false);
      await backupService!.restore(selected);
      return `Datos restaurados del ${formatDate(selected)}.`;
    });

  const signOut = (): Promise<void> =>
    run(async () => {
      const { error: authError } = await supabase!.auth.signOut({ scope: 'local' });
      if (authError) throw authError;
      return '';
    });

  return (
    <div className="flex flex-col gap-3">
      <p className="text-label text-ink-muted">
        {dates === undefined
          ? 'Cargando…'
          : dates[0]
            ? `Último backup: ${formatDate(dates[0])}`
            : 'Aún no hay backups.'}
      </p>
      <Button onClick={uploadNow}>{busy ? 'Un momento…' : 'Subir ahora'}</Button>

      {dates && dates.length > 0 && (
        <>
          <FormField label="Restaurar desde">
            <Select
              value={selected}
              onChange={(event) => setSelected(event.target.value)}
              options={dates.map((date) => ({ value: date, label: formatDate(date) }))}
            />
          </FormField>
          <Button onClick={() => setConfirming(true)}>Restaurar</Button>
        </>
      )}

      {message && <p className="text-label text-ink">{message}</p>}
      {error && <p className="text-label text-danger">{error}</p>}

      <p className="text-label text-ink-muted">Sesión: {email}</p>
      <Button onClick={signOut}>Cerrar sesión</Button>

      {confirming && (
        <ModalLayout
          title="Restaurar backup"
          onClose={() => setConfirming(false)}
          actions={
            <>
              <Button onClick={() => setConfirming(false)}>Cancelar</Button>
              <Button variant="primary" onClick={restore}>
                Restaurar
              </Button>
            </>
          }
        >
          <p className="text-body">
            Esto reemplaza los movimientos y saldos del teléfono por los del {formatDate(selected)}.
            No se puede deshacer.
          </p>
        </ModalLayout>
      )}
    </div>
  );
}
