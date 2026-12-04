import { File } from 'expo-file-system';
import * as ImageManipulator from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { Alert, Platform } from 'react-native';
import { LOCAL_MODE } from '../local/config';

export interface PickedImage {
  uri: string;
  mimeType: string;
  fileName: string;
  description?: string;
  /** Web only: the File object returned by the browser picker. */
  file?: Blob;
}

const MAX_SIDE = 1600;

/**
 * Shrinks the photo to at most 1600 px and saves it as JPEG. Camera photos are several megabytes at full
 * size, which is slow or fails on highway mobile data and can exceed the server's upload limit; this also
 * turns formats the server does not accept (e.g. HEIC) into JPEG. If shrinking fails the original is used.
 */
async function toPicked(a: ImagePicker.ImagePickerAsset): Promise<PickedImage> {
  const original = (): PickedImage => {
    const ext = (a.mimeType?.split('/')[1] || 'jpg').replace('jpeg', 'jpg');
    return {
      uri: a.uri,
      mimeType: a.mimeType || 'image/jpeg',
      fileName: a.fileName || `photo-${Date.now()}.${ext}`,
      file: (a as ImagePicker.ImagePickerAsset & { file?: Blob }).file,
    };
  };
  try {
    const big = Math.max(a.width, a.height) > MAX_SIDE;
    const small = await ImageManipulator.manipulateAsync(
      a.uri,
      big ? [{ resize: a.width >= a.height ? { width: MAX_SIDE } : { height: MAX_SIDE } }] : [],
      { compress: 0.7, format: ImageManipulator.SaveFormat.JPEG },
    );
    const fileName = `photo-${Date.now()}-${Math.round(small.width)}x${Math.round(small.height)}.jpg`;
    // Web: FormData needs a Blob, so read the shrunk image back into one.
    const file = Platform.OS === 'web' ? await (await fetch(small.uri)).blob() : undefined;
    return { uri: small.uri, mimeType: 'image/jpeg', fileName, file };
  } catch {
    return original();
  }
}

export async function takePhoto(): Promise<PickedImage | null> {
  const perm = await ImagePicker.requestCameraPermissionsAsync();
  if (!perm.granted) {
    Alert.alert('Camera permission needed', 'Please allow camera access in your phone settings to take photos.');
    return null;
  }
  const r = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.8 });
  return r.canceled || !r.assets[0] ? null : toPicked(r.assets[0]);
}

export async function pickFromGallery(multiple = false, limit = 5): Promise<PickedImage[]> {
  const r = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    quality: 0.8,
    allowsMultipleSelection: multiple,
    selectionLimit: multiple ? limit : 1,
  });
  return r.canceled ? [] : Promise.all(r.assets.map(toPicked));
}

/** Appends an image to FormData in the format each platform expects. */
export function appendImage(form: FormData, field: string, img: PickedImage) {
  if (Platform.OS === 'web' && img.file) {
    form.append(field, img.file, img.fileName);
  } else if (LOCAL_MODE) {
    // Local mode never uploads: local/server.ts only reads the { uri, name, type } part and keeps the uri.
    form.append(field, { uri: img.uri, name: img.fileName, type: img.mimeType } as unknown as Blob);
  } else {
    // The app's fetch is Expo's, which uploads a local file only as an expo-file-system File. It rejects
    // React Native's { uri, name, type } parts, so those uploads never left the phone.
    form.append(field, new File(img.uri) as unknown as Blob, img.fileName);
  }
}
