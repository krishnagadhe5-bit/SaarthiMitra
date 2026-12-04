import { createContext, useCallback, useContext, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { Pressable, Text } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors } from "../theme";

interface Item { id: number; kind: "ok" | "error" | "info"; text: string }
interface Api { ok: (t: string) => void; error: (t: string) => void; info: (t: string) => void }
const Ctx = createContext<Api>({ ok() {}, error() {}, info() {} });
export const useToast = () => useContext(Ctx);

const BG = { ok: colors.green, error: colors.red, info: colors.ink };

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Item[]>([]);
  const n = useRef(0);
  const insets = useSafeAreaInsets();
  const push = useCallback((kind: Item["kind"], text: string) => {
    const id = ++n.current;
    setItems((x) => [...x.slice(-2), { id, kind, text }]);
    setTimeout(() => setItems((x) => x.filter((i) => i.id !== id)), kind === "info" ? 12000 : 4500);
  }, []);
  const api = useMemo<Api>(() => ({ ok: (t) => push("ok", t), error: (t) => push("error", t), info: (t) => push("info", t) }), [push]);
  return (
    <Ctx.Provider value={api}>
      {children}
      {items.map((i, idx) => (
        <Pressable key={i.id} onPress={() => setItems((x) => x.filter((y) => y.id !== i.id))} accessibilityLiveRegion="polite"
          style={{ position: "absolute", left: 12, right: 12, top: insets.top + 8 + idx * 64, backgroundColor: BG[i.kind], padding: 14, borderRadius: 12, elevation: 8, zIndex: 100 }}>
          <Text style={{ color: "#fff", fontWeight: "700", fontSize: 15 }}>{i.text}</Text>
        </Pressable>
      ))}
    </Ctx.Provider>
  );
}
