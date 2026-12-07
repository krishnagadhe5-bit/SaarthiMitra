import { useEffect, useState } from "react";
import { AppState } from "react-native";
import * as Location from "expo-location";
import * as api from "../lib/api";

/** How often the position is sent while the mechanic is Available and the app is open. */
const EVERY_MS = 2 * 60000;

/**
 * Shares the mechanic's position with SaarthiMitra while they are Available, so nearby requests are
 * matched from where they really are. Deliberately limited:
 *  - only while Available (the backend refuses positions from an offline mechanic);
 *  - only while the app is open and in front: there is no background tracking;
 *  - one low-power fix every two minutes, never continuous GPS;
 *  - it never asks for location permission: that happens where the mechanic turns Available.
 * During a job, the job screen reports more often on its own (useTripTracking).
 */
export function useOnlinePosition(available: boolean) {
  const [active, setActive] = useState(AppState.currentState === "active");
  useEffect(() => { const s = AppState.addEventListener("change", (a) => setActive(a === "active")); return () => s.remove(); }, []);

  useEffect(() => {
    if (!available || !active) return;
    let stopped = false;
    const send = async () => {
      try {
        if (!(await Location.getForegroundPermissionsAsync()).granted) return;
        const p = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
        if (!stopped) await api.reportPosition({ lat: p.coords.latitude, lng: p.coords.longitude });
      } catch {
        /* no fix or no network right now: the next round tries again */
      }
    };
    send();
    const timer = setInterval(send, EVERY_MS);
    return () => { stopped = true; clearInterval(timer); };
  }, [available, active]);
}
