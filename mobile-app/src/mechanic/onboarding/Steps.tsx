import { useEffect, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import type { Mechanic, SkillId } from "../types";
import type { Errors } from "../lib/validation";
import { DAYS, ID_TYPES, LANGUAGES, SKILLS, STATES, VEHICLE_TYPES } from "../lib/constants";
import { isMobileVerified, sendOtp, verifyOtp } from "../lib/api";
import { Badge, Body, Button, Card, ChoiceChips, Chips, LabelBlock, Notice, PhotoPicker, SelectField, Stack, SwitchRow, TextField } from "../components/ui";
import { LocationPicker } from "../components/LocationPicker";
import { SkillIcon } from "../components/skillIcons";
import { useToast } from "../context/Toast";
import { colors, font, radius, space } from "../theme";

export interface Draft {
  personal: Mechanic["personal"];
  garage: Mechanic["garage"];
  skills: Mechanic["skills"];
  availability: Mechanic["availability"];
  documents: Mechanic["documents"];
}
interface StepProps<K extends keyof Draft> { value: Draft[K]; onChange: (v: Draft[K]) => void; errors: Errors }

// ---------------- Step 1 ----------------
export function PersonalStep({ value: p, onChange, errors, accountExists, onVerified }: StepProps<"personal"> & {
  accountExists: boolean; onVerified: () => void;
}) {
  const toast = useToast();
  const set = <K extends keyof typeof p>(k: K, v: (typeof p)[K]) => onChange({ ...p, [k]: v });
  const [verified, setVerified] = useState(accountExists || isMobileVerified(p.mobile));
  const [otpSent, setOtpSent] = useState(false);
  const [otp, setOtp] = useState("");
  const [busy, setBusy] = useState<"" | "send" | "verify">("");
  const [otpErr, setOtpErr] = useState("");
  const [cool, setCool] = useState(0);
  useEffect(() => { if (cool > 0) { const t = setTimeout(() => setCool(cool - 1), 1000); return () => clearTimeout(t); } }, [cool]);

  const send = async () => {
    setOtpErr("");
    if (!/^[6-9]\d{9}$/.test(p.mobile)) return setOtpErr("Enter a valid 10-digit mobile number first");
    setBusy("send");
    try {
      const r = await sendOtp(p.mobile);
      setOtpSent(true); setCool(20);
      if (r.demoCode) toast.info(`DEMO MODE: your OTP is ${r.demoCode}. In production it is sent by SMS.`); else toast.ok("OTP sent to your mobile number");
    } catch (e) { setOtpErr((e as Error).message); } finally { setBusy(""); }
  };
  const verify = async () => {
    setOtpErr(""); setBusy("verify");
    try { await verifyOtp(p.mobile, otp); setVerified(true); onVerified(); toast.ok("Mobile number verified"); }
    catch (e) { setOtpErr((e as Error).message); } finally { setBusy(""); }
  };

  return (
    <Stack>
      <View style={{ alignItems: "flex-start" }}>
        <PhotoPicker label="Your profile photograph" round required values={p.photo ? [p.photo] : []} onChange={(v) => set("photo", v[0])} error={errors.photo} hint="A clear photo of your face helps drivers trust you." />
      </View>
      <TextField label="Full name" required value={p.fullName} onChange={(v) => set("fullName", v)} error={errors.fullName} autoComplete="name" />
      <Stack gap={space.sm}>
        <TextField label="Mobile number" required prefix="+91" keyboard="phone-pad" maxLength={10} autoComplete="tel" value={p.mobile} error={errors.mobile}
          onChange={(v) => { if (!verified) set("mobile", v.replace(/\D/g, "")); }} hint={verified ? undefined : "We will send a 6-digit OTP to verify this number."} />
        {verified ? <Badge tone="green">Mobile number verified</Badge> : (
          <>
            <Button title={otpSent ? (cool > 0 ? `Resend OTP in ${cool}s` : "Resend OTP") : "Send OTP"} variant="ghost" loading={busy === "send"} disabled={cool > 0} onPress={send} />
            {otpSent && (
              <Stack gap={space.sm}>
                <TextField label="Enter OTP" required keyboard="numeric" maxLength={6} value={otp} onChange={(v) => setOtp(v.replace(/\D/g, ""))} />
                <Button title="Verify OTP" loading={busy === "verify"} disabled={otp.length !== 6} onPress={verify} />
              </Stack>
            )}
            {otpErr ? <Text style={{ color: colors.red, fontWeight: "600" }}>{otpErr}</Text> : null}
          </>
        )}
      </Stack>
      <TextField label="Email address" optional keyboard="email-address" autoComplete="email" value={p.email} onChange={(v) => set("email", v)} error={errors.email} />
      <SelectField label="Preferred language" required value={p.language} onChange={(v) => set("language", v)} options={LANGUAGES} error={errors.language} />
      <TextField label="Years of experience" optional keyboard="numeric" maxLength={2} value={p.experienceYears} onChange={(v) => set("experienceYears", v.replace(/\D/g, ""))} error={errors.experienceYears} />
      <TextField label="Short introduction about yourself" optional multiline lines={3} maxLength={300} value={p.bio} onChange={(v) => set("bio", v)} error={errors.bio} hint={`${p.bio.length}/300 characters. Example: "I have repaired Tata and Leyland trucks for 12 years."`} />
    </Stack>
  );
}

// ---------------- Step 2 ----------------
const GARAGE_TYPES: { id: Mechanic["garage"]["type"]; title: string; desc: string; icon: keyof typeof Ionicons.glyphMap }[] = [
  { id: "own", title: "My own garage", desc: "I own the workshop", icon: "business" },
  { id: "works_at", title: "I work at a garage", desc: "Someone else owns it", icon: "people" },
  { id: "independent", title: "Independent roadside mechanic", desc: "I have no permanent garage", icon: "car" },
];

function OptionCard({ on, onPress, children, role = "checkbox" }: { on: boolean; onPress: () => void; children: React.ReactNode; role?: "checkbox" | "radio" }) {
  return (
    <Pressable accessibilityRole={role} accessibilityState={{ checked: on }} onPress={onPress}
      style={{ flexDirection: "row", alignItems: "center", gap: space.md, padding: space.md, borderRadius: radius.lg, borderWidth: 2, borderColor: on ? colors.blue : colors.line, backgroundColor: on ? "#F2F8FC" : "#fff", minHeight: 64 }}>
      {children}
      <View style={{ width: 24, height: 24, borderRadius: 12, backgroundColor: on ? colors.orange : "#fff", borderWidth: on ? 0 : 2, borderColor: colors.border, alignItems: "center", justifyContent: "center" }}>
        {on && <Ionicons name="checkmark" size={16} color={colors.ink} />}
      </View>
    </Pressable>
  );
}

export function GarageStep({ value: g, onChange, errors }: StepProps<"garage">) {
  const set = <K extends keyof typeof g>(k: K, v: (typeof g)[K]) => onChange({ ...g, [k]: v });
  const indep = g.type === "independent";
  return (
    <Stack>
      <LabelBlock label="Where do you work?" required>
        <Stack gap={space.sm}>
          {GARAGE_TYPES.map((t) => (
            <OptionCard key={t.id} role="radio" on={g.type === t.id} onPress={() => set("type", t.id)}>
              <View style={{ width: 44, height: 44, borderRadius: radius.md, backgroundColor: g.type === t.id ? colors.blue : colors.blueSoft, alignItems: "center", justifyContent: "center" }}><Ionicons name={t.icon} size={22} color={g.type === t.id ? "#fff" : colors.blue} /></View>
              <View style={{ flex: 1 }}><Text style={{ fontWeight: "800", color: colors.ink, fontSize: font.md }}>{t.title}</Text><Text style={{ color: colors.muted, fontSize: font.sm }}>{t.desc}</Text></View>
            </OptionCard>
          ))}
        </Stack>
      </LabelBlock>
      {indep && <Notice tone="blue">Independent mechanics are welcome. Tell us the city you mainly work in and drop a pin on your usual base so we can match nearby requests.</Notice>}
      {!indep && (
        <>
          <TextField label={g.type === "own" ? "Garage / workshop name" : "Name of the garage you work at"} required value={g.name} onChange={(v) => set("name", v)} error={errors.name} />
          <TextField label="Garage address" required multiline lines={2} value={g.address} onChange={(v) => set("address", v)} error={errors.address} />
        </>
      )}
      <TextField label="City" required value={g.city} onChange={(v) => set("city", v)} error={errors.city} />
      <TextField label="District" required={!indep} optional={indep} value={g.district} onChange={(v) => set("district", v)} error={errors.district} />
      <SelectField label="State" required value={g.state} onChange={(v) => set("state", v)} options={STATES} error={errors.state} />
      <TextField label="PIN code" required={!indep} optional={indep} keyboard="numeric" maxLength={6} value={g.pin} onChange={(v) => set("pin", v.replace(/\D/g, ""))} error={errors.pin} />
      <LocationPicker value={g.location} onChange={(v) => set("location", v)} error={errors.location} required={!indep} />
      <PhotoPicker label="Garage photographs" required={!indep} optional={indep} max={5} values={g.photos} onChange={(v) => set("photos", v)} error={errors.photos} hint="Show the front of the garage and the work area (up to 5)." />
      <TextField label={indep ? "Your contact number" : "Garage contact number"} required prefix="+91" keyboard="phone-pad" maxLength={10} value={g.phone} onChange={(v) => set("phone", v.replace(/\D/g, ""))} error={errors.phone} />
      {!indep && <TextField label="Number of people working at the garage" optional keyboard="numeric" maxLength={3} value={g.staffCount} onChange={(v) => set("staffCount", v.replace(/\D/g, ""))} error={errors.staffCount} />}
    </Stack>
  );
}

// ---------------- Step 3 ----------------
const EXP = ["Less than 1 year", "1 - 3 years", "3 - 5 years", "5 - 10 years", "More than 10 years"];

export function SkillsStep({ value: s, onChange, errors }: StepProps<"skills">) {
  const set = <K extends keyof typeof s>(k: K, v: (typeof s)[K]) => onChange({ ...s, [k]: v });
  const toggle = (id: SkillId) => set("selected", s.selected.includes(id) ? s.selected.filter((x) => x !== id) : [...s.selected, id]);
  return (
    <Stack>
      <LabelBlock label="What types of truck repair work can you handle?" required hint="Choose all that apply." error={errors.selected}>
        <Stack gap={space.sm}>
          {SKILLS.map((k) => {
            const on = s.selected.includes(k.id);
            return (
              <OptionCard key={k.id} on={on} onPress={() => toggle(k.id)}>
                <View style={{ width: 48, height: 48, borderRadius: radius.md, backgroundColor: on ? colors.blue : colors.blueSoft, alignItems: "center", justifyContent: "center" }}><SkillIcon id={k.id} color={on ? "#fff" : colors.blue} /></View>
                <View style={{ flex: 1 }}><Text style={{ fontWeight: "800", color: colors.ink, fontSize: font.md }}>{k.label}</Text><Text style={{ color: colors.muted, fontSize: font.sm - 1 }}>{k.desc}</Text></View>
              </OptionCard>
            );
          })}
        </Stack>
      </LabelBlock>
      {s.selected.length > 0 && (
        <Card flat>
          <Text style={{ fontWeight: "800", fontSize: font.md, color: colors.ink }}>Your experience in each skill <Text style={{ fontWeight: "400", color: colors.muted }}>(optional)</Text></Text>
          {s.selected.map((id) => <SelectField key={id} label={SKILLS.find((k) => k.id === id)!.label} value={s.experience[id] ?? ""} placeholder="Choose experience" onChange={(v) => set("experience", { ...s.experience, [id]: v })} options={EXP} />)}
        </Card>
      )}
      <LabelBlock label="Types of vehicles you handle" required error={errors.vehicleTypes}><Chips options={VEHICLE_TYPES} value={s.vehicleTypes} onChange={(v) => set("vehicleTypes", v)} /></LabelBlock>
      <TextField label="Tools and equipment you have" optional multiline lines={3} value={s.tools} onChange={(v) => set("tools", v)} placeholder="e.g. Jack, hydraulic puller, impact wrench, welding set, battery charger" />
      <Card flat>
        <SwitchRow title="I provide roadside repair services" desc="I can go to the truck and repair it on the spot." value={s.roadside} onChange={(v) => set("roadside", v)} />
        <SwitchRow title="I have a service vehicle" desc="Bike, van or pickup to carry tools and parts." value={s.hasServiceVehicle} onChange={(v) => set("hasServiceVehicle", v)} />
      </Card>
    </Stack>
  );
}

// ---------------- Step 4 ----------------
const TIMES = Array.from({ length: 48 }, (_, i) => `${String(Math.floor(i / 2)).padStart(2, "0")}:${i % 2 ? "30" : "00"}`);
const DISTANCES = [10, 20, 30, 50, 75, 100, 150, 200];

export function AvailabilityStep({ value: a, onChange, errors }: StepProps<"availability">) {
  const set = <K extends keyof typeof a>(k: K, v: (typeof a)[K]) => onChange({ ...a, [k]: v });
  return (
    <Stack>
      <Card flat><SwitchRow title="Available for 24/7 emergency service" desc="Drivers break down at night too. Turn this on if you can respond any time." value={a.emergency247} onChange={(v) => set("emergency247", v)} /></Card>
      {!a.emergency247 && (
        <>
          <LabelBlock label="Working days" required error={errors.days}><Chips options={DAYS} value={a.days} onChange={(v) => set("days", DAYS.filter((d) => v.includes(d)))} /></LabelBlock>
          <SelectField label="Opening time" required value={a.from} onChange={(v) => set("from", v)} options={TIMES} error={errors.hours} />
          <SelectField label="Closing time" required value={a.to} onChange={(v) => set("to", v)} options={TIMES} />
        </>
      )}
      <TextField label="Preferred service areas" required multiline lines={2} value={a.serviceAreas} onChange={(v) => set("serviceAreas", v)} error={errors.serviceAreas} placeholder="e.g. Gurugram, Manesar, NH-48 up to Jaipur" />
      <LabelBlock label="Maximum distance you will travel for an emergency" required error={errors.maxDistanceKm}>
        <ChoiceChips options={DISTANCES} value={a.maxDistanceKm} onChange={((v: number) => set("maxDistanceKm", v)) as never} format={((d: number) => `${d} km`) as never} />
      </LabelBlock>
      <Notice tone="blue" title="Current availability: Unavailable">You can switch to Available from your dashboard once your profile is approved. Until then you will not receive requests.</Notice>
    </Stack>
  );
}

// ---------------- Step 5 ----------------
export function VerificationStep({ value: d, onChange, errors, hasPhotos }: StepProps<"documents"> & { hasPhotos: boolean }) {
  const set = <K extends keyof typeof d>(k: K, v: (typeof d)[K]) => onChange({ ...d, [k]: v });
  const toFile = (name: string) => (v: string[]) => v.map((data, i) => ({ name: `${name}-${i + 1}.jpg`, data }));
  return (
    <Stack>
      <Notice tone="orange" title="Your documents will be reviewed">Our team checks every mechanic before they can receive live service requests. This usually takes 1-2 working days. You will see your status on the next screen and get a notification when it changes. You are never verified automatically.</Notice>
      <SelectField label="Government-issued ID type" required value={d.idType} onChange={(v) => set("idType", v)} options={ID_TYPES} error={errors.idType} />
      <PhotoPicker label="Photo of your ID proof" required values={d.idProof ? [d.idProof.data] : []} onChange={(v) => set("idProof", toFile("id")(v)[0])} error={errors.idProof} hint="Take a clear photo with all four corners visible." />
      <PhotoPicker label="Experience or skill certificates" optional max={4} values={d.certificates.map((c) => c.data)} onChange={(v) => set("certificates", toFile("certificate")(v))} hint="ITI certificate, experience letter, training certificate, etc." />
      <Card flat style={{ flexDirection: "row", alignItems: "center", gap: space.md }}>
        <Ionicons name="shield-checkmark" size={26} color={colors.blue} />
        <View style={{ flex: 1 }}><Body bold>Profile and garage photographs</Body><Body small muted>{hasPhotos ? "Already added in the earlier steps and will be included for review." : "Add them in steps 1 and 2."}</Body></View>
      </Card>
    </Stack>
  );
}
