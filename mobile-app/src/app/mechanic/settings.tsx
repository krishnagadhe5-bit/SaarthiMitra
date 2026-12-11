import { useState } from "react";
import { Text, View } from "react-native";
import { Stack as RouterStack, useLocalSearchParams } from "expo-router";
import { useAuth } from "../../mechanic/context/Auth";
import { useToast } from "../../mechanic/context/Toast";
import * as api from "../../mechanic/lib/api";
import { registerForPush, unregisterFromPush } from "../../mechanic/lib/push";
import type { Settings } from "../../mechanic/types";
import { Body, Button, Card, H2, Screen, Stack, SwitchRow } from "../../mechanic/components/ui";
import { colors, space } from "../../mechanic/theme";

const FAQ: [string, string][] = [
  ["When can I start receiving requests?", "After our team approves your documents. Then switch to Available on your dashboard."],
  ["Why can't I see any requests?", "Check that you are Available, and that your maximum travel distance covers the area. Requests beyond that distance are hidden."],
  ["When do I get paid?", "The driver pays you directly (cash or UPI) outside this app. When SaarthiMitra staff record that payment, the job shows Payment received and the amount counts in your earnings. Until then it shows Payment not recorded yet, even if the driver has confirmed and rated the job."],
  ["What about tyre burst calls?", "Tyre requests from drivers near you appear with your other requests. The details show the tyre size, how many are needed and whether fitting help is wanted."],
  ["I made a mistake in my profile", "Open My Profile and edit any section. If your verification was rejected, use Update my details on the status page."],
];

export default function SettingsScreen() {
  const { me, setMe, logout } = useAuth();
  const toast = useToast();
  const [open, setOpen] = useState<number | null>(null);
  // Opened from Profile with ?section=notifications or ?section=help to show just that part; no param shows everything as before.
  const { section } = useLocalSearchParams<{ section?: "notifications" | "help" }>();
  const showNotify = section !== "help";
  const showHelp = section !== "notifications";
  if (!me) return null;

  const setting = async (k: keyof Settings, v: boolean) => {
    try {
      if (k === "notifyPush" && v) {
        // permission is requested only now, when the mechanic turns notifications on
        const r = await registerForPush();
        if (!r.ok) toast.info(r.reason);
      }
      if (k === "notifyPush" && !v) await unregisterFromPush();
      setMe(await api.updateMe({ settings: { ...me.settings, [k]: v } }));
    } catch (e) { toast.error((e as Error).message); }
  };

  const rows: [keyof Settings, string, string][] = [
    ["notifyPush", "App notifications", "New requests and job updates"],
    ["notifySound", "Alert sound", "Play a loud sound for emergency requests"],
  ];

  return (
    <Screen>
      {section && <RouterStack.Screen options={{ title: section === "help" ? "Help and FAQs" : "Notification settings" }} />}
      {showNotify && <Card>
        <H2>Notifications</H2>
        {rows.map(([k, t, d]) => <SwitchRow key={k} title={t} desc={d} value={me.settings[k]} onChange={(v) => setting(k, v)} />)}
        <Body small muted>SMS alerts and email updates are not available yet. For now you are notified inside the app and by app notifications.</Body>
      </Card>}
      {showHelp && <Card>
        <H2>Help and support</H2>
        {FAQ.map(([q, a], i) => (
          <View key={q} style={{ borderTopWidth: i ? 1 : 0, borderTopColor: colors.line, paddingVertical: space.sm }}>
            <Text onPress={() => setOpen(open === i ? null : i)} accessibilityRole="button" style={{ fontWeight: "700", color: colors.ink, fontSize: 16, paddingVertical: 6 }}>{open === i ? "▾ " : "▸ "}{q}</Text>
            {open === i && <Body muted>{a}</Body>}
          </View>
        ))}
        <Body small muted>Live support contact (phone / WhatsApp) will be shown here once the support channel is set up.</Body>
      </Card>}
      {!section && <Stack><Button title="Logout" variant="danger" icon="log-out-outline" onPress={() => { logout(); }} /></Stack>}
    </Screen>
  );
}
