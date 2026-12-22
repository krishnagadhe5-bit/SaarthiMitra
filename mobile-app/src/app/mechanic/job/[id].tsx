import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, AppState, Pressable, Text, View } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useLocalSearchParams, useRouter } from "expo-router";
import type { Href } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import * as api from "../../../mechanic/lib/api";
import { useAuth } from "../../../mechanic/context/Auth";
import { useToast } from "../../../mechanic/context/Toast";
import type { JobStatus, RequestView } from "../../../mechanic/types";
import { VISIBLE_STEPS } from "../../../mechanic/types";
import { Badge, Body, Button, Card, ErrorState, H1, H2, Notice, PhotoGallery, Row, Screen, Sheet, Spinner, Stack, TextField } from "../../../mechanic/components/ui";
import { ContactRow, DemoBadge, KV, PaymentBadge } from "../../../mechanic/components/RequestCard";
import { CompletionReport, FinishSheet, ReceiptSheet } from "../../../mechanic/components/completion";
import { useLoad } from "../../../mechanic/components/useLoad";
import { ARRIVE_M, STALE_FIX_MS, useTripTracking } from "../../../mechanic/components/useTripTracking";
import type { TripState } from "../../../mechanic/components/useTripTracking";
import { callNumber, openAppSettings, openDirections } from "../../../mechanic/lib/media";
import { distanceLabel, distanceNote, formatDateTime, kmLabel, placeLabel, truckLabel } from "../../../mechanic/lib/geo";
import { errorCode } from "../../../mechanic/lib/errors";
import { buildReceipt } from "../../../mechanic/lib/receipt";
import type { Receipt } from "../../../mechanic/lib/receipt";
import { DEMO_MODE, LOCAL_MODE } from "../../../mechanic/config";
import { colors, font, radius, space } from "../../../mechanic/theme";

/** How often an open job screen re-reads the job, so a cancellation or change shows without a manual refresh. */
const POLL_MS = 12000;
const KEEP_OPEN_KEY = "sm_mechanic_keep_open_notice";

/** Jobs saved before the simplified workflow may be in an on-site stage; they count as "arrived". */
const onSite = (s?: JobStatus) => s === "arrived" || s === "inspecting" || s === "repairing" || s === "waiting_parts";
const visibleOf = (s?: JobStatus): JobStatus | undefined => (onSite(s) ? "arrived" : s);

export default function JobDetail() {
  const { id = "" } = useLocalSearchParams<{ id: string }>();
  const { me } = useAuth();
  const toast = useToast();
  const router = useRouter();
  const loader = useCallback(() => api.getJob(id), [id]);
  const [finish, setFinish] = useState(false);
  const [partsOpen, setPartsOpen] = useState(false);
  const [releaseOpen, setReleaseOpen] = useState(false);
  // Polling pauses while a form is open, so a refresh never lands in the middle of typing.
  const { data: job, error, loaded, reload, setData } = useLoad(loader, finish || partsOpen || releaseOpen ? undefined : POLL_MS);
  // Coming back to the app re-reads the job at once (a cancellation may have happened meanwhile).
  useEffect(() => { const s = AppState.addEventListener("change", (a) => { if (a === "active") reload(); }); return () => s.remove(); }, [reload]);
  const [manualBusy, setManualBusy] = useState(false);
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [receiptBusy, setReceiptBusy] = useState(false);

  const advance = useCallback(async (to: "travelling" | "arrived", by: "gps" | "manual") => {
    try {
      setData(await api.advanceTrip(id, to, by));
      toast.ok(to === "arrived" ? (by === "gps" ? "You have arrived at the breakdown location." : "Marked as arrived.") : "On the way: travelling to the location.");
      return true;
    } catch (e) {
      // TOO_FAR: the server says the mechanic is not near enough to mark arrival; show its message. CLOSED: the job ended meanwhile.
      toast.error((e as Error).message);
      if (errorCode(e) === "CLOSED") reload();
      return false;
    }
  }, [id, setData, toast, reload]);

  // Location tracking runs only for an open job that is not yet on site, and only while this screen is in front.
  const tripStep = job && job.status === "accepted" && (job.jobStatus === "accepted" || job.jobStatus === "travelling") ? job.jobStatus : null;
  const onReach = useCallback((to: "travelling" | "arrived") => advance(to, "gps"), [advance]);
  // If the job was closed (cancelled or completed) the report is refused with CLOSED: re-read the job, which stops tracking.
  const onPosition = useCallback((position: { lat: number; lng: number }) => { api.reportJobPosition(id, position).catch((e) => { if (errorCode(e) === "CLOSED") reload(); }); }, [id, reload]);
  const trip = useTripTracking(job ? { lat: job.location.lat, lng: job.location.lng } : null, tripStep, onReach, onPosition);

  // Position is only shared while this screen is open and the phone is in front: say so once.
  const watching = trip.state.kind === "watching";
  useEffect(() => {
    if (!watching) return;
    AsyncStorage.getItem(KEEP_OPEN_KEY).then((v) => { if (!v) { toast.info("Keep the app open while travelling so the driver can see you"); AsyncStorage.setItem(KEEP_OPEN_KEY, "1").catch(() => undefined); } }).catch(() => undefined);
  }, [watching, toast]);

  if (error && !loaded) return <Screen><ErrorState message={error} onRetry={reload} /></Screen>;
  if (!loaded) return <Screen scroll={false}><Spinner /></Screen>;
  if (!job) return <Screen><Card><Body>This job was not found or is not assigned to you.</Body><Button title="Back to my jobs" variant="ghost" onPress={() => router.replace("/mechanic/jobs" as Href)} /></Card></Screen>;

  // Each status is handled on purpose: only an "accepted" job is active. "open" is not this mechanic's job.
  const closed = job.status === "completed";
  const cancelled = job.status === "cancelled";
  const active = job.status === "accepted";
  if (job.status === "open") return <Screen><Card><Body>This job is not assigned to you.</Body><Button title="Back to my jobs" variant="ghost" onPress={() => router.replace("/mechanic/jobs" as Href)} /></Card></Screen>;
  const shown = visibleOf(job.jobStatus);
  const canFinish = active && onSite(job.jobStatus);

  const markArrived = async () => { setManualBusy(true); await advance("arrived", "manual"); setManualBusy(false); };
  const openReceipt = async () => {
    if (!me) return;
    setReceiptBusy(true);
    try { const j = await api.ensureInvoice(job.id); setData(j); setReceipt(buildReceipt(me, j)); }
    catch (e) { toast.error((e as Error).message); } finally { setReceiptBusy(false); }
  };

  return (
    <Screen>
      {cancelled && (
        <Notice tone="orange" title="This request was cancelled">
          The request is no longer active, so there is nothing more to do. If you were already on the way, you can stop. Contact details and navigation have been removed.
        </Notice>
      )}
      <Card>
        <Body small muted>Job {job.id}</Body>
        <H1>{job.breakdownType}</H1>
        <Row><DemoBadge r={job} />{closed && <PaymentBadge r={job} />}{cancelled && <Badge tone="orange">Cancelled</Badge>}</Row>
        <KV label="Driver">{active || closed ? <ContactRow r={job} /> : job.driver.name}</KV>
        <KV label="Truck">{truckLabel(job.truck)}</KV>
        <KV label="Breakdown location">{`${placeLabel(job.location)}\n${typeof job.distanceKm === "number" ? `${kmLabel(job.distanceKm)}, ${distanceNote(job.distanceFrom ?? "garage")}` : "Distance unknown"}`}</KV>
        <KV label="Problem">{job.description}</KV>
        <KV label="Damage photos"><PhotoGallery uris={job.photos} /></KV>
        {active && (
          <Row wrap={false}>
            <Button title="Contact driver" icon="call" variant="ghost" onPress={() => callNumber(job.driver.phone)} />
            <Button title="Navigate" icon="navigate" onPress={() => openDirections(job.location.lat, job.location.lng)} />
          </Row>
        )}
      </Card>

      <Card>
        <H2>Job progress</H2>
        {VISIBLE_STEPS.map((s, i) => {
          const reached = job.timeline.find((t) => t.status === s.id) ?? (s.id === "arrived" && onSite(job.jobStatus) ? job.timeline.find((t) => onSite(t.status)) : undefined);
          const isCur = s.id === shown && active;
          const done = !!reached && !isCur;
          const how = reached?.by === "gps" ? " · detected by location" : reached?.by === "manual" ? " · marked by you" : "";
          return (
            <View key={s.id} style={{ flexDirection: "row", gap: space.md, minHeight: 48 }} accessibilityLabel={`${s.label}${done ? ", done" : isCur ? ", current" : ""}`}>
              <View style={{ alignItems: "center" }}>
                <View style={{ width: 28, height: 28, borderRadius: 14, alignItems: "center", justifyContent: "center", backgroundColor: isCur ? colors.orange : done ? colors.blue : "#fff", borderWidth: 2, borderColor: isCur ? colors.orange : done ? colors.blue : colors.border }}>
                  {done ? <Ionicons name="checkmark" size={16} color="#fff" /> : <Text style={{ fontSize: 12, fontWeight: "700", color: isCur ? colors.ink : colors.muted }}>{i + 1}</Text>}
                </View>
                {i < VISIBLE_STEPS.length - 1 && <View style={{ flex: 1, width: 2, backgroundColor: done ? colors.blue : colors.line }} />}
              </View>
              <View style={{ flex: 1, paddingBottom: space.md }}>
                <Text style={{ fontWeight: "700", color: colors.ink, fontSize: font.md }}>{s.label}</Text>
                <Text style={{ color: colors.muted, fontSize: 13, lineHeight: 18 }}>{reached ? formatDateTime(reached.at) + how : s.hint}</Text>
              </View>
            </View>
          );
        })}

        {active && tripStep && <TripPanel state={trip.state} sample={job.isDemo} onStart={trip.start} onManual={markArrived} manualBusy={manualBusy} />}

        {active && (
          <Stack gap={space.sm}>
            {canFinish && <Button title="Repair finished - submit report" icon="checkmark-done" variant="cta" onPress={() => setFinish(true)} />}
            {job.neededParts ? (
              <View style={{ flexDirection: "row", gap: space.sm, alignItems: "flex-start", backgroundColor: colors.greySoft, borderRadius: radius.md, padding: space.md }}>
                <Ionicons name="cube-outline" size={18} color={colors.greyInk} style={{ marginTop: 1 }} />
                <Text style={{ flex: 1, fontSize: font.sm, lineHeight: 20, color: colors.ink }}><Text style={{ fontWeight: "700" }}>Part needed: </Text>{job.neededParts}</Text>
              </View>
            ) : null}
            <Button title="Need Spare Parts?" icon="cube-outline" variant="ghost" onPress={() => setPartsOpen(true)} />
            {/* Until the mechanic is at the breakdown, a job taken by mistake can be given back to the other mechanics. */}
            {tripStep && <Button title="I can't take this job" icon="close-circle-outline" variant="ghost" onPress={() => setReleaseOpen(true)} />}
          </Stack>
        )}
      </Card>

      {closed && job.completion && (
        <>
          <Card>
            <Row between wrap={false}>
              <H2>Completion report</H2>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 4, backgroundColor: colors.greenSoft, borderRadius: radius.pill, paddingHorizontal: 10, paddingVertical: 4 }}>
                <Ionicons name="checkmark-circle" size={14} color={colors.green} /><Text style={{ fontSize: font.xs + 1, fontWeight: "700", color: colors.green }}>Repair completed</Text>
              </View>
            </Row>
            <CompletionReport job={job} />
          </Card>

          <Button title="Generate Receipt" icon="receipt-outline" variant="cta" loading={receiptBusy} onPress={openReceipt} />

          <Card>
            <H2>Payment</H2>
            <Notice tone={job.payment.status === "paid" ? "green" : "orange"} title={job.payment.status === "paid" ? "Payment recorded" : "Payment not recorded yet"}>
              {job.payment.status === "paid"
                ? `Payment received on ${formatDateTime(job.payment.paidAt!)}.${job.payment.rating ? ` Rating: ${job.payment.rating}/5${job.payment.feedback ? ` - "${job.payment.feedback}"` : ""}` : ""}`
                : `${job.payment.rating ? `The driver confirmed the service and rated you ${job.payment.rating}/5${job.payment.feedback ? ` - "${job.payment.feedback}"` : ""}. ` : "The driver has been asked to confirm and rate the service. "}The driver pays you directly, outside the app. This shows as received once SaarthiMitra staff record the payment.`}
            </Notice>
            {DEMO_MODE && job.payment.status !== "paid" && <DemoPay job={job} onDone={async () => { reload(); }} />}
          </Card>
        </>
      )}

      <FinishSheet job={job} visible={finish} onClose={() => setFinish(false)} onDone={(j) => { setData(j); setFinish(false); toast.ok("Repair marked as completed. The driver was notified."); }} />
      <PartsSheet job={job} visible={partsOpen} onClose={() => setPartsOpen(false)} onSaved={reload}
        onFind={(q) => { setPartsOpen(false); router.push({ pathname: "/mechanic/parts", params: { q } } as unknown as Href); }} />
      <ReceiptSheet receipt={receipt} visible={!!receipt} onClose={() => setReceipt(null)} />
      <ReleaseSheet job={job} visible={releaseOpen} onClose={() => setReleaseOpen(false)}
        onDone={() => { setReleaseOpen(false); toast.ok("The job was given back. Other mechanics nearby can take it."); router.replace("/mechanic/requests" as Href); }} />
    </Screen>
  );
}

/** Where the automatic Travelling / Arrived detection stands, and what the mechanic can do about it. */
function TripPanel({ state, sample, onStart, onManual, manualBusy }: { state: TripState; sample: boolean; onStart: () => void; onManual: () => void; manualBusy: boolean }) {
  let icon: keyof typeof Ionicons.glyphMap = "locate";
  let title = "Finding your location...";
  let text = "";
  let action: { label: string; onPress: () => void } | null = null;
  let spin = false;
  // Manual arrival is a fallback: only when GPS is unavailable or denied, the fix has gone stale, or this is a sample job.
  const [stale, setStale] = useState(false);
  useEffect(() => {
    const check = () => setStale((state.kind === "searching" && Date.now() - state.since > STALE_FIX_MS) || (state.kind === "watching" && Date.now() - state.at > STALE_FIX_MS));
    const t = setInterval(check, 10000);
    return () => { clearInterval(t); setStale(false); };
  }, [state]);
  const manualOk = sample || stale || state.kind === "denied" || state.kind === "gps_off" || state.kind === "error";
  switch (state.kind) {
    case "idle": case "searching": spin = true; text = "Travelling and Arrived update by themselves once your phone has a GPS fix. Keep the app open while travelling so the driver can see you."; break;
    case "ask": icon = "location-outline"; title = "Turn on arrival detection"; text = "Allow location so the app can mark Travelling and Arrived for you. It is checked only while this screen is open."; action = { label: "Use my location", onPress: onStart }; break;
    case "denied": icon = "location-outline"; title = "Location permission is off"; text = "Travelling and Arrived cannot update by themselves. Allow location for this app, or mark your arrival yourself below."; action = state.canAskAgain ? { label: "Allow location", onPress: onStart } : { label: "Open phone settings", onPress: openAppSettings }; break;
    case "gps_off": icon = "warning-outline"; title = "Phone location (GPS) is off"; text = "Turn on location in your phone's quick settings, then try again."; action = { label: "Try again", onPress: onStart }; break;
    case "error": icon = "warning-outline"; title = "Location is not available"; text = state.message; action = { label: "Try again", onPress: onStart }; break;
    case "watching": {
      const weak = state.accuracyM > 100;
      icon = "navigate";
      title = `${distanceLabel(state.distanceM)} to the breakdown`;
      text = weak ? `Weak GPS signal (±${Math.round(state.accuracyM)} m). Waiting for a better fix before updating the status.` : `Arrival is marked automatically within ${ARRIVE_M} m. Keep the app open while travelling so the driver can see you.`;
      break;
    }
  }
  return (
    <View style={{ backgroundColor: colors.blueSoft, borderRadius: radius.md, padding: space.md, gap: space.sm }} accessibilityLiveRegion="polite">
      <View style={{ flexDirection: "row", gap: space.sm, alignItems: "flex-start" }}>
        {spin ? <ActivityIndicator color={colors.blue} style={{ marginTop: 2 }} /> : <Ionicons name={icon} size={20} color={colors.blue} style={{ marginTop: 1 }} />}
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={{ fontSize: font.md, lineHeight: 21, fontWeight: "800", color: colors.ink }}>{title}</Text>
          {text ? <Text style={{ fontSize: font.sm, lineHeight: 20, color: colors.ink }}>{text}</Text> : null}
        </View>
      </View>
      {action && <Button title={action.label} small onPress={action.onPress} />}
      {sample && <Text style={{ fontSize: font.sm - 1, lineHeight: 18, color: colors.orangeInk, fontWeight: "600" }}>DEMO: this sample job&apos;s location is not a real place, so your phone cannot arrive there. Use &quot;Mark arrived manually&quot; to continue.</Text>}
      {manualOk && <Pressable onPress={onManual} disabled={manualBusy} accessibilityRole="button" accessibilityHint="Use only if location cannot detect your arrival" style={{ minHeight: 44, flexDirection: "row", alignItems: "center", gap: 6, alignSelf: "flex-start" }}>
        {manualBusy ? <ActivityIndicator color={colors.blue} /> : <Ionicons name="hand-left-outline" size={18} color={colors.blue} />}
        <Text style={{ fontSize: font.sm + 1, fontWeight: "700", color: colors.blue }}>Mark arrived manually</Text>
      </Pressable>}
    </View>
  );
}

/** Note which part is needed (does not change the repair status) and look for nearby shops. */
function PartsSheet({ job, visible, onClose, onSaved, onFind }: { job: RequestView; visible: boolean; onClose: () => void; onSaved: () => void; onFind: (q: string) => void }) {
  const toast = useToast();
  const [parts, setParts] = useState(job.neededParts ?? "");
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try { await api.setNeededParts(job.id, parts.trim()); onSaved(); return true; }
    catch (e) { toast.error((e as Error).message); return false; } finally { setBusy(false); }
  };
  return (
    <Sheet visible={visible} title="Need spare parts?" onClose={onClose}>
      <Stack gap={space.md}>
        <Body small muted>Note the part you need. This does not change the job status.{LOCAL_MODE ? " Then find nearby shops and call them to check stock." : " A shop directory is not available in the app yet, so call a shop you know to check stock."}</Body>
        <TextField label="Part needed" value={parts} onChange={setParts} maxLength={300} placeholder="e.g. clutch plate, radiator hose" />
        <Row wrap={false}>
          <Button title="Save note" variant="ghost" loading={busy} onPress={async () => { if (await save()) { toast.ok("Parts note saved"); onClose(); } }} />
          {LOCAL_MODE && <Button title="Find shops" icon="search" disabled={busy} onPress={async () => { if (parts.trim() !== (job.neededParts ?? "") && !(await save())) return; onFind(parts.split(/[,\n]/)[0]?.trim() ?? ""); }} />}
        </Row>
      </Stack>
    </Sheet>
  );
}

const RELEASE_REASONS = ["Accepted by mistake", "Vehicle problem on my side", "Too far to reach in time", "I do not have the parts or tools"];

/** "I can't take this job": the driver is told, and the job goes back to the other mechanics nearby. */
function ReleaseSheet({ job, visible, onClose, onDone }: { job: RequestView; visible: boolean; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const send = async () => {
    if (reason.trim().length < 3) { toast.error("Choose or write the reason first."); return; }
    setBusy(true);
    try { await api.releaseJob(job.id, reason.trim()); onDone(); }
    catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <Sheet visible={visible} title="Can't take this job?" onClose={onClose}>
      <Stack gap={space.md}>
        <Body small muted>The driver is told at once and the request goes back to the other mechanics near them. Use this only before you reach the driver.</Body>
        <Row>{RELEASE_REASONS.map((r) => <Button key={r} small title={r} variant={reason === r ? "primary" : "ghost"} onPress={() => setReason(r)} />)}</Row>
        <TextField label="Reason" value={reason} onChange={setReason} maxLength={300} placeholder="Why you cannot come" />
        <Button title="Give the job back" icon="close-circle-outline" variant="danger" loading={busy} onPress={send} />
      </Stack>
    </Sheet>
  );
}

function DemoPay({ job, onDone }: { job: RequestView; onDone: () => void }) {
  const toast = useToast();
  const [rating, setRating] = useState(5);
  const [busy, setBusy] = useState(false);
  return (
    <Card flat style={{ borderStyle: "dashed" }}>
      <Text style={{ fontWeight: "800", color: colors.ink }}>Demo control: act as the driver</Text>
      <Body small muted>Stands in for the SaarthiMitra driver app until it is connected.</Body>
      <Row gap={0}>{[1, 2, 3, 4, 5].map((n) => <Pressable key={n} onPress={() => setRating(n)} accessibilityLabel={`${n} stars`} style={{ padding: 4 }}><Ionicons name={n <= rating ? "star" : "star-outline"} size={30} color={n <= rating ? colors.orange : colors.border} /></Pressable>)}</Row>
      <Button title="Simulate driver payment and rating" variant="ghost" loading={busy} onPress={async () => {
        setBusy(true);
        try { await api.demoDriverPays(job.id, rating, "Quick and helpful (demo)"); onDone(); toast.ok("Demo payment and rating recorded"); }
        catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
      }} />
    </Card>
  );
}
