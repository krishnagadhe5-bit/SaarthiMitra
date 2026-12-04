import { useEffect, useRef, useState } from "react";
import { Image, Modal, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import type { TextStyle, ViewStyle } from "react-native";
import { useRouter } from "expo-router";
import type { Href } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { useAuth } from "../../mechanic/context/Auth";
import { useToast } from "../../mechanic/context/Toast";
import { Button } from "../../mechanic/components/ui";
import * as api from "../../mechanic/lib/api";
import { isMobile } from "../../mechanic/lib/validation";
import { LANGUAGES } from "../../mechanic/lib/constants";
import { DEMO_MODE } from "../../mechanic/config";
import { colors, radius, space } from "../../mechanic/theme";

const markSource = require("../../../assets/mechanic/logo-mark.png");

export default function Login() {
  const { login } = useAuth();
  const toast = useToast();
  const router = useRouter();
  const [mobile, setMobile] = useState("");
  const [otpSent, setOtpSent] = useState(false);
  const [otp, setOtp] = useState("");
  const [cool, setCool] = useState(0);
  const [busy, setBusy] = useState<"" | "send" | "verify">("");
  const [error, setError] = useState("");
  const [langOpen, setLangOpen] = useState(false);
  const otpRef = useRef<React.ComponentRef<typeof TextInput>>(null);

  useEffect(() => { if (cool > 0) { const t = setTimeout(() => setCool(cool - 1), 1000); return () => clearTimeout(t); } }, [cool]);

  const valid = isMobile(mobile);

  const sendOtp = async () => {
    if (!valid) return setError("Enter a valid 10-digit mobile number");
    setError(""); setBusy("send");
    try {
      const r = await api.sendOtp(mobile);
      setOtpSent(true); setOtp(""); setCool(20);
      if (r.demoCode) toast.info(`DEMO MODE: your OTP is ${r.demoCode}. In production it is sent by SMS.`); else toast.ok("OTP sent to your mobile number");
      setTimeout(() => otpRef.current?.focus(), 300);
    } catch (e) { setError((e as Error).message); } finally { setBusy(""); }
  };

  const verifyAndLogin = async () => {
    setError(""); setBusy("verify");
    try {
      await api.verifyOtp(mobile, otp);
      await login(mobile); // the Gate in _layout sends the mechanic to the right screen
    } catch (e) { setError((e as Error).message); } finally { setBusy(""); }
  };

  const changeNumber = () => { setOtpSent(false); setOtp(""); setError(""); };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }} edges={["top", "bottom"]}>
      <StatusBar style="dark" />
      <ScrollView contentContainerStyle={{ paddingHorizontal: space.xl, paddingTop: space.sm, paddingBottom: space.xl, gap: space.md }} keyboardShouldPersistTaps="handled">
        {/* language picker */}
        <View style={{ alignItems: "flex-end" }}>
          <Pressable onPress={() => setLangOpen(true)} accessibilityRole="button" accessibilityLabel="App language: English" style={s.langPill}>
            <Ionicons name="globe-outline" size={16} color={colors.ink} />
            <Text style={{ fontSize: 14, fontWeight: "700", color: colors.ink }}>English</Text>
            <Ionicons name="chevron-down" size={14} color={colors.muted} />
          </Pressable>
        </View>

        {/* brand */}
        <View style={{ alignItems: "center", gap: 4 }}>
          <Image source={markSource} style={{ width: 80, height: 80 }} resizeMode="contain" accessibilityLabel="SaarthiMitra logo" />
          <Text style={{ fontSize: 24, fontWeight: "800", color: colors.blue, marginTop: 4 }}>
            Saarthi<Text style={{ color: colors.orange }}>Mitra</Text>
          </Text>
          <Text style={{ fontSize: 12, fontStyle: "italic", color: colors.muted }}>Driving Safety, Delivering Trust</Text>
        </View>

        {/* heading */}
        <View style={{ gap: 4, marginTop: space.sm }}>
          <Text style={s.h1} accessibilityRole="header">Log in</Text>
          <Text style={{ fontSize: 14, color: colors.muted, lineHeight: 20 }}>
            {otpSent ? `Enter the 6-digit OTP sent to +91 ${mobile}.` : "Welcome back! Enter your mobile number to continue."}
          </Text>
        </View>

        {!otpSent ? (
          <View style={{ gap: space.md }}>
            <Text style={s.label}>Mobile Number</Text>
            <View style={[s.inputBox, !!error && { borderColor: colors.red }]}>
              <View style={s.cc}>
                <Text style={{ fontSize: 16 }}>🇮🇳</Text>
                <Text style={{ fontSize: 15, fontWeight: "700", color: colors.ink }}>+91</Text>
              </View>
              <TextInput
                value={mobile} onChangeText={(v) => { setMobile(v.replace(/\D/g, "")); setError(""); }}
                placeholder="Enter 10-digit mobile number" placeholderTextColor="#8A97A3"
                keyboardType="phone-pad" maxLength={10} autoComplete="tel" accessibilityLabel="Mobile number"
                returnKeyType="done" onSubmitEditing={sendOtp} style={s.input}
              />
            </View>
            {DEMO_MODE && <InfoNote text="SMS OTP is not connected yet. A demo OTP will be shown on screen, so this is not real verification." />}
            {error ? <Text style={s.error} accessibilityLiveRegion="polite">{error}</Text> : null}
            <Button title="Continue" icon="arrow-forward" variant="primary" disabled={!valid} loading={busy === "send"} onPress={sendOtp} style={{ marginTop: space.sm }} />
          </View>
        ) : (
          <View style={{ gap: space.md }}>
            <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
              <Text style={s.label}>Enter OTP</Text>
              <Pressable onPress={changeNumber} accessibilityRole="button" hitSlop={8}>
                <Text style={{ color: colors.blue, fontWeight: "700" }}>Change number</Text>
              </Pressable>
            </View>
            <View style={[s.inputBox, !!error && { borderColor: colors.red }]}>
              <TextInput
                ref={otpRef} value={otp} onChangeText={(v) => { setOtp(v.replace(/\D/g, "")); setError(""); }}
                placeholder="6-digit OTP" placeholderTextColor="#8A97A3" keyboardType="number-pad" maxLength={6}
                autoComplete="sms-otp" textContentType="oneTimeCode" accessibilityLabel="OTP"
                returnKeyType="done" onSubmitEditing={() => { if (otp.length === 6) verifyAndLogin(); }}
                style={[s.input, { letterSpacing: 6, fontWeight: "700", paddingLeft: space.lg }]}
              />
            </View>
            {DEMO_MODE && <InfoNote text="SMS OTP is not connected yet. Use the demo OTP shown on screen." />}
            {error ? <Text style={s.error} accessibilityLiveRegion="polite">{error}</Text> : null}
            <Button title="Verify and log in" icon="arrow-forward" variant="primary" disabled={otp.length !== 6} loading={busy === "verify"} onPress={verifyAndLogin} style={{ marginTop: space.sm }} />
            <Pressable onPress={sendOtp} disabled={cool > 0 || busy !== ""} accessibilityRole="button" style={{ alignItems: "center", padding: space.sm }}>
              <Text style={{ color: cool > 0 ? colors.muted : colors.blue, fontWeight: "700" }}>{cool > 0 ? `Resend OTP in ${cool}s` : "Resend OTP"}</Text>
            </Pressable>
          </View>
        )}

        {/* register link */}
        <View style={{ alignItems: "center", gap: 6, marginTop: space.md }}>
          <Text style={{ fontSize: 16, color: colors.muted }}>New to SaarthiMitra?</Text>
          <Pressable onPress={() => router.replace("/mechanic/register" as Href)} accessibilityRole="link" hitSlop={8}>
            <Text style={{ fontSize: 17, fontWeight: "800", color: colors.blue, textDecorationLine: "underline" }}>Register as a new mechanic</Text>
          </Pressable>
        </View>
      </ScrollView>

      <LanguageSheet open={langOpen} onClose={() => setLangOpen(false)} onPick={(l) => { setLangOpen(false); if (l !== "English") toast.info(`${l} is coming soon. The app is in English for now.`); }} />
    </SafeAreaView>
  );
}

function InfoNote({ text }: { text: string }) {
  return (
    <View style={{ flexDirection: "row", gap: space.sm, alignItems: "flex-start" }}>
      <Ionicons name="information-circle-outline" size={20} color={colors.muted} style={{ marginTop: 1 }} />
      <Text style={{ flex: 1, fontSize: 14, color: colors.muted, lineHeight: 20 }}>{text}</Text>
    </View>
  );
}

function LanguageSheet({ open, onClose, onPick }: { open: boolean; onClose: () => void; onPick: (l: string) => void }) {
  const list = ["English", ...LANGUAGES.filter((l) => l !== "English")];
  return (
    <Modal visible={open} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={{ flex: 1, backgroundColor: "rgba(31,41,51,.5)" }} onPress={onClose} accessibilityLabel="Close" />
      <View style={{ backgroundColor: "#fff", borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: space.lg, maxHeight: "60%" }}>
        <Text style={{ fontSize: 18, fontWeight: "800", color: colors.ink, marginBottom: space.sm }}>Choose language</Text>
        <ScrollView>
          {list.map((l) => (
            <Pressable key={l} onPress={() => onPick(l)} accessibilityRole="button" style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: colors.line }}>
              <Text style={{ fontSize: 16, color: l === "English" ? colors.ink : colors.muted, fontWeight: l === "English" ? "700" : "400" }}>{l}</Text>
              {l === "English" ? <Ionicons name="checkmark" size={20} color={colors.blue} /> : <Text style={{ fontSize: 12, color: colors.muted }}>Coming soon</Text>}
            </Pressable>
          ))}
        </ScrollView>
      </View>
    </Modal>
  );
}

const s: Record<string, ViewStyle | TextStyle> = {
  langPill: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 44, paddingHorizontal: space.md, paddingVertical: 6, borderRadius: radius.pill, borderWidth: 1.5, borderColor: colors.line, backgroundColor: "#fff" },
  h1: { fontSize: 26, fontWeight: "800", color: colors.ink },
  label: { fontSize: 14, fontWeight: "700", color: colors.ink },
  inputBox: { flexDirection: "row", alignItems: "center", minHeight: 50, borderWidth: 1.5, borderColor: colors.line, borderRadius: radius.lg, backgroundColor: "#fff" },
  cc: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: space.md, borderRightWidth: 1.5, borderRightColor: colors.line, alignSelf: "stretch" },
  input: { flex: 1, fontSize: 15, color: colors.ink, paddingHorizontal: space.md, paddingVertical: 10 },
  error: { color: colors.red, fontWeight: "700" },
};
