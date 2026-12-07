import { Router } from 'express';
import { getDb } from '../db/index.js';
import { requireAuth, requirePermission } from '../lib/session.js';
import { ACTIVE_STATUSES } from '../lib/constants.js';
import { pushConfigured } from '../lib/push.js';

const router = Router();

// Small reference payload every signed-in screen may need.
router.get('/meta', requireAuth, async (_req, res) => {
  const db = getDb();
  const demo = await db.prepare(`SELECT
      (SELECT COUNT(*) FROM users WHERE is_demo = 1) AS users,
      (SELECT COUNT(*) FROM mechanics WHERE is_demo = 1) AS mechanics,
      (SELECT COUNT(*) FROM requests WHERE is_demo = 1) AS requests`).get();
  const categories = await db.prepare('SELECT id, name, is_emergency FROM service_categories WHERE active = 1 ORDER BY sort_order').all();
  res.json({
    demoData: { active: demo.users + demo.mechanics + demo.requests > 0, ...demo },
    categories,
    integrations: {
      // True once a driver or mechanic has signed in to the mobile app against this backend.
      customerAppSync: !!await db.prepare('SELECT 1 FROM app_sessions LIMIT 1').get(),
      emailProvider: !!process.env.SM_EMAIL_PROVIDER,
      pushProvider: pushConfigured(),
      // True once a real mechanic's phone has reported a position.
      liveLocationFeed: !!await db.prepare('SELECT 1 FROM mechanics WHERE is_demo = 0 AND location_updated_at IS NOT NULL LIMIT 1').get(),
      paymentGateway: false,    // no payment provider: finance entries are recorded by staff
      aiAssistant: false,       // neither app has an AI assistant that reports here yet
    },
  });
});

router.get('/categories', requirePermission('categories.view'), async (_req, res) => {
  const rows = await getDb().prepare(`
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
