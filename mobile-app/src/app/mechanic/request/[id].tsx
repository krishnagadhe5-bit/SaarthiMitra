import { useCallback, useState } from "react";
import { Redirect, useLocalSearchParams, useRouter } from "expo-router";
import type { Href } from "expo-router";
import { useToast } from "../../../mechanic/context/Toast";
import * as api from "../../../mechanic/lib/api";
import { Body, Button, Card, ErrorState, H1, Notice, PhotoGallery, Row, Screen, Spinner } from "../../../mechanic/components/ui";
import { ContactRow, DemoBadge, KV } from "../../../mechanic/components/RequestCard";
import { useLoad } from "../../../mechanic/components/useLoad";
import { acceptSafely } from "../../../mechanic/lib/retry";
import { confirmAccept } from "../../../mechanic/lib/confirm";
import { distanceNote, formatDateTime, kmLabel, placeLabel, truckLabel } from "../../../mechanic/lib/geo";
import { callNumber, openDirections } from "../../../mechanic/lib/media";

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
    try { await acceptSafely(r.id); toast.ok("Request accepted"); router.replace(`/mechanic/job/${r.id}` as Href); }
    catch (e) { toast.error((e as Error).message); router.back(); } finally { setBusy(false); }
  };

  return (
    <Screen footer={<Button title="Accept Request" variant="cta" loading={busy} onPress={() => confirmAccept(accept)} />}>
      <Card>
        <Body small muted>Request {r.id}</Body>
        <H1>{r.breakdownType}</H1>
        <DemoBadge r={r} />
        <Notice tone="blue">Review everything below before you accept. Once you accept, no other mechanic can take this job.</Notice>
        <KV label="Driver"><ContactRow r={r} /></KV>
        <KV label="Truck">{truckLabel(r.truck)}</KV>
        <KV label="Requested">{formatDateTime(r.createdAt)}</KV>
        <KV label="Distance">{r.distanceKm === null ? kmLabel(null) : `${kmLabel(r.distanceKm)}, ${distanceNote(r.distanceFrom)}`}</KV>
        <KV label="Breakdown location">{placeLabel(r.location)}</KV>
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
