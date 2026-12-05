import { Router } from 'express';
import { getDb } from '../db/index.js';
import { requirePermission } from '../lib/session.js';
import { str } from '../lib/http.js';
import { ACTIVE_STATUSES } from '../lib/constants.js';
import { distanceKm, livePosition, LIVE_FRESH_MINUTES } from '../lib/location.js';

const router = Router();

// Snapshot for the live map. The UI polls this; there is no push channel yet.
router.get('/', requirePermission('tracking.view'), async (req, res) => {
  const db = getDb();
  const city = str(req.query.city, 'City', { max: 80 });
  const canSeeCustomers = req.staff.permissions.includes('users.view');

  const requests = await db.prepare(`
    SELECT r.id, r.status, r.priority, r.created_at, r.updated_at, r.city, r.address, r.lat, r.lng,
           r.mechanic_id, c.name AS category, u.name AS customer_name, m.name AS mechanic_name, r.is_demo
    FROM requests r JOIN service_categories c ON c.id = r.category_id JOIN users u ON u.id = r.user_id
    LEFT JOIN mechanics m ON m.id = r.mechanic_id
    WHERE r.status IN ${ACTIVE_STATUSES} ${city ? 'AND r.city = ?' : ''}
    ORDER BY r.created_at ASC`).all(...(city ? [city] : []));

  const mechRows = await db.prepare(`
    SELECT m.id, m.name, m.business_name, m.city, m.area, m.availability, m.location_sharing,
           m.live_lat, m.live_lng, m.location_updated_at, m.is_demo,
           (SELECT x.id FROM requests x WHERE x.mechanic_id = m.id AND x.status IN ${ACTIVE_STATUSES} LIMIT 1) AS active_request_id
    FROM mechanics m WHERE m.verification_status = 'verified' ${city ? 'AND m.city = ?' : ''}`).all(...(city ? [city] : []));

  const mechanics = mechRows.map((m) => {
    const live = livePosition(m);
    return {
      id: m.id, name: m.name, business_name: m.business_name, city: m.city, area: m.area,
      availability: m.availability, sharing: !!m.location_sharing,
      state: m.active_request_id ? 'assigned' : m.availability === 'online' ? 'available' : 'offline',
      active_request_id: m.active_request_id,
      // Position only when the mechanic shares it. Never the registered base.
      position: live ? { lat: live.lat, lng: live.lng, updated_at: live.updatedAt, fresh: live.fresh } : null,
    };
  });
  const byId = new Map(mechanics.map((m) => [m.id, m]));

  const items = requests.map((r) => {
    const m = r.mechanic_id ? byId.get(r.mechanic_id) : null;
    const pos = m?.position?.fresh ? m.position : null;
    return {
      id: r.id, status: r.status, priority: r.priority, created_at: r.created_at, updated_at: r.updated_at,
      city: r.city, address: r.address, lat: r.lat, lng: r.lng, category: r.category,
      customer_name: canSeeCustomers ? r.customer_name : null,
      mechanic_id: r.mechanic_id, mechanic_name: r.mechanic_name,
      mechanic_distance_km: pos ? distanceKm(r.lat, r.lng, pos.lat, pos.lng) : null,
    };
  });

  const demo = requests.some((r) => r.is_demo) || mechRows.some((m) => m.is_demo);
  const cities = (await db.prepare(`SELECT city FROM requests WHERE status IN ${ACTIVE_STATUSES}
    UNION SELECT city FROM mechanics WHERE verification_status = 'verified' ORDER BY city`).all()).map((r) => r.city).filter(Boolean);

  res.json({
    generated_at: new Date().toISOString(),
    fresh_minutes: LIVE_FRESH_MINUTES,
    mode: demo ? 'demo' : 'live',
    requests: items,
    mechanics,
    summary: {
      activeRequests: items.length,
      unassigned: items.filter((r) => !r.mechanic_id).length,
      emergency: items.filter((r) => r.priority === 'emergency').length,
      mechanicsAvailable: mechanics.filter((m) => m.state === 'available').length,
      mechanicsAssigned: mechanics.filter((m) => m.state === 'assigned').length,
      liveFresh: mechanics.filter((m) => m.position?.fresh).length,
      liveStale: mechanics.filter((m) => m.position && !m.position.fresh).length,
      notSharing: mechanics.filter((m) => m.state !== 'offline' && !m.position).length,
    },
    cities,
  });
});

export default router;
