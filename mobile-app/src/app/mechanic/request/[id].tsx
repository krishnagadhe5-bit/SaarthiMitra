import { useCallback, useState } from "react";
import { useLocalSearchParams, useRouter } from "expo-router";
import type { Href } from "expo-router";
import { useToast } from "../../../mechanic/context/Toast";
import * as api from "../../../mechanic/lib/api";
import { Body, Button, Card, ErrorState, H1, Notice, Row, Screen, Spinner } from "../../../mechanic/components/ui";
import { ContactRow, DemoBadge, KV } from "../../../mechanic/components/RequestCard";
import { PhotoGallery } from "../../../mechanic/components/ui";
import { useLoad } from "../../../mechanic/components/useLoad";
import { formatDateTime } from "../../../mechanic/lib/geo";
import { callNumber, openDirections } from "../../../mechanic/lib/media";
import { Redirect } from "expo-router";

export default function RequestDetail() {
  const { id = "" } = useLocalSearchParams<{ id: string }>();
  const toast = useToast();
  const router = useRouter();
  const loader = useCallback(() => api.getRequest(id), [id]);
  const { data: r, error, loaded, reload } = useLoad(loader);
  const [busy, setBusy] = useState(false);

  if (error && !loaded) return <Screen><ErrorState message={error} onRetry={reload} /></Screen>;
  if (!loaded) return <Screen scroll={false}><Spinner /></Screen>;
  if (!r) return <Screen><Card><Body>This request is no longer available.</Body><Button title="Back to requests" variant="ghost" onPress={() => router.replace("/mechanic/requests" as Href)} /></Card></Screen>;
  if (r.status !== "open") return <Redirect href={`/mechanic/job/${r.id}` as Href} />;

  const accept = async () => {
    setBusy(true);
    try { await api.acceptRequest(r.id); toast.ok("Request accepted"); router.replace(`/mechanic/job/${r.id}` as Href); }
    catch (e) { toast.error((e as Error).message); router.back(); } finally { setBusy(false); }
  };

  return (
    <Screen footer={<Button title="Accept Request" variant="cta" loading={busy} onPress={accept} />}>
      <Card>
        <Body small muted>Request {r.id}</Body>
        <H1>{r.breakdownType}</H1>
        <DemoBadge r={r} />
        <Notice tone="blue">Review everything below before you accept. Once you accept, no other mechanic can take this job.</Notice>
        <KV label="Driver"><ContactRow r={r} /></KV>
        <KV label="Truck">{`${r.truck.registration} · ${r.truck.model}`}</KV>
        <KV label="Requested">{formatDateTime(r.createdAt)}</KV>
        <KV label="Distance from you">{`${r.distanceKm} km`}</KV>
        <KV label="Breakdown location">{r.location.address}</KV>
        <KV label="Problem described">{r.description}</KV>
        <KV label="Damage photos"><PhotoGallery uris={r.photos} /></KV>
        <Row wrap={false}>
          {r.driver.phone ? <Button title="Call driver" icon="call" variant="ghost" onPress={() => callNumber(r.driver.phone)} /> : null}
          <Button title="Preview route" icon="navigate" variant="ghost" onPress={() => openDirections(r.location.lat, r.location.lng)} />
        </Row>
      </Card>
    </Screen>
  );
}
