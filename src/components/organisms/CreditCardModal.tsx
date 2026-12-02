import { type FormEvent, type ReactElement, useState } from 'react';

import { formatBalanceText, parseAmountText, parseBalanceText } from '../../domain/draft';
import { formatAmount } from '../../domain/format';
import type { Account } from '../../domain/types';
import { Button } from '../atoms/Button';
import { Input } from '../atoms/Input';
import { FormField } from '../molecules/FormField';
import { ModalLayout } from '../templates/ModalLayout';

export interface CreditCardValues {
  balance: number;
  creditLimit: number | null;
  /** Fraction, 0.0189 for 1,89 %. */
  monthlyRate: number | null;
}

interface CreditCardModalProps {
  account: Account;
  onSubmit: (values: CreditCardValues) => Promise<void>;
  onCancel: () => void;
}

const FORM_ID = 'credit-card-form';

/** "1,89" or "1.89" → 0.0189; null when empty; NaN when not a number. */
function parseRate(text: string): number | null {
  if (!text.trim()) return null;
  return Number(text.replace(',', '.')) / 100;
}

/** Balance, limit and monthly rate of the credit card. */
export function CreditCardModal({
  account,
  onSubmit,
  onCancel,
}: CreditCardModalProps): ReactElement {
  const [balanceText, setBalanceText] = useState(formatBalanceText(String(account.balance)));
  const [limitText, setLimitText] = useState(
    account.creditLimit ? formatAmount(account.creditLimit) : '',
  );
  const [rateText, setRateText] = useState(
    account.monthlyRate === undefined
      ? ''
      : String(+(account.monthlyRate * 100).toFixed(4)).replace('.', ','),
  );
  const [errors, setErrors] = useState<{ balance?: string; rate?: string; form?: string }>({});

  async function handleSubmit(event: FormEvent): Promise<void> {
    event.preventDefault();
    const balance = parseBalanceText(balanceText);
    const creditLimit = parseAmountText(limitText) || null;
    const monthlyRate = parseRate(rateText);
    const next = {
      ...(balance === null ? { balance: 'Falta el saldo' } : {}),
      ...(monthlyRate !== null && !(monthlyRate >= 0 && monthlyRate < 1)
        ? { rate: 'Tasa inválida' }
        : {}),
    };
    setErrors(next);
    if (balance === null || next.rate) return;
    try {
      await onSubmit({ balance, creditLimit, monthlyRate });
    } catch {
      setErrors({ form: 'No se pudo guardar. Intenta otra vez.' });
    }
  }

  return (
    <ModalLayout
      title={account.name}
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
        <FormField label="Saldo (negativo es lo que debes)" error={errors.balance}>
          <Input
            inputMode="numeric"
            autoComplete="off"
            hasError={Boolean(errors.balance)}
            className="font-mono"
            value={balanceText}
            onChange={(event) => setBalanceText(formatBalanceText(event.target.value))}
          />
        </FormField>
        <FormField label="Cupo">
          <Input
            inputMode="numeric"
            autoComplete="off"
            className="font-mono"
            value={limitText}
            onChange={(event) => {
              const amount = parseAmountText(event.target.value);
              setLimitText(amount ? formatAmount(amount) : '');
            }}
          />
        </FormField>
        <FormField
          label="Tasa mensual % (opcional, para estimar intereses)"
          error={errors.rate ?? errors.form}
        >
          <Input
            inputMode="decimal"
            autoComplete="off"
            hasError={Boolean(errors.rate)}
            className="font-mono"
            placeholder="1,89"
            value={rateText}
            onChange={(event) => setRateText(event.target.value)}
          />
        </FormField>
      </form>
    </ModalLayout>
  );
}
