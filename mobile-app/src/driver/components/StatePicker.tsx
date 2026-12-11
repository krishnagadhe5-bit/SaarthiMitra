import React from 'react';
import { INDIAN_STATES } from '../constants/options';
import { SearchableSelect } from './SearchableSelect';

/** Type-ahead state picker. Uses the shared SearchableSelect so suggestions behave the same on web and phone. */
export function StatePicker({ label, value, onChange, error, required }: { label: string; value: string; onChange: (s: string) => void; error?: string | null; required?: boolean }) {
  return <SearchableSelect label={label} value={value} onChange={onChange} options={INDIAN_STATES} error={error} required={required} placeholder="Start typing, e.g. Maha…" />;
}
