import { Pressable, Text, View } from "react-native";
import * as api from "../../mechanic/lib/api";
import { Empty, ErrorState, Screen, Spinner } from "../../mechanic/components/ui";
import { ActivityFeed } from "../../mechanic/components/dashboard";
import type { ActivityItem } from "../../mechanic/components/dashboard";
import { useLoad } from "../../mechanic/components/useLoad";
import { colors, font, radius, space } from "../../mechanic/theme";

/** In-app notices stored by the app (request accepted, job completed, payment, account updates). Not push notifications. */
const loadNotices = () => api.listNotices();

export default function Notifications() {
  const { data: notes, error, refreshing, refresh, reload } = useLoad(loadNotices);
  if (error && !notes) return <Screen><ErrorState message={error} onRetry={reload} /></Screen>;
  if (!notes) return <Screen scroll={false}><Spinner /></Screen>;

  const items: ActivityItem[] = notes.map((n) => ({ id: n.id, kind: n.kind ?? "info", text: n.text, at: n.at, unread: !n.read }));
  const unread = notes.filter((n) => !n.read).length;

  return (
    <Screen refresh={{ refreshing, onRefresh: refresh }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: space.sm, minHeight: 48 }}>
        <Text style={{ flex: 1, fontSize: font.sm, lineHeight: 20, color: colors.muted }}>
          {unread ? `${unread} unread` : "All caught up"}
        </Text>
        {unread > 0 && (
          <Pressable onPress={async () => { await api.markNoticesRead(); reload(); }} accessibilityRole="button" style={{ minHeight: 48, justifyContent: "center", paddingLeft: space.md }}>
            <Text style={{ fontSize: font.sm, fontWeight: "700", color: colors.blue }}>Mark all as read</Text>
          </Pressable>
        )}
      </View>
      {items.length === 0 ? (
        <View style={{ backgroundColor: colors.card, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.line }}>
          <Empty icon="notifications-outline" title="No notifications yet">Updates about accepted jobs, completed repairs, payments and your profile will appear here.</Empty>
        </View>
      ) : (
        <View style={{ backgroundColor: colors.card, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.line, padding: space.md }}>
          <ActivityFeed items={items} />
        </View>
      )}
    </Screen>
  );
}
