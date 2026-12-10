// Photos and documents of a mechanic's app account (profile photo, garage photos, ID proof, certificates).
//
// They arrive from the mechanic app as data URLs (base64). They are stored at once as private files
// (app_files, actor "mechanic") and the account JSON keeps only a reference ("file:<id>"). Responses to the
// app carry a short-lived signed link in the same place, so the app can still show the image, and never the
// file content. A mechanic can only ever refer to their own files.
import { getDb, tx, nowIso } from '../db/index.js';
import { randomToken } from './security.js';
import { decodeDataUrl, storeFile } from './mobile.js';
import { removeStoredFiles } from './storage.js';
import { linkQuery } from './signedLinks.js';

export const LINK_SCOPE = 'mechanic-file';
const REF = 'file:';
const LINK_RE = /\/api\/v1\/mechanic\/files\/([A-Za-z0-9_-]{16,64})(?:\?|$)/;
const isRef = (v) => typeof v === 'string' && v.startsWith(REF);
const refId = (v) => v.slice(REF.length);

/** The file id a value sent by the app stands for: a new upload (stored now), or a link to one of this account's own files. */
async function settleOne(db, accountId, value, { pdf = false } = {}) {
  if (typeof value !== 'string' || !value) return null;
  if (value.startsWith('data:')) {
    const f = decodeDataUrl(value, { allowPdf: pdf });
    if (!f || (!pdf && f.mime === 'application/pdf')) return null;
    const id = randomToken(24);
    await db.prepare('INSERT INTO app_files (id, actor_type, actor_id, file_path, mime_type, created_at) VALUES (?,?,?,?,?,?)')
      .run(id, 'mechanic', accountId, await storeFile(`mechanic-accounts/${accountId}`, f.bytes, f), f.mime, nowIso());
    return `${REF}${id}`;
  }
  const id = (isRef(value) ? refId(value) : LINK_RE.exec(value)?.[1]) ?? null;
  if (!id) return null;
  const own = await db.prepare("SELECT 1 FROM app_files WHERE id = ? AND actor_type = 'mechanic' AND actor_id = ?").get(id, accountId);
  return own ? `${REF}${id}` : null; // another mechanic's file is never accepted
}

/** Replaces uploads and links in a cleaned section with references. Sections without media are returned unchanged. */
export async function settleSection(db, accountId, key, section) {
  if (key === 'personal') return { ...section, photo: (await settleOne(db, accountId, section.photo)) ?? undefined };
  if (key === 'garage') {
    const photos = [];
    for (const p of section.photos) { const r = await settleOne(db, accountId, p); if (r) photos.push(r); }
    return { ...section, photos };
  }
  if (key === 'documents') {
    const doc = async (d) => { const r = d && await settleOne(db, accountId, d.data, { pdf: true }); return r ? { name: d.name, file: r } : null; };
    const certificates = [];
    for (const c of section.certificates) { const r = await doc(c); if (r) certificates.push(r); }
    return { ...section, idProof: (await doc(section.idProof)) ?? undefined, certificates };
  }
  return section;
}

/** The account JSON as the app sees it: references become signed links; anything else that is not plain text is dropped. */
export function publicData(data, base) {
  const link = (v) => (isRef(v) ? `${base}/api/v1/mechanic/files/${refId(v)}?${linkQuery(LINK_SCOPE, refId(v))}` : undefined);
  const d = structuredClone(data);
  d.personal = { ...d.personal, photo: link(d.personal?.photo) };
  d.garage = { ...d.garage, photos: (d.garage?.photos ?? []).map(link).filter(Boolean) };
  const doc = (x) => (x && isRef(x.file) ? { name: x.name, data: link(x.file) } : undefined);
  d.documents = { ...d.documents, idProof: doc(d.documents?.idProof), certificates: (d.documents?.certificates ?? []).map(doc).filter(Boolean) };
  return d;
}

/** Every file id the account JSON refers to. */
export function fileIdsOf(data) {
  const out = [data.personal?.photo, ...(data.garage?.photos ?? []), data.documents?.idProof?.file, ...(data.documents?.certificates ?? []).map((c) => c?.file)];
  return new Set(out.filter(isRef).map(refId));
}

/** Storage paths that no table refers to any more (safe to delete from storage). */
export async function unusedPaths(db, paths) {
  const out = [];
  for (const p of paths) {
    if (!p) continue;
    const used = await db.prepare(`SELECT 1 FROM app_files WHERE file_path = ? UNION ALL SELECT 1 FROM mechanic_documents WHERE file_path = ?
      UNION ALL SELECT 1 FROM request_media WHERE file_path = ? LIMIT 1`).get(p, p, p);
    if (!used) out.push(p);
  }
  return out;
}

/** Deletes this account's files that the JSON no longer refers to. Returns storage paths to remove after commit. */
export async function dropReplacedFiles(db, accountId, data) {
  const keep = fileIdsOf(data);
  const rows = await db.prepare("SELECT id, file_path FROM app_files WHERE actor_type = 'mechanic' AND actor_id = ?").all(accountId);
  const gone = rows.filter((r) => !keep.has(r.id));
  for (const r of gone) await db.prepare('DELETE FROM app_files WHERE id = ?').run(r.id);
  return unusedPaths(db, gone.map((r) => r.file_path));
}

/**
 * One-time clean-up of accounts created before files were stored separately: every data URL left in
 * mechanic_accounts.data is stored as a private file and replaced by a reference. Safe to run on every start
 * (accounts already done are skipped); an account that fails is left as it was and tried again next time.
 * Nothing is deleted: the images move from the JSON into file storage.
 */
export async function migrateMechanicMedia() {
  const db = getDb();
  const rows = await db.prepare("SELECT id FROM mechanic_accounts WHERE data LIKE '%data:%'").all();
  let done = 0;
  let failed = 0;
  for (const { id } of rows) {
    try {
      await tx(async (t) => {
        const acc = await t.prepare('SELECT data FROM mechanic_accounts WHERE id = ?').get(id);
        const data = JSON.parse(acc.data);
        const legacy = (x) => (x && typeof x === 'object' ? { name: x.name, data: x.data ?? (x.file ? x.file : undefined) } : undefined);
        data.personal = await settleSection(t, id, 'personal', data.personal ?? {});
        data.garage = await settleSection(t, id, 'garage', { ...data.garage, photos: data.garage?.photos ?? [] });
        const docs = data.documents ?? {};
        data.documents = await settleSection(t, id, 'documents', {
          ...docs, idProof: legacy(docs.idProof), certificates: (docs.certificates ?? []).map(legacy).filter(Boolean),
        });
        await t.prepare('UPDATE mechanic_accounts SET data = ? WHERE id = ?').run(JSON.stringify(data), id);
      });
      done += 1;
    } catch (err) {
      failed += 1;
      console.error(`[migration] mechanic account ${id}: photos and documents could not be moved to file storage yet (${err.message})`);
    }
  }
  return { done, failed };
}

export { removeStoredFiles };
