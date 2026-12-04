import type { ComponentProps } from 'react';
import type { MaterialCommunityIcons } from '@expo/vector-icons';

export type IconName = ComponentProps<typeof MaterialCommunityIcons>['name'];

export interface Option<T extends string = string> {
  value: T;
  label: string;
  icon?: IconName;
}

export const BREAKDOWN_CATEGORIES: Option[] = [
  { value: 'ENGINE', label: 'Engine Problem', icon: 'engine' },
  { value: 'BATTERY', label: 'Battery Problem', icon: 'car-battery' },
  { value: 'BRAKE', label: 'Brake Problem', icon: 'car-brake-alert' },
  { value: 'CLUTCH', label: 'Clutch Problem', icon: 'car-clutch' },
  { value: 'ELECTRICAL', label: 'Electrical Problem', icon: 'flash' },
  { value: 'FUEL', label: 'Fuel Problem', icon: 'gas-station' },
  { value: 'OVERHEATING', label: 'Vehicle Overheating', icon: 'thermometer-alert' },
  { value: 'ACCIDENT', label: 'Accident / Collision', icon: 'car-emergency' },
  { value: 'OTHER', label: 'Other Mechanical Issue', icon: 'cog' },
];

export const TRUCK_TYPES: Option[] = [
  { value: 'OPEN_BODY', label: 'Open body' },
  { value: 'CONTAINER', label: 'Container' },
  { value: 'TRAILER', label: 'Trailer' },
  { value: 'TANKER', label: 'Tanker' },
  { value: 'TIPPER', label: 'Tipper' },
  { value: 'REFRIGERATED', label: 'Refrigerated' },
  { value: 'FLATBED', label: 'Flatbed' },
  { value: 'OTHER', label: 'Other' },
];

export const FUEL_TYPES: Option[] = [
  { value: 'DIESEL', label: 'Diesel' },
  { value: 'CNG', label: 'CNG' },
  { value: 'LNG', label: 'LNG' },
  { value: 'ELECTRIC', label: 'Electric' },
  { value: 'PETROL', label: 'Petrol' },
  { value: 'OTHER', label: 'Other' },
];

export const TYRE_TYPES: Option[] = [
  { value: 'RADIAL', label: 'Radial' },
  { value: 'BIAS', label: 'Bias / Nylon' },
  { value: 'OTHER', label: 'Other' },
];

export const TUBE_TYPES: Option[] = [
  { value: 'TUBELESS', label: 'Tubeless' },
  { value: 'TUBE', label: 'Tube type' },
];

export const COMMON_TYRE_SIZES = ['295/80R22.5', '10.00-20', '11R22.5', '12R22.5', '9.00-20', '315/80R22.5'];

export const TYRE_POSITIONS: Option[] = [
  { value: 'FRONT_LEFT', label: 'Front left' },
  { value: 'FRONT_RIGHT', label: 'Front right' },
  { value: 'REAR_LEFT_OUTER', label: 'Rear left (outer)' },
  { value: 'REAR_LEFT_INNER', label: 'Rear left (inner)' },
  { value: 'REAR_RIGHT_OUTER', label: 'Rear right (outer)' },
  { value: 'REAR_RIGHT_INNER', label: 'Rear right (inner)' },
  { value: 'TRAILER', label: 'Trailer axle' },
  { value: 'OTHER', label: 'Other' },
];

export const LICENCE_TYPES: Option[] = [
  { value: 'HGMV', label: 'HGMV – Heavy goods' },
  { value: 'HMV', label: 'HMV – Heavy motor vehicle' },
  { value: 'HPMV', label: 'HPMV – Heavy passenger' },
  { value: 'TRANS', label: 'Transport' },
  { value: 'LMV', label: 'LMV – Light motor vehicle' },
  { value: 'OTHER', label: 'Other' },
];

export const LANGUAGES: Option<'en' | 'hi' | 'mr'>[] = [
  { value: 'en', label: 'English' },
  { value: 'hi', label: 'हिंदी (Hindi)' },
  { value: 'mr', label: 'मराठी (Marathi)' },
];

export const CUISINES: Option[] = [
  { value: 'ALL', label: 'All' },
  { value: 'MAHARASHTRIAN', label: 'Maharashtrian' },
  { value: 'NORTH_INDIAN', label: 'North Indian' },
  { value: 'SOUTH_INDIAN', label: 'South Indian' },
  { value: 'PUNJABI', label: 'Punjabi' },
  { value: 'OTHER', label: 'Other' },
];

export const FOOD_KINDS: Record<string, string> = {
  RESTAURANT: 'Restaurant',
  DHABA: 'Dhaba',
  FOOD_STALL: 'Food stall',
  HIGHWAY_STOP: 'Highway food stop',
  CAFE: 'Café',
  BAKERY: 'Bakery',
  HOTEL: 'Hotel',
};

export const REPORT_CATEGORIES: Option[] = [
  { value: 'INCORRECT_INFO', label: 'Incorrect service information' },
  { value: 'MISCONDUCT', label: 'Misconduct' },
  { value: 'POOR_SERVICE', label: 'Poor service' },
  { value: 'FRAUD', label: 'Fraudulent activity' },
  { value: 'OTHER', label: 'Other problem' },
];

export const INDIAN_STATES = [
  'Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chhattisgarh', 'Goa', 'Gujarat', 'Haryana', 'Himachal Pradesh',
  'Jharkhand', 'Karnataka', 'Kerala', 'Madhya Pradesh', 'Maharashtra', 'Manipur', 'Meghalaya', 'Mizoram', 'Nagaland', 'Odisha',
  'Punjab', 'Rajasthan', 'Sikkim', 'Tamil Nadu', 'Telangana', 'Tripura', 'Uttar Pradesh', 'Uttarakhand', 'West Bengal',
  'Andaman and Nicobar Islands', 'Chandigarh', 'Dadra and Nagar Haveli and Daman and Diu', 'Delhi', 'Jammu and Kashmir',
  'Ladakh', 'Lakshadweep', 'Puducherry',
];

export const labelOf = (opts: Option[], value?: string | null) => opts.find((o) => o.value === value)?.label ?? value ?? '—';
