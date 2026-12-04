import type { FastagInfo } from '../types/logs';

/** True when the balance the driver typed is below the warning level the driver chose. Nothing else decides "low". */
export const isLowBalance = (info: Pick<FastagInfo, 'balance' | 'lowBalanceThreshold'>): boolean => info.balance != null && info.balance < info.lowBalanceThreshold;
