import type { ConfigContext, ExpoConfig } from 'expo/config';

/**
 * Extends app.json with the values that must not be written into the repository.
 *
 * Google Maps: the key Android needs to draw maps in a built (non-Expo-Go) app comes from
 * GOOGLE_MAPS_ANDROID_API_KEY. Restrict it in Google Cloud to this app's package name + SHA-1 and to
 * "Maps SDK for Android".
 *
 * Firebase (push notifications): GOOGLE_SERVICES_JSON is the path of `google-services.json`, the file
 * that identifies this app to Firebase.
 *  - EAS builds: a "file" environment variable (EAS puts the file on the build machine and sets the path).
 *  - Local builds: GOOGLE_SERVICES_JSON=./google-services.json in .env.local (both are git-ignored).
 * Without it the app still builds and works; it just cannot receive push notifications.
 */
export default ({ config }: ConfigContext): ExpoConfig => {
  const firebase = process.env.GOOGLE_SERVICES_JSON;
  return {
    ...config,
    name: config.name ?? 'SaarthiMitra',
    slug: config.slug ?? 'saarthimitra',
    android: {
      ...config.android,
      ...(firebase ? { googleServicesFile: firebase } : {}),
      config: {
        ...config.android?.config,
        googleMaps: { apiKey: process.env.GOOGLE_MAPS_ANDROID_API_KEY ?? '' },
      },
    },
  };
};
