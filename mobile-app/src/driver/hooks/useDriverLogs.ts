import { useCallback, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { useAuth } from '../context/AuthContext';
import { repositories } from '../data';
import type { FastagInfo, FuelEntry, Journey, TollInfo } from '../types/logs';
import { DEFAULT_LOW_BALANCE } from '../types/logs';

export interface DriverLogs {
  loading: boolean;
  /** The signed-in driver the logs belong to (null when signed out). */
  userId: string | null;
  fuel: FuelEntry[];
  journey: Journey | null;
  fastag: FastagInfo;
  toll: TollInfo | null;
  reload: () => Promise<void>;
}

const EMPTY_FASTAG: FastagInfo = { balance: null, lowBalanceThreshold: DEFAULT_LOW_BALANCE, tagNote: '', updatedAt: null };

/** Loads the driver's own logs from the repositories and refreshes them whenever the screen comes into focus. */
export function useDriverLogs(): DriverLogs {
  const { profile } = useAuth();
  const userId = profile?.id ?? null;
  const [state, setState] = useState<Omit<DriverLogs, 'reload' | 'userId'>>({ loading: true, fuel: [], journey: null, fastag: EMPTY_FASTAG, toll: null });

  const reload = useCallback(async () => {
    if (!userId) return;
    const [fuel, journey, fastag, toll] = await Promise.all([
      repositories.fuel.list(userId),
      repositories.journey.getActive(userId),
      repositories.fastag.get(userId),
      repositories.toll.get(userId),
    ]);
    setState({ loading: false, fuel, journey, fastag, toll });
  }, [userId]);

  useFocusEffect(useCallback(() => {
    reload();
  }, [reload]));

  return { ...state, userId, reload };
}
