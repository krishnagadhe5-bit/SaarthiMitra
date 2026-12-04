import type { MechanicView, RequestView } from "../types";
import { chargeTotals } from "./api";
import { DEMO_MODE } from "../config";

export interface Receipt {
  number: string;
  issuedAt: string;
  sample: boolean;
  business: { name: string; address: string[]; phone: string; email: string };
  mechanic: string;
  customer: { name: string; phone: string };
  vehicle: { registration: string; model: string };
  jobId: string;
  issues: string[];
  partsUsed: string;
  lines: { name: string; qty: number; unitPrice: number; total: number }[];
  labour: number;
  subtotal: number;
  total: number;
  received: number;
  balance: number;
  paymentMode: string;
  completedAt: string;
}

const NP = "Not provided";
const or = (s: string | undefined) => (s && s.trim() ? s.trim() : NP);

/** Builds the receipt ONLY from the signed-in mechanic's profile and this job's saved completion report. */
export function buildReceipt(me: MechanicView, job: RequestView): Receipt {
  const c = job.completion!;
  const g = me.garage;
  const indep = g.type === "independent";
  // Reports saved before itemised charges existed hold one total: show it as a single line.
  const items = c.items ?? [{ name: "Service charge", qty: 1, unitPrice: c.amount }];
  const t = chargeTotals(items, c.labour ?? 0);
  const received = job.payment.status === "paid" ? Math.min(job.payment.amount ?? t.total, t.total) : 0;
  const issues = c.issues?.length ? c.issues.map((i) => (i === "Other mechanical issue" && c.otherIssue ? `${i}: ${c.otherIssue}` : i)) : [c.description].filter(Boolean);
  return {
    number: job.invoice?.number ?? "",
    issuedAt: job.invoice?.createdAt ?? new Date().toISOString(),
    sample: job.isDemo,
    business: {
      name: indep ? `${or(me.personal.fullName)} (Independent mechanic)` : or(g.name),
      address: [g.address, [g.city, g.district].filter(Boolean).join(", "), [g.state, g.pin].filter(Boolean).join(" - ")].filter((x) => x && x.trim()),
      phone: g.phone ? `+91 ${g.phone}` : `+91 ${me.mobile}`,
      email: or(me.personal.email),
    },
    mechanic: or(me.personal.fullName),
    customer: { name: or(job.driver.name), phone: job.driver.phone ? `+91 ${job.driver.phone}` : NP },
    vehicle: { registration: or(job.truck.registration), model: or(job.truck.model) },
    jobId: job.id,
    issues,
    partsUsed: c.partsUsed,
    lines: t.lines,
    labour: t.labour,
    subtotal: t.subtotal,
    total: t.total,
    received,
    balance: Math.max(0, Math.round((t.total - received) * 100) / 100),
    paymentMode: job.payment.status === "paid" ? (DEMO_MODE ? "Recorded in app (demo driver payment)" : "Recorded in app") : "Not received yet",
    completedAt: c.completedAt,
  };
}

export const inr = (n: number) => "₹" + n.toLocaleString("en-IN", { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 });
export const fmtDate = (iso: string) => new Date(iso).toLocaleString("en-IN", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

/** A4 receipt as HTML for expo-print. Every value is escaped; nothing comes from outside the receipt. */
export function receiptHtml(r: Receipt): string {
  const rows = r.lines.map((l, i) => `<tr><td>${i + 1}</td><td>${esc(l.name)}</td><td class="n">${l.qty}</td><td class="n">${inr(l.unitPrice)}</td><td class="n">${inr(l.total)}</td></tr>`).join("");
  const labour = r.labour > 0 ? `<tr><td>${r.lines.length + 1}</td><td>Labour charge</td><td class="n">1</td><td class="n">${inr(r.labour)}</td><td class="n">${inr(r.labour)}</td></tr>` : "";
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
  @page { size: A4; margin: 28px; }
  body { font-family: Roboto, Arial, sans-serif; color: #1F2933; font-size: 12px; margin: 0; }
  .top { border-bottom: 3px solid #0868A8; padding-bottom: 10px; display: flex; justify-content: space-between; gap: 16px; }
  h1 { font-size: 20px; margin: 0 0 4px; color: #0868A8; }
  .title { text-align: right; }
  .title b { font-size: 18px; letter-spacing: 1px; }
  .muted { color: #52606D; }
  .grid { display: flex; gap: 12px; margin: 14px 0; }
  .box { flex: 1; border: 1px solid #D9E2EC; border-radius: 6px; padding: 8px 10px; }
  .box h3 { margin: 0 0 4px; font-size: 11px; text-transform: uppercase; color: #52606D; letter-spacing: .5px; }
  table { width: 100%; border-collapse: collapse; margin-top: 6px; }
  th { background: #E6F0F8; text-align: left; font-size: 11px; padding: 7px 8px; border: 1px solid #D9E2EC; }
  td { padding: 7px 8px; border: 1px solid #D9E2EC; vertical-align: top; }
  .n { text-align: right; white-space: nowrap; }
  .totals { width: 46%; margin-left: auto; margin-top: 10px; }
  .totals td { border: none; padding: 4px 8px; }
  .grand td { font-size: 15px; font-weight: bold; border-top: 2px solid #1F2933; }
  .due td { color: #9A4A00; font-weight: bold; }
  .sample { background: #FFF1E6; border: 1px solid #F88830; color: #9A4A00; padding: 6px 10px; border-radius: 6px; font-weight: bold; margin-top: 10px; }
  .foot { display: flex; justify-content: space-between; margin-top: 28px; gap: 16px; }
  .sign { text-align: center; min-width: 180px; }
  .sign .line { border-top: 1px solid #1F2933; margin-top: 46px; padding-top: 4px; }
  .note { margin-top: 18px; font-size: 10px; color: #52606D; }
</style></head><body>
  <div class="top">
    <div><h1>${esc(r.business.name)}</h1>
      ${r.business.address.map((a) => `<div class="muted">${esc(a)}</div>`).join("")}
      <div class="muted">Phone: ${esc(r.business.phone)}</div>
      <div class="muted">Email: ${esc(r.business.email)}</div>
      <div class="muted">GSTIN: Not provided</div>
    </div>
    <div class="title"><b>RECEIPT</b>
      <div>No. <b>${esc(r.number)}</b></div>
      <div class="muted">Date: ${esc(fmtDate(r.issuedAt))}</div>
      <div class="muted">Job: ${esc(r.jobId)}</div>
    </div>
  </div>
  ${r.sample ? `<div class="sample">SAMPLE JOB (DEMO): the customer and vehicle details are sample data, not a real transaction.</div>` : ""}
  <div class="grid">
    <div class="box"><h3>Bill to</h3><div><b>${esc(r.customer.name)}</b></div><div>Contact: ${esc(r.customer.phone)}</div></div>
    <div class="box"><h3>Vehicle</h3><div><b>${esc(r.vehicle.registration)}</b></div><div>Model: ${esc(r.vehicle.model)}</div></div>
    <div class="box"><h3>Mechanic</h3><div><b>${esc(r.mechanic)}</b></div><div>Completed: ${esc(fmtDate(r.completedAt))}</div></div>
  </div>
  <div class="box"><h3>Repair issue</h3>${r.issues.map((i) => `<div>${esc(i)}</div>`).join("")}${r.partsUsed ? `<div class="muted" style="margin-top:4px">Parts note: ${esc(r.partsUsed)}</div>` : ""}</div>
  <table><thead><tr><th>#</th><th>Item / service</th><th class="n">Qty</th><th class="n">Price / unit</th><th class="n">Amount</th></tr></thead><tbody>${rows}${labour}</tbody></table>
  <table class="totals">
    <tr><td>Items subtotal</td><td class="n">${inr(r.subtotal)}</td></tr>
    <tr><td>Labour charge</td><td class="n">${inr(r.labour)}</td></tr>
    <tr class="grand"><td>Total</td><td class="n">${inr(r.total)}</td></tr>
    <tr><td>Received</td><td class="n">${inr(r.received)}</td></tr>
    <tr class="due"><td>Balance due</td><td class="n">${inr(r.balance)}</td></tr>
  </table>
  <div class="foot">
    <div><div><b>Payment mode:</b> ${esc(r.paymentMode)}</div><div style="margin-top:8px"><b>Terms and conditions</b></div><div class="muted">Thank you for your business.</div></div>
    <div class="sign">For: ${esc(r.business.name)}<div class="line">Authorised signatory</div></div>
  </div>
  <div class="note">Generated in the SaarthiMitra Mechanic app from the completion report. This is not a GST tax invoice.${DEMO_MODE ? " Demo build: data is stored only on this phone." : ""}</div>
</body></html>`;
}
