import { type FormEvent, type ReactElement, useState } from 'react';

import { ACCOUNT_IDS, ACCOUNT_NAMES } from '../../domain/accounts';
import { categoriesForType, categoryLabel } from '../../domain/categories';
import { parseAmountText } from '../../domain/draft';
import { formatAmount } from '../../domain/format';
import {
  type RecurringDraft,
  type RecurringFieldErrors,
  type RecurringInput,
  validateRecurringInput,
} from '../../domain/recurring';
import { Button } from '../atoms/Button';
import { Input } from '../atoms/Input';
import { Select } from '../atoms/Select';
import { FormField } from '../molecules/FormField';
import { ModalLayout } from '../templates/ModalLayout';

interface RecurringFormProps {
  mode: 'create' | 'edit';
  initial: RecurringDraft;
  onSubmit: (input: RecurringInput) => Promise<void>;
  onCancel: () => void;
  /** Edit only: soft delete. */
  onDelete?: () => Promise<void>;
}

const FORM_ID = 'recurring-form';

const CATEGORY_OPTIONS = categoriesForType('expense').map((id) => ({
  value: id,
  label: categoryLabel('expense', id),
}));
const ACCOUNT_OPTIONS = ACCOUNT_IDS.map((id) => ({ value: id, label: ACCOUNT_NAMES[id] }));
const DAY_OPTIONS = Array.from({ length: 31 }, (_, index) => ({
  value: String(index + 1),
  label: `Día ${index + 1}`,
}));

export function RecurringForm({
  mode,
  initial,
  onSubmit,
  onCancel,
  onDelete,
}: RecurringFormProps): ReactElement {
  const [draft, setDraft] = useState<RecurringDraft>(initial);
  const [errors, setErrors] = useState<RecurringFieldErrors>({});
  const [saveError, setSaveError] = useState('');
  const [isConfirmingDelete, setIsConfirmingDelete] = useState(false);

  function update(changes: Partial<RecurringDraft>): void {
    setDraft({ ...draft, ...changes });
    const touched = Object.keys(changes);
    setErrors(
      Object.fromEntries(Object.entries(errors).filter(([field]) => !touched.includes(field))),
    );
  }

  async function handleSubmit(event: FormEvent): Promise<void> {
    event.preventDefault();
    const result = validateRecurringInput(draft);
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

  async function handleDelete(): Promise<void> {
    if (!isConfirmingDelete) {
      setIsConfirmingDelete(true);
      return;
    }
    try {
      await onDelete?.();
    } catch {
      setSaveError('No se pudo eliminar. Intenta otra vez.');
    }
  }

  return (
    <ModalLayout
      title={mode === 'create' ? 'Nuevo fijo' : 'Editar fijo'}
      onClose={onCancel}
      actions={
        <>
          {mode === 'edit' && onDelete ? (
            <Button onClick={handleDelete}>{isConfirmingDelete ? '¿Eliminar?' : 'Eliminar'}</Button>
          ) : (
            <Button onClick={onCancel}>Cancelar</Button>
          )}
          <Button variant="primary" type="submit" form={FORM_ID}>
            Guardar
          </Button>
        </>
      }
    >
      <form id={FORM_ID} noValidate onSubmit={handleSubmit} className="flex flex-col gap-3">
        <FormField label="Nombre" error={errors.name}>
          <Input
            autoComplete="off"
            maxLength={60}
            hasError={Boolean(errors.name)}
            value={draft.name}
            onChange={(event) => update({ name: event.target.value })}
          />
        </FormField>

        <FormField label="Descripción" error={errors.description}>
          <Input
            autoComplete="off"
            maxLength={200}
            placeholder="Opcional"
            hasError={Boolean(errors.description)}
            value={draft.description}
            onChange={(event) => update({ description: event.target.value })}
          />
        </FormField>

        <FormField label="Monto" error={errors.amount}>
          <Input
            inputMode="numeric"
            autoComplete="off"
            placeholder="0"
            hasError={Boolean(errors.amount)}
            className="font-mono"
            value={draft.amount > 0 ? formatAmount(draft.amount) : ''}
            onChange={(event) => update({ amount: parseAmountText(event.target.value) })}
          />
        </FormField>

        <FormField label="Categoría" error={errors.category}>
          <Select
            options={CATEGORY_OPTIONS}
            placeholder="Elige una categoría"
            hasError={Boolean(errors.category)}
            value={draft.category ?? ''}
            onChange={(event) => update({ category: event.target.value || null })}
          />
        </FormField>

        <FormField label="Cuenta" error={errors.accountId}>
          <Select
            options={ACCOUNT_OPTIONS}
            hasError={Boolean(errors.accountId)}
            value={draft.accountId}
            onChange={(event) => update({ accountId: event.target.value })}
          />
        </FormField>

        <FormField label="Vence cada mes el" error={errors.dueDay}>
          <Select
            options={DAY_OPTIONS}
            placeholder="Elige el día"
            hasError={Boolean(errors.dueDay)}
            value={draft.dueDay === null ? '' : String(draft.dueDay)}
            onChange={(event) =>
              update({ dueDay: event.target.value ? Number(event.target.value) : null })
            }
          />
        </FormField>

        {saveError && <p className="text-label text-danger">{saveError}</p>}
      </form>
    </ModalLayout>
  );
}
