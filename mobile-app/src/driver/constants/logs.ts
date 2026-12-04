import type { Option } from './options';
import type { InfoSource, JourneyStatus } from '../types/logs';

/** Statuses the driver can set on a journey. They are chosen by the driver, never detected. */
export const JOURNEY_STATUSES: Option<JourneyStatus>[] = [
  { value: 'DRIVING', label: 'Driving', icon: 'steering' },
  { value: 'RESTING', label: 'Resting', icon: 'sleep' },
  { value: 'LOADING_UNLOADING', label: 'Loading / Unloading', icon: 'package-variant' },
  { value: 'FUELLING', label: 'Fuelling', icon: 'gas-station' },
  { value: 'DELAYED', label: 'Delayed', icon: 'clock-alert-outline' },
  { value: 'BREAKDOWN', label: 'Breakdown', icon: 'car-wrench' },
];

export const journeyStatusLabel = (s: JourneyStatus): string => JOURNEY_STATUSES.find((o) => o.value === s)?.label ?? s;

/** Quick choices for the FASTag low-balance warning, in rupees. */
export const LOW_BALANCE_PRESETS: readonly number[] = [200, 500, 1000, 2000];

/** Quick recharge amounts shown on the (unavailable) recharge screen, in rupees. */
export const RECHARGE_AMOUNTS: readonly number[] = [500, 1000, 2000, 5000];

export interface SourceInfo {
  label: string;
  icon: 'cellphone' | 'account-edit-outline' | 'content-save-outline' | 'timer-sand';
}

/** Short tags that tell the driver where a piece of information comes from. */
export const SOURCE_INFO: Record<InfoSource, SourceInfo> = {
  DEVICE: { label: 'Device reading', icon: 'cellphone' },
  DRIVER: { label: 'Entered by you', icon: 'account-edit-outline' },
  LOCAL: { label: 'Saved on this phone', icon: 'content-save-outline' },
  AWAITING: { label: 'Awaiting integration', icon: 'timer-sand' },
};
