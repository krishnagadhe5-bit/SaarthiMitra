import { useState } from "react";
import { View } from "react-native";
import { useRouter } from "expo-router";
import type { Href } from "expo-router";
import * as api from "../../../mechanic/lib/api";
import { Button, Empty, ErrorState, Screen } from "../../../mechanic/components/ui";
import { ActiveJobCard, CompletedJobCard, JobSummary, JobsSkeleton, Segments } from "../../../mechanic/components/jobs";
import { useLoad } from "../../../mechanic/components/useLoad";
import { colors, radius, space } from "../../../mechanic/theme";

/** Same two existing queries the app already uses: active jobs (Jobs tab) and completed jobs (Job History). */
const loadJobs = async () => {
  const [active, done] = await Promise.all([api.listJobs("active"), api.listJobs("history")]);
  return { active, done };
};

type Tab = "active" | "completed";

export default function Jobs() {
  const router = useRouter();
  const { data, error, refreshing, refresh, reload } = useLoad(loadJobs);
  const [tab, setTab] = useState<Tab>("active");
  if (error && !data) return <Screen><ErrorState message={error} onRetry={reload} /></Screen>;
  if (!data) return <Screen scroll={false}><JobsSkeleton /></Screen>;

  const { active, done } = data;
  const open = (id: string) => router.push(`/mechanic/job/${id}` as Href);
  const waitingParts = active.filter((j) => j.jobStatus === "waiting_parts" || !!j.neededParts?.trim()).length;
  const awaitingPay = done.filter((j) => j.payment.status === "awaiting_driver").length;
  const emptyShell = { backgroundColor: colors.card, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.line, borderStyle: "dashed" as const, padding: space.sm };

  return (
    <Screen refresh={{ refreshing, onRefresh: refresh }}>
      <JobSummary active={active.length} waitingParts={waitingParts} completed={done.length} awaitingPay={awaitingPay} />

      <Segments value={tab} onChange={setTab} options={[
        { id: "active", label: "Active", count: active.length },
        { id: "completed", label: "Completed", count: done.length },
      ]} />

      {tab === "active" ? (
        active.length === 0 ? (
          <View style={emptyShell}>
            <Empty icon="construct-outline" title="No active jobs">Accept a request to start a job. Its status, truck and driver will appear here.</Empty>
            <Button title="See new requests" variant="cta" onPress={() => router.push("/mechanic/requests" as Href)} />
          </View>
        ) : (
          <View style={{ gap: space.md }}>{active.map((j) => <ActiveJobCard key={j.id} j={j} onPress={() => open(j.id)} />)}</View>
        )
      ) : done.length === 0 ? (
        <View style={emptyShell}>
          <Empty icon="checkmark-done-outline" title="No completed jobs yet">Completed repairs appear here with their amount and payment status.</Empty>
        </View>
      ) : (
        <View style={{ gap: space.md }}>{done.map((j) => <CompletedJobCard key={j.id} j={j} onPress={() => open(j.id)} />)}</View>
      )}
    </Screen>
  );
}
