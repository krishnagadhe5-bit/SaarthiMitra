import { useRef, useState } from "react";
import { Text, View } from "react-native";
import MapView, { Marker } from "react-native-maps";
import * as Location from "expo-location";
import { DEFAULT_CENTER } from "../config";
import type { LatLng } from "../types";
import { colors, font, radius, space } from "../theme";
import { Button, LabelBlock } from "./ui";
import { openAppSettings } from "../lib/media";

/** GPS button + tap-to-place / drag pin map. Location permission is asked only when GPS is tapped. */
export function LocationPicker({ value, onChange, error, label = "Garage location", required }: { value?: LatLng; onChange: (v: LatLng) => void; error?: string; label?: string; required?: boolean }) {
  const map = useRef<MapView>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; settings?: boolean } | null>(null);
  const start = value ?? DEFAULT_CENTER;

  const gps = async () => {
    setMsg(null); setBusy(true);
    try {
      const perm = await Location.requestForegroundPermissionsAsync();
      if (!perm.granted) {
        setMsg({ text: "Location permission was denied. You can still tap the map to drop the pin, or allow location in phone Settings.", settings: !perm.canAskAgain });
        return;
      }
      if (!(await Location.hasServicesEnabledAsync())) { setMsg({ text: "Phone location (GPS) is switched off. Turn it on, or tap the map to place the pin." }); return; }
      const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      const p = { lat: pos.coords.latitude, lng: pos.coords.longitude };
      onChange(p);
      map.current?.animateToRegion({ latitude: p.lat, longitude: p.lng, latitudeDelta: 0.01, longitudeDelta: 0.01 }, 500);
    } catch {
      setMsg({ text: "Could not get your location. Move to an open area, or tap the map to drop the pin." });
    } finally { setBusy(false); }
  };

  return (
    <LabelBlock label={label} required={required} error={error} hint={value ? `Pin set at ${value.lat.toFixed(5)}, ${value.lng.toFixed(5)}. Drag the pin to fine-tune.` : "Tap the map to drop a pin, or use GPS."}>
      <Button title="Use my current location (GPS)" icon="locate" variant="ghost" loading={busy} onPress={gps} />
      <View style={{ height: 260, borderRadius: radius.md, overflow: "hidden", borderWidth: 1.5, borderColor: error ? colors.red : colors.border }}>
        <MapView ref={map} style={{ flex: 1 }} initialRegion={{ latitude: start.lat, longitude: start.lng, latitudeDelta: value ? 0.02 : 0.4, longitudeDelta: value ? 0.02 : 0.4 }}
          onPress={(e) => onChange({ lat: e.nativeEvent.coordinate.latitude, lng: e.nativeEvent.coordinate.longitude })}>
          {value && <Marker draggable coordinate={{ latitude: value.lat, longitude: value.lng }} pinColor={colors.orange} onDragEnd={(e) => onChange({ lat: e.nativeEvent.coordinate.latitude, lng: e.nativeEvent.coordinate.longitude })} />}
        </MapView>
      </View>
      {msg && (
        <View style={{ gap: space.sm }}>
          <Text style={{ color: colors.red, fontSize: font.sm, fontWeight: "600" }}>{msg.text}</Text>
          {msg.settings && <Button title="Open phone settings" variant="ghost" small onPress={openAppSettings} />}
        </View>
      )}
    </LabelBlock>
  );
}
