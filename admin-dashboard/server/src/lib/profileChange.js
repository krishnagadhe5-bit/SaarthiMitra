// Changes an approved mechanic makes to name, garage name, city or ID proof in the app.
//
// What staff verified stays as verified (name, garage, city and the ID document that staff reviewed are what
// drivers and the console see). A change is kept as "pending" on the mechanic (mechanics.pending_change) until
// staff apply it or turn it down. The pending set is always recomputed from the account JSON against the
// verified row, so it never goes stale: editing back to the verified values clears it.
// The ID file stays a private stored file (app_files / mechanic_documents), never copied into the JSON.
import { nowIso } from '../db/index.js';
import { randomToken } from './security.js';
import { unusedPaths, dropReplacedFiles } from './mechanicMedia.js';

const ID_DOC = 'id_proof';
const splitIdName = (fileName) => {
  const i = (fileName ?? '').indexOf(' - ');
  return i < 0 ? { type: '', name: fileName ?? '' } : { type: fileName.slice(0, i), name: fileName.slice(i + 3) };
};

/** The verified ID document row of this mechanic (the newest one), or null. */
const verifiedId = (db, mechanicId) => db.prepare(`SELECT id, file_name, file_path FROM mechanic_documents
  WHERE mechanic_id = ? AND doc_type = ? ORDER BY id DESC LIMIT 1`).get(mechanicId, ID_DOC);

async function newIdFile(db, accId, data) {
  const ref = data.documents?.idProof?.file;
  if (typeof ref !== 'string' || !ref.startsWith('file:')) return null;
  return await db.prepare("SELECT id, file_path, mime_type FROM app_files WHERE id = ? AND actor_type = 'mechanic' AND actor_id = ?").get(ref.slice(5), accId) ?? null;
}

/** What differs between the app's account data and the verified row: { name?, business_name?, city?, id_type?, id_name? }. */
export async function detectChanges(db, acc, data, m) {
  const g = data.garage ?? {};
  const out = {};
  const name = data.personal?.fullName;
  if (name && name !== m.name) out.name = name;
  if (g.type !== 'independent' ? g.name && g.name !== (m.business_name ?? '') : m.business_name) out.business_name = g.type === 'independent' ? null : g.name;
  if (g.city && g.city !== m.city) out.city = g.city;
  const doc = await verifiedId(db, m.id);
  const file = await newIdFile(db, acc.id, data);
  const idType = data.documents?.idType;
  if (file && doc && (file.file_path !== doc.file_path || (idType && idType !== splitIdName(doc.file_name).type))) {
    out.id_type = idType;
    out.id_name = data.documents.idProof.name;
  }
  return out;
}

/** Stores the pending set on the mechanic (null clears it). Returns whether a change is waiting for staff. */
export async function syncPending(db, acc, data, m) {
  const changes = await detectChanges(db, acc, data, m);
  const waiting = Object.keys(changes).length > 0;
  const was = !!m.pending_change;
  await db.prepare('UPDATE mechanics SET pending_change = ?, pending_change_at = ? WHERE id = ?')
    .run(waiting ? JSON.stringify(changes) : null, waiting ? (was ? m.pending_change_at ?? nowIso() : nowIso()) : null, m.id);
  return waiting;
}

/** Staff approve: the verified row takes the new values; the new ID replaces the reviewed one. Returns storage paths to remove after commit. */
export async function applyPending(db, acc, data, m) {
  const c = await detectChanges(db, acc, data, m);
  if (c.name) await db.prepare('UPDATE mechanics SET name = ? WHERE id = ?').run(c.name, m.id);
  if ('business_name' in c) await db.prepare('UPDATE mechanics SET business_name = ? WHERE id = ?').run(c.business_name, m.id);
  if (c.city) await db.prepare('UPDATE mechanics SET city = ? WHERE id = ?').run(c.city, m.id);
  let gone = [];
  if (c.id_name) {
    const old = await db.prepare('SELECT file_path FROM mechanic_documents WHERE mechanic_id = ? AND doc_type = ?').all(m.id, ID_DOC);
    const file = await newIdFile(db, acc.id, data);
    await db.prepare('DELETE FROM mechanic_documents WHERE mechanic_id = ? AND doc_type = ?').run(m.id, ID_DOC);
    await db.prepare('INSERT INTO mechanic_documents (mechanic_id, doc_type, file_name, file_path, mime_type, uploaded_at) VALUES (?,?,?,?,?,?)')
      .run(m.id, ID_DOC, `${c.id_type} - ${c.id_name}`.slice(0, 150), file.file_path, file.mime_type, nowIso());
    gone = await unusedPaths(db, old.map((o) => o.file_path));
  }
  await db.prepare('UPDATE mechanics SET pending_change = NULL, pending_change_at = NULL WHERE id = ?').run(m.id);
  return { applied: c, gone };
}

/** Staff turn the change down: the account data goes back to the verified values. Returns storage paths to remove after commit. */
export async function revertPending(db, acc, data, m) {
  const c = await detectChanges(db, acc, data, m);
  if (c.name) data.personal.fullName = m.name;
  if ('business_name' in c) {
    if (m.business_name) data.garage = { ...data.garage, name: m.business_name, type: data.garage.type === 'independent' ? 'own' : data.garage.type };
    else data.garage = { ...data.garage, type: 'independent' };
  }
  if (c.city) data.garage.city = m.city;
  if (c.id_name) {
    const doc = await verifiedId(db, m.id);
    const { type, name } = splitIdName(doc.file_name);
    const id = randomToken(24);
    const mime = (await db.prepare('SELECT mime_type FROM mechanic_documents WHERE id = ?').get(doc.id))?.mime_type ?? null;
    await db.prepare('INSERT INTO app_files (id, actor_type, actor_id, file_path, mime_type, created_at) VALUES (?,?,?,?,?,?)')
      .run(id, 'mechanic', acc.id, doc.file_path, mime, nowIso());
    data.documents = { ...data.documents, idType: type, idProof: { name, file: `file:${id}` } };
  }
  await db.prepare('UPDATE mechanic_accounts SET data = ? WHERE id = ?').run(JSON.stringify(data), acc.id);
  await db.prepare('UPDATE mechanics SET pending_change = NULL, pending_change_at = NULL WHERE id = ?').run(m.id);
  return { reverted: c, gone: await dropReplacedFiles(db, acc.id, data) };
}
