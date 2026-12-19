import { useState } from "react";
import { Alert, Image, Modal, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import type { TextStyle, ViewStyle } from "react-native";
import { useRouter } from "expo-router";
import type { Href } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { useAuth } from "../../mechanic/context/Auth";
import { useToast } from "../../mechanic/context/Toast";
import { Button } from "../../mechanic/components/ui";
import { EmailCodeEntry } from "../../mechanic/components/EmailCode";
import * as api from "../../mechanic/lib/api";
import { errorCode } from "../../mechanic/lib/errors";
import { isEmail } from "../../mechanic/lib/validation";
import { LANGUAGES } from "../../mechanic/lib/constants";
import { DEMO_MODE } from "../../mechanic/config";
import { colors, radius, space } from "../../mechanic/theme";

const markSource = require("../../../assets/mechanic/logo-mark.png");

export default function Login() {
  const { login } = useAuth();
  const toast = useToast();
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState<{ email: string; demoCode?: string; resendAfter: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [langOpen, setLangOpen] = useState(false);

  const register = () => router.replace("/mechanic/register" as Href);

  const send = async () => {
    const address = email.trim().toLowerCase();
    if (!isEmail(address)) return setError("Enter a valid email address");
    setError(""); setBusy(true);
    try {
      const r = await api.sendEmailCode(address, "LOGIN");
      setSent({ email: address, ...r });
    } catch (e) {
      if (errorCode(e) === "USER_NOT_FOUND") {
        Alert.alert("New to SaarthiMitra?", "No mechanic account uses this email. New mechanics can register.", [
          { text: "Cancel", style: "cancel" },
          { text: "Register", onPress: register },
        ]);
      } else setError((e as Error).message);
    } finally { setBusy(false); }
  };

  // The Gate in _layout sends the mechanic to the right screen once signed in.
  const verify = async (code: string) => {
    if (!sent) return;
    await api.verifyEmailCode(sent.email, code);
    await login(sent.email);
  };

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
          <Text style={s.h1} accessibilityRole="header">{sent ? "Verify your email" : "Log in"}</Text>
          {!sent && <Text style={{ fontSize: 14, color: colors.muted, lineHeight: 20 }}>Welcome back! Enter your email address to continue.</Text>}
        </View>

        {!sent ? (
          <View style={{ gap: space.md }}>
            <Text style={s.label}>Email Address</Text>
            <View style={[s.inputBox, !!error && { borderColor: colors.red }]}>
              <Ionicons name="mail-outline" size={20} color={colors.muted} style={{ marginLeft: space.md }} />
              <TextInput
                value={email} onChangeText={(v) => { setEmail(v); setError(""); }}
                placeholder="Enter your email address" placeholderTextColor="#8A97A3"
                keyboardType="email-address" autoCapitalize="none" autoCorrect={false} autoComplete="email" textContentType="emailAddress"
                accessibilityLabel="Email address" returnKeyType="done" onSubmitEditing={send} style={s.input}
              />
            </View>
            {DEMO_MODE && <InfoNote text="Email is not connected in local mode. A demo code will be shown on screen, so this is not real verification." />}
            {error ? <Text style={s.error} accessibilityLiveRegion="polite">{error}</Text> : null}
            <Button title="Continue" icon="arrow-forward" variant="primary" disabled={!email.trim()} loading={busy} onPress={send} style={{ marginTop: space.sm }} />
          </View>
        ) : (
          <EmailCodeEntry
            key={sent.email}
            email={sent.email}
            demoCode={sent.demoCode}
            resendAfter={sent.resendAfter}
            onVerify={verify}
            onResend={() => api.resendEmailCode(sent.email)}
            onChangeEmail={() => setSent(null)}
          />
        )}

        {/* register link */}
        {!sent && (
          <View style={{ alignItems: "center", gap: 6, marginTop: space.md }}>
            <Text style={{ fontSize: 16, color: colors.muted }}>New to SaarthiMitra?</Text>
            <Pressable onPress={register} accessibilityRole="link" hitSlop={8}>
              <Text style={{ fontSize: 17, fontWeight: "800", color: colors.blue, textDecorationLine: "underline" }}>Register as a new mechanic</Text>
            </Pressable>
          </View>
        )}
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
  input: { flex: 1, fontSize: 15, color: colors.ink, paddingHorizontal: space.md, paddingVertical: 10 },
  error: { color: colors.red, fontWeight: "700" },
};
