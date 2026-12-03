import * as ImagePicker from 'expo-image-picker';
import { Alert, Platform } from 'react-native';

export interface PickedImage {
  uri: string;
  mimeType: string;
  fileName: string;
  description?: string;
  /** Web only: the File object returned by the browser picker. */
  file?: Blob;
}

function toPicked(a: ImagePicker.ImagePickerAsset): PickedImage {
  const ext = (a.mimeType?.split('/')[1] || 'jpg').replace('jpeg', 'jpg');
  return {
    uri: a.uri,
    mimeType: a.mimeType || 'image/jpeg',
    fileName: a.fileName || `photo-${Date.now()}.${ext}`,
    file: (a as ImagePicker.ImagePickerAsset & { file?: Blob }).file,
  };
}

export async function takePhoto(): Promise<PickedImage | null> {
  const perm = await ImagePicker.requestCameraPermissionsAsync();
  if (!perm.granted) {
    Alert.alert('Camera permission needed', 'Please allow camera access in your phone settings to take photos.');
    return null;
  }
  const r = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.6 });
  return r.canceled || !r.assets[0] ? null : toPicked(r.assets[0]);
}

export async function pickFromGallery(multiple = false, limit = 5): Promise<PickedImage[]> {
  const r = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    quality: 0.6,
    allowsMultipleSelection: multiple,
    selectionLimit: multiple ? limit : 1,
  });
  return r.canceled ? [] : r.assets.map(toPicked);
}

/** Appends an image to FormData in the format each platform expects. */
export function appendImage(form: FormData, field: string, img: PickedImage) {
  if (Platform.OS === 'web' && img.file) {
    form.append(field, img.file, img.fileName);
  } else {
    // React Native's FormData accepts { uri, name, type } objects.
    form.append(field, { uri: img.uri, name: img.fileName, type: img.mimeType } as unknown as Blob);
  }
}
