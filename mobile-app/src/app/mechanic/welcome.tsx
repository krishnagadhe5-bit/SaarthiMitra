import { Image, Text, View } from "react-native";
import { useRouter } from "expo-router";
import type { Href } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { SafeAreaView } from "react-native-safe-area-context";
import { Button, Card } from "../../mechanic/components/ui";
import { colors, space } from "../../mechanic/theme";

const STEPS: { icon: keyof typeof Ionicons.glyphMap; t: string; d: string }[] = [
  { icon: "clipboard-outline", t: "Register", d: "Tell us about yourself, your garage and the repairs you can do." },
  { icon: "shield-checkmark-outline", t: "Get verified", d: "Upload your ID. Our team reviews it before you receive live requests." },
  { icon: "location-outline", t: "Receive requests", d: "Accept nearby truck breakdown jobs and navigate to the driver." },
];

export default function Welcome() {
  const router = useRouter();
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <SafeAreaView edges={["top"]} style={{ backgroundColor: colors.blue }}>
        <View style={{ paddingHorizontal: space.lg, paddingTop: space.md, paddingBottom: space.lg, gap: space.md }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: space.md }}>
            <View style={{ width: 76, height: 76, borderRadius: 38, backgroundColor: "#fff", alignItems: "center", justifyContent: "center" }}>
              <Image source={require("../../../assets/mechanic/logo-mark.png")} style={{ width: 68, height: 68 }} resizeMode="contain" accessibilityLabel="SaarthiMitra logo" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ color: "#fff", fontSize: 24, fontWeight: "800" }}>
                Saarthi<Text style={{ color: colors.orange }}>Mitra</Text>
              </Text>
              <Text style={{ color: "#fff", opacity: 0.9, fontSize: 12, marginTop: 2 }}>Driving Safety, Delivering Trust</Text>
            </View>
          </View>
          <Text style={{ color: "#fff", fontSize: 22, fontWeight: "800", lineHeight: 28 }}>Help stranded trucks. Grow your garage.</Text>
          <Text style={{ color: "#fff", opacity: 0.92, fontSize: 13, lineHeight: 19 }}>Join as a verified mechanic and get truck breakdown requests from drivers near you.</Text>
        </View>
      </SafeAreaView>
      <View style={{ flex: 1, padding: space.lg, justifyContent: "space-between" }}>
        <Card style={{ gap: 8 }}>
          <Text style={{ fontSize: 17, fontWeight: "800", color: colors.ink }}>Mechanic App</Text>
          <Text style={{ color: colors.muted, fontSize: 13, lineHeight: 18 }}>Registration takes about 10 minutes. You can stop anytime and continue later.</Text>
          <Button title="Register as a New Mechanic" variant="cta" onPress={() => router.push("/mechanic/register" as Href)} />
          <Button title="Login as an Existing Mechanic" variant="ghost" onPress={() => router.push("/mechanic/login" as Href)} />
        </Card>
        <View style={{ gap: 12 }}>
          {STEPS.map((s, i) => (
            <View key={s.t} style={{ flexDirection: "row", gap: 12, alignItems: "flex-start" }}>
              <View style={{ width: 28, height: 28, borderRadius: 14, backgroundColor: colors.orange, alignItems: "center", justifyContent: "center" }}>
                <Text style={{ fontWeight: "800", fontSize: 13, color: colors.ink }}>{i + 1}</Text>
              </View>
              <View style={{ flex: 1 }}>
                <View style={{ height: 28, flexDirection: "row", gap: 6, alignItems: "center" }}>
                  <Ionicons name={s.icon} size={16} color={colors.blue} />
                  <Text style={{ fontSize: 15, fontWeight: "800", color: colors.ink }}>{s.t}</Text>
                </View>
                <Text style={{ color: colors.muted, fontSize: 13, lineHeight: 18 }}>{s.d}</Text>
              </View>
            </View>
          ))}
        </View>
      </View>
    </View>
  );
}
