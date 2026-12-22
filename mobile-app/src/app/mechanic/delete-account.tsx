import { useState } from "react";
import { useRouter } from "expo-router";
import type { Href } from "expo-router";
import { useAuth } from "../../mechanic/context/Auth";
import { useToast } from "../../mechanic/context/Toast";
import * as api from "../../mechanic/lib/api";
import { EmailCodeEntry } from "../../mechanic/components/EmailCode";
import { Body, Button, Card, H2, Notice, Screen, Stack } from "../../mechanic/components/ui";

/**
 * Deleting the mechanic account, as in the driver app: a code to the sign-in email proves it is the owner, then one
 * last confirmation. The server refuses while a job is in progress.
 */
export default function DeleteAccount() {
  const { me, logout } = useAuth();
  const toast = useToast();
  const router = useRouter();
  const [sent, setSent] = useState<{ demoCode?: string; resendAfter: number } | null>(null);
  const [verified, setVerified] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!me) return null;
  const email = me.personal.email.trim().toLowerCase();

  const sendCode = async () => {
    setBusy(true);
    try { setSent(await api.sendEmailCode(email, "LOGIN")); }
    catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };

  const remove = async () => {
    setBusy(true);
    try {
      await api.deleteAccount(email);
      await logout().catch(() => undefined); // the session is already gone; this clears what the phone kept
      toast.ok("Your SaarthiMitra mechanic account was deleted.");
      router.replace("/mechanic/welcome" as Href);
    } catch (e) { toast.error((e as Error).message); setBusy(false); }
  };

  if (sent && !verified) {
    return (
      <Screen>
        <EmailCodeEntry email={email} demoCode={sent.demoCode} resendAfter={sent.resendAfter}
          onVerify={async (code) => { await api.verifyEmailCode(email, code); setVerified(true); }}
          onResend={() => api.resendEmailCode(email)} onChangeEmail={() => setSent(null)} />
      </Screen>
    );
  }

  return (
    <Screen>
      <Card>
        <H2>Delete your account</H2>
        <Stack>
          <Body>Your sign-in, profile, photos and documents are deleted and you are signed out on this phone. You will no longer receive requests.</Body>
          <Body muted>Jobs you did and payments recorded for them stay in SaarthiMitra&apos;s business records, without your name.</Body>
          <Body muted>Finish or give back a job in progress first.</Body>
        </Stack>
      </Card>
      {!email ? (
        <Notice tone="orange" title="No sign-in email">This account has no sign-in email, so it cannot be deleted from the app. Contact SaarthiMitra support.</Notice>
      ) : verified ? (
        <Card>
          <H2>This cannot be undone</H2>
          <Body>Delete the account {email} now?</Body>
          <Button title="Yes, delete my account" variant="danger" icon="trash-outline" loading={busy} onPress={remove} />
          <Button title="Keep my account" variant="ghost" disabled={busy} onPress={() => router.back()} />
        </Card>
      ) : (
        <Button title={`Send a code to ${email}`} icon="mail-outline" variant="danger" loading={busy} onPress={sendCode} />
      )}
    </Screen>
  );
}
