import { useState } from "react";
import { Text, View } from "react-native";
import * as Location from "expo-location";
import type { LatLng } from "../types";
import { colors, font, space } from "../theme";
import { Button, LabelBlock } from "./ui";

/**
 * Browser version of LocationPicker. The map library used on phones (react-native-maps) does not run in a
 * browser, so here the pin is set only with the GPS button. The phone version is LocationPicker.tsx.
 */
export function LocationPicker({ value, onChange, error, label = "Garage location", required }: { value?: LatLng; onChange: (v: LatLng) => void; error?: string; label?: string; required?: boolean }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const gps = async () => {
    setMsg(null); setBusy(true);
    try {
      const perm = await Location.requestForegroundPermissionsAsync();
      if (!perm.granted) { setMsg("Location permission was denied. Allow location for this site in your browser, then try again."); return; }
      const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      onChange({ lat: pos.coords.latitude, lng: pos.coords.longitude });
    } catch {
      setMsg("Could not get your location. Check that location is allowed for this site, then try again.");
    } finally { setBusy(false); }
  };

  return (
    <LabelBlock label={label} required={required} error={error} hint={value ? `Pin set at ${value.lat.toFixed(5)}, ${value.lng.toFixed(5)}.` : "The map is available in the phone app. Here, use the GPS button to set the pin."}>
      <Button title="Use my current location (GPS)" icon="locate" variant="ghost" loading={busy} onPress={gps} />
      {msg && <View style={{ gap: space.sm }}><Text style={{ color: colors.red, fontSize: font.sm, fontWeight: "600" }}>{msg}</Text></View>}
    </LabelBlock>
  );
}
