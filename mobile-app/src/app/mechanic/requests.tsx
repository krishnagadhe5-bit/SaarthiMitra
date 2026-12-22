import { useState } from "react";
import { Text, View } from "react-native";
import { useRouter } from "expo-router";
import type { Href } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useAuth } from "../../mechanic/context/Auth";
import { useToast } from "../../mechanic/context/Toast";
import * as api from "../../mechanic/lib/api";
import { acceptSafely } from "../../mechanic/lib/retry";
import { confirmAccept } from "../../mechanic/lib/confirm";
import { Button, ErrorState, Notice, Screen } from "../../mechanic/components/ui";
import { FeedState, FeedSummary, RequestListCard, RequestSkeleton } from "../../mechanic/components/requests";
import { useLoad } from "../../mechanic/components/useLoad";
import { colors, font, space } from "../../mechanic/theme";

const loadFeed = () => api.listOpenRequests();

export default function Requests() {
  const { me, setMe } = useAuth();
  const toast = useToast();
  const router = useRouter();
  const { data: feed, error, refreshing, refresh, reload } = useLoad(loadFeed, 15000); // polling now; replace with push/WebSocket
  const [busyId, setBusyId] = useState<string | null>(null);
  const [going, setGoing] = useState(false);
  if (!me) return null;
  if (error && !feed) return <Screen><ErrorState message={error} onRetry={reload} /></Screen>;
  if (!feed) return <Screen scroll={false}><RequestSkeleton /></Screen>;

  const accept = async (id: string) => {
    setBusyId(id);
    try { await acceptSafely(id); toast.ok("Request accepted. Drive safely!"); router.push(`/mechanic/job/${id}` as Href); }
    catch (e) { toast.error((e as Error).message); reload(); } finally { setBusyId(null); }
  };

  const goAvailable = async () => {
    setGoing(true);
    try { setMe(await api.setAvailable(true)); reload(); } catch (e) { toast.error((e as Error).message); } finally { setGoing(false); }
  };

  const maxKm = me.availability.maxDistanceKm;

  return (
    <Screen refresh={{ refreshing, onRefresh: refresh }}>
      {feed.state === "ok" && feed.blocked === "busy" && (
        <Notice tone="orange" title="You have a job in progress">
          <Text style={{ color: colors.ink, fontSize: font.sm + 1, lineHeight: 21 }}>Finish your current job before accepting another request.</Text>
          {feed.activeJobId ? <Button title="Open active job" small variant="ghost" onPress={() => router.push(`/mechanic/job/${feed.activeJobId}` as Href)} /> : null}
        </Notice>
      )}
      {feed.state === "ok" && feed.requests.length > 0 && <FeedSummary count={feed.requests.length} maxKm={maxKm} />}

      {error && (
        <View style={{ flexDirection: "row", gap: space.sm, alignItems: "center" }} accessibilityLiveRegion="polite">
          <Ionicons name="cloud-offline-outline" size={16} color={colors.red} />
          <Text style={{ flex: 1, fontSize: font.sm - 1, lineHeight: 18, color: colors.red }}>Could not refresh. Showing the last list you received.</Text>
        </View>
      )}

      {feed.state === "blocked" ? (
        feed.reason === "not_approved" ? (
          <FeedState icon="shield-outline" tone="grey" title="Requests are locked">Requests unlock after your profile is verified.</FeedState>
        ) : (
          <FeedState icon="pause" tone="grey" title="You're off duty"
            action={<Button title="Go available" variant="success" icon="radio-button-on" loading={going} onPress={goAvailable} />}>
            New requests are paused. Go available to see breakdown requests from drivers near you.
          </FeedState>
        )
      ) : feed.blocked === "no_location" ? (
        <FeedState icon="location-outline" tone="grey" title="We need your location"
          action={<Button title="Set garage location" icon="location" onPress={() => router.push("/mechanic/profile" as Href)} />}>
          Turn on location for this app, or set a pin for your garage in your profile, so requests near you can be shown.
        </FeedState>
      ) : feed.requests.length === 0 ? (
        <FeedState icon="pulse" tone="blue" title="No requests nearby">
          {`New requests appear here automatically. Requests beyond your ${maxKm} km limit are hidden.`}
        </FeedState>
      ) : (
        <View style={{ gap: space.md }}>
          {feed.requests.map((r, i) => (
            <RequestListCard key={r.id} r={r} nearest={i === 0} accepting={busyId === r.id} locked={busyId !== null || feed.blocked === "busy"} distanceFrom={feed.distanceFrom}
              onView={() => router.push(`/mechanic/request/${r.id}` as Href)} onAccept={() => confirmAccept(() => accept(r.id))} />
          ))}
          <Text style={{ fontSize: font.sm - 1, lineHeight: 18, color: colors.muted, textAlign: "center" }}>Requests beyond your {maxKm} km limit are hidden.</Text>
        </View>
      )}
    </Screen>
  );
}
