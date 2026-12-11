import { Image, Text, View } from "react-native";
import { colors } from "../theme";

const markSource = require("../../../assets/mechanic/logo-mark.png");

/** `brand` is the two-colour wordmark (blue and orange) used under the Profile tab, matching the driver app. */
export function Logo({ light = false, brand = false, size = 22 }: { light?: boolean; brand?: boolean; size?: number }) {
  const box = size * 1.5;
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }} accessibilityLabel="SaarthiMitra">
      <View style={{ width: box, height: box, borderRadius: box / 2, backgroundColor: light ? "#fff" : "transparent", alignItems: "center", justifyContent: "center" }}>
        <Image source={markSource} style={{ width: box * 0.9, height: box * 0.9 }} resizeMode="contain" />
      </View>
      <Text style={{ fontSize: size, fontWeight: "700", color: light ? "#fff" : brand ? colors.blue : colors.ink }}>Saarthi<Text style={{ fontWeight: "800", color: light || brand ? colors.orange : colors.blue }}>Mitra</Text></Text>
    </View>
  );
}
