import { useState } from "react";
import type { ReactNode } from "react";
import { ActivityIndicator, Linking, Modal, Pressable, SectionList, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import * as Print from "expo-print";
import * as Sharing from "expo-sharing";
import * as api from "../lib/api";
import { useToast } from "../context/Toast";
import type { RequestView } from "../types";
import { OTHER_ISSUE, filterIssues } from "../lib/issues";
import { fmtDate, inr, receiptHtml } from "../lib/receipt";
import type { Receipt } from "../lib/receipt";
import { formatDateTime } from "../lib/geo";
import { Button, FullSheet, IconButton, LabelBlock, Notice, PhotoGallery, PhotoPicker, SelectField, TextField, styles as ui } from "./ui";
import { colors, font, radius, space } from "../theme";

const NUM = { fontVariant: ["tabular-nums" as const] };

// ---------- repair issue: searchable picker ----------
function IssueSearch({ visible, chosen, onPick, onClose }: { visible: boolean; chosen: string[]; onPick: (issue: string) => void; onClose: () => void }) {
  const [q, setQ] = useState("");
  const groups = filterIssues(q);
  const close = () => { setQ(""); onClose(); };
  return (
    <Modal visible={visible} animationType="slide" onRequestClose={close}>
      <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: space.sm, padding: space.md, backgroundColor: "#fff", borderBottomWidth: 1, borderBottomColor: colors.line }}>
          <View style={[ui.input, { flex: 1, flexDirection: "row", alignItems: "center", gap: space.sm, paddingVertical: 0 }]}>
            <Ionicons name="search" size={20} color={colors.muted} />
            <TextInput value={q} onChangeText={setQ} autoFocus placeholder="Type an issue, e.g. brake" placeholderTextColor="#8A97A3" accessibilityLabel="Search repair issues"
              autoCorrect={false} style={{ flex: 1, fontSize: font.md, color: colors.ink, minHeight: 48 }} />
            {q ? <IconButton icon="close-circle" label="Clear search" onPress={() => setQ("")} /> : null}
          </View>
          <IconButton icon="close" label="Close" color={colors.ink} onPress={close} />
        </View>
        <SectionList
          sections={groups}
          keyExtractor={(i) => i}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ paddingBottom: space.xl * 2 }}
          stickySectionHeadersEnabled={false}
          renderSectionHeader={({ section }) => <Text style={{ paddingHorizontal: space.lg, paddingTop: space.lg, paddingBottom: 6, fontSize: font.sm - 1, fontWeight: "800", color: colors.muted, textTransform: "uppercase", letterSpacing: 0.5 }} accessibilityRole="header">{section.title}</Text>}
          renderItem={({ item }) => {
            const on = chosen.includes(item);
            return (
              <Pressable onPress={() => { if (!on) onPick(item); close(); }} accessibilityRole="button" accessibilityState={{ selected: on }} android_ripple={{ color: colors.line }}
                style={{ flexDirection: "row", alignItems: "center", gap: space.md, minHeight: 52, paddingHorizontal: space.lg, backgroundColor: "#fff", borderBottomWidth: 1, borderBottomColor: colors.line }}>
                <Text style={{ flex: 1, fontSize: font.md, lineHeight: 22, color: colors.ink, fontWeight: on ? "700" : "400" }}>{item}</Text>
                {on && <Ionicons name="checkmark" size={20} color={colors.blue} accessibilityLabel="already added" />}
              </Pressable>
            );
          }}
          ListEmptyComponent={
            <View style={{ alignItems: "center", padding: space.xl, gap: space.sm }}>
              <Ionicons name="search-outline" size={40} color={colors.blue} style={{ opacity: 0.7 }} />
              <Text style={{ fontSize: font.lg, fontWeight: "800", color: colors.ink, textAlign: "center" }}>No matching issue</Text>
              <Text style={{ color: colors.muted, textAlign: "center", lineHeight: 22 }}>{`Try a shorter word, or record it as "${OTHER_ISSUE}" and describe it.`}</Text>
              {!chosen.includes(OTHER_ISSUE) && <Button title={`Choose "${OTHER_ISSUE}"`} variant="ghost" onPress={() => { onPick(OTHER_ISSUE); close(); }} style={{ alignSelf: "stretch", flexGrow: 0 }} />}
            </View>
          }
        />
      </SafeAreaView>
    </Modal>
  );
}

export function IssuePicker({ value, onChange, other, onOther, error }: { value: string[]; onChange: (v: string[]) => void; other: string; onOther: (v: string) => void; error?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <LabelBlock label="Repair issue" required error={error}>
      {value.length === 0 ? (
        <Pressable onPress={() => setOpen(true)} accessibilityRole="button" accessibilityLabel="Repair issue: none selected. Search and select an issue"
          style={[ui.input, { flexDirection: "row", alignItems: "center", gap: space.sm }, !!error && { borderColor: colors.red }]}>
          <Ionicons name="search" size={20} color={colors.muted} />
          <Text style={{ flex: 1, fontSize: font.md, color: "#8A97A3" }}>Search and select an issue</Text>
          <Ionicons name="chevron-down" size={20} color={colors.muted} />
        </Pressable>
      ) : (
        <View style={{ gap: space.sm }}>
          {value.map((v) => (
            <View key={v} style={{ flexDirection: "row", alignItems: "center", gap: space.sm, minHeight: 48, paddingLeft: space.md, borderRadius: radius.md, borderWidth: 1.5, borderColor: colors.blue, backgroundColor: colors.blueSoft }}>
              <Ionicons name="construct-outline" size={18} color={colors.blue} />
              <Text style={{ flex: 1, fontSize: font.md, lineHeight: 21, fontWeight: "700", color: colors.ink }}>{v}</Text>
              <IconButton icon="close" label={`Remove ${v}`} color={colors.ink} onPress={() => onChange(value.filter((x) => x !== v))} />
            </View>
          ))}
          <Pressable onPress={() => setOpen(true)} accessibilityRole="button" style={{ flexDirection: "row", alignItems: "center", gap: 6, minHeight: 44, alignSelf: "flex-start" }}>
            <Ionicons name="add-circle-outline" size={20} color={colors.blue} />
            <Text style={{ fontSize: font.md, fontWeight: "700", color: colors.blue }}>Add another issue</Text>
          </Pressable>
        </View>
      )}
      {value.includes(OTHER_ISSUE) && <TextField label="Describe the other issue" optional value={other} onChange={onOther} maxLength={300} placeholder="e.g. Broken mirror bracket" />}
      <IssueSearch visible={open} chosen={value} onPick={(i) => onChange([...value, i])} onClose={() => setOpen(false)} />
    </LabelBlock>
  );
}

// ---------- itemised charges ----------
export interface LineDraft { name: string; qty: string; price: string }
export const emptyLine = (): LineDraft => ({ name: "", qty: "1", price: "" });
/** Digits and one decimal point, at most 2 decimals. Minus signs and letters cannot be typed. */
const decimal = (v: string) => { const [a, ...b] = v.replace(/[^\d.]/g, "").split("."); return b.length ? `${a}.${b.join("").slice(0, 2)}` : a; };
const num = (s: string) => (s.trim() === "" ? NaN : Number(s));
export const lineUsed = (l: LineDraft) => l.name.trim() !== "" || l.price.trim() !== "";

export function ChargesEditor({ lines, onLines, labour, onLabour, errors }: { lines: LineDraft[]; onLines: (l: LineDraft[]) => void; labour: string; onLabour: (v: string) => void; errors: Record<string, string> }) {
  const setLine = (i: number, patch: Partial<LineDraft>) => onLines(lines.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  const used = lines.filter(lineUsed).map((l) => ({ name: l.name, qty: num(l.qty), unitPrice: num(l.price) })).filter((l) => l.qty > 0 && l.unitPrice >= 0);
  const lab = num(labour);
  const t = api.chargeTotals(used, lab >= 0 ? lab : 0);
  return (
    <LabelBlock label="Total service amount" required error={errors.charges} hint="Add each part or service and your labour. Totals are worked out from what you enter.">
      <View style={{ gap: space.sm }}>
        {lines.map((l, i) => {
          const q = num(l.qty), p = num(l.price);
          const lineTotal = q > 0 && p >= 0 ? inr(Math.round(q * p * 100) / 100) : "-";
          return (
            <View key={i} style={{ backgroundColor: "#fff", borderRadius: radius.md, borderWidth: 1, borderColor: errors[`line${i}`] ? colors.red : colors.line, padding: space.md, gap: space.sm }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: space.sm }}>
                <Text style={{ flex: 1, fontSize: font.sm, fontWeight: "800", color: colors.muted }}>Item {i + 1}</Text>
                {lines.length > 1 && <IconButton icon="trash-outline" label={`Remove item ${i + 1}`} color={colors.red} onPress={() => onLines(lines.filter((_, j) => j !== i))} />}
              </View>
              <TextField label="Part or service name" value={l.name} onChange={(v) => setLine(i, { name: v })} maxLength={80} placeholder="e.g. Radiator hose" />
              <View style={{ flexDirection: "row", gap: space.sm, flexWrap: "wrap" }}>
                <View style={{ flexBasis: 90, flexGrow: 1 }}><TextField label="Quantity" keyboard="numeric" value={l.qty} onChange={(v) => setLine(i, { qty: decimal(v) })} maxLength={7} /></View>
                <View style={{ flexBasis: 150, flexGrow: 2 }}><TextField label="Unit price" prefix="₹" keyboard="numeric" value={l.price} onChange={(v) => setLine(i, { price: decimal(v) })} maxLength={10} /></View>
              </View>
              <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
                <Text style={{ fontSize: font.sm, color: colors.muted }}>Line total</Text>
                <Text style={[{ fontSize: font.md, fontWeight: "800", color: colors.ink }, NUM]}>{lineTotal}</Text>
              </View>
              {errors[`line${i}`] ? <Text style={ui.err}>{errors[`line${i}`]}</Text> : null}
            </View>
          );
        })}
        {lines.length < 20 && (
          <Pressable onPress={() => onLines([...lines, emptyLine()])} accessibilityRole="button" style={{ flexDirection: "row", alignItems: "center", gap: 6, minHeight: 44, alignSelf: "flex-start" }}>
            <Ionicons name="add-circle-outline" size={20} color={colors.blue} />
            <Text style={{ fontSize: font.md, fontWeight: "700", color: colors.blue }}>Add item</Text>
          </Pressable>
        )}
        <TextField label="Labour charge" prefix="₹" keyboard="numeric" value={labour} onChange={(v) => onLabour(decimal(v))} maxLength={10} error={errors.labour} placeholder="0" />
        <View style={{ backgroundColor: colors.blueSoft, borderRadius: radius.md, padding: space.md, gap: 4 }}>
          <TotalRow label="Items subtotal" value={inr(t.subtotal)} />
          <TotalRow label="Labour" value={inr(t.labour)} />
          <View style={{ height: 1, backgroundColor: colors.line, marginVertical: 4 }} />
          <TotalRow label="Total" value={inr(t.total)} big />
        </View>
      </View>
    </LabelBlock>
  );
}

function TotalRow({ label, value, big, tone }: { label: string; value: string; big?: boolean; tone?: string }) {
  return (
    <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: space.md }} accessible accessibilityLabel={`${label} ${value}`}>
      <Text style={{ fontSize: big ? font.md + 1 : font.sm + 1, fontWeight: big ? "800" : "600", color: tone ?? colors.ink }}>{label}</Text>
      <Text style={[{ fontSize: big ? font.xl : font.md, fontWeight: "800", color: tone ?? colors.ink }, NUM]}>{value}</Text>
    </View>
  );
}

// ---------- completion form ----------
const WHEN = ["Just now", "15 minutes ago", "30 minutes ago", "1 hour ago", "2 hours ago", "3 hours ago"];
const whenToIso = (w: string) => new Date(Date.now() - [0, 15, 30, 60, 120, 180][WHEN.indexOf(w)] * 60000).toISOString();

export function FinishSheet({ job, visible, onClose, onDone }: { job: RequestView; visible: boolean; onClose: () => void; onDone: (j: RequestView) => void }) {
  const toast = useToast();
  const [issues, setIssues] = useState<string[]>([]);
  const [other, setOther] = useState("");
  const [photos, setPhotos] = useState<string[]>([]);
  const [partsUsed, setPartsUsed] = useState(job.neededParts ?? "");
  const [lines, setLines] = useState<LineDraft[]>([emptyLine()]);
  const [labour, setLabour] = useState("");
  const [when, setWhen] = useState(WHEN[0]);
  const [err, setErr] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    const e: Record<string, string> = {};
    if (!issues.length) e.issues = "Select the repair issue";
    lines.forEach((l, i) => {
      if (!lineUsed(l)) return;
      const q = num(l.qty), p = num(l.price);
      if (!l.name.trim()) e[`line${i}`] = "Enter the part or service name";
      else if (!(q > 0) || q > 9999) e[`line${i}`] = "Quantity must be more than 0";
      else if (isNaN(p) || p < 0 || p > 1000000) e[`line${i}`] = "Enter the unit price in rupees";
    });
    const lab = labour.trim() === "" ? 0 : num(labour);
    if (isNaN(lab) || lab < 0 || lab > 1000000) e.labour = "Enter the labour charge in rupees";
    const items = lines.filter(lineUsed).map((l) => ({ name: l.name.trim(), qty: num(l.qty), unitPrice: num(l.price) }));
    if (!Object.keys(e).some((k) => k.startsWith("line") || k === "labour") && !(api.chargeTotals(items, lab).total > 0)) e.charges = "Add at least one item or a labour charge";
    setErr(e);
    if (Object.keys(e).length) { toast.error("Please fill in the required fields."); return; }
    setBusy(true);
    try { onDone(await api.completeJob(job.id, { issues, otherIssue: issues.includes(OTHER_ISSUE) ? other : undefined, partsUsed, items, labour: lab, photos, completedAt: whenToIso(when) })); }
    catch (x) { toast.error((x as Error).message); } finally { setBusy(false); }
  };

  return (
    <FullSheet visible={visible} title="Complete the repair" onClose={onClose} footer={<Button title="Mark Repair as Completed" variant="cta" loading={busy} onPress={submit} />}>
      <Text style={{ fontSize: font.sm, color: colors.muted }}>Fields marked <Text style={ui.req}>*</Text> are required.</Text>
      <IssuePicker value={issues} onChange={(v) => { setIssues(v); setErr((x) => ({ ...x, issues: "" })); }} other={other} onOther={setOther} error={err.issues || undefined} />
      <PhotoPicker label="Photos of completed work" optional max={4} values={photos} onChange={setPhotos} />
      <TextField label="Parts used" optional value={partsUsed} onChange={setPartsUsed} maxLength={300} placeholder="e.g. Radiator hose x1, coolant 10 L" />
      <ChargesEditor lines={lines} onLines={setLines} labour={labour} onLabour={setLabour} errors={err} />
      <SelectField label="Completion time" value={when} onChange={setWhen} options={WHEN} />
      <Notice tone="blue">After you submit, the driver is asked to pay and rate you. Payment is tracked separately from the repair.</Notice>
    </FullSheet>
  );
}

// ---------- completion report (read-only) ----------
function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <View style={{ gap: 6 }}>
      <Text style={{ fontSize: font.sm - 1, fontWeight: "800", color: colors.muted, textTransform: "uppercase", letterSpacing: 0.5 }}>{label}</Text>
      {typeof children === "string" ? <Text style={{ fontSize: font.md, lineHeight: 22, color: colors.ink }}>{children}</Text> : children}
    </View>
  );
}
const Rule = () => <View style={{ height: 1, backgroundColor: colors.line }} />;

export function CompletionReport({ job }: { job: RequestView }) {
  const c = job.completion!;
  const items = c.items ?? [];
  const t = api.chargeTotals(items, c.labour ?? 0);
  const legacy = !c.items; // saved before itemised charges: only a total exists
  return (
    <View style={{ gap: space.lg }}>
      <Field label="Repair issue">
        {c.issues?.length ? (
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
            {c.issues.map((i) => <View key={i} style={{ backgroundColor: colors.blueSoft, borderRadius: radius.pill, paddingHorizontal: 12, paddingVertical: 6 }}><Text style={{ fontSize: font.sm + 1, fontWeight: "700", color: colors.blueDark }}>{i}</Text></View>)}
          </View>
        ) : <Text style={{ fontSize: font.md, lineHeight: 22, color: colors.ink }}>{c.description}</Text>}
        {c.otherIssue ? <Text style={{ fontSize: font.sm + 1, lineHeight: 21, color: colors.ink }}>Other: {c.otherIssue}</Text> : null}
      </Field>
      {c.workPerformed ? <Field label="Work performed">{c.workPerformed}</Field> : null}
      {c.photos.length > 0 && <Field label="Photos"><PhotoGallery uris={c.photos} /></Field>}
      {c.partsUsed ? <Field label="Parts used">{c.partsUsed}</Field> : null}

      <Field label="Charges">
        <View style={{ borderRadius: radius.md, borderWidth: 1, borderColor: colors.line, overflow: "hidden" }}>
          {items.map((l, i) => (
            <View key={i} style={{ flexDirection: "row", gap: space.md, padding: space.md, borderBottomWidth: 1, borderBottomColor: colors.line }}>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={{ fontSize: font.md, lineHeight: 21, fontWeight: "600", color: colors.ink }}>{l.name}</Text>
                <Text style={[{ fontSize: font.sm, color: colors.muted }, NUM]}>{l.qty} × {inr(l.unitPrice)}</Text>
              </View>
              <Text style={[{ fontSize: font.md, fontWeight: "700", color: colors.ink }, NUM]}>{inr(t.lines[i].total)}</Text>
            </View>
          ))}
          <View style={{ padding: space.md, gap: 4, backgroundColor: colors.bg }}>
            {legacy ? <TotalRow label="Total service amount" value={inr(c.amount)} big /> : (
              <>
                <TotalRow label="Items subtotal" value={inr(t.subtotal)} />
                <TotalRow label="Labour" value={inr(t.labour)} />
                <View style={{ height: 1, backgroundColor: colors.line, marginVertical: 4 }} />
                <TotalRow label="Total" value={inr(c.amount)} big />
              </>
            )}
          </View>
        </View>
      </Field>
      <Rule />
      <Field label="Completed at">{formatDateTime(c.completedAt)}</Field>
    </View>
  );
}

// ---------- receipt preview and sharing ----------
function Pair({ k, v }: { k: string; v: string }) {
  return <View style={{ flexDirection: "row", gap: space.sm }}><Text style={{ width: 92, fontSize: font.sm - 1, color: colors.muted }}>{k}</Text><Text style={{ flex: 1, fontSize: font.sm, color: colors.ink, fontWeight: "600" }}>{v}</Text></View>;
}

export function ReceiptSheet({ receipt, visible, onClose }: { receipt: Receipt | null; visible: boolean; onClose: () => void }) {
  const toast = useToast();
  const [busy, setBusy] = useState<"" | "share" | "print">("");
  if (!receipt) return null;
  const r = receipt;

  // Digits only, with the India code, for a WhatsApp chat link. Empty when the driver's number is unknown.
  const driverDigits = (() => {
    const d = r.customer.phone.replace(/\D/g, "");
    return d.length === 10 ? `91${d}` : d.length >= 11 ? d : "";
  })();

  const share = async () => {
    setBusy("share");
    try {
      if (!(await Sharing.isAvailableAsync())) throw new Error("Sharing is not available on this phone.");
      const { uri } = await Print.printToFileAsync({ html: receiptHtml(r), width: 595, height: 842 });
      // The share sheet lists WhatsApp, Gmail, Messages and Drive; the mechanic picks the driver's chat there.
      await Sharing.shareAsync(uri, { mimeType: "application/pdf", dialogTitle: `Share receipt ${r.number}`, UTI: "com.adobe.pdf" });
    } catch (e) { toast.error((e as Error).message || "Could not create the PDF."); } finally { setBusy(""); }
  };
  // Opens WhatsApp straight to this driver's number with the receipt summary ready to send.
  const whatsapp = async () => {
    if (!driverDigits) { toast.error("The driver's phone number is not available on this job."); return; }
    const text = `Hello ${r.customer.name}, your service receipt ${r.number} for job ${r.jobId} from ${r.business.name}.\nTotal: ${inr(r.total)} | Received: ${inr(r.received)} | Balance due: ${inr(r.balance)}`;
    try { await Linking.openURL(`https://wa.me/${driverDigits}?text=${encodeURIComponent(text)}`); }
    catch { toast.error("Could not open WhatsApp. Is it installed?"); }
  };
  const print = async () => {
    setBusy("print");
    try { await Print.printAsync({ html: receiptHtml(r), width: 595, height: 842 }); }
    catch (e) { toast.error((e as Error).message || "Could not open printing."); } finally { setBusy(""); }
  };

  return (
    <FullSheet visible={visible} title="Receipt preview" onClose={onClose} footer={
      <>
        <Button title="Print / Save" icon="print-outline" variant="ghost" loading={busy === "print"} disabled={busy !== ""} onPress={print} />
        <Button title="Share PDF" icon="share-social-outline" variant="cta" loading={busy === "share"} disabled={busy !== ""} onPress={share} />
      </>
    }>
      <View style={{ backgroundColor: "#fff", borderRadius: radius.md, borderWidth: 1, borderColor: colors.line, padding: space.lg, gap: space.md }}>
        <View style={{ borderBottomWidth: 3, borderBottomColor: colors.blue, paddingBottom: space.md, gap: 2 }}>
          <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", gap: space.md, flexWrap: "wrap" }}>
            <Text style={{ flex: 1, minWidth: 160, fontSize: font.lg + 1, lineHeight: 25, fontWeight: "800", color: colors.blue }}>{r.business.name}</Text>
            <Text style={{ fontSize: font.md, fontWeight: "800", color: colors.ink, letterSpacing: 1 }}>RECEIPT</Text>
          </View>
          {r.business.address.map((a, i) => <Text key={i} style={{ fontSize: font.sm - 1, lineHeight: 18, color: colors.muted }}>{a}</Text>)}
          <Text style={{ fontSize: font.sm - 1, lineHeight: 18, color: colors.muted }}>Phone {r.business.phone} · Email {r.business.email}</Text>
        </View>
        {r.sample && <Notice tone="orange">SAMPLE JOB (DEMO): the customer and vehicle are sample data, not a real transaction.</Notice>}
        <View style={{ gap: 4 }}>
          <Pair k="Receipt no." v={r.number} />
          <Pair k="Date" v={fmtDate(r.issuedAt)} />
          <Pair k="Job" v={r.jobId} />
          <Pair k="Mechanic" v={r.mechanic} />
          <Pair k="Bill to" v={`${r.customer.name} · ${r.customer.phone}`} />
          <Pair k="Vehicle" v={`${r.vehicle.registration} · ${r.vehicle.model}`} />
          <Pair k="Completed" v={fmtDate(r.completedAt)} />
          <Pair k="Repair issue" v={r.issues.join(", ")} />
        </View>
        <View style={{ borderRadius: radius.md, borderWidth: 1, borderColor: colors.line, overflow: "hidden" }}>
          <View style={{ flexDirection: "row", backgroundColor: colors.blueSoft, paddingHorizontal: space.sm, paddingVertical: 6, gap: space.sm }}>
            <Text style={{ flex: 1, fontSize: font.xs + 1, fontWeight: "800", color: colors.blueDark }}>ITEM</Text>
            <Text style={{ fontSize: font.xs + 1, fontWeight: "800", color: colors.blueDark }}>AMOUNT</Text>
          </View>
          {[...r.lines, ...(r.labour > 0 ? [{ name: "Labour charge", qty: 1, unitPrice: r.labour, total: r.labour }] : [])].map((l, i) => (
            <View key={i} style={{ flexDirection: "row", gap: space.sm, paddingHorizontal: space.sm, paddingVertical: 8, borderTopWidth: 1, borderTopColor: colors.line }}>
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: font.sm, fontWeight: "600", color: colors.ink }}>{l.name}</Text>
                <Text style={[{ fontSize: font.xs + 1, color: colors.muted }, NUM]}>{l.qty} × {inr(l.unitPrice)}</Text>
              </View>
              <Text style={[{ fontSize: font.sm, fontWeight: "700", color: colors.ink }, NUM]}>{inr(l.total)}</Text>
            </View>
          ))}
        </View>
        <View style={{ gap: 4 }}>
          <TotalRow label="Items subtotal" value={inr(r.subtotal)} />
          <TotalRow label="Labour" value={inr(r.labour)} />
          <View style={{ height: 1, backgroundColor: colors.ink, marginVertical: 4 }} />
          <TotalRow label="Total" value={inr(r.total)} big />
          <TotalRow label="Received" value={inr(r.received)} />
          <TotalRow label="Balance due" value={inr(r.balance)} tone={r.balance > 0 ? colors.orangeInk : colors.green} />
        </View>
        <Pair k="Payment mode" v={r.paymentMode} />
        <View style={{ alignItems: "flex-end", marginTop: space.md }}>
          <Text style={{ fontSize: font.sm - 1, color: colors.muted }}>For: {r.business.name}</Text>
          <View style={{ width: 160, borderTopWidth: 1, borderTopColor: colors.ink, marginTop: space.xl, paddingTop: 4, alignItems: "center" }}><Text style={{ fontSize: font.xs + 1, color: colors.ink }}>Authorised signatory</Text></View>
        </View>
        <Text style={{ fontSize: font.xs + 1, lineHeight: 16, color: colors.muted }}>Made from the completion report and your profile. Not a GST tax invoice: no GSTIN or tax is added.</Text>
      </View>
      <Button title="WhatsApp the driver" icon="logo-whatsapp" variant="ghost" disabled={busy !== "" || !driverDigits} onPress={whatsapp} />
      <Text style={{ fontSize: font.xs + 1, lineHeight: 16, color: colors.muted }}>Opens the driver's WhatsApp chat with the receipt summary. To send the PDF itself, tap Share PDF and choose the driver's chat in WhatsApp.</Text>
      {busy === "share" && <View style={{ flexDirection: "row", gap: space.sm, alignItems: "center" }}><ActivityIndicator color={colors.blue} /><Text style={{ color: colors.muted }}>Creating PDF...</Text></View>}
    </FullSheet>
  );
}
