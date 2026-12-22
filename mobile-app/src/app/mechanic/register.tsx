import { useCallback, useEffect, useState } from "react";
import { Alert, BackHandler, Pressable, Text, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import type { Href } from "expo-router";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { Ionicons } from "@expo/vector-icons";
import { SafeAreaView } from "react-native-safe-area-context";
import { useAuth } from "../../mechanic/context/Auth";
import { useToast } from "../../mechanic/context/Toast";
import { Logo } from "../../mechanic/components/Brand";
import { Body, Button, Card, H1, Notice, Row, Screen, Spinner, Stack, StatusBadge } from "../../mechanic/components/ui";
import { EmailCodeEntry } from "../../mechanic/components/EmailCode";
import { errorCode } from "../../mechanic/lib/errors";
import { ONBOARDING_STEPS } from "../../mechanic/lib/constants";
import * as api from "../../mechanic/lib/api";
import { validateAll, validateAvailability, validateDocuments, validateGarage, validatePersonal, validateSkills } from "../../mechanic/lib/validation";
import type { Errors } from "../../mechanic/lib/validation";
import { AvailabilityStep, GarageStep, PersonalStep, SkillsStep, VerificationStep } from "../../mechanic/onboarding/Steps";
import type { Draft } from "../../mechanic/onboarding/Steps";
import { AvailabilitySummary, DocsSummary, GarageSummary, PersonalSummary, SkillsSummary } from "../../mechanic/components/Summary";
import { colors, font, radius, space } from "../../mechanic/theme";

const SLICE = ["personal", "garage", "skills", "availability", "documents"] as const;
const TITLES = ["About you", "Your garage", "Your skills", "When can you work?", "Verification", "Review and submit"];
const DRAFT_KEY = (id: string | undefined) => "sm_draft_" + (id ?? "new");

interface SavedDraft { draft: Draft; step: number }

export default function Register() {
  const { me, setMe, loading, logout } = useAuth();
  const toast = useToast();
  const router = useRouter();
  const { edit } = useLocalSearchParams<{ edit?: string }>();
  const editing = edit === "1";

  const [draft, setDraft] = useState<Draft | null>(null);
  const [step, setStep] = useState(1);
  const [ready, setReady] = useState(false);
  const [fromReview, setFromReview] = useState(false);
  const [errors, setErrors] = useState<Errors>({});
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  // Set while the mechanic enters the code emailed to verify their address (step 1, before the account exists).
  const [codeSent, setCodeSent] = useState<{ email: string; demoCode?: string; resendAfter: number } | null>(null);

  // Restore: server-side record first, then any unsaved local draft from AsyncStorage.
  useEffect(() => {
    if (loading) return;
    (async () => {
      const base: Draft = {
        personal: me?.personal ?? api.emptyPersonal(), garage: me?.garage ?? api.emptyGarage(), skills: me?.skills ?? api.emptySkills(),
        availability: me?.availability ?? api.emptyAvailability(), documents: me?.documents ?? api.emptyDocuments(),
      };
      let start = me ? (editing ? 6 : Math.min(me.progress + 1, 6)) : 1;
      let d = base;
      try {
        const raw = await AsyncStorage.getItem(DRAFT_KEY(me?.id));
        if (raw) {
          const saved = JSON.parse(raw) as SavedDraft;
          d = { ...base, ...saved.draft, personal: { ...base.personal, ...saved.draft.personal, mobile: me?.mobile ?? saved.draft.personal.mobile, email: me?.personal.email || saved.draft.personal.email } };
          if (!me || saved.step > start) start = me ? Math.max(start, Math.min(saved.step, 6)) : 1;
        }
      } catch { /* unreadable draft: start from the saved record */ }
      setDraft(d); setStep(start); setReady(true);
    })();
  }, [loading, me?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Autosave the draft locally whenever it changes (debounced).
  useEffect(() => {
    if (!ready || !draft || done) return;
    const t = setTimeout(() => { AsyncStorage.setItem(DRAFT_KEY(me?.id), JSON.stringify({ draft, step } satisfies SavedDraft)).catch(() => undefined); }, 600);
    return () => clearTimeout(t);
  }, [draft, step, ready, me?.id, done]);

  const go = useCallback((n: number) => { setErrors({}); setStep(n); }, []);

  // Android hardware back: previous step instead of leaving the form.
  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      if (done) return false;
      if (codeSent) { setCodeSent(null); return true; }
      if (step > 1) { go(fromReview ? 6 : step - 1); return true; }
      return false;
    });
    return () => sub.remove();
  }, [step, fromReview, done, go, codeSent]);

  if (loading || !ready || !draft) return <View style={{ flex: 1, justifyContent: "center", backgroundColor: colors.bg }}><Spinner /></View>;
  const d = draft;
  const patch = <K extends keyof Draft>(k: K, v: Draft[K]) => setDraft({ ...d, [k]: v });

  const validate = (n: number): Errors => {
    switch (n) {
      case 1: return validatePersonal(d.personal);
      case 2: return validateGarage(d.garage);
      case 3: return validateSkills(d.skills);
      case 4: return validateAvailability(d.availability);
      case 5: return validateDocuments(d.documents);
      default: return {};
    }
  };

  const next = async () => {
    const e = validate(step);
    setErrors(e);
    if (Object.keys(e).length) { toast.error("Please fix the highlighted fields."); return; }
    setBusy(true);
    try {
      if (step === 1 && !me) {
        // First the email is verified with a code (the same as the driver app), then the account is created.
        if (!api.isEmailVerified(d.personal.email)) {
          const r = await api.sendEmailCode(d.personal.email, "REGISTER", d.personal.mobile);
          setCodeSent({ email: d.personal.email.trim().toLowerCase(), ...r });
          return;
        }
        await createAccount();
      } else setMe(await api.updateMe({ [SLICE[step - 1]]: d[SLICE[step - 1]] }, step));
      go(fromReview ? 6 : step + 1); setFromReview(false);
    } catch (err) {
      if (errorCode(err) === "ALREADY_REGISTERED") {
        Alert.alert("Already registered", (err as Error).message, [
          { text: "Cancel", style: "cancel" },
          { text: "Log in", onPress: () => router.replace("/mechanic/login" as Href) },
        ]);
      } else toast.error((err as Error).message);
    } finally { setBusy(false); }
  };

  const createAccount = async () => {
    const created = await api.registerMechanic(d.personal);
    await AsyncStorage.removeItem(DRAFT_KEY(undefined));
    setMe(created);
  };

  // A wrong code stays on the code screen. Once the email is verified, a failed save returns to the form,
  // where "Verify email and continue" saves again without a new code.
  const verifyCode = async (code: string) => {
    if (!codeSent) return;
    await api.verifyEmailCode(codeSent.email, code);
    setCodeSent(null);
    try { await createAccount(); go(2); }
    catch (err) { toast.error((err as Error).message); }
  };

  const saveExit = async () => {
    setBusy(true);
    try {
      if (me && step <= 5) await api.updateMe({ [SLICE[step - 1]]: d[SLICE[step - 1]] });
      else await AsyncStorage.setItem(DRAFT_KEY(me?.id), JSON.stringify({ draft: d, step } satisfies SavedDraft));
      toast.ok("Progress saved. Log in any time to continue.");
      await logout();
      // The login gate lets signed-out users stay on /register, so send them to login explicitly;
      // otherwise they are left looking at an empty Step 1 form.
      router.replace("/mechanic/login" as Href);
    } catch (err) { toast.error((err as Error).message); } finally { setBusy(false); }
  };

  const submit = async () => {
    const bad = validateAll(d);
    if (bad.length) {
      // Open the first unfinished step with its problems marked, so the mechanic sees exactly what to fix.
      toast.error(`Step ${bad.join(", ")} still needs attention.`);
      go(bad[0]);
      setErrors(validate(bad[0]));
      return;
    }
    setBusy(true);
    try {
      // make sure the latest edits are stored before submitting
      for (let i = 0; i < 5; i++) await api.updateMe({ [SLICE[i]]: d[SLICE[i]] });
      setMe(await api.submitForVerification());
      await AsyncStorage.removeItem(DRAFT_KEY(me?.id));
      setDone(true);
    } catch (err) { toast.error((err as Error).message); } finally { setBusy(false); }
  };

  if (done && me) {
    return (
      <Screen style={{ paddingTop: 72, alignItems: "stretch" }}>
        <Stack gap={24}>
          <View style={{ alignItems: "center" }}><Logo /></View>
          <Card style={{ alignItems: "center", gap: space.md }}>
            <View style={{ width: 84, height: 84, borderRadius: 42, backgroundColor: colors.greenSoft, alignItems: "center", justifyContent: "center" }}><Ionicons name="checkmark-circle" size={52} color={colors.green} /></View>
            <H1>Registration submitted</H1>
            <Body muted style={{ textAlign: "center" }}>Thank you, {me.personal.fullName.split(" ")[0]}. We received your details.</Body>
            <StatusBadge status={me.status} />
            <Notice tone="blue">Our team will review your documents. You cannot receive live requests until your profile is approved. We will notify you as soon as the review is done.</Notice>
            <Button title="View verification status" variant="cta" onPress={() => router.replace("/mechanic/status" as Href)} />
          </Card>
        </Stack>
      </Screen>
    );
  }

  const isReview = step === 6;
  const hasPhotos = !!d.personal.photo && (d.garage.photos.length > 0 || d.garage.type === "independent");

  const footer = codeSent ? undefined : (
    <>
      {step > 1 && <Button title="Back" variant="ghost" disabled={busy} onPress={() => go(fromReview || isReview ? (isReview ? 5 : 6) : step - 1)} style={{ flexGrow: 0, paddingHorizontal: space.xl }} />}
      {!isReview
        ? <Button title={step === 1 && !me ? "Verify email and continue" : fromReview ? "Save and return to review" : step === 5 ? "Save and review" : "Save and continue"} variant="cta" loading={busy} onPress={next} />
        : <Button title="Submit for verification" variant="cta" loading={busy} onPress={submit} />}
    </>
  );

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <SafeAreaView edges={["top"]} style={{ backgroundColor: "#fff", borderBottomWidth: 1, borderBottomColor: colors.line }}>
        <Row wrap={false} style={{ paddingHorizontal: space.sm, paddingTop: space.xs, alignItems: "center" }}>
          <Pressable onPress={() => (codeSent ? setCodeSent(null) : step > 1 ? go(step - 1) : me ? saveExit() : router.replace("/mechanic/login" as Href))} disabled={busy}
            accessibilityRole="button" accessibilityLabel={step > 1 ? "Back to previous step" : "Back to login"}
            style={{ flexDirection: "row", alignItems: "center", minHeight: 48, paddingRight: space.md }}>
            <Ionicons name="chevron-back" size={24} color={colors.blue} />
            <Text style={{ fontSize: font.lg, fontWeight: "800", color: colors.ink }} accessibilityRole="header">Register</Text>
          </Pressable>
        </Row>
        <Row between wrap={false} style={{ paddingHorizontal: space.lg, paddingTop: space.xs }}>
          <Logo size={18} />
          <Pressable onPress={me ? saveExit : () => router.replace("/mechanic/login" as Href)} disabled={busy} accessibilityRole="button" hitSlop={8}>
            <Text style={{ color: colors.blue, fontWeight: "700" }}>{me ? "Save and finish later" : "Cancel"}</Text>
          </Pressable>
        </Row>
        <View style={{ flexDirection: "row", gap: 4, paddingHorizontal: space.lg, paddingVertical: space.md }} accessibilityLabel={`Step ${step} of 6`}>
          {ONBOARDING_STEPS.map((s, i) => <View key={s} style={{ flex: 1, height: 6, borderRadius: 3, backgroundColor: i + 1 < step ? colors.blue : i + 1 === step ? colors.orange : colors.line }} />)}
        </View>
      </SafeAreaView>
      <Screen footer={footer}>
        <Stack gap={4}>
          <Text style={{ color: colors.muted, fontSize: font.sm, fontWeight: "600" }}>Step {step} of 6 · {ONBOARDING_STEPS[step - 1]}</Text>
          <H1>{codeSent ? "Verify your email" : TITLES[step - 1]}</H1>
        </Stack>
        {me && me.status !== "profile_incomplete" && me.statusNote ? <Notice tone="orange" title="Message from the SaarthiMitra review team">{me.statusNote}</Notice> : null}

        {codeSent && (
          <EmailCodeEntry
            key={codeSent.email}
            email={codeSent.email}
            demoCode={codeSent.demoCode}
            resendAfter={codeSent.resendAfter}
            onVerify={verifyCode}
            onResend={() => api.resendEmailCode(codeSent.email)}
            onChangeEmail={() => setCodeSent(null)}
          />
        )}
        {step === 1 && !codeSent && <PersonalStep value={d.personal} onChange={(v) => patch("personal", v)} errors={errors} accountExists={!!me} />}
        {step === 2 && <GarageStep value={d.garage} onChange={(v) => patch("garage", v)} errors={errors} />}
        {step === 3 && <SkillsStep value={d.skills} onChange={(v) => patch("skills", v)} errors={errors} />}
        {step === 4 && <AvailabilityStep value={d.availability} onChange={(v) => patch("availability", v)} errors={errors} />}
        {step === 5 && <VerificationStep value={d.documents} onChange={(v) => patch("documents", v)} errors={errors} hasPhotos={hasPhotos} />}

        {isReview && (
          <Stack>
            <Body muted>Check everything carefully. Tap Edit to change any section.</Body>
            {([
              [1, "Personal information", <PersonalSummary d={d} key="a" />],
              [2, "Garage information", <GarageSummary d={d} key="b" />],
              [3, "Skills and specializations", <SkillsSummary d={d} key="c" />],
              [4, "Working availability", <AvailabilitySummary d={d} key="d" />],
              [5, "Verification documents", <DocsSummary d={d} key="e" />],
            ] as const).map(([n, title, body]) => (
              <Card key={n}>
                <Row between wrap={false}><Text style={{ fontSize: font.lg, fontWeight: "800", color: colors.ink, flex: 1 }}>{title}</Text>
                  <Pressable onPress={() => { setFromReview(true); go(n); }} accessibilityRole="button" style={{ flexDirection: "row", alignItems: "center", gap: 4, padding: 8, borderRadius: radius.md, backgroundColor: colors.blueSoft }}><Ionicons name="create-outline" size={16} color={colors.blue} /><Text style={{ color: colors.blue, fontWeight: "700" }}>Edit</Text></Pressable>
                </Row>
                {body}
              </Card>
            ))}
            <Notice tone="orange">By submitting you confirm the information is true. Documents are reviewed before you can receive live service requests.</Notice>
          </Stack>
        )}
      </Screen>
    </View>
  );
}
