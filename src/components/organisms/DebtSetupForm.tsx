import { type FormEvent, type ReactElement, useState } from 'react';

import {
  type DebtSettings,
  type DebtSettingsErrors,
  type DebtSettingsText,
  debtSettingsText,
  parseDebtSettings,
} from '../../domain/debt';
import { parseAmountText } from '../../domain/draft';
import { formatAmount } from '../../domain/format';
import { Button } from '../atoms/Button';
import { Input } from '../atoms/Input';
import { FormField } from '../molecules/FormField';
import { ModalLayout } from '../templates/ModalLayout';

interface DebtSetupFormProps {
  debt: DebtSettings;
  onSubmit: (settings: DebtSettings) => Promise<void>;
  onCancel: () => void;
}

const FORM_ID = 'debt-setup-form';

type FieldKind = 'text' | 'amount' | 'percent' | 'day';

const FIELDS: { key: keyof DebtSettings; label: string; kind: FieldKind }[] = [
  { key: 'name', label: 'Nombre', kind: 'text' },
  { key: 'annualRateEA', label: 'Tasa cobrada (% E.A.)', kind: 'percent' },
  { key: 'monthlyPayment', label: 'Cuota obligatoria', kind: 'amount' },
  { key: 'fixedExtra', label: 'Abono fijo mensual', kind: 'amount' },
  { key: 'lifeInsuranceRate', label: 'Seguro de vida (% sobre saldo + interés)', kind: 'percent' },
  { key: 'fixedInsurance', label: 'Seguro de incendio y terremoto (por mes)', kind: 'amount' },
  { key: 'cutoffDay', label: 'Día de corte', kind: 'day' },
];

const INPUT_MODE: Record<FieldKind, 'text' | 'numeric' | 'decimal'> = {
  text: 'text',
  amount: 'numeric',
  percent: 'decimal',
  day: 'numeric',
};

/** Loan terms from the bank statement. The balance is changed with "Ajustar saldo". */
export function DebtSetupForm({ debt, onSubmit, onCancel }: DebtSetupFormProps): ReactElement {
  const [text, setText] = useState<DebtSettingsText>(() => debtSettingsText(debt));
  const [errors, setErrors] = useState<DebtSettingsErrors>({});
  const [saveError, setSaveError] = useState('');

  function update(key: keyof DebtSettings, kind: FieldKind, value: string): void {
    const amount = parseAmountText(value);
    setText((previous) => ({
      ...previous,
      [key]: kind === 'amount' ? (/\d/.test(value) ? formatAmount(amount) : '') : value,
    }));
    setErrors((previous) => ({ ...previous, [key]: undefined }));
  }

  async function handleSubmit(event: FormEvent): Promise<void> {
    event.preventDefault();
    const result = parseDebtSettings(text);
    if (!result.success) {
      setErrors(result.errors);
      return;
    }
    try {
      await onSubmit(result.data);
    } catch {
      setSaveError('No se pudo guardar. Intenta otra vez.');
    }
  }

  return (
    <ModalLayout
      title="Datos del crédito"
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
        {FIELDS.map(({ key, label, kind }) => (
          <FormField key={key} label={label} error={errors[key]}>
            <Input
              inputMode={INPUT_MODE[kind]}
              autoComplete="off"
              hasError={Boolean(errors[key])}
              className={kind === 'text' ? '' : 'font-mono'}
              value={text[key]}
              onChange={(event) => update(key, kind, event.target.value)}
            />
          </FormField>
        ))}
        {saveError && <span className="text-label text-danger">{saveError}</span>}
      </form>
    </ModalLayout>
  );
}
