import React, { useEffect } from 'react';
import { Linking, StyleSheet, View } from 'react-native';
import { Text } from '../../components/T';
import { colors, font, spacing } from '../../constants/theme';
import { Button, Card, Notice, Screen, SectionHeader } from '../../components/ui';
import { EMERGENCY_HELPLINE } from '../../config/env';
import type { MainScreen } from '../../navigation/types';

const P = ({ children }: { children: React.ReactNode }) => <Text style={{ fontSize: 15, color: colors.text, lineHeight: 22, marginBottom: spacing.sm }}>{children}</Text>;

/** A policy section: a titled card. Text starting with "• " is shown as a bullet with a hanging indent. */
interface Section { title: string; lines: string[] }

function PolicySection({ section }: { section: Section }) {
  return (
    <Card style={st.section}>
      <Text style={st.title}>{section.title}</Text>
      {section.lines.map((line, i) => {
        const bullet = line.startsWith('• ');
        return (
          <View key={i} style={[st.row, i === section.lines.length - 1 && { marginBottom: 0 }]}>
            {bullet ? <Text style={st.dot}>•</Text> : null}
            <Text style={st.text}>{bullet ? line.slice(2) : line}</Text>
          </View>
        );
      })}
    </Card>
  );
}

const PRIVACY: Section[] = [
  {
    title: 'What we collect and why',
    lines: [
      '• Account details: your name, mobile number, email address, address, city, state and emergency contact. We use them to run your account, log you in with a code sent to your email and contact you about your requests.',
      '• Licence and truck details and the documents you upload (licence photos, RC, truck photo, profile photo), for verification by SaarthiMitra reviewers.',
      '• Service requests: the problem, photos you attach, your truck details and your location, so a mechanic can find and help you.',
      '• Location: collected only when you use location features, raise a request or turn on live location sharing. You can switch it off at any time in your phone’s settings for this app.',
      '• Fuel, journey and FASTag entries you type are kept on your phone. We do not read your real FASTag balance.',
      "• Technical data: your phone's notification token and when you were last active.",
    ],
  },
  {
    title: 'Who can see your data',
    lines: [
      '• When you send a request, available mechanics nearby see the problem, your photos, your truck model and your approximate area.',
      '• Only the mechanic who accepts it sees your name, phone number, truck number and exact location, for that request only. Other drivers never see your data.',
      '• Authorised SaarthiMitra staff see your profile, documents and requests to verify accounts, give support and resolve complaints.',
      '• Service providers that help us run the app may process data for us: hosting and file storage, push notifications (Firebase), map and place data (such as OpenStreetMap), usage analytics, an email delivery service (for verification codes) and, once connected, an SMS provider. They may use it only to provide those services.',
      '• We do not sell your personal data. We share it with authorities only where the law requires.',
    ],
  },
  {
    title: 'Mechanic and provider data',
    lines: [
      'Mechanics give us their name, phone, identity proof, garage details, photos and location. These are used for verification and to show the mechanic to drivers who need help nearby. They are handled under the same protections described here.',
    ],
  },
  {
    title: 'Your rights and Delete Account',
    lines: [
      'You can see and correct your details in Profile, and withdraw location permission in your phone’s settings.',
      'To delete your account go to Profile → Settings → Account Management → Delete Account. You confirm with a code sent to your email. Deletion is immediate and cannot be undone.',
      '• Deleted: your profile, licence and documents, trucks, photo, notifications, saved notification tokens and all logins.',
      '• Removed or anonymised: your name, phone and other personal details on past records. The same number can register again later.',
      "• Kept without your personal details: completed service requests, payments, support cases and audit entries, because other users' records and our legal and accounting duties depend on them. They are kept only as long as the law and our business records require.",
      'You cannot delete your account while a service request is in progress or a support case is open. Finish or resolve it first.',
      'You can also ask us to correct or delete data, or complain about how it is handled, through Help & support → Report a problem.',
    ],
  },
  {
    title: 'Security, children and changes',
    lines: [
      '• Security: email code login, protected login tokens, private file storage and access checks on every request. If a breach affects your data we will tell you and the authorities as the law requires.',
      '• Children: SaarthiMitra is for adults who hold a valid driving licence. It is not meant for children.',
      '• Changes: we may update this policy. The date above shows the latest version, and we will tell you in the app about important changes.',
      '• Contact and grievances: use Help & support → Report a problem in the app.',
    ],
  },
];

const TERMS: Section[] = [
  {
    title: 'About SaarthiMitra',
    lines: [
      'SaarthiMitra is a platform that connects truck drivers with independent mechanics, tyre shops and food places. Providers are independent businesses. SaarthiMitra does not guarantee their availability, price, speed or the quality of their work, and is not responsible for repairs, delays or damage.',
      'You must be an adult with a valid driving licence to use the driver app.',
    ],
  },
  {
    title: 'Your account',
    lines: [
      '• Give correct information and keep it up to date. Use one account per person.',
      '• Keep your verification codes private. You are responsible for what happens through your account.',
      '• We may suspend or block accounts that give false information, misuse the app or harm others.',
      '• You can delete your account at any time from Profile → Settings → Account Management. The Privacy policy explains what is deleted and what is kept.',
    ],
  },
  {
    title: 'Requests, payments and cancellation',
    lines: [
      '• Payments in this version are DEMO only. No money is collected through the app. You pay the mechanic directly, and the mechanic is responsible for the price, the invoice and any tax.',
      '• You can cancel a request until the assigned mechanic is within 1 km or has arrived. After that it can no longer be cancelled in the app. If the mechanic has not come, or asks you to cancel and pay outside SaarthiMitra, use Report a problem.',
      '• Agreeing a price or payment outside the app to avoid SaarthiMitra is not allowed.',
      '• Providers marked “Demo data” are test data and not real businesses.',
    ],
  },
  {
    title: 'Safety',
    lines: [
      'Do not use the app while driving. Stop safely first.',
      `SaarthiMitra is not an emergency medical or police service. In danger to life, call ${EMERGENCY_HELPLINE}.`,
    ],
  },
  {
    title: 'Your content and conduct',
    lines: ['Photos, reports and reviews you send must be true and your own, and must not be abusive or unlawful. We may remove content and act on accounts that break these rules.'],
  },
  {
    title: 'Liability, changes and disputes',
    lines: [
      '• Liability: to the extent the law allows, SaarthiMitra is not liable for loss caused by providers, by delays, or by the app being unavailable. Nothing here limits rights you have under law.',
      '• Changes: we may change these terms and will tell you in the app about important changes. Using the app after a change means you accept it.',
      '• Disputes: these terms are governed by the laws of India. For help or a dispute, first use Help & support → Report a problem.',
    ],
  },
];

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

  const isPrivacy = kind === 'privacy';
  return (
    <Screen edges={['left', 'right', 'bottom']} contentStyle={{ paddingBottom: spacing.xl }}>
      <Notice tone="warning" text={`Draft ${isPrivacy ? 'policy' : 'terms'} for the pilot. To be reviewed by a legal advisor before public launch.`} />
      <Text style={st.updated}>Last updated: 10 December 2026</Text>
      {(isPrivacy ? PRIVACY : TERMS).map((s) => <PolicySection key={s.title} section={s} />)}
    </Screen>
  );
}

const st = StyleSheet.create({
  updated: { fontSize: font.small, color: colors.textMuted, marginBottom: spacing.md },
  section: { marginBottom: spacing.md },
  title: { fontSize: font.body, fontWeight: '800', color: colors.primary, marginBottom: spacing.sm, paddingBottom: spacing.sm, borderBottomWidth: 1, borderBottomColor: colors.border },
  row: { flexDirection: 'row', alignItems: 'flex-start', marginBottom: spacing.sm },
  dot: { width: 16, fontSize: font.body, lineHeight: 22, color: colors.secondary, fontWeight: '800' },
  text: { flex: 1, fontSize: font.body, lineHeight: 22, color: colors.text },
});
