import { type ReactElement, type ReactNode, useState } from 'react';

import { Amount } from '../../components/atoms/Amount';
import { Button } from '../../components/atoms/Button';
import { DebtPeriodRow } from '../../components/molecules/DebtPeriodRow';
import { AccountBalanceModal } from '../../components/organisms/AccountBalanceModal';
import { DebtSetupForm } from '../../components/organisms/DebtSetupForm';
import { PlannedExtraModal } from '../../components/organisms/PlannedExtraModal';
import { MainLayout } from '../../components/templates/MainLayout';
import { debtRepository } from '../../db/debtRepository';
import { today } from '../../domain/dateRule';
import { type DebtView, lastCutoffDate, periodsForSameExtra } from '../../domain/debt';
import { formatDate, formatMonth } from '../../domain/format';
import { useDebt } from '../../hooks/useDebt';

interface DebtPageProps {
  nav: ReactNode;
}

function payoffLine({ projection, monthsLeft }: DebtView): string {
  if (!projection.payoffPeriod) return 'No termina con este plan';
  if (monthsLeft === 0) return 'Pagada';
  const left = monthsLeft === 1 ? 'falta 1 mes' : `faltan ${monthsLeft} meses`;
  return `Terminas en ${formatMonth(projection.payoffPeriod)} · ${left}`;
}

function Stat({ label, value }: { label: string; value: number }): ReactElement {
  return (
    <div className="flex flex-col gap-1 rounded-md bg-surface-1 px-4 py-3">
      <span className="text-caption text-ink-muted">{label}</span>
      <Amount value={value} type="balance" size="sm" />
    </div>
  );
}

/** The statement balance sits at the latest period close; the projection restarts there. */
function AdjustDebtBalance({ view, onDone }: { view: DebtView; onDone: () => void }): ReactElement {
  const date = lastCutoffDate(today(), view.debt.cutoffDay);
  return (
    <AccountBalanceModal
      title="Ajustar saldo"
      label={`Saldo del extracto al ${formatDate(date)}`}
      balance={view.currentBalance}
      onSubmit={async (balance) => {
        await debtRepository.adjustBalance(view.debt.id ?? -1, date, balance);
        onDone();
      }}
      onCancel={onDone}
    />
  );
}

export function DebtPage({ nav }: DebtPageProps): ReactElement {
  const view = useDebt();
  const [editingPeriod, setEditingPeriod] = useState<string | null>(null);
  const [isAdjusting, setIsAdjusting] = useState(false);
  const [isConfiguring, setIsConfiguring] = useState(false);
  const percent = view ? Math.round(view.progress * 100) : 0;

  return (
    <MainLayout nav={nav}>
      <header className="flex items-center justify-between gap-4">
        <h1 className="text-title font-medium">Deuda</h1>
        {view && (
          <Button className="h-11" onClick={() => setIsConfiguring(true)}>
            Datos
          </Button>
        )}
      </header>
      {view === null && (
        <p className="py-8 text-center text-label text-ink-muted">No hay deuda configurada.</p>
      )}
      {view && (
        <>
          <section className="mt-6 flex flex-col gap-2" aria-live="polite">
            <span className="text-label text-ink-muted">{view.debt.name}</span>
            <button
              type="button"
              aria-label="Ajustar saldo"
              onClick={() => setIsAdjusting(true)}
              className="self-start rounded-md text-left active:bg-surface-1"
            >
              <Amount value={view.currentBalance} type="balance" size="xl" />
            </button>
            <span className="text-label text-ink-muted">{payoffLine(view)}</span>
            {view.projection.growing && (
              <span className="text-label text-danger">
                Algún mes el pago no cubre intereses y seguros: la deuda crece.
              </span>
            )}
          </section>

          <div className="mt-6 flex flex-col gap-2">
            <div
              role="progressbar"
              aria-label="Pagado"
              aria-valuenow={percent}
              aria-valuemin={0}
              aria-valuemax={100}
              className="h-2 overflow-hidden rounded-md bg-surface-2"
            >
              <div className="h-full bg-accent" style={{ width: `${percent}%` }} />
            </div>
            <span className="text-caption text-ink-muted">{percent} % pagado</span>
          </div>

          <div className="mt-6 grid grid-cols-2 gap-2">
            <Stat label="Intereses pagados" value={view.interestPaid} />
            <Stat label="Intereses por pagar" value={view.interestPending} />
            <Stat label="Seguros pagados" value={view.insurancePaid} />
            <Stat label="Seguros por pagar" value={view.insurancePending} />
          </div>

          <section className="mt-8 flex flex-col gap-2">
            <h2 className="text-caption text-ink-muted uppercase">Mes a mes</h2>
            {view.projection.rows.map((row) => (
              <DebtPeriodRow
                key={row.period}
                row={row}
                isCurrent={row.period === view.currentPeriod}
                onSelect={row.source === 'plan' ? () => setEditingPeriod(row.period) : undefined}
              />
            ))}
          </section>

          {editingPeriod && view.debt.id !== undefined && (
            <PlannedExtraModal
              key={editingPeriod}
              period={editingPeriod}
              basePayment={view.debt.monthlyPayment + view.debt.fixedExtra}
              extra={view.plannedExtra[editingPeriod] ?? 0}
              onSubmit={async (extra, fromHereOn) => {
                const debtId = view.debt.id ?? -1;
                if (fromHereOn) {
                  await debtRepository.replacePlannedExtrasFrom(
                    debtId,
                    editingPeriod,
                    periodsForSameExtra(view, editingPeriod, extra),
                    extra,
                  );
                } else {
                  await debtRepository.setPlannedExtra(debtId, editingPeriod, extra);
                }
                setEditingPeriod(null);
              }}
              onCancel={() => setEditingPeriod(null)}
            />
          )}

          {isAdjusting && <AdjustDebtBalance view={view} onDone={() => setIsAdjusting(false)} />}

          {isConfiguring && (
            <DebtSetupForm
              debt={view.debt}
              onSubmit={async (settings) => {
                await debtRepository.updateSettings(view.debt.id ?? -1, settings);
                setIsConfiguring(false);
              }}
              onCancel={() => setIsConfiguring(false)}
            />
          )}
        </>
      )}
    </MainLayout>
  );
}
