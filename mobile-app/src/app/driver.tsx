import DriverApp from "../driver/DriverApp";

/**
 * The truck driver app uses React Navigation (@react-navigation/native) with its own
 * NavigationContainer. Expo Router ships its own internal copy of React Navigation,
 * so the driver's navigator runs as a separate, self-contained tree inside this route.
 */
export default function DriverRoute() {
  return <DriverApp />;
}
