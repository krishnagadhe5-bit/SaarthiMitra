import { useState } from "react";
import { RefreshControl, ScrollView, View } from "react-native";
import { useRouter } from "expo-router";
import type { Href } from "expo-router";
import { useAuth } from "../../../mechanic/context/Auth";
import { useToast } from "../../../mechanic/context/Toast";
import * as api from "../../../mechanic/lib/api";
import { Empty, ErrorState } from "../../../mechanic/components/ui";
import { DispatchPanel, DutyBand, EarningsPanel, JobCounts, JobRow, Section } from "../../../mechanic/components/dashboard";
import { useLoad } from "../../../mechanic/components/useLoad";
import { colors, radius, space } from "../../../mechanic/theme";

// Notices are still loaded for the bell badge; the full list lives on the Notifications screen.
const loadAll = async () => {
  const [feed, active, done, notes] = await Promise.all([api.listOpenRequests(), api.listJobs("active"), api.listJobs("history"), api.listNotices()]);
  return { feed, active, done, notes };
};

const Block = ({ h }: { h: number }) => <View style={{ height: h, borderRadius: radius.lg, backgroundColor: colors.greySoft }} />;

export default function Dashboard() {
  const { me, setMe } = useAuth();
  const toast = useToast();
  const router = useRouter();
  const { data, error, refreshing, refresh, reload } = useLoad(loadAll, 15000);
  const [busy, setBusy] = useState(false);
  if (!me) return null;
  const go = (href: string) => router.push(href as Href);

  const toggle = async (v: boolean) => {
    setBusy(true);
    try { setMe(await api.setAvailable(v)); await reload(); toast.ok(v ? "You are now Available" : "You are now off duty"); }
    catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };

  // Saved to the profile's max travel distance, so it also applies to the Requests screen.
  const changeRange = async (km: number) => {
    setBusy(true);
    try { setMe(await api.updateMe({ availability: { ...me.availability, maxDistanceKm: km } })); await reload(); toast.ok(`Now showing drivers within ${km} km`); }
    catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };

  const unread = data ? data.notes.filter((n) => !n.read).length : 0;
  const band = <DutyBand me={me} busy={busy} unread={unread} onToggle={toggle} onProfile={() => go("/mechanic/more")} onNotifications={() => go("/mechanic/notifications")} />;
  const pad = { paddingHorizontal: space.lg, gap: space.xl, marginTop: -28 };

  let body;
  if (error && !data) {
    body = <View style={pad}><ErrorState message={error} onRetry={reload} /></View>;
  } else if (!data) {
    body = (
      <View style={pad} accessibilityLabel="Loading dashboard" accessibilityState={{ busy: true }}>
        <View style={{ height: 196, borderRadius: 20, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.line }} />
        <Block h={132} /><Block h={140} />
      </View>
    );
  } else {
    const { feed, active, done } = data;
    const accepted = active.filter((j) => j.jobStatus === "accepted" || j.jobStatus === "travelling").length;
    const inProgress = active.length - accepted;
    const earned = done.reduce((s, j) => s + (j.payment.status === "paid" ? j.completion?.amount ?? 0 : 0), 0);
    const pendingPay = done.reduce((s, j) => s + (j.payment.status === "awaiting_driver" ? j.completion?.amount ?? 0 : 0), 0);
    const ratings = done.map((j) => j.payment.rating).filter((x): x is number => !!x);
    const avg = ratings.length ? (ratings.reduce((a, b) => a + b, 0) / ratings.length).toFixed(1) : "-";
    // Urgent first: jobs where the driver is still waiting for the mechanic to arrive.
    const ordered = [...active].sort((a, b) => Number(b.jobStatus === "accepted" || b.jobStatus === "travelling") - Number(a.jobStatus === "accepted" || a.jobStatus === "travelling"));

    const jobs = (
      <Section title="Active jobs" meta={active.length > 0 ? <JobCounts accepted={accepted} active={inProgress} /> : undefined}
        action={active.length > 3 ? `See all ${active.length}` : undefined} onAction={() => go("/mechanic/jobs")}>
        {active.length === 0 ? (
          <View style={{ backgroundColor: colors.card, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.line, borderStyle: "dashed" }}>
            <Empty icon="construct-outline" title="No active jobs">Requests you accept appear here with their status, truck and driver.</Empty>
          </View>
        ) : <View style={{ gap: space.sm }}>{ordered.slice(0, 3).map((j) => <JobRow key={j.id} j={j} onPress={() => go(`/mechanic/job/${j.id}`)} />)}</View>}
      </Section>
    );

    body = (
      <View style={pad}>
        <DispatchPanel feed={feed} maxKm={me.availability.maxDistanceKm} busy={busy} onView={() => go("/mechanic/requests")} onGoAvailable={() => toggle(true)} onRange={changeRange} />
        {jobs}
        <Section title="Earnings and rating" action="Job history" onAction={() => go("/mechanic/history")}>
          <EarningsPanel earned={earned} pending={pendingPay} completed={done.length} rating={avg} ratingCount={ratings.length} onPress={() => go("/mechanic/history")} />
        </Section>
      </View>
    );
  }

  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.bg }} contentContainerStyle={{ paddingBottom: space.xl * 2 }} showsVerticalScrollIndicator={false}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} colors={[colors.blue]} progressViewOffset={40} />}>
      {band}
      {body}
    </ScrollView>
  );
}
