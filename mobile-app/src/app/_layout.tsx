import { Stack } from "expo-router";

/**
 * Root of the combined SaarthiMitra app.
 *
 *   /             splash animation (src/welcome/SplashScreen)
 *   /welcome      welcome page with "Get Started"
 *   /choose-role  pick Truck Driver or Mechanic
 *   /driver       truck driver app (src/driver)
 *   /mechanic/*   mechanic app (src/app/mechanic, src/mechanic)
 *
 * Each app keeps its own providers, login and navigation inside its own route,
 * so their data and sessions stay separate.
 */
export default function RootLayout() {
  return (
    <Stack screenOptions={{ headerShown: false, animation: "slide_from_right" }}>
      <Stack.Screen name="index" options={{ animation: "none" }} />
      <Stack.Screen name="welcome" options={{ animation: "fade" }} />
      <Stack.Screen name="choose-role" />
      <Stack.Screen name="driver" />
      <Stack.Screen name="mechanic" />
    </Stack>
  );
}
