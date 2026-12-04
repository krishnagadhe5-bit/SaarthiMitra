import type { ConfigContext, ExpoConfig } from 'expo/config';

/**
 * Extends app.json. Adds the Google Maps key that Android needs to draw maps in a built (non-Expo-Go) app.
 * The key comes from the environment (GOOGLE_MAPS_ANDROID_API_KEY) and is never written into the repository.
 * Restrict it in Google Cloud to this app's package name + SHA-1 and to "Maps SDK for Android".
 */
export default ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name: config.name ?? 'SaarthiMitra',
  slug: config.slug ?? 'saarthimitra',
  android: {
    ...config.android,
    config: {
      ...config.android?.config,
      googleMaps: { apiKey: process.env.GOOGLE_MAPS_ANDROID_API_KEY ?? '' },
    },
  },
});
