import { Text } from "react-native";
import { useRouter } from "expo-router";
import type { Href } from "expo-router";
import * as api from "../lib/api";
import { JOB_STEPS } from "../types";
import { Badge, Button, Card, Empty, ErrorState, Row, Screen, Spinner } from "./ui";
import { PaymentBadge, RequestSummary } from "./RequestCard";
import { useLoad } from "./useLoad";
import { formatDateTime, rupees } from "../lib/geo";
import { colors } from "../theme";

const loadActive = () => api.listJobs("active");
const loadHistory = () => api.listJobs("history");

export function JobList({ kind }: { kind: "active" | "history" }) {
  const router = useRouter();
  const { data: jobs, error, refreshing, refresh, reload } = useLoad(kind === "active" ? loadActive : loadHistory);
  if (error && !jobs) return <Screen><ErrorState message={error} onRetry={reload} /></Screen>;
  if (!jobs) return <Screen scroll={false}><Spinner /></Screen>;
  const active = kind === "active";
  return (
    <Screen refresh={{ refreshing, onRefresh: refresh }}>
      {jobs.length === 0 && (
        <Card>
          <Empty icon={active ? "construct-outline" : "time-outline"} title={active ? "No active jobs" : "No completed jobs yet"}>
            {active ? "Accept a request to start a job." : "Completed repairs and their payment status will be listed here."}
          </Empty>
          {active && <Button title="See new requests" variant="cta" onPress={() => router.push("/mechanic/requests" as Href)} />}
        </Card>
      )}
      {jobs.map((j) => (
        <Card key={j.id}>
          <RequestSummary r={j} actions={
            <>
              <Row>
                <Badge tone="blue">{JOB_STEPS.find((s) => s.id === j.jobStatus)?.label ?? ""}</Badge>
                {!active && <PaymentBadge r={j} />}
                {!active && j.completion && <Text style={{ fontWeight: "800", color: colors.ink }}>{rupees(j.completion.amount)}</Text>}
                {!active && j.payment.rating ? <Text style={{ color: colors.ink }}>Rated {j.payment.rating}/5</Text> : null}
              </Row>
              {!active && j.completion && <Text style={{ color: colors.muted, fontSize: 13 }}>Completed {formatDateTime(j.completion.completedAt)}</Text>}
              <Button title={active ? "Open job" : "View report"} variant={active ? "cta" : "ghost"} onPress={() => router.push(`/mechanic/job/${j.id}` as Href)} />
            </>} />
        </Card>
      ))}
    </Screen>
  );
}
