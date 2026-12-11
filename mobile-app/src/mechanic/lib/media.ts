import * as ImagePicker from "expo-image-picker";
import * as ImageManipulator from "expo-image-manipulator";
import { Alert, Linking, Platform } from "react-native";

/**
 * Opens the camera or gallery (asking for permission only now) and returns compact
 * JPEG data URIs. Photos are resized so they fit local storage; in production upload
 * the file to object storage instead and keep just the URL.
 */
export async function pickPhotos(source: "camera" | "gallery", limit = 1): Promise<string[]> {
  if (source === "camera") {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) throw new Error("Camera permission was denied. You can choose a photo from the gallery instead, or allow the camera in phone Settings.");
  } else {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) throw new Error("Photo access was denied. You can take a photo with the camera instead, or allow photos in phone Settings.");
  }
  const opts: ImagePicker.ImagePickerOptions = { mediaTypes: ["images"], quality: 0.7, allowsMultipleSelection: source === "gallery" && limit > 1, selectionLimit: Math.max(1, limit) };
  const res = source === "camera" ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
  if (res.canceled) return [];
  const out: string[] = [];
  for (const a of res.assets.slice(0, Math.max(1, limit))) {
    const small = await ImageManipulator.manipulateAsync(a.uri, [{ resize: a.width >= a.height ? { width: 900 } : { height: 900 } }], { compress: 0.6, format: ImageManipulator.SaveFormat.JPEG, base64: true });
    if (!small.base64) throw new Error("This image could not be processed.");
    out.push("data:image/jpeg;base64," + small.base64);
  }
  return out;
}

/** A message the user cannot miss. React Native's Alert does nothing in a browser, so the web uses window.alert. */
export function showMessage(title: string, message: string) {
  if (Platform.OS === "web") { if (typeof window !== "undefined") window.alert(`${title}

${message}`); return; }
  Alert.alert(title, message);
}
/** Phone settings cannot be opened from a browser: say where the permissions are instead of failing. */
export function openAppSettings() {
  if (Platform.OS === "web") { showMessage("Permissions", "In a browser, location and camera access are set from the lock icon next to the address bar (Site settings)."); return; }
  Linking.openSettings().catch(() => showMessage("Phone settings", "Could not open settings. Open your phone Settings, then Apps, then SaarthiMitra, then Permissions."));
}
export const callNumber = (phone: string) => Linking.openURL(`tel:${phone}`);
export const openDirections = (lat: number, lng: number) =>
  Linking.openURL(`https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}&travelmode=driving`);
export const openWhatsApp = (phone: string, text: string) => Linking.openURL(`https://wa.me/91${phone}?text=${encodeURIComponent(text)}`);
