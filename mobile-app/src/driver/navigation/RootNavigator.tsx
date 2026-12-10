import React, { useEffect } from 'react';
import { View } from 'react-native';
import { NavigationContainer, DefaultTheme, createNavigationContainerRef, useIsFocused } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors } from '../constants/theme';
import { Icon } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { useApp } from '../context/AppContext';
import type { AuthStackParams, MainStackParams, TabParams } from './types';
import { api } from '../api/endpoints';
import { listenForPush } from '../../push/push';

import { SplashScreen } from '../screens/auth/SplashScreen';
import { LoginScreen } from '../screens/auth/LoginScreen';
import { RegisterScreen } from '../screens/auth/RegisterScreen';
import { OtpScreen } from '../screens/auth/OtpScreen';
import { RequestSentScreen } from '../screens/services/RequestSentScreen';
import { TyreShopDetailScreen } from '../screens/tyre/TyreShopDetailScreen';
import { SetupScreen } from '../screens/onboarding/SetupScreen';
import { HomeScreen } from '../screens/dashboard/HomeScreen';
import { ExploreScreen } from '../screens/dashboard/ExploreScreen';
import { MyServicesScreen } from '../screens/services/MyServicesScreen';
import { ProfileScreen } from '../screens/profile/ProfileScreen';
import { NotificationsScreen } from '../screens/notifications/NotificationsScreen';
import { SosScreen } from '../screens/breakdown/SosScreen';
import { TyreBurstScreen } from '../screens/tyre/TyreBurstScreen';
import { TyreShopsScreen } from '../screens/tyre/TyreShopsScreen';
import { RequestDetailScreen } from '../screens/services/RequestDetailScreen';
import { ChatScreen } from '../screens/services/ChatScreen';
import { FeedbackScreen } from '../screens/services/FeedbackScreen';
import { ReportScreen } from '../screens/services/ReportScreen';
import { MechanicsScreen } from '../screens/mechanics/MechanicsScreen';
import { MechanicDetailScreen } from '../screens/mechanics/MechanicDetailScreen';
import { FoodScreen } from '../screens/food/FoodScreen';
import { FoodDetailScreen } from '../screens/food/FoodDetailScreen';
import { RoutePlannerScreen } from '../screens/route/RoutePlannerScreen';
import { SafetyScreen } from '../screens/safety/SafetyScreen';
import { AssistantScreen } from '../screens/assistant/AssistantScreen';
import { EditProfileScreen } from '../screens/profile/EditProfileScreen';
import { LicenceScreen } from '../screens/profile/LicenceScreen';
import { PaymentsScreen } from '../screens/profile/PaymentsScreen';
import { TrucksScreen } from '../screens/truck/TrucksScreen';
import { TruckFormScreen } from '../screens/truck/TruckFormScreen';
import { SettingsScreen } from '../screens/settings/SettingsScreen';
import { InfoScreen } from '../screens/settings/InfoScreen';
import { DeleteAccountScreen } from '../screens/settings/DeleteAccountScreen';
import { JourneyScreen } from '../screens/logs/JourneyScreen';
import { ShareLocationScreen } from '../screens/logs/ShareLocationScreen';
import { JourneyMapScreen } from '../screens/logs/JourneyMapScreen';
import { FuelLogScreen } from '../screens/logs/FuelLogScreen';
import { FuelEntryScreen } from '../screens/logs/FuelEntryScreen';
import { FastagScreen } from '../screens/logs/FastagScreen';
import { RechargeScreen } from '../screens/logs/RechargeScreen';
import { TollScreen } from '../screens/logs/TollScreen';

const AuthStack = createNativeStackNavigator<AuthStackParams>();
const MainStack = createNativeStackNavigator<MainStackParams>();
const Tab = createBottomTabNavigator<TabParams>();

const theme = { ...DefaultTheme, colors: { ...DefaultTheme.colors, primary: colors.primary, background: colors.background, card: colors.surface, text: colors.text } };
const headerOptions = {
  headerStyle: { backgroundColor: colors.surface },
  headerTintColor: colors.primary,
  headerTitleStyle: { fontWeight: '800' as const, color: colors.text },
  headerShadowVisible: false,
  headerBackTitle: 'Back',
};

/**
 * Inactive tabs stay mounted; this hides them from screen readers so only the open tab is read
 * (on the web they were still in the accessibility tree beneath the active tab).
 */
function TabSceneA11y({ children }: { children: React.ReactNode }) {
  const focused = useIsFocused();
  return (
    <View style={{ flex: 1 }} aria-hidden={!focused} accessibilityElementsHidden={!focused} importantForAccessibility={focused ? 'auto' : 'no-hide-descendants'}>
      {children}
    </View>
  );
}

function Tabs() {
  const { t, unread } = useApp();
  const insets = useSafeAreaInsets();
  return (
    <Tab.Navigator
      screenLayout={({ children }) => <TabSceneA11y>{children}</TabSceneA11y>}
      screenOptions={({ route }) => ({
        ...headerOptions,
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.textMuted,
        tabBarLabelStyle: { fontSize: 13, fontWeight: '700' },
        tabBarStyle: { height: 58 + insets.bottom, paddingTop: 6, paddingBottom: Math.max(insets.bottom, 6), backgroundColor: colors.surface, borderTopColor: colors.border },
        tabBarIcon: ({ color, focused }) => {
          const icons = { Home: focused ? 'home' : 'home-outline', Explore: focused ? 'compass' : 'compass-outline', Services: focused ? 'clipboard-list' : 'clipboard-list-outline', Profile: focused ? 'account-circle' : 'account-circle-outline' } as const;
          return <Icon name={icons[route.name]} size={26} color={color} />;
        },
      })}
    >
      <Tab.Screen name="Home" component={HomeScreen} options={{ title: t('home'), headerShown: false, tabBarBadge: unread ? unread : undefined }} />
      <Tab.Screen name="Explore" component={ExploreScreen} options={{ title: t('explore') }} />
      <Tab.Screen name="Services" component={MyServicesScreen} options={{ title: t('myServices') }} />
      <Tab.Screen name="Profile" component={ProfileScreen} options={{ title: t('profile') }} />
    </Tab.Navigator>
  );
}

function Main() {
  const { isNewUser } = useAuth();
  const { t, tx } = useApp();
  return (
    <MainStack.Navigator initialRouteName={isNewUser ? 'Setup' : 'Tabs'} screenOptions={headerOptions}>
      <MainStack.Screen name="Tabs" component={Tabs} options={{ headerShown: false }} />
      <MainStack.Screen name="Setup" component={SetupScreen} options={{ title: tx('Set up your account') }} />
      <MainStack.Screen name="Notifications" component={NotificationsScreen} options={{ title: t('notifications') }} />
      <MainStack.Screen name="Sos" component={SosScreen} options={{ title: t('emergencySos') }} />
      <MainStack.Screen name="TyreBurst" component={TyreBurstScreen} options={{ title: t('tyreBurst') }} />
      <MainStack.Screen name="TyreShops" component={TyreShopsScreen} options={{ title: tx('Tyre shops nearby') }} />
      <MainStack.Screen name="TyreShopDetail" component={TyreShopDetailScreen} options={{ title: tx('Tyre shop') }} />
      <MainStack.Screen name="RequestSent" component={RequestSentScreen} options={{ title: tx('Request sent'), headerBackVisible: false }} />
      <MainStack.Screen name="RequestDetail" component={RequestDetailScreen} options={{ title: tx('Request') }} />
      <MainStack.Screen name="Chat" component={ChatScreen} options={{ title: tx('Messages') }} />
      <MainStack.Screen name="Feedback" component={FeedbackScreen} options={{ title: tx('Rate service') }} />
      <MainStack.Screen name="Report" component={ReportScreen} options={{ title: tx('Report a problem') }} />
      <MainStack.Screen name="Mechanics" component={MechanicsScreen} options={{ title: t('findMechanic') }} />
      <MainStack.Screen name="MechanicDetail" component={MechanicDetailScreen} options={{ title: tx('Mechanic') }} />
      <MainStack.Screen name="Food" component={FoodScreen} options={{ title: t('foodNearby') }} />
      <MainStack.Screen name="FoodDetail" component={FoodDetailScreen} options={{ title: tx('Place') }} />
      <MainStack.Screen name="RoutePlanner" component={RoutePlannerScreen} options={{ title: tx('Route planner') }} />
      <MainStack.Screen name="Safety" component={SafetyScreen} options={{ title: tx('Safety & rest') }} />
      <MainStack.Screen name="Assistant" component={AssistantScreen} options={{ title: t('assistant') }} />
      <MainStack.Screen name="EditProfile" component={EditProfileScreen} options={{ title: tx('Personal information') }} />
      <MainStack.Screen name="Licence" component={LicenceScreen} options={{ title: tx('Driving licence') }} />
      <MainStack.Screen name="Payments" component={PaymentsScreen} options={{ title: tx('Payment history') }} />
      <MainStack.Screen name="Trucks" component={TrucksScreen} options={{ title: t('myTrucks') }} />
      <MainStack.Screen name="TruckForm" component={TruckFormScreen} options={{ title: tx('Truck') }} />
      <MainStack.Screen name="Settings" component={SettingsScreen} options={{ title: tx('Settings') }} />
      <MainStack.Screen name="DeleteAccount" component={DeleteAccountScreen} options={{ title: tx('Delete Account') }} />
      <MainStack.Screen name="Journey" component={JourneyScreen} options={{ title: tx('Ongoing Journey') }} />
      <MainStack.Screen name="JourneyMap" component={JourneyMapScreen} options={{ title: tx('Journey map') }} />
      <MainStack.Screen name="ShareLocation" component={ShareLocationScreen} options={{ title: tx('Share Live Location') }} />
      <MainStack.Screen name="FuelLog" component={FuelLogScreen} options={{ title: tx('Fuel Log') }} />
      <MainStack.Screen name="FuelEntry" component={FuelEntryScreen} options={({ route }) => ({ title: tx(route.params?.id ? 'Edit fuel entry' : 'Add Fuel') })} />
      <MainStack.Screen name="Fastag" component={FastagScreen} options={{ title: tx('Fastag Status') }} />
      <MainStack.Screen name="Recharge" component={RechargeScreen} options={{ title: tx('Recharge') }} />
      <MainStack.Screen name="Toll" component={TollScreen} options={{ title: tx('Upcoming Toll Plaza') }} />
      <MainStack.Screen name="Info" component={InfoScreen} options={{ title: tx('Information') }} />
    </MainStack.Navigator>
  );
}

function Auth() {
  const { t, tx } = useApp();
  return (
    <AuthStack.Navigator screenOptions={headerOptions}>
      <AuthStack.Screen name="Login" component={LoginScreen} options={{ headerShown: false }} />
      <AuthStack.Screen name="Register" component={RegisterScreen} options={{ title: t('register') }} />
      <AuthStack.Screen name="Otp" component={OtpScreen} options={{ title: tx('Verify email') }} />
    </AuthStack.Navigator>
  );
}

const navigation = createNavigationContainerRef<MainStackParams>();

/** While a driver is signed in: a tapped notification opens the request it is about, and the unread count follows. */
function usePushNavigation(signedIn: boolean) {
  const { refreshUnread } = useApp();
  useEffect(() => {
    if (!signedIn) return;
    return listenForPush('driver', api.registerPush, (data) => {
      refreshUnread();
      const open = (tries: number) => {
        // After a tap that started the app, the screens may need a moment to mount.
        if (!navigation.isReady()) { if (tries > 0) setTimeout(() => open(tries - 1), 300); return; }
        if (data.requestId) navigation.navigate('RequestDetail', { id: data.requestId });
        else navigation.navigate('Notifications');
      };
      open(10);
    });
  }, [signedIn, refreshUnread]);
}

export function RootNavigator() {
  const { status } = useAuth();
  usePushNavigation(status === 'signedIn');
  if (status === 'loading') return <SplashScreen />;
  return (
    <NavigationContainer theme={theme} ref={navigation}>
      {status === 'signedIn' ? <Main /> : <Auth />}
    </NavigationContainer>
  );
}
