// Numbers for requests (SM-R-000123) and support tickets (SM-T-000123). They come from database sequences, so any
// number of drivers can send an SOS at the same moment and each gets a number of their own.
const KINDS = {
  requests: { sequence: 'request_number', prefix: 'SM-R-' },
  support_tickets: { sequence: 'ticket_number', prefix: 'SM-T-' },
};
const ALIGN_LOCK = 72410734;

/** The next id for `table`. Call it inside the transaction that inserts the row, wrapped in retryOnIdClash. */
export async function nextNumberedId(db, table) {
  const { sequence, prefix } = KINDS[table];
  // Only ids that are the prefix and digits count (an id typed another way must not break numbering).
  const highest = `(SELECT COALESCE(MAX(CAST(substr(id, ${prefix.length + 1}) AS INTEGER)), 0) FROM ${table} WHERE id ~ '^${prefix}[0-9]{1,9}$')`;
  let { n, top } = await db.prepare(`SELECT nextval('${sequence}') AS n, ${highest} AS top`).get();
  if (n <= top) {
    // Rows exist that the sequence did not number (from before it existed, or demo data): move it past them, once.
    await db.prepare('SELECT pg_advisory_xact_lock(?)').get(ALIGN_LOCK);
    ({ n } = await db.prepare(`SELECT setval('${sequence}', GREATEST(${highest}, (SELECT last_value FROM ${sequence})) + 1) AS n`).get());
  }
  return `${prefix}${String(n).padStart(6, '0')}`;
}
