import { useState } from "react";
import type { ReactNode } from "react";
import { Pressable, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useAuth } from "../../mechanic/context/Auth";
import { useToast } from "../../mechanic/context/Toast";
import * as api from "../../mechanic/lib/api";
import { Body, Button, Card, FullSheet, Notice, Row, Screen, StatusBadge, TextField } from "../../mechanic/components/ui";
import { AvailabilityStep, GarageStep, PersonalStep, SkillsStep, VerificationStep } from "../../mechanic/onboarding/Steps";
import type { Draft } from "../../mechanic/onboarding/Steps";
import { AvailabilitySummary, DocsSummary, GarageSummary, PersonalSummary, SkillsSummary } from "../../mechanic/components/Summary";
import { isUpi, validateAvailability, validateDocuments, validateGarage, validatePersonal, validateSkills } from "../../mechanic/lib/validation";
import type { Errors } from "../../mechanic/lib/validation";
import { colors, font, radius, space } from "../../mechanic/theme";

type Key = keyof Draft;
const VALIDATE: Record<Key, (v: never) => Errors> = {
  personal: validatePersonal as never, garage: validateGarage as never, skills: validateSkills as never,
  availability: validateAvailability as never, documents: validateDocuments as never,
};

export default function Profile() {
  const { me, setMe } = useAuth();
  const toast = useToast();
  const [editing, setEditing] = useState<Key | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [errors, setErrors] = useState<Errors>({});
  const [busy, setBusy] = useState(false);
  const [bank, setBank] = useState<{ holder: string; upi: string } | null>(null);
  if (!me) return null;

  const d: Draft = { personal: me.personal, garage: me.garage, skills: me.skills, availability: me.availability, documents: me.documents };
  const open = (k: Key) => { setDraft({ ...d }); setErrors({}); setEditing(k); };
  const close = () => { setEditing(null); setDraft(null); };
  const save = async () => {
    if (!editing || !draft) return;
    const e = VALIDATE[editing](draft[editing] as never);
    setErrors(e);
    if (Object.keys(e).length) return toast.error("Please fix the highlighted fields.");
    setBusy(true);
    try {
      const was = me.status;
      const next = await api.updateMe({ [editing]: draft[editing] });
      setMe(next);
      if (was === "approved" && next.status !== "approved") toast.info("Details saved. Your ID changed, so our team will review it again before you can receive requests.");
      else if (next.profileChangePending && (editing === "personal" || editing === "garage" || editing === "documents")) toast.info("Sent to staff for approval. Drivers keep seeing your verified details until it is approved.");
      else toast.ok("Profile updated");
      close();
    }
    catch (err) { toast.error((err as Error).message); } finally { setBusy(false); }
  };
  const set = <K extends Key>(k: K) => (v: Draft[K]) => setDraft((x) => (x ? { ...x, [k]: v } : x));
  const b = bank ?? me.bank;

  const sec = (k: Key, title: string, body: ReactNode) => (
    <Card style={{ gap: space.md }}>
      <SectionHead title={title} onEdit={() => open(k)} />
      {body}
    </Card>
  );

  return (
    <Screen>
      <Row between><StatusBadge status={me.status} /></Row>
      {me.status !== "approved" && <Notice tone="orange">Your profile is {me.status.replace(/_/g, " ")}. You cannot receive live requests until it is approved.</Notice>}
      {sec("personal", "Personal details", <PersonalSummary d={d} />)}
      {sec("garage", "Garage details", <GarageSummary d={d} />)}
      {sec("skills", "Skills and experience", <SkillsSummary d={d} detailed />)}
      {sec("availability", "Working hours and service areas", <AvailabilitySummary d={d} detailed />)}
      {sec("documents", "Verification documents", <DocsSummary d={d} />)}
      <Card style={{ gap: space.md }}>
        <SectionHead title="Bank / payment details" />
        <Body small muted>Optional for now. Needed later when payouts are introduced. Never share your PIN or OTP with anyone.</Body>
        <TextField label="Account holder name" optional value={b.holder} onChange={(v) => setBank({ ...b, holder: v })} />
        <TextField label="UPI ID" optional value={b.upi} onChange={(v) => setBank({ ...b, upi: v })} placeholder="name@bank" error={isUpi(b.upi) ? undefined : "Enter a valid UPI ID like name@bank"} />
        <Button title="Save payment details" disabled={!bank} onPress={async () => { if (!isUpi(bank!.upi)) return toast.error("Enter a valid UPI ID like name@bank, or leave it empty."); try { setMe(await api.updateMe({ bank: { ...bank!, upi: bank!.upi.trim() } })); setBank(null); toast.ok("Payment details saved"); } catch (e) { toast.error((e as Error).message); } }} />
      </Card>

      <FullSheet visible={!!editing && !!draft} title="Edit details" onClose={close} footer={<Button title="Save changes" variant="cta" loading={busy} onPress={save} />}>
        {editing && draft && (
          <>
            {editing === "personal" && <PersonalStep value={draft.personal} onChange={set("personal")} errors={errors} accountExists onVerified={() => undefined} />}
            {editing === "garage" && <GarageStep value={draft.garage} onChange={set("garage")} errors={errors} />}
            {editing === "skills" && <SkillsStep value={draft.skills} onChange={set("skills")} errors={errors} />}
            {editing === "availability" && <AvailabilityStep value={draft.availability} onChange={set("availability")} errors={errors} />}
            {editing === "documents" && <VerificationStep value={draft.documents} onChange={set("documents")} errors={errors} hasPhotos />}
          </>
        )}
      </FullSheet>
    </Screen>
  );
}

/** Title wraps onto more lines instead of pushing the Edit button off the card. */
function SectionHead({ title, onEdit }: { title: string; onEdit?: () => void }) {
  return (
    <View style={{ flexDirection: "row", alignItems: "flex-start", gap: space.sm }}>
      <Text style={{ flex: 1, fontSize: font.lg + 1, lineHeight: 25, fontWeight: "800", color: colors.ink, paddingTop: onEdit ? 9 : 0 }} accessibilityRole="header">{title}</Text>
      {onEdit && (
        <Pressable onPress={onEdit} accessibilityRole="button" accessibilityLabel={`Edit ${title}`} hitSlop={4}
          style={{ flexShrink: 0, flexDirection: "row", alignItems: "center", gap: 4, minHeight: 44, paddingHorizontal: 12, borderRadius: radius.md, backgroundColor: colors.blueSoft }}>
          <Ionicons name="create-outline" size={16} color={colors.blue} /><Text style={{ color: colors.blue, fontWeight: "700", fontSize: font.md }}>Edit</Text>
        </Pressable>
      )}
    </View>
  );
}
