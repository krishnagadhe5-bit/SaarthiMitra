import { Router } from 'express';
import { getDb, tx, nowIso } from '../db/index.js';
import { requirePermission } from '../lib/session.js';
import { str, oneOf, pageParams, HttpError, badRequest } from '../lib/http.js';
import { sha256 } from '../lib/security.js';
import { dateRange, eachDay, sqlIstDay } from '../lib/range.js';

export const LANGUAGES = { en: 'English', hi: 'Hindi', mr: 'Marathi', other: 'Other' };
const OUTCOMES = ['answered', 'unresolved', 'escalated', 'failed'];

/* ---------------- Staff-facing analytics ---------------- */
export const analyticsRouter = Router();
analyticsRouter.use(requirePermission('analytics.view'));

analyticsRouter.get('/analytics', async (req, res) => {
  const db = getDb();
  const range = dateRange(req.query, { defaultDays: 30 });
  const p = [range.startIso, range.endIso];
  const W = 'started_at >= ? AND started_at < ?';
  const totals = await db.prepare(`SELECT COUNT(*) AS conversations, COUNT(DISTINCT user_id) AS users,
      COUNT(*) FILTER (WHERE outcome = 'answered') AS answered, COUNT(*) FILTER (WHERE outcome = 'unresolved') AS unresolved, COUNT(*) FILTER (WHERE outcome = 'escalated') AS escalated,
      COUNT(*) FILTER (WHERE outcome = 'failed') AS failed, ROUND(AVG(message_count), 1) AS avg_messages, SUM(is_demo) AS demo
    FROM ai_conversations WHERE ${W}`).get(...p);
  const dailyRows = await db.prepare(`SELECT ${sqlIstDay('started_at')} AS day, COUNT(*) AS conversations,
      COUNT(*) FILTER (WHERE outcome IN ('unresolved','failed')) AS not_resolved FROM ai_conversations WHERE ${W} GROUP BY day`).all(...p);
  const dm = new Map(dailyRows.map((r) => [r.day, r]));
  const daily = eachDay(range).map((d) => ({ day: d, conversations: dm.get(d)?.conversations ?? 0, not_resolved: dm.get(d)?.not_resolved ?? 0 }));
  const languages = (await db.prepare(`SELECT language, COUNT(*) AS n FROM ai_conversations WHERE ${W} GROUP BY language ORDER BY n DESC`).all(...p))
    .map((r) => ({ ...r, label: LANGUAGES[r.language] ?? r.language }));
  const topics = await db.prepare(`SELECT COALESCE(topic, 'Uncategorised') AS topic, COUNT(*) AS n,
      COUNT(*) FILTER (WHERE outcome IN ('unresolved','failed')) AS not_resolved, COUNT(*) FILTER (WHERE outcome = 'escalated') AS escalated
    FROM ai_conversations WHERE ${W} GROUP BY 1 ORDER BY n DESC LIMIT 12`).all(...p);
  const questions = await db.prepare(`SELECT lower(trim(first_question)) AS q, MIN(first_question) AS question, COUNT(*) AS n,
      COUNT(*) FILTER (WHERE outcome IN ('unresolved','failed')) AS not_resolved
    FROM ai_conversations WHERE ${W} AND first_question IS NOT NULL GROUP BY q ORDER BY n DESC LIMIT 15`).all(...p);
  const lastReceived = (await db.prepare('SELECT MAX(received_at) AS t FROM ai_conversations WHERE is_demo = 0').get()).t;
  const activeKeys = (await db.prepare("SELECT COUNT(*) AS n FROM integration_keys WHERE scope = 'ai.ingest' AND revoked_at IS NULL").get()).n;
  res.json({
    range: { from: range.from, to: range.to },
    totals: { ...totals, answered: totals.answered ?? 0, unresolved: totals.unresolved ?? 0, escalated: totals.escalated ?? 0, failed: totals.failed ?? 0, demo: totals.demo ?? 0 },
    daily, languages, topics, questions,
    source: { liveConnected: !!lastReceived, lastReceivedAt: lastReceived, activeKeys },
  });
});

// Conversations the assistant didn't resolve. No customer identity is returned.
analyticsRouter.get('/conversations', async (req, res) => {
  const db = getDb();
  const { page, pageSize, offset } = pageParams(req.query);
  const range = dateRange(req.query, { defaultDays: 30 });
  const outcome = oneOf(req.query.outcome, 'Outcome', OUTCOMES);
  const where = ['started_at >= ? AND started_at < ?'];
  const params = [range.startIso, range.endIso];
  if (outcome) { where.push('outcome = ?'); params.push(outcome); } else where.push("outcome IN ('unresolved','failed','escalated')");
  const topic = str(req.query.topic, 'Topic', { max: 80 });
  if (topic) { where.push(topic === 'Uncategorised' ? 'topic IS NULL' : 'topic = ?'); if (topic !== 'Uncategorised') params.push(topic); }
  const sql = `WHERE ${where.join(' AND ')}`;
  const total = (await db.prepare(`SELECT COUNT(*) AS n FROM ai_conversations ${sql}`).get(...params)).n;
  const items = await db.prepare(`SELECT id, language, channel, topic, first_question, message_count, outcome, started_at, is_demo
    FROM ai_conversations ${sql} ORDER BY started_at DESC LIMIT ? OFFSET ?`).all(...params, pageSize, offset);
  res.json({ items, total, page, pageSize });
});

/* ---------------- Machine-facing ingestion ---------------- */
// POST /api/integrations/ai/conversations   Authorization: Bearer smk_…
// Body: one conversation or { conversations: [...] } (max 500). Idempotent on id.
export const ingestRouter = Router();

function keyAuth(scope) {
  return async (req, _res, next) => {
    const m = /^Bearer\s+(smk_[A-Za-z0-9_-]{10,100})$/.exec(req.get('authorization') ?? '');
    if (!m) return next(new HttpError(401, 'Missing or malformed API key.', 'unauthenticated'));
    const k = await getDb().prepare('SELECT id, scope, revoked_at FROM integration_keys WHERE key_hash = ?').get(sha256(m[1]));
    if (!k || k.revoked_at) return next(new HttpError(401, 'Invalid or revoked API key.', 'unauthenticated'));
    if (k.scope !== scope) return next(new HttpError(403, 'This key is not allowed to call this endpoint.', 'forbidden'));
    req.integrationKeyId = k.id;
    next();
  };
}

function parseConversation(c, i) {
  const at = (v, name, required) => {
    if (v == null || v === '') { if (required) throw badRequest(`conversations[${i}].${name} is required.`); return null; }
    const t = Date.parse(v);
    if (Number.isNaN(t) || t > Date.now() + 10 * 60000) throw badRequest(`conversations[${i}].${name} must be a past ISO timestamp.`);
    return new Date(t).toISOString();
  };
  if (!c || typeof c !== 'object') throw badRequest(`conversations[${i}] must be an object.`);
  const id = str(c.id, `conversations[${i}].id`, { required: true, max: 80 });
  if (!/^[\w.:-]+$/.test(id)) throw badRequest(`conversations[${i}].id may only contain letters, digits and . _ : -`);
  const count = c.messageCount == null ? 0 : Number(c.messageCount);
  if (!Number.isInteger(count) || count < 0 || count > 10000) throw badRequest(`conversations[${i}].messageCount must be a whole number.`);
  return {
    id,
    userId: c.userId == null ? null : Number.isInteger(Number(c.userId)) ? Number(c.userId) : null,
    language: Object.hasOwn(LANGUAGES, c.language) ? c.language : 'other',
    channel: oneOf(c.channel, 'channel', ['app', 'web', 'whatsapp', 'voice']) ?? 'app',
    topic: str(c.topic, 'topic', { max: 80 }) ?? null,
    firstQuestion: str(c.firstQuestion, 'firstQuestion', { max: 300 }) ?? null,
    messageCount: count,
    outcome: oneOf(c.outcome, `conversations[${i}].outcome`, OUTCOMES, { required: true }),
    startedAt: at(c.startedAt, 'startedAt', true),
    endedAt: at(c.endedAt, 'endedAt', false),
  };
}

ingestRouter.post('/ai/conversations', keyAuth('ai.ingest'), async (req, res) => {
  const list = Array.isArray(req.body?.conversations) ? req.body.conversations : [req.body];
  if (!list.length || list.length > 500) throw badRequest('Send between 1 and 500 conversations per call.');
  const parsed = list.map(parseConversation);
  const now = nowIso();
  const result = await tx(async (db) => {
    const knownUser = db.prepare('SELECT 1 FROM users WHERE id = ?');
    const up = db.prepare(`INSERT INTO ai_conversations (id, user_id, language, channel, topic, first_question, message_count, outcome, started_at, ended_at, received_at, source_key_id)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?)
      ON CONFLICT(id) DO UPDATE SET language = excluded.language, channel = excluded.channel, topic = excluded.topic,
        first_question = excluded.first_question, message_count = excluded.message_count, outcome = excluded.outcome,
        ended_at = excluded.ended_at, received_at = excluded.received_at
      WHERE ai_conversations.is_demo = 0`);
    let n = 0;
    for (const c of parsed) {
      const userId = c.userId != null && await knownUser.get(c.userId) ? c.userId : null;
      n += (await up.run(c.id, userId, c.language, c.channel, c.topic, c.firstQuestion, c.messageCount, c.outcome, c.startedAt, c.endedAt, now, req.integrationKeyId)).changes;
    }
    await db.prepare('UPDATE integration_keys SET last_used_at = ? WHERE id = ?').run(now, req.integrationKeyId);
    return n;
  });
  res.status(202).json({ ok: true, accepted: result });
});
