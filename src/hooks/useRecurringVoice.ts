import { useState } from 'react';

import { settingsRepository } from '../db/settingsRepository';
import type { RecurringDraft } from '../domain/recurring';
import { AiError, type AiService, groqService } from '../services/groq';
import {
  ERROR_MESSAGES,
  type Failure,
  isInvalidKey,
  NOT_HEARD,
  type VoiceSource,
} from './useVoiceEntry';

export type RecurringVoiceStep =
  | { step: 'idle' }
  | { step: 'transcribing' }
  | { step: 'parsing'; transcript: string }
  /** The parsed purchase, shown in the form to confirm or fix before saving. */
  | { step: 'form'; draft: RecurringDraft }
  /** No source: nothing worth retrying (e.g. silence). */
  | { step: 'error'; message: string; source?: VoiceSource }
  | { step: 'invalid-key'; source: VoiceSource };

export interface RecurringVoice {
  state: RecurringVoiceStep;
  submitAudio: (audio: Blob) => Promise<void>;
  retry: () => Promise<void>;
  /** Rejects with a message while Groq refuses the new key. */
  submitApiKey: (apiKey: string) => Promise<void>;
  cancel: () => void;
}

/** Voice on the recurring tab: one sentence → a recurring purchase to create. */
export function useRecurringVoice(ai: AiService = groqService): RecurringVoice {
  const [state, setState] = useState<RecurringVoiceStep>({ step: 'idle' });

  function showError({ source, error }: Failure): void {
    if (isInvalidKey(error)) {
      setState({ step: 'invalid-key', source });
      return;
    }
    const message = error instanceof AiError ? ERROR_MESSAGES[error.kind] : ERROR_MESSAGES.unknown;
    setState({ step: 'error', message, source });
  }

  /** Same steps as the movements voice flow, ending in the form. `isQuiet` skips progress steps. */
  async function run(
    source: VoiceSource,
    apiKey: string,
    isQuiet = false,
  ): Promise<Failure | null> {
    let current = source;
    try {
      if ('audio' in current) {
        if (!isQuiet) setState({ step: 'transcribing' });
        const transcript = await ai.transcribe(current.audio, apiKey);
        if (!transcript) {
          setState({ step: 'error', message: NOT_HEARD });
          return null;
        }
        current = { transcript };
      }
      const { transcript } = current;
      if (!isQuiet) setState({ step: 'parsing', transcript });
      setState({ step: 'form', draft: await ai.parseRecurring(transcript, apiKey) });
      return null;
    } catch (error) {
      return { source: current, error };
    }
  }

  async function submit(source: VoiceSource): Promise<void> {
    const failure = await run(source, (await settingsRepository.getApiKey()) ?? '');
    if (failure) showError(failure);
  }

  return {
    state,
    submitAudio: (audio) => submit({ audio }),

    async retry() {
      if (state.step === 'error' && state.source) await submit(state.source);
    },

    async submitApiKey(apiKey) {
      if (state.step !== 'invalid-key') return;
      const failure = await run(state.source, apiKey, true);
      if (failure && isInvalidKey(failure.error)) {
        throw new Error('Groq rechazó esta key. Revisa que esté completa.', {
          cause: failure.error,
        });
      }
      // The key works; any other failure (quota, network) is shown as usual.
      await settingsRepository.setApiKey(apiKey);
      if (failure) showError(failure);
    },

    cancel() {
      setState({ step: 'idle' });
    },
  };
}
