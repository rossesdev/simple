import { type FormEvent, type ReactElement, useState } from 'react';

import { formatBalanceText, parseBalanceText } from '../../domain/draft';
import { Button } from '../atoms/Button';
import { Input } from '../atoms/Input';
import { FormField } from '../molecules/FormField';
import { ModalLayout } from '../templates/ModalLayout';

interface AccountBalanceModalProps {
  title: string;
  /** Field label; also says which balance it is (e.g. the statement date). */
  label?: string;
  balance: number;
  onSubmit: (balance: number) => Promise<void>;
  onCancel: () => void;
}

const FORM_ID = 'account-balance-form';

/** Edits only one balance: an account's, or the debt's from a statement. */
export function AccountBalanceModal({
  title,
  label = 'Saldo',
  balance: initialBalance,
  onSubmit,
  onCancel,
}: AccountBalanceModalProps): ReactElement {
  const [text, setText] = useState(formatBalanceText(String(Math.round(initialBalance))));
  const [error, setError] = useState('');

  async function handleSubmit(event: FormEvent): Promise<void> {
    event.preventDefault();
    const balance = parseBalanceText(text);
    if (balance === null) {
      setError('Falta el saldo');
      return;
    }
    try {
      await onSubmit(balance);
    } catch {
      setError('No se pudo guardar. Intenta otra vez.');
    }
  }

  return (
    <ModalLayout
      title={title}
      onClose={onCancel}
      actions={
        <>
          <Button onClick={onCancel}>Cancelar</Button>
          <Button variant="primary" type="submit" form={FORM_ID}>
            Guardar
          </Button>
        </>
      }
    >
      <form id={FORM_ID} noValidate onSubmit={handleSubmit}>
        <FormField label={label} error={error}>
          <Input
            inputMode="numeric"
            autoComplete="off"
            hasError={Boolean(error)}
            className="font-mono"
            value={text}
            onChange={(event) => {
              setText(formatBalanceText(event.target.value));
              setError('');
            }}
          />
        </FormField>
      </form>
    </ModalLayout>
  );
}
