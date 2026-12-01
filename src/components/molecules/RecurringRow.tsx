import { IconCircle, IconCircleCheckFilled } from '@tabler/icons-react';
import type { ReactElement } from 'react';

import { Amount } from '../atoms/Amount';

interface RecurringRowProps {
  name: string;
  description?: string;
  amount: number;
  subLine: string;
  /** Overdue sub line shown in danger. */
  isOverdue?: boolean;
  /** Pending rows get a check button; paid rows show a fixed check (a payment can't be undone). */
  onPay?: () => void;
  onSelect: () => void;
}

export function RecurringRow({
  name,
  description,
  amount,
  subLine,
  isOverdue = false,
  onPay,
  onSelect,
}: RecurringRowProps): ReactElement {
  return (
    <div className="flex items-center rounded-md bg-surface-1">
      {onPay ? (
        <button
          type="button"
          aria-label={`Pagar ${name}`}
          onClick={onPay}
          className="flex min-h-control items-center pr-1 pl-4 text-ink-muted active:text-accent"
        >
          <IconCircle size={26} stroke={1.75} aria-hidden />
        </button>
      ) : (
        <span className="flex min-h-control items-center pr-1 pl-4 text-accent" aria-label="Pagado">
          <IconCircleCheckFilled size={26} aria-hidden />
        </span>
      )}
      <button
        type="button"
        onClick={onSelect}
        className="flex min-w-0 flex-1 items-center justify-between gap-4 rounded-md py-3.5 pr-4 pl-3 text-left active:bg-surface-2"
      >
        <span className="flex min-w-0 flex-col gap-1">
          <span className="truncate text-body">{name}</span>
          {description && <span className="truncate text-label text-ink-muted">{description}</span>}
          <span className={`truncate text-label ${isOverdue ? 'text-danger' : 'text-ink-muted'}`}>
            {subLine}
          </span>
        </span>
        <Amount value={amount} type="expense" />
      </button>
    </div>
  );
}
