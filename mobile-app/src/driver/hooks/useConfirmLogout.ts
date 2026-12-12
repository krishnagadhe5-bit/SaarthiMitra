import { useCallback } from 'react';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Alert } from '../components/T';
import { confirmDialog } from '../components/ui';
import { useApp } from '../context/AppContext';
import { listPending, retryPending } from '../services/emergency';
import { requestTypeLabel } from '../utils/format';
import type { MainStackParams } from '../navigation/types';

/**
 * Confirmation before anything that ends the session (Log out, Delete local data).
 * Logging out deletes the requests saved on the phone, so when a request is NOT SENT the driver is told
 * that it will be lost and is offered "Send first".
 */
export function useConfirmLogout() {
  const { pendingEmergencies } = useApp();
  const navigation = useNavigation<NativeStackNavigationProp<MainStackParams>>();
  const count = pendingEmergencies.length;

  const sendFirst = useCallback(async () => {
    const sent = await retryPending();
    const left = await listPending();
    if (!left.length && sent.length) {
      Alert.alert('Request sent', `${requestTypeLabel(sent[0].type)} ${sent[0].publicId} was received. You can log out now.`);
      return;
    }
    // Still not delivered (no network, or older than 30 minutes and waiting for a fresh location).
    navigation.navigate('Tabs', { screen: 'Home' });
    Alert.alert('Still not sent', 'The request is still saved on this phone. On the Home screen use Retry, Send again with my current location, or Send by SMS. For danger to life call 112.');
  }, [navigation]);

  return useCallback((title: string, message: string, confirmText: string, action: () => void) => {
    if (!count) return confirmDialog(title, message, confirmText, action, true);
    Alert.alert(
      'Unsent SOS will be lost',
      'A request on this phone was NOT SENT. Nobody has received it. Logging out deletes it from this phone, and no mechanic will know you need help. Send first, or call 112.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Send first', onPress: sendFirst },
        { text: 'Log out anyway', style: 'destructive', onPress: action },
      ],
    );
  }, [count, sendFirst]);
}
