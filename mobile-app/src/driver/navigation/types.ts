import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { NavigatorScreenParams } from '@react-navigation/native';

export type AuthStackParams = {
  Login: undefined;
  Register: undefined;
  Otp: { email: string; purpose: 'LOGIN' | 'REGISTER'; devOtp?: string; resendAfter: number; demo?: boolean; supabase?: boolean };
};

export type MainStackParams = {
  Tabs: NavigatorScreenParams<TabParams> | undefined;
  Setup: undefined;
  Notifications: undefined;
  Sos: undefined;
  TyreBurst: undefined;
  RequestSent: { id: string; publicId?: string };
  RequestDetail: { id: string };
  Chat: { id: string; publicId: string };
  Feedback: { id: string };
  Report: { requestId?: string };
  Mechanics: { category?: string } | undefined;
  MechanicDetail: { id: string };
  TyreShops: undefined;
  TyreShopDetail: { id: string };
  Food: undefined;
  FoodDetail: { id: string };
  RoutePlanner: undefined;
  Safety: undefined;
  Assistant: undefined;
  EditProfile: undefined;
  Licence: undefined;
  Trucks: undefined;
  TruckForm: { id?: string; fromSetup?: boolean } | undefined;
  Settings: undefined;
  DeleteAccount: undefined;
  Payments: undefined;
  Journey: undefined;
  JourneyMap: undefined;
  ShareLocation: undefined;
  FuelLog: undefined;
  FuelEntry: { id?: string } | undefined;
  Fastag: undefined;
  Recharge: undefined;
  Toll: undefined;
  Info: { kind: 'help' | 'privacy' | 'terms' };
};

export type TabParams = {
  Home: undefined;
  Explore: undefined;
  /** `tab: 'history'` opens Service History directly (e.g. from Profile). */
  Services: { tab?: 'history' } | undefined;
  Profile: undefined;
};

export type AuthScreen<K extends keyof AuthStackParams> = NativeStackScreenProps<AuthStackParams, K>;
export type MainScreen<K extends keyof MainStackParams> = NativeStackScreenProps<MainStackParams, K>;
