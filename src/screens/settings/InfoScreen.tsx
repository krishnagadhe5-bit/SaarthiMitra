import React, { useEffect } from 'react';
import { Linking } from 'react-native';
import { Text } from '../../components/T';
import { colors, spacing } from '../../constants/theme';
import { Button, Card, Notice, Screen, SectionHeader } from '../../components/ui';
import { EMERGENCY_HELPLINE } from '../../config/env';
import type { MainScreen } from '../../navigation/types';

const P = ({ children }: { children: React.ReactNode }) => <Text style={{ fontSize: 15, color: colors.text, lineHeight: 22, marginBottom: spacing.sm }}>{children}</Text>;

export function InfoScreen({ route, navigation }: MainScreen<'Info'>) {
  const { kind } = route.params;
  useEffect(() => {
    navigation.setOptions({ title: kind === 'help' ? 'Help & support' : kind === 'privacy' ? 'Privacy policy' : 'Terms and conditions' });
  }, [kind, navigation]);

  if (kind === 'help') {
    return (
      <Screen edges={['left', 'right', 'bottom']}>
        <Notice tone="danger" title="Danger to life?" text={`Call ${EMERGENCY_HELPLINE} (national emergency number) first.`} />
        <Button title={`Call ${EMERGENCY_HELPLINE}`} icon="phone" variant="danger" onPress={() => Linking.openURL(`tel:${EMERGENCY_HELPLINE}`)} />
        <SectionHeader title="How to get help" />
        <Card>
          <P>• Truck broke down: Home → Emergency SOS → choose problem → Send.</P>
          <P>• Tyre burst: Home → Tyre Burst → tyre size and count → choose fitting → Find tyre shops. Then call a shop to confirm it has stock.</P>
          <P>• No internet: your request is saved on the phone and marked NOT SENT. It is sent automatically when network returns. You can also send an SMS to your emergency contact.</P>
          <P>• Track your request in My Services. You get updates in Notifications.</P>
          <P>• Use the app only when the truck is stopped safely.</P>
        </Card>
        <Button title="Ask the assistant" icon="robot" variant="secondary" onPress={() => navigation.navigate('Assistant')} />
        <Button title="Report a problem" icon="alert-circle" variant="ghost" onPress={() => navigation.navigate('Report', {})} style={{ marginTop: spacing.sm }} />
      </Screen>
    );
  }
  if (kind === 'privacy') {
    return (
      <Screen edges={['left', 'right', 'bottom']}>
        <Notice tone="warning" text="Draft policy for the pilot. To be reviewed by a legal advisor before public launch." />
        <Card>
          <P>We collect: your name, mobile number, optional email, address, emergency contact, licence and truck details, documents you upload, and your location when you use location features or raise a request.</P>
          <P>Location: shared only with the mechanic or tyre shop handling your request, and only for that request. It is never shown to other drivers.</P>
          <P>Documents: stored privately on our server and only visible to you and authorised SaarthiMitra reviewers.</P>
          <P>Security: OTP login, encrypted token storage on your phone, access checks on every request.</P>
          <P>You can ask us to correct or delete your data by using Report a problem.</P>
        </Card>
      </Screen>
    );
  }
  return (
    <Screen edges={['left', 'right', 'bottom']}>
      <Notice tone="warning" text="Draft terms for the pilot. To be reviewed by a legal advisor before public launch." />
      <Card>
        <P>SaarthiMitra connects truck drivers with independent mechanics, tyre shops and food places. Providers are independent; SaarthiMitra does not guarantee their availability, price or work quality.</P>
        <P>Do not use the app while driving. Stop safely first.</P>
        <P>Providers marked “Demo data” are test data and not real businesses.</P>
        <P>Payments in this version are DEMO only. No money is collected through the app.</P>
        <P>SaarthiMitra is not an emergency medical or police service. In danger to life, call {EMERGENCY_HELPLINE}.</P>
      </Card>
    </Screen>
  );
}
