import { useEffect, useRef, useState } from "react";
import { Pressable, Text, TextInput, View } from "react-native";
import { Button, Notice } from "./ui";
import { errorCode } from "../lib/errors";
import { colors, font, radius, space } from "../theme";

const LEN = 6;

/**
 * Enter the 6-digit code emailed to `email` (the same steps as the driver app's code screen).
 * `onVerify` checks the code and finishes the sign-in; `onResend` asks for a new code.
 */
export function EmailCodeEntry({ email, demoCode, resendAfter, onVerify, onResend, onChangeEmail }: {
  email: string;
  demoCode?: string;
  resendAfter: number;
  onVerify: (code: string) => Promise<void>;
  onResend: () => Promise<{ demoCode?: string; resendAfter: number }>;
  onChangeEmail: () => void;
}) {
  const [code, setCode] = useState("");
  const [demo, setDemo] = useState(demoCode);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [resending, setResending] = useState(false);
  const [left, setLeft] = useState(resendAfter);
  const inputRef = useRef<React.ComponentRef<typeof TextInput>>(null);

  useEffect(() => {
    if (left <= 0) return;
    const t = setTimeout(() => setLeft((x) => x - 1), 1000);
    return () => clearTimeout(t);
  }, [left]);

  const verify = async (value = code) => {
    if (value.length !== LEN) return setError("Enter all 6 digits");
    setBusy(true); setError("");
    try { await onVerify(value); }
    catch (e) { setCode(""); setError((e as Error).message); }
    finally { setBusy(false); }
  };

  const resend = async () => {
    setResending(true); setError("");
    try { const r = await onResend(); setDemo(r.demoCode); setLeft(r.resendAfter); setCode(""); }
    catch (e) { if (errorCode(e) === "OTP_COOLDOWN") setLeft(60); setError((e as Error).message); }
    finally { setResending(false); }
  };

  return (
    <View style={{ gap: space.md }}>
      <Text style={{ fontSize: font.md, color: colors.muted, lineHeight: 22 }}>
        We sent a 6-digit code to <Text style={{ fontWeight: "800", color: colors.ink }}>{email}</Text>. It is valid for 10 minutes. Check your spam folder too.
      </Text>
      {demo ? <Notice tone="orange" title="Demo code – not real verification">No email was sent. Your demo code is {demo}.</Notice> : null}
      <Text style={{ fontSize: font.sm, fontWeight: "700", color: colors.ink }}>Enter verification code</Text>
      <Pressable onPress={() => inputRef.current?.focus()} accessibilityLabel="Verification code input" style={{ flexDirection: "row", justifyContent: "center", gap: space.sm }}>
        {Array.from({ length: LEN }).map((_, i) => (
          <View key={i} style={{ flex: 1, maxWidth: 52, height: 58, borderRadius: radius.md, borderWidth: 2, alignItems: "center", justifyContent: "center", backgroundColor: "#fff",
            borderColor: error ? colors.red : code.length === i ? colors.orange : colors.line }}>
            <Text style={{ fontSize: 24, fontWeight: "800", color: colors.ink }}>{code[i] ?? ""}</Text>
          </View>
        ))}
      </Pressable>
      <TextInput
        ref={inputRef}
        value={code}
        onChangeText={(s) => {
          const v = s.replace(/\D/g, "").slice(0, LEN);
          setCode(v); setError("");
          if (v.length === LEN) verify(v);
        }}
        keyboardType="number-pad"
        textContentType="oneTimeCode"
        autoComplete="one-time-code"
        maxLength={LEN}
        autoFocus
        style={{ position: "absolute", opacity: 0, height: 1, width: 1 }}
      />
      {error ? <Text style={{ color: colors.red, fontWeight: "700" }} accessibilityLiveRegion="polite">{error}</Text> : null}
      <Button title="Verify" icon="checkmark-circle" variant="primary" loading={busy} disabled={code.length !== LEN} onPress={() => verify()} style={{ marginTop: space.sm }} />
      <Button title={left > 0 ? `Resend code in ${left}s` : "Resend code"} variant="ghost" loading={resending} disabled={left > 0 || busy} onPress={resend} />
      <Button title="Change email" variant="ghost" disabled={busy} onPress={onChangeEmail} />
    </View>
  );
}
