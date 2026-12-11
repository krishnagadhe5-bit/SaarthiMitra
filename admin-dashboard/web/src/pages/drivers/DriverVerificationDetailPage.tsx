import { useState, type ReactNode } from 'react';
import { useParams } from 'react-router-dom';
import { AlertTriangle, CheckCircle2, ExternalLink, FileText, IdCard, Mail, Phone, ShieldX, Truck } from 'lucide-react';
import { useAuth } from '../../auth/AuthContext';
import { useApi } from '../../hooks/useApi';
import { api } from '../../lib/api';
import { fmtDate, fmtDateTime } from '../../lib/format';
import { Avatar, Badge, Button, ButtonLink, Card, CardHeader, DescriptionList } from '../../components/ui/primitives';
import { PageHeader } from '../../components/ui/Layout';
import { ConfirmDialog, Modal } from '../../components/ui/Modal';
import { useToast } from '../../components/ui/Toast';
import { EmptyState, ErrorState, PageLoading } from '../../components/ui/States';
import { DRIVER_DOC_LABEL, DriverDocBadge, humanizeCode } from './driverStatus';

interface StoredFile { id: string; mime: string; uploadedAt: string }
interface TruckInfo {
  id: string; registrationNumber: string; isPrimary: boolean; manufacturer: string | null; model: string | null; truckType: string | null;
  axles: number | null; fuelType: string | null; status: string; remarks: string | null; rc: StoredFile | null; photo: StoredFile | null; addedAt: string;
}
interface Detail {
  driver: { id: number; name: string; phone: string; email: string | null; city: string | null; status: string; blocked: boolean; registered_at: string; photo: StoredFile | null };
  licence: {
    number: string | null; type: string | null; issuingState: string | null; expiryDate: string | null; expired: boolean;
    status: string; remarks: string | null; submittedAt: string | null; documents: { docType: string; file: StoredFile }[];
  };
  trucks: TruckInfo[];
  history: { id: number; subject: 'licence' | 'truck'; truck_reg: string | null; from_status: string | null; to_status: string; reason: string | null; created_at: string; staff_name: string | null }[];
}

type Decision = { target: { kind: 'licence' } | { kind: 'truck'; truck: TruckInfo }; action: 'approve' | 'reject' };

export default function DriverVerificationDetailPage() {
  const { id } = useParams();
  const { can } = useAuth();
  const toast = useToast();
  const { data, error, reload } = useApi<Detail>(`/driver-verification/${id}`);
  const [decision, setDecision] = useState<Decision | null>(null);
  const [viewing, setViewing] = useState<{ title: string; file: StoredFile } | null>(null);

  if (error) return <Card><ErrorState error={error} onRetry={reload} /></Card>;
  if (!data) return <PageLoading />;
  const { driver, licence, trucks, history } = data;
  const verify = can('drivers.verify');
  const fileUrl = (f: StoredFile) => `/api/driver-verification/${driver.id}/files/${encodeURIComponent(f.id)}`;

  const viewButton = (title: string, file: StoredFile) => !verify ? null : file.mime === 'application/pdf'
    ? <a href={fileUrl(file)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs font-medium text-accent-600 hover:text-accent-700">Open PDF <ExternalLink className="size-3" /></a>
    : <button type="button" onClick={() => setViewing({ title, file })} className="text-xs font-medium text-accent-600 hover:text-accent-700">View</button>;

  const docRow = (title: string, file: StoredFile | null, note?: ReactNode) => (
    <li key={title} className="flex items-center justify-between gap-3 px-5 py-3">
      <div className="flex min-w-0 items-center gap-3">
        <FileText className="size-4 shrink-0 text-slate-400" />
        <div className="min-w-0">
          <p className="text-sm font-medium text-slate-900">{title}</p>
          <p className="truncate text-xs text-slate-500">{file ? `Uploaded ${fmtDateTime(file.uploadedAt)}` : note ?? 'Not uploaded'}</p>
        </div>
      </div>
      {file && viewButton(title, file)}
    </li>
  );

  const decide = (d: Decision) => () => setDecision(d);
  const actions = (status: string, target: Decision['target'], approveBlocked?: string) => (verify && status === 'PENDING_VERIFICATION' ? (
    <>
      <Button size="sm" variant="danger-soft" icon={<ShieldX className="size-3.5" />} onClick={decide({ target, action: 'reject' })}>Reject</Button>
      <Button size="sm" variant="primary" icon={<CheckCircle2 className="size-3.5" />} disabled={!!approveBlocked} title={approveBlocked}
        onClick={decide({ target, action: 'approve' })}>Approve</Button>
    </>
  ) : undefined);

  const run = async (reason: string) => {
    if (!decision) return;
    const path = decision.target.kind === 'licence'
      ? `/driver-verification/${driver.id}/licence`
      : `/driver-verification/${driver.id}/trucks/${encodeURIComponent(decision.target.truck.id)}`;
    await api(path, { method: 'POST', body: { action: decision.action, reason: reason || undefined } });
    const what = decision.target.kind === 'licence' ? 'Driving licence' : `Truck ${decision.target.truck.registrationNumber}`;
    toast.success(decision.action === 'approve' ? `${what} verified` : `${what} rejected`, `${driver.name} has been notified in the app.`);
    reload();
  };

  const subject = decision?.target.kind === 'licence' ? 'driving licence' : decision ? `documents of truck ${decision.target.truck.registrationNumber}` : '';
  const hasFront = licence.documents.some((x) => x.docType === 'LICENCE_FRONT');
  const licenceBlocked = !licence.number || !licence.expiryDate ? 'The licence number or expiry date is missing' : !hasFront ? 'There is no licence photo' : undefined;

  return (
    <>
      <PageHeader
        breadcrumbs={[{ label: 'Driver verification', to: '/drivers/verification' }, { label: driver.name }]}
        title={<span className="flex flex-wrap items-center gap-3"><Avatar name={driver.name} className="size-10 text-sm" />{driver.name}</span>}
        description={`Truck driver · ID ${driver.id} · Registered ${fmtDate(driver.registered_at)}`}
        actions={can('users.view') ? <ButtonLink to={`/users/${driver.id}`}>Open customer record</ButtonLink> : undefined}
      />
      {driver.blocked && (
        <div className="mb-4 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-800 ring-1 ring-red-200" role="note">This account is blocked.</div>
      )}
      {!verify && (
        <div className="mb-4 rounded-lg bg-slate-50 px-4 py-3 text-sm text-slate-700 ring-1 ring-slate-200" role="note">
          Your role can see this queue but cannot open documents or approve them.
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4">
          <Card>
            <CardHeader title="Contact" />
            <div className="space-y-2.5 px-5 pb-5 text-sm">
              <a href={`tel:${driver.phone.replace(/\s/g, '')}`} className="flex items-center gap-2.5 text-slate-700 hover:text-accent-600"><Phone className="size-4 text-slate-400" />{driver.phone}</a>
              {driver.email && <a href={`mailto:${driver.email}`} className="flex items-center gap-2.5 break-all text-slate-700 hover:text-accent-600"><Mail className="size-4 shrink-0 text-slate-400" />{driver.email}</a>}
              {driver.city && <p className="text-slate-600">{driver.city}</p>}
            </div>
            {driver.photo && <ul className="border-t border-slate-100">{docRow('Profile photo', driver.photo)}</ul>}
          </Card>
          <Card>
            <CardHeader title="Decision history" />
            {history.length === 0 ? <p className="px-5 pb-5 text-sm text-slate-400">No decisions yet</p> : (
              <ol className="relative mx-5 mb-5 border-l border-slate-200">
                {history.map((h) => (
                  <li key={h.id} className="mb-4 ml-4 last:mb-0">
                    <span className="absolute -left-1.5 mt-1.5 size-3 rounded-full border-2 border-white bg-slate-300" aria-hidden />
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-medium text-slate-800">{h.subject === 'licence' ? 'Licence' : `Truck ${h.truck_reg}`}</span>
                      <DriverDocBadge status={h.to_status} />
                    </div>
                    <p className="text-xs text-slate-500">{fmtDateTime(h.created_at)}{h.staff_name ? ` · by ${h.staff_name}` : ''}</p>
                    {h.reason && <p className="mt-1 text-sm text-slate-600">{h.reason}</p>}
                  </li>
                ))}
              </ol>
            )}
          </Card>
        </div>

        <div className="space-y-4 lg:col-span-2">
          <Card>
            <CardHeader title={<span className="flex items-center gap-2"><IdCard className="size-4 text-slate-400" />Driving licence <DriverDocBadge status={licence.status} /></span>}
              description={licence.submittedAt ? `Sent for review ${fmtDateTime(licence.submittedAt)}` : undefined}
              actions={actions(licence.status, { kind: 'licence' }, licenceBlocked)} />
            {licence.expired && (
              <div className="mx-5 mb-3 flex gap-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900 ring-1 ring-amber-200" role="note">
                <AlertTriangle className="mt-0.5 size-4 shrink-0" />This licence's expiry date has passed.
              </div>
            )}
            {licence.remarks && licence.status !== 'PENDING_VERIFICATION' && <p className="mx-5 mb-3 text-sm text-slate-600"><span className="font-medium">Note:</span> {licence.remarks}</p>}
            <DescriptionList className="px-5 pb-4" items={[
              { label: 'Licence number', value: licence.number && <span className="font-mono text-xs">{licence.number}</span> },
              { label: 'Type', value: humanizeCode(licence.type) },
              { label: 'Issuing state', value: licence.issuingState },
              { label: 'Valid until', value: licence.expiryDate && fmtDate(licence.expiryDate) },
            ]} />
            <ul className="divide-y divide-slate-100 border-t border-slate-100">
              {docRow(DRIVER_DOC_LABEL.LICENCE_FRONT!, licence.documents.find((x) => x.docType === 'LICENCE_FRONT')?.file ?? null)}
              {docRow(DRIVER_DOC_LABEL.LICENCE_BACK!, licence.documents.find((x) => x.docType === 'LICENCE_BACK')?.file ?? null, 'Not uploaded (optional)')}
            </ul>
          </Card>

          {trucks.length === 0 ? (
            <Card><EmptyState icon={<Truck className="size-5" />} title="No truck added yet" /></Card>
          ) : trucks.map((t) => (
            <Card key={t.id}>
              <CardHeader
                title={<span className="flex flex-wrap items-center gap-2"><Truck className="size-4 text-slate-400" /><span className="font-mono">{t.registrationNumber}</span>
                  {t.isPrimary && <Badge>Main truck</Badge>}<DriverDocBadge status={t.status} /></span>}
                description={`Added ${fmtDate(t.addedAt)}`}
                actions={actions(t.status, { kind: 'truck', truck: t }, t.rc ? undefined : 'There is no RC document')} />
              {t.remarks && t.status !== 'PENDING_VERIFICATION' && <p className="mx-5 mb-3 text-sm text-slate-600"><span className="font-medium">Note:</span> {t.remarks}</p>}
              <DescriptionList className="px-5 pb-4" items={[
                { label: 'Make and model', value: [t.manufacturer, t.model].filter(Boolean).join(' ') || null },
                { label: 'Type', value: humanizeCode(t.truckType) },
                { label: 'Axles', value: t.axles },
                { label: 'Fuel', value: humanizeCode(t.fuelType) },
              ]} />
              <ul className="divide-y divide-slate-100 border-t border-slate-100">
                {docRow(DRIVER_DOC_LABEL.RC!, t.rc)}
                {docRow(DRIVER_DOC_LABEL.TRUCK_PHOTO!, t.photo, 'Not uploaded (optional)')}
              </ul>
            </Card>
          ))}
        </div>
      </div>

      {decision && (
        <ConfirmDialog open onClose={() => setDecision(null)} onConfirm={run}
          title={decision.action === 'approve' ? `Approve the ${subject}?` : `Reject the ${subject}?`}
          description={decision.action === 'approve'
            ? <>Confirm you have checked the document against the details {driver.name} entered. The driver sees it as Verified in the app.</>
            : <>{driver.name} sees it as Rejected in the app, with your reason, and can send a corrected document.</>}
          confirmLabel={decision.action === 'approve' ? 'Approve' : 'Reject'} tone={decision.action === 'approve' ? 'primary' : 'danger'}
          reason={decision.action === 'approve'
            ? { label: 'Review note', required: false, placeholder: 'e.g. Checked against the original on a video call' }
            : { label: 'Reason, shown to the driver', required: true, minLength: 10, placeholder: 'e.g. The RC photo is blurred. Please upload a clear photo.' }} />
      )}
      <Modal open={!!viewing} onClose={() => setViewing(null)} title={viewing?.title ?? ''} size="lg"
        footer={viewing && <a href={fileUrl(viewing.file)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-sm font-medium text-accent-600">Open in a new tab <ExternalLink className="size-3.5" /></a>}>
        {viewing && <img src={fileUrl(viewing.file)} alt={viewing.title} className="mx-auto max-h-[70vh] w-auto rounded-lg ring-1 ring-slate-200" />}
      </Modal>
    </>
  );
}
