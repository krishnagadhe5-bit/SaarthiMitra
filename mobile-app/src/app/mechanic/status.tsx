import { useCallback, useState } from "react";
import { Text, View } from "react-native";
import { useFocusEffect, useRouter } from "expo-router";
import type { Href } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useAuth } from "../../mechanic/context/Auth";
import { useToast } from "../../mechanic/context/Toast";
import * as api from "../../mechanic/lib/api";
import { Body, Button, Card, H2, Notice, Row, Screen, StatusBadge } from "../../mechanic/components/ui";
import { DEMO_MODE } from "../../mechanic/config";
import { formatDateTime } from "../../mechanic/lib/geo";
import { colors } from "../../mechanic/theme";
import type { VerificationStatus as VS } from "../../mechanic/types";

const COPY: Record<VS, { icon: keyof typeof Ionicons.glyphMap; color: string; title: string; body: string }> = {
  profile_incomplete: { icon: "alert-circle", color: "#6B7C8A", title: "Finish your registration", body: "Complete all steps and submit your profile for review." },
  verification_pending: { icon: "time", color: colors.blue, title: "Your documents are being reviewed", body: "This usually takes 1-2 working days. You cannot receive or accept live service requests until you are approved." },
  approved: { icon: "checkmark-circle", color: colors.green, title: "You are approved", body: "You can now receive and accept service requests." },
  rejected: { icon: "close-circle", color: colors.red, title: "Verification was not approved", body: "Read the note below, fix the problem and submit again." },
  additional_info_required: { icon: "alert-circle", color: colors.orange, title: "We need a little more information", body: "Please update the items mentioned below and submit again." },
};

export default function VerificationStatus() {
  const { me, setMe, logout, refresh } = useAuth();
  const toast = useToast();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  // Connected: the review happens in the admin console, so keep checking for its result while this screen is open.
  const waiting = !DEMO_MODE && !!me && me.status !== "approved";
  useFocusEffect(useCallback(() => {
    if (!waiting) return;
    const t = setInterval(() => { refresh().catch(() => undefined); }, 15000);
    return () => clearInterval(t);
  }, [waiting, refresh]));
  if (!me) return null;
  const c = COPY[me.status];

  const sim = async (s: VS, note?: string) => {
    setBusy(true);
    try { setMe(await api.demoSetStatus(s, note)); toast.ok(`Demo: status set to ${s.replace(/_/g, " ")}`); if (s === "approved") router.replace("/mechanic/(app)" as Href); }
    catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };

  return (
    <Screen>
      <Card style={{ alignItems: "center", gap: 10 }}>
        <Ionicons name={c.icon} size={56} color={c.color} />
        <StatusBadge status={me.status} />
        <H2>{c.title}</H2>
        <Body muted style={{ textAlign: "center" }}>{c.body}</Body>
        {me.submittedAt ? <Body small muted>Submitted {formatDateTime(me.submittedAt)}</Body> : null}
      </Card>
      {me.statusNote ? <Notice tone={me.status === "rejected" ? "red" : "orange"} title="Note from the review team">{me.statusNote}</Notice> : null}
      {(me.status === "rejected" || me.status === "additional_info_required") && <Button title="Update my details and resubmit" variant="cta" onPress={() => router.push("/mechanic/register?edit=1" as Href)} />}
      {me.status === "approved" && <Button title="Go to dashboard" variant="cta" onPress={() => router.replace("/mechanic/(app)" as Href)} />}

      {me.status !== "approved" && (
        <Row wrap={false}>
          <Button title="My Profile" icon="person-outline" variant="ghost" onPress={() => router.push("/mechanic/profile" as Href)} />
          <Button title="Settings" icon="settings-outline" variant="ghost" onPress={() => router.push("/mechanic/settings" as Href)} />
        </Row>
      )}
      {me.status !== "approved" && <Button title="Logout" variant="danger" onPress={() => { logout(); }} />}

      {DEMO_MODE && me.status !== "approved" && (
        <Card flat style={{ borderStyle: "dashed" }}>
          <Text style={{ fontWeight: "800", color: colors.ink }}>Demo control: act as the SaarthiMitra admin reviewer</Text>
          <Body small muted>The real review happens in the admin portal (not built yet). Use these buttons to try each outcome. Hidden when DEMO_MODE is off.</Body>
          <View style={{ gap: 8 }}>
            <Button title="Approve" loading={busy} disabled={me.status === "profile_incomplete"} onPress={() => sim("approved")} />
            <Button title="Ask for more info" variant="ghost" loading={busy} disabled={me.status === "profile_incomplete"} onPress={() => sim("additional_info_required", "Your ID photo is blurry. Please upload a clearer photo of your ID.")} />
            <Button title="Reject" variant="danger" loading={busy} disabled={me.status === "profile_incomplete"} onPress={() => sim("rejected", "We could not match the name on your ID with your profile.")} />
          </View>
        </Card>
      )}
    </Screen>
  );
}
