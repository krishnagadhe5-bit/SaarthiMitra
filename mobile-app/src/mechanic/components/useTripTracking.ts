import { useCallback, useEffect, useRef, useState } from "react";
import { AppState } from "react-native";
import { useFocusEffect } from "expo-router";
import * as Location from "expo-location";
import type { LatLng } from "../types";
import { distanceM } from "../lib/geo";

/** Within this distance of the breakdown the mechanic counts as arrived. */
export const ARRIVE_M = 200;
/** Closing this much distance on the breakdown (or moving towards it at speed) counts as travelling. */
const MOVED_M = 150;
const MOVING_MS = 2; // ~7 km/h
/** Fixes less accurate than this are shown but never used to change the job status. */
const MAX_ACCURACY_M = 100;
/** The position is reported at most this often, and at once when the mechanic first comes within NEAR_M. */
const REPORT_EVERY_MS = 30000;
const NEAR_M = 1000;

export type TripState =
  | { kind: "idle" }
  | { kind: "ask" } // permission not decided yet
  | { kind: "denied"; canAskAgain: boolean }
  | { kind: "gps_off" }
  | { kind: "searching"; since: number }
  | { kind: "watching"; distanceM: number; accuracyM: number; at: number } // `at`: when this fix arrived
  | { kind: "error"; message: string };

/** No fix for this long counts as a stale position (the mechanic may then mark arrival by hand). */
export const STALE_FIX_MS = 60000;

/**
 * Foreground-only trip tracking for one job. Watches the phone's real location ONLY while the job screen
 * is open and the app is in front, and stops otherwise. There is no background tracking: that needs
 * expo-task-manager and the expo-location plugin's background/foreground-service flags, neither of which is set up.
 */
export function useTripTracking(
  dest: LatLng | null, step: "accepted" | "travelling" | null, onReach: (to: "travelling" | "arrived") => Promise<boolean>,
  /** Called with accurate fixes while travelling, so the backend knows how close the mechanic is. */
  onPosition?: (position: LatLng) => void,
) {
  const [state, setState] = useState<TripState>({ kind: "idle" });
  const [focused, setFocused] = useState(false);
  const [active, setActive] = useState(AppState.currentState === "active");
  const [attempt, setAttempt] = useState(0);
  const base = useRef<number | null>(null);
  const sent = useRef<Set<string>>(new Set());
  const reach = useRef(onReach);
  useEffect(() => { reach.current = onReach; }, [onReach]);
  const report = useRef(onPosition);
  useEffect(() => { report.current = onPosition; }, [onPosition]);
  const reported = useRef({ at: 0, near: false });

  useFocusEffect(useCallback(() => { setFocused(true); return () => setFocused(false); }, []));
  useEffect(() => { const s = AppState.addEventListener("change", (a) => setActive(a === "active")); return () => s.remove(); }, []);

  const on = !!dest && !!step && focused && active;
  const lat = dest?.lat, lng = dest?.lng;

  useEffect(() => {
    if (!on || lat === undefined || lng === undefined) return;
    let sub: Location.LocationSubscription | null = null;
    let dead = false;
    (async () => {
      try {
        const perm = await Location.getForegroundPermissionsAsync();
        if (dead) return;
        if (!perm.granted) { setState(perm.canAskAgain && perm.status !== "denied" ? { kind: "ask" } : { kind: "denied", canAskAgain: perm.canAskAgain }); return; }
        if (!(await Location.hasServicesEnabledAsync())) { if (!dead) setState({ kind: "gps_off" }); return; }
        if (dead) return;
        setState({ kind: "searching", since: Date.now() });
        sub = await Location.watchPositionAsync(
          { accuracy: Location.Accuracy.High, timeInterval: 5000, distanceInterval: 10 },
          (pos) => {
            if (dead) return;
            const d = distanceM({ lat: pos.coords.latitude, lng: pos.coords.longitude }, { lat, lng });
            const acc = pos.coords.accuracy ?? 9999;
            setState({ kind: "watching", distanceM: d, accuracyM: acc, at: Date.now() });
            if (acc > MAX_ACCURACY_M) return;
            const near = d <= NEAR_M;
            if (Date.now() - reported.current.at >= REPORT_EVERY_MS || (near && !reported.current.near)) {
              reported.current = { at: Date.now(), near };
              report.current?.({ lat: pos.coords.latitude, lng: pos.coords.longitude });
            }
            // Each step is sent once; if saving fails it is forgotten so the next fix can try again.
            const fire = (to: "travelling" | "arrived") => { if (!sent.current.has(to)) { sent.current.add(to); reach.current(to).then((ok) => { if (!ok) sent.current.delete(to); }); } };
            if (d <= ARRIVE_M) return fire("arrived");
            if (base.current === null) { base.current = d; return; }
            const speed = pos.coords.speed ?? 0;
            if (base.current - d >= MOVED_M || (speed >= MOVING_MS && d < base.current)) fire("travelling");
          },
          (reason) => { if (!dead) setState({ kind: "error", message: reason || "Location is not available right now." }); },
        );
        if (dead) sub.remove();
      } catch (e) {
        if (!dead) setState({ kind: "error", message: (e as Error).message || "Location is not available right now." });
      }
    })();
    return () => { dead = true; sub?.remove(); };
  }, [on, lat, lng, attempt]);

  /** Ask for location permission (only when the mechanic taps), or retry after GPS was off or failed. */
  const start = useCallback(async () => {
    if (state.kind === "ask") {
      const perm = await Location.requestForegroundPermissionsAsync();
      if (!perm.granted) { setState({ kind: "denied", canAskAgain: perm.canAskAgain }); return; }
    }
    setAttempt((n) => n + 1);
  }, [state.kind]);

  return { state: on ? state : ({ kind: "idle" } as TripState), start };
}
