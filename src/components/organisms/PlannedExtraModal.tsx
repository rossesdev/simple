import { type FormEvent, type ReactElement, useState } from 'react';

import { parseAmountText } from '../../domain/draft';
import { formatAmount, formatBalance, formatMonth } from '../../domain/format';
import { Button } from '../atoms/Button';
import { Input } from '../atoms/Input';
import { FormField } from '../molecules/FormField';
import { ModalLayout } from '../templates/ModalLayout';

interface PlannedExtraModalProps {
  period: string;
  /** Installment + fixed extra, paid every month regardless of the plan. */
  basePayment: number;
  extra: number;
  /** `fromHereOn`: the same extra for this month and every later one. */
  onSubmit: (extra: number, fromHereOn: boolean) => Promise<void>;
  onCancel: () => void;
}

const FORM_ID = 'planned-extra-form';

/** Edits only the planned extra payment of one billing period. */
export function PlannedExtraModal({
  period,
  basePayment,
  extra,
  onSubmit,
  onCancel,
}: PlannedExtraModalProps): ReactElement {
  const [text, setText] = useState(extra > 0 ? formatAmount(extra) : '');
  const [fromHereOn, setFromHereOn] = useState(false);
  const [error, setError] = useState('');
  const amount = parseAmountText(text);

  async function handleSubmit(event: FormEvent): Promise<void> {
    event.preventDefault();
    try {
      await onSubmit(amount, fromHereOn);
    } catch {
      setError('No se pudo guardar. Intenta otra vez.');
    }
  }

  return (
    <ModalLayout
      title={formatMonth(period)}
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
      <form id={FORM_ID} noValidate onSubmit={handleSubmit} className="flex flex-col gap-4">
        <FormField label="Abono extra" error={error}>
          <Input
            inputMode="numeric"
            autoComplete="off"
            placeholder="0"
            hasError={Boolean(error)}
            className="font-mono"
            value={text}
            onChange={(event) => {
              const typed = parseAmountText(event.target.value);
              setText(typed > 0 ? formatAmount(typed) : '');
              setError('');
            }}
          />
        </FormField>
        <span className="text-label text-ink-muted">
          Pago total del mes: {formatBalance(basePayment + amount)}
        </span>
        <label className="flex min-h-control items-center gap-3 text-body">
          <input
            type="checkbox"
            className="size-5 accent-accent"
            checked={fromHereOn}
            onChange={(event) => setFromHereOn(event.target.checked)}
          />
          Mismo abono desde este mes en adelante
        </label>
      </form>
    </ModalLayout>
  );
}
