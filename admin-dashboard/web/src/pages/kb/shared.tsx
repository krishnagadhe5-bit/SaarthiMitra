import { ShieldAlert } from 'lucide-react';
import { Badge } from '../../components/ui/primitives';

export type KbStatus = 'draft' | 'in_review' | 'published' | 'archived';
export interface KbMeta { categories: Record<string, string>; languages: Record<string, string> }

export const KB_STATUS_LABEL: Record<KbStatus, string> = { draft: 'Draft', in_review: 'In review', published: 'Published', archived: 'Archived' };

export function KbStatusBadge({ status }: { status: KbStatus }) {
  const tone = status === 'published' ? 'green' : status === 'in_review' ? 'blue' : status === 'draft' ? 'neutral' : 'red';
  return <Badge tone={tone}>{KB_STATUS_LABEL[status]}</Badge>;
}

export function SafetyBadge() {
  return <Badge tone="orange" icon={<ShieldAlert className="size-3" />}>Safety-critical</Badge>;
}
