import { Router } from 'express';
import { getDb, tx, nowIso } from '../db/index.js';
import { requirePermission } from '../lib/session.js';
import { str, oneOf, intParam, pageParams, likeTerm, notFound, conflict, badRequest } from '../lib/http.js';
import { audit } from '../lib/audit.js';

// Knowledge base with a review workflow.
//  - Editors change the working copy (title/body). Readers only ever see the
//    published copy, which changes only when a reviewer approves.
//  - Safety-critical articles need a second person: the approver cannot be the
//    last editor or the person who submitted it.
const router = Router();
router.use(requirePermission('kb.view'));

export const KB_CATEGORIES = { faq: 'FAQ', troubleshooting: 'Troubleshooting', safety: 'Vehicle safety', service_info: 'Service information' };
export const KB_LANGUAGES = { en: 'English', hi: 'Hindi', mr: 'Marathi' };

const canEdit = (req) => req.staff.permissions.includes('kb.edit');
const canApprove = (req) => req.staff.permissions.includes('kb.approve');

async function load(db, id) {
  const a = await db.prepare('SELECT * FROM kb_articles WHERE id = ?').get(id);
  if (!a) throw notFound('Article');
  return a;
}
async function revision(db, a, event, staffId, note) {
  await db.prepare('INSERT INTO kb_revisions (article_id, version, title, body, event, note, staff_id, created_at) VALUES (?,?,?,?,?,?,?,?)')
    .run(a.id, a.version, a.title, a.body, event, note ?? null, staffId, nowIso());
}
function allowedActions(req, a) {
  const edit = canEdit(req), approve = canApprove(req);
  const secondPersonNeeded = !!a.safety_critical && (a.last_edited_by === req.staff.id || a.submitted_by === req.staff.id);
  return {
    edit: edit && a.status !== 'archived',
    submit: edit && a.status === 'draft',
    approve: approve && a.status === 'in_review' && !secondPersonNeeded,
    approveBlockedReason: approve && a.status === 'in_review' && secondPersonNeeded
      ? 'Safety-critical: another reviewer must approve an article you edited or submitted.' : null,
    reject: approve && a.status === 'in_review',
    archive: approve && a.status !== 'archived',
    restore: approve && a.status === 'archived',
  };
}

router.get('/meta', (_req, res) => res.json({ categories: KB_CATEGORIES, languages: KB_LANGUAGES }));

router.get('/', async (req, res) => {
  const db = getDb();
  const { page, pageSize, offset } = pageParams(req.query);
  const editor = canEdit(req) || canApprove(req);
  const where = [];
  const params = [];
  // Readers see only live content; editors see the working copy of everything.
  if (!editor) where.push('a.published_version IS NOT NULL AND a.status <> \'archived\'');
  const q = str(req.query.q, 'Search', { max: 100 });
  if (q) {
    const l = likeTerm(q);
    if (editor) { where.push(`(a.title ILIKE ? ESCAPE '\\' OR a.body ILIKE ? ESCAPE '\\')`); params.push(l, l); } else { where.push(`(a.published_title ILIKE ? ESCAPE '\\' OR a.published_body ILIKE ? ESCAPE '\\')`); params.push(l, l); }
  }
  const category = oneOf(req.query.category, 'Category', Object.keys(KB_CATEGORIES));
  if (category) { where.push('a.category = ?'); params.push(category); }
  const language = oneOf(req.query.language, 'Language', Object.keys(KB_LANGUAGES));
  if (language) { where.push('a.language = ?'); params.push(language); }
  const status = editor ? oneOf(req.query.status, 'Status', ['draft', 'in_review', 'published', 'archived', 'live']) : null;
  if (status === 'live') where.push('a.published_version IS NOT NULL AND a.status <> \'archived\'');
  else if (status) { where.push('a.status = ?'); params.push(status); }
  if (req.query.safety === '1') where.push('a.safety_critical = 1');
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const total = (await db.prepare(`SELECT COUNT(*) AS n FROM kb_articles a ${whereSql}`).get(...params)).n;
  const items = (await db.prepare(`SELECT a.id, a.category, a.language, a.safety_critical, a.status, a.version, a.published_version, a.published_at, a.updated_at, a.is_demo,
      ${editor ? 'a.title' : 'a.published_title AS title'}, substr(${editor ? 'a.body' : 'a.published_body'}, 1, 180) AS excerpt, e.name AS last_edited_by_name
    FROM kb_articles a LEFT JOIN staff e ON e.id = a.last_edited_by ${whereSql}
    ORDER BY CASE a.status WHEN 'in_review' THEN 0 WHEN 'draft' THEN 1 WHEN 'published' THEN 2 ELSE 3 END, a.updated_at DESC LIMIT ? OFFSET ?`)
    .all(...params, pageSize, offset)).map((a) => ({ ...a, safety_critical: !!a.safety_critical }));
  const counts = editor ? Object.fromEntries((await db.prepare('SELECT status, COUNT(*) AS n FROM kb_articles GROUP BY status').all()).map((r) => [r.status, r.n])) : null;
  res.json({ items, total, page, pageSize, editor, counts });
});

router.get('/:id', async (req, res) => {
  const db = getDb();
  const a = await load(db, intParam(req.params.id, 'article id'));
  const editor = canEdit(req) || canApprove(req);
  if (!editor && (a.published_version == null || a.status === 'archived')) throw notFound('Article');
  const names = await db.prepare('SELECT id, name FROM staff WHERE id IN (?,?,?,?)').all(a.last_edited_by, a.submitted_by, a.published_by, a.created_by);
  const name = (id) => names.find((n) => n.id === id)?.name ?? null;
  const live = a.published_version == null ? null
    : { title: a.published_title, body: a.published_body, version: a.published_version, published_at: a.published_at, published_by_name: name(a.published_by) };
  if (!editor) return res.json({ article: { id: a.id, category: a.category, language: a.language, safety_critical: !!a.safety_critical, is_demo: a.is_demo }, live, editor: false });
  const revisions = await db.prepare(`SELECT r.id, r.version, r.event, r.note, r.created_at, r.title, s.name AS staff_name
    FROM kb_revisions r LEFT JOIN staff s ON s.id = r.staff_id WHERE r.article_id = ? ORDER BY r.id DESC LIMIT 50`).all(a.id);
  res.json({
    article: { ...a, safety_critical: !!a.safety_critical, last_edited_by_name: name(a.last_edited_by), submitted_by_name: name(a.submitted_by), created_by_name: name(a.created_by) },
    live, revisions, editor: true,
    hasUnpublishedChanges: live != null && (live.title !== a.title || live.body !== a.body),
    allowed: allowedActions(req, a),
  });
});

function fields(b, partial) {
  const out = {};
  if (!partial || b.title !== undefined) out.title = str(b.title, 'Title', { required: true, min: 5, max: 160 });
  if (!partial || b.body !== undefined) out.body = str(b.body, 'Content', { required: true, min: 20, max: 20000 });
  if (!partial || b.category !== undefined) out.category = oneOf(b.category, 'Category', Object.keys(KB_CATEGORIES), { required: true });
  if (!partial || b.language !== undefined) out.language = oneOf(b.language, 'Language', Object.keys(KB_LANGUAGES), { required: true });
  if (!partial || b.safetyCritical !== undefined) {
    if (b.safetyCritical !== undefined && typeof b.safetyCritical !== 'boolean') throw badRequest('safetyCritical must be true or false.');
    out.safety_critical = b.safetyCritical ? 1 : 0;
  }
  return out;
}

router.post('/', requirePermission('kb.edit'), async (req, res) => {
  const f = fields(req.body ?? {}, false);
  if (f.category === 'safety') f.safety_critical = 1; // safety guidance is always safety-critical
  const id = await tx(async (db) => {
    const now = nowIso();
    const newId = Number((await db.prepare(`INSERT INTO kb_articles (category, language, safety_critical, title, body, status, version, last_edited_by, created_by, created_at, updated_at)
      VALUES (?,?,?,?,?,'draft',1,?,?,?,?) RETURNING id`).run(f.category, f.language, f.safety_critical, f.title, f.body, req.staff.id, req.staff.id, now, now)).lastInsertRowid);
    await revision(db, await load(db, newId), 'created', req.staff.id);
    await audit(req, 'kb.create', { entityType: 'kb_article', entityId: newId, summary: `Created draft "${f.title}"` });
    return newId;
  });
  res.status(201).json({ ok: true, id });
});

router.patch('/:id', requirePermission('kb.edit'), async (req, res) => {
  const id = intParam(req.params.id, 'article id');
  const f = fields(req.body ?? {}, true);
  if (!Object.keys(f).length) throw badRequest('Nothing to change.');
  await tx(async (db) => {
    const a = await load(db, id);
    if (a.status === 'archived') throw conflict('Restore the article before editing it.');
    const next = { ...a, ...f };
    if (next.category === 'safety') next.safety_critical = 1;
    const changed = ['title', 'body', 'category', 'language', 'safety_critical'].some((k) => next[k] !== a[k]);
    if (!changed) return;
    if (a.safety_critical && !next.safety_critical && !canApprove(req)) throw conflict('Only a reviewer can remove the safety-critical marking.');
    // Any edit returns the working copy to draft. The published copy stays live until the next approval.
    await db.prepare(`UPDATE kb_articles SET title = ?, body = ?, category = ?, language = ?, safety_critical = ?, status = 'draft',
      version = version + 1, last_edited_by = ?, submitted_by = NULL, submitted_at = NULL, updated_at = ? WHERE id = ?`)
      .run(next.title, next.body, next.category, next.language, next.safety_critical, req.staff.id, nowIso(), id);
    await revision(db, await load(db, id), 'edited', req.staff.id);
    await audit(req, 'kb.edit', { entityType: 'kb_article', entityId: id, summary: `Edited "${next.title}" (v${a.version + 1})${a.status === 'in_review' ? ', withdrawn from review' : ''}` });
  });
  res.json({ ok: true });
});

function transition(path, perm, handler) {
  router.post(`/:id/${path}`, requirePermission(perm), async (req, res) => {
    const id = intParam(req.params.id, 'article id');
    const note = str(req.body?.note, 'Note', { max: 1000 });
    await tx(async (db) => handler(req, db, await load(db, id), note));
    res.json({ ok: true });
  });
}

transition('submit', 'kb.edit', async (req, db, a, note) => {
  if (a.status !== 'draft') throw conflict('Only drafts can be submitted for review.');
  await db.prepare("UPDATE kb_articles SET status = 'in_review', submitted_by = ?, submitted_at = ?, review_note = NULL, updated_at = ? WHERE id = ?")
    .run(req.staff.id, nowIso(), nowIso(), a.id);
  await revision(db, a, 'submitted', req.staff.id, note);
  await audit(req, 'kb.submit', { entityType: 'kb_article', entityId: a.id, summary: `Submitted "${a.title}" v${a.version} for review` });
});

transition('approve', 'kb.approve', async (req, db, a, note) => {
  if (a.status !== 'in_review') throw conflict('Only articles in review can be approved.');
  if (a.safety_critical && (a.last_edited_by === req.staff.id || a.submitted_by === req.staff.id)) {
    throw conflict('Safety-critical articles must be approved by someone other than the editor or submitter.');
  }
  const now = nowIso();
  await db.prepare(`UPDATE kb_articles SET status = 'published', published_title = title, published_body = body, published_version = version,
    published_at = ?, published_by = ?, review_note = ?, updated_at = ? WHERE id = ?`).run(now, req.staff.id, note ?? null, now, a.id);
  await revision(db, a, 'approved', req.staff.id, note);
  await audit(req, 'kb.approve', { entityType: 'kb_article', entityId: a.id, summary: `Approved and published "${a.title}" v${a.version}${a.safety_critical ? ' (safety-critical)' : ''}` });
});

transition('reject', 'kb.approve', async (req, db, a, note) => {
  if (a.status !== 'in_review') throw conflict('Only articles in review can be sent back.');
  if (!note || note.length < 5) throw badRequest('Explain what needs to change (at least 5 characters).');
  await db.prepare("UPDATE kb_articles SET status = 'draft', review_note = ?, submitted_by = NULL, submitted_at = NULL, updated_at = ? WHERE id = ?").run(note, nowIso(), a.id);
  await revision(db, a, 'rejected', req.staff.id, note);
  await audit(req, 'kb.reject', { entityType: 'kb_article', entityId: a.id, summary: `Sent "${a.title}" back for changes` });
});

transition('archive', 'kb.approve', async (req, db, a, note) => {
  if (a.status === 'archived') throw conflict('Already archived.');
  if (!note || note.length < 5) throw badRequest('Give a reason for archiving (at least 5 characters).');
  await db.prepare("UPDATE kb_articles SET status = 'archived', updated_at = ? WHERE id = ?").run(nowIso(), a.id);
  await revision(db, a, 'archived', req.staff.id, note);
  await audit(req, 'kb.archive', { entityType: 'kb_article', entityId: a.id, summary: `Archived "${a.title}"`, details: { reason: note } });
});

transition('restore', 'kb.approve', async (req, db, a, note) => {
  if (a.status !== 'archived') throw conflict('Only archived articles can be restored.');
  // Restored articles come back as drafts and must be reviewed again before going live.
  await db.prepare(`UPDATE kb_articles SET status = 'draft', published_title = NULL, published_body = NULL, published_version = NULL,
    published_at = NULL, published_by = NULL, updated_at = ? WHERE id = ?`).run(nowIso(), a.id);
  await revision(db, a, 'restored', req.staff.id, note);
  await audit(req, 'kb.restore', { entityType: 'kb_article', entityId: a.id, summary: `Restored "${a.title}" as a draft` });
});

export default router;
