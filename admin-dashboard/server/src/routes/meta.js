import { Router } from 'express';
import { getDb } from '../db/index.js';
import { requireAuth, requirePermission } from '../lib/session.js';
import { ACTIVE_STATUSES } from '../lib/constants.js';

const router = Router();

// Small reference payload every signed-in screen may need.
router.get('/meta', requireAuth, (_req, res) => {
  const db = getDb();
  const demo = db.prepare(`SELECT
      (SELECT COUNT(*) FROM users WHERE is_demo = 1) AS users,
      (SELECT COUNT(*) FROM mechanics WHERE is_demo = 1) AS mechanics,
      (SELECT COUNT(*) FROM requests WHERE is_demo = 1) AS requests`).get();
  const categories = db.prepare('SELECT id, name, is_emergency FROM service_categories WHERE active = 1 ORDER BY sort_order').all();
  res.json({
    demoData: { active: demo.users + demo.mechanics + demo.requests > 0, ...demo },
    categories,
    integrations: {
      customerAppSync: false,     // the customer app currently stores data only in the browser
      emailProvider: !!process.env.SM_EMAIL_PROVIDER,
      pushProvider: !!process.env.SM_PUSH_PROVIDER,
      liveLocationFeed: false,  // the mechanic app does not report positions to this backend yet
      paymentGateway: false,    // no payment provider: finance entries are recorded by staff
      aiAssistant: false,       // neither app has an AI assistant that reports here yet
    },
  });
});

router.get('/categories', requirePermission('categories.view'), (_req, res) => {
  const rows = getDb().prepare(`
    SELECT c.*,
      (SELECT COUNT(*) FROM mechanic_categories mc JOIN mechanics m ON m.id = mc.mechanic_id
        WHERE mc.category_id = c.id AND m.verification_status = 'verified') AS verified_mechanics,
      (SELECT COUNT(*) FROM requests r WHERE r.category_id = c.id) AS total_requests,
      (SELECT COUNT(*) FROM requests r WHERE r.category_id = c.id AND r.status IN ${ACTIVE_STATUSES}) AS active_requests,
      (SELECT COUNT(*) FROM requests r WHERE r.category_id = c.id AND r.status = 'completed') AS completed_requests
    FROM service_categories c ORDER BY c.sort_order`).all();
  res.json({ items: rows.map((r) => ({ ...r, is_emergency: !!r.is_emergency, active: !!r.active })) });
});

export default router;
