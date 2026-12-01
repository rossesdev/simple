import type { ReactElement } from 'react';

import type { DebtRow } from '../../domain/debt';
import { formatAmount, formatBalance, formatMonth } from '../../domain/format';
import { Amount } from '../atoms/Amount';

interface DebtPeriodRowProps {
  row: DebtRow;
  isCurrent: boolean;
  /** Plan rows open the extra payment editor. */
  onSelect?: () => void;
}

/** One billing period: payment and what it covered. Plan rows are muted and tagged. */
export function DebtPeriodRow({ row, isCurrent, onSelect }: DebtPeriodRowProps): ReactElement {
  const isPlan = row.source === 'plan';
  const Tag = onSelect ? 'button' : 'div';
  return (
    <Tag
      {...(onSelect && { type: 'button', onClick: onSelect })}
      aria-current={isCurrent ? 'date' : undefined}
      className={`flex w-full items-center justify-between gap-4 rounded-md bg-surface-1 px-4 py-3 text-left active:bg-surface-2 ${
        isCurrent ? 'ring-1 ring-accent' : ''
      } ${isPlan ? 'text-ink-muted' : ''}`}
    >
      <span className="flex min-w-0 flex-col gap-1">
        <span className="flex items-center gap-2 text-body">
          {formatMonth(row.period)}
          {isPlan && (
            <span className="rounded-md bg-surface-2 px-1.5 text-caption text-ink-muted">plan</span>
          )}
        </span>
        <span className="text-caption text-ink-muted">
          Interés {formatAmount(row.interest)} · Seguros {formatAmount(row.insurance)} · Capital{' '}
          {formatAmount(row.toCapital)}
        </span>
      </span>
      <span className="flex shrink-0 flex-col items-end gap-1">
        {isPlan ? (
          <span className="font-mono text-amount-md">{formatAmount(row.payment)}</span>
        ) : (
          <Amount value={row.payment} type="neutral" />
        )}
        <span className="font-mono text-caption text-ink-muted">
          {formatBalance(row.endBalance)}
        </span>
      </span>
    </Tag>
  );
}
