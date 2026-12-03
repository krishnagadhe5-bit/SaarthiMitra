import { useCallback, useState } from 'react';
import { Alert } from '../components/T';
import { confirmDialog } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { removePending, retryPending, sendSmsFallback, type PendingEmergency } from '../services/emergency';
import { requestTypeLabel } from '../utils/format';
import type { ServiceRequest } from '../types';

/**
 * Actions for requests that are saved on the phone but were never delivered.
 * Shared by the Home alert and My Services → Pending.
 */
export function usePendingActions(onSent: (r: ServiceRequest) => void, onChanged?: () => void) {
  const { profile } = useAuth();
  const [retrying, setRetrying] = useState(false);

  const retry = useCallback(async () => {
    setRetrying(true);
    const sent = await retryPending();
    setRetrying(false);
    if (sent.length) {
      Alert.alert('Request sent', `${requestTypeLabel(sent[0].type)} ${sent[0].publicId} was received.`);
      onSent(sent[0]);
    } else {
      Alert.alert('Still not sent', 'The request is still saved on this phone. Nothing has been delivered. If it is urgent, send it by SMS or call 112.');
    }
  }, [onSent]);

  const actionsFor = useCallback((p: PendingEmergency) => ({
    retrying,
    onRetry: retry,
    onSms: () => { sendSmsFallback(p, profile); },
    onDiscard: () => confirmDialog(
      'Discard request?',
      'This request was never received by anyone. Discard it only if you no longer need help.',
      'Discard',
      () => { removePending(p.localId).then(() => onChanged?.()); },
      true,
    ),
  }), [retrying, retry, profile, onChanged]);

  return { retrying, retry, actionsFor };
}
