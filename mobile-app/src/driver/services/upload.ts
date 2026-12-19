import { File } from 'expo-file-system';
import * as ImageManipulator from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { Platform } from 'react-native';
// The app's Alert wrapper: translated, and shown in a browser too (react-native's Alert is silent on web).
import { Alert } from '../components/T';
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
 * Picker quality. Must stay 1: on Android any other value makes expo-image-picker decode the full-size
 * photo into memory to re-compress it (50 MP is about 200 MB), which closed the app after a capture on
 * many phones. At 1 it only copies the file; toPicked shrinks it below without loading it at full size.
 */
const PICKER_QUALITY = 1;

/**
 * Shrinks the photo to at most 1600 px and saves it as JPEG. Camera photos are several megabytes at full
 * size, which is slow or fails on highway mobile data and can exceed the server's upload limit; this also
 * turns formats the server does not accept (e.g. HEIC) into JPEG. If shrinking fails the original is used.
 * maxWidth/maxHeight make the decoder read the photo already downsampled, so the full-size image is
 * never held in memory (the old manipulateAsync decoded it at full size: the second cause of the crash).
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
    const image = await ImageManipulator.ImageManipulator.manipulate(a.uri, { maxWidth: MAX_SIDE, maxHeight: MAX_SIDE }).renderAsync();
    const small = await image.saveAsync({ compress: 0.7, format: ImageManipulator.SaveFormat.JPEG });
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
  let r: ImagePicker.ImagePickerResult;
  try {
    r = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: PICKER_QUALITY });
  } catch {
    // Was unhandled: the Camera button then did nothing and showed no message.
    Alert.alert('Could not open the camera', 'Please try again, or choose the photo from the gallery.');
    return null;
  }
  return r.canceled || !r.assets[0] ? null : toPicked(r.assets[0]);
}

/** True unless the picker reports a file type that is not an image (web pickers can return any file). */
function isImage(a: ImagePicker.ImagePickerAsset): boolean {
  if (a.mimeType) return a.mimeType.startsWith('image/');
  return a.type == null || a.type === 'image';
}

const NOT_A_PHOTO = 'Only photos (JPG or PNG) can be added. Please choose a photo.';

export async function pickFromGallery(multiple = false, limit = 5): Promise<PickedImage[]> {
  let r: ImagePicker.ImagePickerResult;
  try {
    r = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      quality: PICKER_QUALITY,
      allowsMultipleSelection: multiple,
      selectionLimit: multiple ? limit : 1,
    });
  } catch {
    Alert.alert('Could not add this file', NOT_A_PHOTO);
    return [];
  }
  if (r.canceled) return [];
  const images = r.assets.filter(isImage);
  // Tell the driver instead of ignoring a non-image file silently.
  if (images.length < r.assets.length) Alert.alert('File not added', NOT_A_PHOTO);
  return Promise.all(images.map(toPicked));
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
