import { View } from "react-native";
import { Spinner } from "../../mechanic/components/ui";
import { colors } from "../../mechanic/theme";

/** Splash while the session is restored; the Gate in _layout redirects. */
export default function Index() {
  return <View style={{ flex: 1, backgroundColor: colors.bg, justifyContent: "center" }}><Spinner /></View>;
}
