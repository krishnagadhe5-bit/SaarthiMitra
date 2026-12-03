import { useState } from 'react';
import { Check, Copy, KeyRound } from 'lucide-react';
import { Modal } from '../../components/ui/Modal';
import { Button } from '../../components/ui/primitives';

/** Shows a server-generated temporary password exactly once. It is never stored in plain text. */
export function TempPasswordDialog({ value, name, email, onClose }: { value: string | null; name: string; email: string; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  if (!value) return null;
  const copy = async () => {
    try { await navigator.clipboard.writeText(value); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { /* user can select manually */ }
  };
  return (
    <Modal open onClose={onClose} size="sm" title={<span className="flex items-center gap-2"><KeyRound className="size-4 text-slate-500" />Temporary password</span>}
      footer={<Button variant="primary" onClick={onClose}>I've shared it securely</Button>}>
      <div className="space-y-4 text-sm text-slate-600">
        <p>Share this with <span className="font-medium text-slate-900">{name}</span> ({email}) by a private channel, such as in person or by phone. They must choose a new password when they sign in.</p>
        <div className="flex items-center gap-2 rounded-lg bg-slate-50 p-3 ring-1 ring-slate-200">
          <code className="flex-1 select-all font-mono text-base tracking-wide text-slate-900" data-autofocus tabIndex={0}>{value}</code>
          <Button size="sm" onClick={copy} icon={copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}>{copied ? 'Copied' : 'Copy'}</Button>
        </div>
        <p className="text-xs text-amber-700">This is the only time it will be shown. If it's lost, issue a new one.</p>
      </div>
    </Modal>
  );
}
