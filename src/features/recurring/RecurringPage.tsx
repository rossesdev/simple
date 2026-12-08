import { type ReactElement, type ReactNode, useState } from 'react';

import { Amount } from '../../components/atoms/Amount';
import { Button } from '../../components/atoms/Button';
import { RecurringRow } from '../../components/molecules/RecurringRow';
import { ApiKeyModal } from '../../components/organisms/ApiKeyModal';
import { ConfirmModal } from '../../components/organisms/ConfirmModal';
import { MicButton } from '../../components/organisms/MicButton';
import { MovementForm } from '../../components/organisms/MovementForm';
import { RecurringForm } from '../../components/organisms/RecurringForm';
import { MainLayout } from '../../components/templates/MainLayout';
import { movementRepository } from '../../db/movementRepository';
import { recurringRepository } from '../../db/recurringRepository';
import { ACCOUNT_NAMES } from '../../domain/accounts';
import {
  currentPeriod,
  draftFromRecurring,
  dueLabel,
  emptyRecurringDraft,
  type PendingPayment,
  paymentDraft,
  periodLabel,
  type RecurringDraft,
} from '../../domain/recurring';
import type { Recurring } from '../../domain/types';
import { checkDraft, type MovementDraft, type MovementInput } from '../../domain/validation';
import { useRecorder } from '../../hooks/useRecorder';
import { useRecurring } from '../../hooks/useRecurring';
import { useRecurringVoice } from '../../hooks/useRecurringVoice';
import { NOT_HEARD } from '../../hooks/useVoiceEntry';

interface RecurringPageProps {
  nav: ReactNode;
}

type OpenForm = { mode: 'create'; draft: RecurringDraft } | { mode: 'edit'; recurring: Recurring };

/** Paying one pending period: same confirm → optional edit flow as voice movements. */
interface Paying {
  pending: PendingPayment;
  draft: MovementDraft;
  isEditing: boolean;
}

const SAVE_ERROR = 'No se pudo guardar. Intenta otra vez.';

function pendingSubLine({ recurring, period, daysLeft }: PendingPayment): string {
  const isOld = period !== currentPeriod(recurring.frequency);
  return [
    isOld ? periodLabel(recurring.frequency, period) : '',
    dueLabel(daysLeft),
    ACCOUNT_NAMES[recurring.accountId],
  ]
    .filter(Boolean)
    .join(' · ');
}

export function RecurringPage({ nav }: RecurringPageProps): ReactElement {
  const status = useRecurring();
  const [form, setForm] = useState<OpenForm | null>(null);
  const [paying, setPaying] = useState<Paying | null>(null);
  const [notice, setNotice] = useState('');
  const voice = useRecurringVoice();
  const recorder = useRecorder((audio) => {
    if (!audio) {
      setNotice(NOT_HEARD);
      return;
    }
    void voice.submitAudio(audio);
  });
  const voiceError = voice.state.step === 'error' ? voice.state.message : '';
  const canRetry = voice.state.step === 'error' && voice.state.source !== undefined;
  const errorMessage = recorder.error || notice || voiceError;
  const isParsing = voice.state.step === 'transcribing' || voice.state.step === 'parsing';
  const isEmpty = status && status.pending.length === 0 && status.paid.length === 0;
  const paidTotal = status?.paid.reduce((sum, { movement }) => sum + movement.amount, 0) ?? 0;
  // Includes overdue periods from earlier months: everything still owed.
  const pendingTotal =
    status?.pending.reduce((sum, { recurring }) => sum + recurring.amount, 0) ?? 0;

  async function pay(input: MovementDraft | MovementInput): Promise<void> {
    if (!paying) return;
    const { recurring, period } = paying.pending;
    await movementRepository.createPayment(input, { recurringId: recurring.id ?? -1, period });
    setPaying(null);
  }

  function dismissErrors(): void {
    setNotice('');
    recorder.clearError();
    voice.cancel();
  }

  return (
    <MainLayout
      nav={nav}
      action={
        <MicButton
          isRecording={recorder.isRecording}
          isLoading={isParsing}
          label="Grabar fijo"
          onToggle={() => {
            if (isParsing) return;
            dismissErrors();
            recorder.toggle();
          }}
        />
      }
    >
      {recorder.isRecording || isParsing ? (
        <section className="flex flex-col gap-8" aria-live="polite">
          <h1 className="text-title font-medium">
            {recorder.isRecording ? 'Escuchando…' : 'Entendiendo…'}
          </h1>
          <p className="text-transcript text-ink-muted">
            {voice.state.step === 'parsing'
              ? voice.state.transcript
              : 'Di algo como “Netflix 45 mil cada 15 con Nequi”'}
          </p>
        </section>
      ) : (
        <>
          <header className="flex items-center justify-between gap-4">
            <h1 className="text-title font-medium">Fijos</h1>
            <Button
              className="h-11"
              onClick={() => setForm({ mode: 'create', draft: emptyRecurringDraft() })}
            >
              Agregar
            </Button>
          </header>

          {status && !isEmpty && (
            <div className="mt-4 flex gap-6">
              <span className="flex flex-col gap-1">
                <span className="text-caption text-ink-muted uppercase">Pagado</span>
                <Amount value={paidTotal} type="balance" size="sm" />
              </span>
              <span className="flex flex-col gap-1">
                <span className="text-caption text-ink-muted uppercase">Por pagar</span>
                <Amount value={pendingTotal} type="balance" size="sm" />
              </span>
            </div>
          )}

          {isEmpty && (
            <p className="py-8 text-center text-label text-ink-muted">
              Sin fijos. Agrega tus suscripciones y compras de cada mes.
            </p>
          )}

          {status && status.pending.length > 0 && (
            <section className="mt-6 flex flex-col gap-2">
              <h2 className="text-caption text-ink-muted uppercase">Por pagar</h2>
              {status.pending.map((pending) => (
                <RecurringRow
                  key={`${pending.recurring.id}:${pending.period}`}
                  name={pending.recurring.name}
                  description={pending.recurring.description}
                  amount={pending.recurring.amount}
                  subLine={pendingSubLine(pending)}
                  isOverdue={pending.daysLeft < 0}
                  onPay={() =>
                    setPaying({
                      pending,
                      draft: paymentDraft(pending.recurring, pending.period),
                      isEditing: false,
                    })
                  }
                  onSelect={() => setForm({ mode: 'edit', recurring: pending.recurring })}
                />
              ))}
            </section>
          )}

          {status && status.paid.length > 0 && (
            <section className="mt-6 flex flex-col gap-2">
              <h2 className="text-caption text-ink-muted uppercase">Pagados este mes</h2>
              {status.paid.map(({ recurring, movement }) => (
                <RecurringRow
                  key={recurring.id}
                  name={recurring.name}
                  description={recurring.description}
                  amount={movement.amount}
                  subLine={`Pagado · ${ACCOUNT_NAMES[movement.accountId]}`}
                  onSelect={() => setForm({ mode: 'edit', recurring })}
                />
              ))}
            </section>
          )}
        </>
      )}

      {errorMessage && !recorder.isRecording && (
        <div className="fixed inset-x-6 bottom-48 flex flex-col gap-3 rounded-md bg-surface-2 p-4">
          <span className="text-label text-danger">{errorMessage}</span>
          <div className="flex gap-3 [&>*]:h-11 [&>*]:flex-1">
            <Button
              onClick={() => {
                dismissErrors();
                setForm({ mode: 'create', draft: emptyRecurringDraft() });
              }}
            >
              Escribir
            </Button>
            {canRetry && (
              <Button variant="primary" onClick={() => void voice.retry()}>
                Reintentar
              </Button>
            )}
          </div>
        </div>
      )}

      {voice.state.step === 'invalid-key' && <ApiKeyModal onSubmit={voice.submitApiKey} />}
      {voice.state.step === 'form' && (
        <RecurringForm
          mode="create"
          initial={voice.state.draft}
          onSubmit={async (input) => {
            await recurringRepository.create(input);
            voice.cancel();
          }}
          onCancel={voice.cancel}
        />
      )}

      {form?.mode === 'create' && (
        <RecurringForm
          mode="create"
          initial={form.draft}
          onSubmit={async (input) => {
            await recurringRepository.create(input);
            setForm(null);
          }}
          onCancel={() => setForm(null)}
        />
      )}
      {form?.mode === 'edit' && form.recurring.id !== undefined && (
        <RecurringForm
          key={form.recurring.id}
          mode="edit"
          initial={draftFromRecurring(form.recurring)}
          onSubmit={async (input) => {
            await recurringRepository.update(form.recurring.id ?? -1, input);
            setForm(null);
          }}
          onDelete={async () => {
            await recurringRepository.disable(form.recurring.id ?? -1);
            setForm(null);
          }}
          onCancel={() => setForm(null)}
        />
      )}

      {paying && !paying.isEditing && (
        <ConfirmModal
          items={[checkDraft(paying.draft)]}
          onSave={() =>
            void pay(paying.draft).catch(() => {
              setPaying(null);
              setNotice(SAVE_ERROR);
            })
          }
          onEdit={() => setPaying({ ...paying, isEditing: true })}
          onClose={() => setPaying(null)}
        />
      )}
      {paying?.isEditing && (
        <MovementForm
          mode="create"
          initial={paying.draft}
          onSubmit={pay}
          onCancel={() => setPaying({ ...paying, isEditing: false })}
        />
      )}
    </MainLayout>
  );
}
