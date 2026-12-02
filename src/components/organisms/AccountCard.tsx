import type { ReactElement } from 'react';

import type { CreditCardStatus } from '../../domain/creditCard';
import { formatBalance, formatShortDate } from '../../domain/format';
import type { Account } from '../../domain/types';
import { Amount } from '../atoms/Amount';

interface AccountCardProps {
  account: Account;
  /** Only for the credit card: shown under its name. */
  credit?: CreditCardStatus;
  onSelect: () => void;
}

export function AccountCard({ account, credit, onSelect }: AccountCardProps): ReactElement {
  return (
    <button
      type="button"
      onClick={onSelect}
      className="flex w-full items-center justify-between gap-3 rounded-md bg-surface-1 px-4 py-[18px] text-left text-body active:bg-surface-2"
    >
      <span className="flex flex-col gap-1">
        <span>{account.name}</span>
        {credit && <CreditDetails credit={credit} />}
      </span>
      <Amount value={account.balance} type={account.balance < 0 ? 'expense' : 'neutral'} />
    </button>
  );
}

function CreditDetails({ credit }: { credit: CreditCardStatus }): ReactElement {
  const interest = credit.estimatedInterest
    ? ` + ~${formatBalance(credit.estimatedInterest)} int.`
    : '';
  return (
    <span className="flex flex-col text-label text-ink-muted">
      {credit.available !== null && <span>Disponible {formatBalance(credit.available)}</span>}
      {credit.dueAmount > 0 ? (
        <span className="text-expense">
          Pagar {formatBalance(credit.dueAmount)}
          {interest} antes del {formatShortDate(credit.dueDate)}
        </span>
      ) : (
        <span>Corte del {formatShortDate(credit.cutoff)} pagado</span>
      )}
      {credit.nextAmount > 0 && <span>Próximo corte {formatBalance(credit.nextAmount)}</span>}
    </span>
  );
}
