import { MaterialCommunityIcons } from "@expo/vector-icons";
import type { SkillId } from "../types";

type Name = keyof typeof MaterialCommunityIcons.glyphMap;
const NAMES: Record<SkillId, Name> = {
  engine: "engine",
  tyre: "tire",
  brake: "car-brake-abs",
  electrical: "car-battery",
  clutch: "car-shift-pattern",
  suspension: "arrow-expand-vertical",
  cooling: "radiator",
  fuel: "gas-station",
  general: "wrench",
  other: "dots-horizontal",
};
export const SkillIcon = ({ id, size = 26, color }: { id: SkillId; size?: number; color: string }) => <MaterialCommunityIcons name={NAMES[id]} size={size} color={color} />;
