// Seed DEMONSTRATION data so the dashboard can be evaluated before the customer
// and mechanic apps send real data to a backend.
//
//   npm run seed:demo              seed (only into a database with no demo rows yet)
//   npm run seed:demo -- --reset   delete existing demo rows first, then re-seed
//
// Every row written here has is_demo = 1 and the dashboard shows a permanent
// "Demo data" banner while any such rows exist. The script refuses to run if
// the database already contains real (non-demo) business records.
// People, phone numbers and emails are randomly generated (emails use the
// reserved example.com domain) and do not belong to real individuals.

import { parseArgs } from 'node:util';
import { getDb, tx } from '../src/db/index.js';
import { hashPassword, generatePassword } from '../src/lib/security.js';
import { ROLES } from '../src/lib/rbac.js';
import { seedPhase3 } from './seed-phase3.js';

const { values } = parseArgs({ options: { reset: { type: 'boolean', default: false } } });
const db = getDb();

const real = db.prepare(`SELECT
  (SELECT COUNT(*) FROM users WHERE is_demo = 0) + (SELECT COUNT(*) FROM mechanics WHERE is_demo = 0)
  + (SELECT COUNT(*) FROM requests WHERE is_demo = 0) AS n`).get().n;
if (real > 0) {
  console.error('Refusing to seed: this database already contains real (non-demo) records.');
  process.exit(1);
}
const existingDemo = db.prepare('SELECT COUNT(*) AS n FROM users WHERE is_demo = 1').get().n;
if (existingDemo && !values.reset) {
  console.error('Demo data already exists. Re-run with --reset to replace it.');
  process.exit(1);
}

// ---------- deterministic random ----------
let seed = 20261202;
const rand = () => {
  seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const pick = (arr) => arr[Math.floor(rand() * arr.length)];
const int = (a, b) => a + Math.floor(rand() * (b - a + 1));
const weighted = (pairs) => {
  const total = pairs.reduce((s, [, w]) => s + w, 0);
  let r = rand() * total;
  for (const [v, w] of pairs) { if ((r -= w) <= 0) return v; }
  return pairs[pairs.length - 1][0];
};
const NOW = Date.now();
const MIN = 60000, HOUR = 3600000, DAY = 86400000;
const iso = (ms) => new Date(ms).toISOString();

// ---------- reference data ----------
const CITIES = [
  { name: 'Pune', lat: 18.5204, lng: 73.8567, rto: ['MH12', 'MH14'], w: 30, areas: ['Hinjewadi', 'Kothrud', 'Hadapsar', 'Wakad', 'Baner', 'Viman Nagar', 'Katraj'] },
  { name: 'Mumbai', lat: 19.076, lng: 72.8777, rto: ['MH01', 'MH02', 'MH03', 'MH04'], w: 28, areas: ['Andheri', 'Powai', 'Thane', 'Vashi', 'Borivali', 'Dadar', 'Chembur'] },
  { name: 'Nashik', lat: 19.9975, lng: 73.7898, rto: ['MH15'], w: 10, areas: ['Panchavati', 'Satpur', 'CIDCO', 'Nashik Road'] },
  { name: 'Nagpur', lat: 21.1458, lng: 79.0882, rto: ['MH31', 'MH49'], w: 10, areas: ['Sitabuldi', 'Dharampeth', 'Wardhaman Nagar', 'Manish Nagar'] },
  { name: 'Chhatrapati Sambhajinagar', lat: 19.8762, lng: 75.3433, rto: ['MH20'], w: 8, areas: ['CIDCO', 'Waluj', 'Garkheda', 'Osmanpura'] },
  { name: 'Kolhapur', lat: 16.705, lng: 74.2433, rto: ['MH09'], w: 8, areas: ['Rajarampuri', 'Shahupuri', 'Kasaba Bawada'] },
  { name: 'Satara', lat: 17.6805, lng: 74.0183, rto: ['MH11'], w: 6, areas: ['Sadar Bazar', 'Karanje', 'Godoli'] },
];
const ROADS = ['Mumbai–Pune Expressway', 'NH48', 'Old Mumbai–Pune Highway', 'Eastern Express Highway', 'Samruddhi Mahamarg',
  'NH60', 'Ring Road', 'MIDC Road', 'Station Road', 'Link Road'];
const FIRST = ['Aarav', 'Vihaan', 'Aditya', 'Rohan', 'Sahil', 'Omkar', 'Pratik', 'Siddharth', 'Yash', 'Tejas', 'Nikhil', 'Rahul',
  'Amit', 'Sachin', 'Ganesh', 'Mahesh', 'Suresh', 'Prakash', 'Vikas', 'Ajay', 'Ananya', 'Priya', 'Sneha', 'Pooja', 'Neha',
  'Shruti', 'Kavya', 'Isha', 'Aditi', 'Rutuja', 'Sayali', 'Komal', 'Manasi', 'Rashmi', 'Swati', 'Deepa', 'Meera', 'Tanvi',
  'Imran', 'Farhan', 'Ayesha', 'Zoya', 'Harpreet', 'Gurpreet', 'Joseph', 'Maria', 'Kiran', 'Sagar', 'Akash', 'Vaishnavi'];
const LAST = ['Patil', 'Deshmukh', 'Kulkarni', 'Joshi', 'Pawar', 'Jadhav', 'Shinde', 'More', 'Gaikwad', 'Chavan', 'Kale',
  'Bhosale', 'Sawant', 'Naik', 'Shaikh', 'Khan', 'Sharma', 'Verma', 'Gupta', 'Iyer', 'Nair', 'Rao', 'Mehta', 'Shah',
  'Desai', 'Thakur', 'Wagh', 'Salunke', 'Gadhe', 'Mane', 'Kadam', 'Pillai', 'Dsouza', 'Singh'];
const VEHICLES = [
  ['Car', ['Maruti Swift', 'Hyundai i20', 'Tata Nexon', 'Honda City', 'Maruti Baleno', 'Mahindra XUV300', 'Kia Seltos'], 40],
  ['Cab', ['Maruti Dzire', 'Toyota Etios', 'Hyundai Aura', 'Maruti Ertiga'], 18],
  ['Truck', ['Tata 1109', 'Ashok Leyland Dost', 'Eicher Pro 2049', 'BharatBenz 1617R', 'Tata Signa 4825'], 22],
  ['Two-wheeler', ['Honda Activa', 'Hero Splendor', 'Bajaj Pulsar', 'TVS Jupiter', 'Royal Enfield Classic'], 14],
  ['Auto-rickshaw', ['Bajaj RE', 'Piaggio Ape'], 6],
];
const CATEGORY_W = [['flat_tyre', 24], ['battery', 20], ['vehicle_breakdown', 18], ['engine', 13], ['fuel_emergency', 10], ['general_roadside', 10], ['emergency', 5]];
const DESCRIPTIONS = {
  flat_tyre: ['Rear tyre punctured, no spare available.', 'Front left tyre flat after hitting a pothole.', 'Slow puncture, tyre pressure dropping fast.'],
  battery: ['Car will not start, dashboard lights dim.', 'Battery drained overnight, need jump start.', 'Clicking sound when starting.'],
  vehicle_breakdown: ['Vehicle stopped suddenly on the highway.', 'Gear not engaging, vehicle stuck.', 'Clutch plate failure, cannot move.'],
  engine: ['Engine overheating, temperature gauge in red.', 'Check engine light on with loss of power.', 'Heavy smoke from the engine bay.'],
  fuel_emergency: ['Ran out of diesel near toll plaza.', 'Out of petrol, nearest pump 15 km away.', 'Wrong fuel filled at the pump.'],
  general_roadside: ['Keys locked inside the car.', 'Headlights not working at night.', 'Wiper motor failed in heavy rain.'],
  emergency: ['Minor collision, vehicle not drivable, passengers safe.', 'Brake failure warning, stopped on the shoulder.', 'Vehicle skidded into divider, need urgent help.'],
};
const CANCEL_REASONS = [
  ['customer', 'Customer resolved the issue themselves.'], ['customer', 'Customer found help nearby.'],
  ['customer', 'Customer no longer needs assistance.'], ['customer', 'Wait time too long for customer.'],
  ['system', 'No mechanic available in the area within the response window.'], ['mechanic', 'Mechanic vehicle broke down en route.'],
];
const REVIEW_TEXT = {
  5: ['Arrived quickly and fixed the problem in minutes. Very professional.', 'Excellent service on the highway at night, felt safe.', 'Polite and skilled, explained the issue clearly.', ''],
  4: ['Good service, took a little longer than expected.', 'Fixed the tyre well, pricing was fair.', ''],
  3: ['Problem solved but the mechanic was late.', 'Average experience, communication could be better.', ''],
  2: ['Mechanic took over an hour to arrive.', 'Issue came back the next day.'],
  1: ['Mechanic never called back after accepting.', 'Unprofessional behaviour, would not recommend.'],
};

const jitter = (v, amt) => v + (rand() - 0.5) * 2 * amt;
const pickCity = () => weighted(CITIES.map((c) => [c, c.w]));
const plate = (c) => `${pick(c.rto)} ${String.fromCharCode(65 + int(0, 25))}${String.fromCharCode(65 + int(0, 25))} ${int(1000, 9999)}`;
const phone = () => `+91 ${int(7, 9)}${int(1000, 9999)} ${int(10000, 99999)}`;

// ---------- Phase 2: live positions, flagged reviews, support tickets ----------
const TICKET_TEXT = {
  complaint: {
    mechanic_issue: ['Mechanic was rude on arrival', 'Mechanic asked for extra cash', 'Mechanic left before fixing the issue'],
    service_delay: ['Mechanic arrived over an hour late', 'Nobody came after the request was accepted', 'Long wait on the highway at night'],
    payment: ['Charged more than the quoted amount', 'Paid in cash but got no receipt', 'Charged twice for one service'],
    service_quality: ['Puncture repair failed the same day', 'Battery problem came back next morning', 'Engine still overheating after service'],
    general: ['App showed the wrong mechanic location', 'Could not reach support by phone', 'Request cancelled without explanation'],
  },
  support: {
    account: ['Unable to log in with OTP', 'Want to change registered phone number', 'Please delete my account'],
    app_issue: ['App crashes when raising a request', 'Location not detected correctly', 'Notifications not arriving'],
    request_help: ['How do I add a second vehicle?', 'Can I book help for a family member?', 'Mechanic tracking not working'],
    feedback: ['Please add Marathi language support', 'Great service on the Expressway', 'Suggest adding EV charging help'],
    other: ['Fleet partnership enquiry', 'Question about service areas', 'Need a copy of my service invoice'],
  },
};
const TICKET_DETAIL = ['Customer contacted us through the app.', 'Customer called the helpline and asked for a callback.',
  'Customer says this has happened before.', 'Customer is waiting for an update.'];
const NOTES = ['Called customer and confirmed the details.', 'Checked the request timeline in the console.', 'Spoke to the mechanic, who disputes the claim.',
  'Waiting for the customer to share a photo.', 'Escalated to the operations manager.'];
const RESOLUTIONS = ['Apologised to the customer and recorded the complaint on the mechanic profile.', 'Guided the customer through app settings; issue resolved.',
  'Raised with the finance team for review and informed the customer.', 'Explained the service policy; customer satisfied with the response.',
  'Mechanic warned; customer informed of the outcome.'];

function seedPhase2(staffIds, mechanics, activeAssign) {
  // Live positions — what the mechanic app would report, only for mechanics who share location.
  const upd = db.prepare('UPDATE mechanics SET live_lat = ?, live_lng = ?, location_updated_at = ? WHERE id = ?');
  const assigned = new Map(activeAssign.map((a) => [a.mech.id, a]));
  for (const m of mechanics) {
    if (!m.sharing) continue;
    const a = assigned.get(m.id);
    let lat, lng, at;
    if (a?.status === 'on_the_way') {
      const f = 0.35 + rand() * 0.45;
      lat = m.baseLat + (a.lat - m.baseLat) * f; lng = m.baseLng + (a.lng - m.baseLng) * f; at = NOW - int(0, 3) * MIN;
    } else if (a && ['arrived', 'in_progress'].includes(a.status)) {
      lat = jitter(a.lat, 0.001); lng = jitter(a.lng, 0.001); at = NOW - int(0, 4) * MIN;
    } else if (m.online) {
      lat = jitter(m.baseLat, 0.015); lng = jitter(m.baseLng, 0.015); at = NOW - (rand() < 0.85 ? int(1, 9) : int(25, 90)) * MIN;
    } else {
      lat = jitter(m.baseLat, 0.01); lng = jitter(m.baseLng, 0.01); at = NOW - int(2, 30) * HOUR;
    }
    upd.run(lat, lng, iso(at), m.id);
  }

  // A few reviews flagged by the mechanic manager.
  const flagReasons = ['Review posted for the wrong request, confirmed with the customer.', 'Contains a personal phone number.',
    'Duplicate of an earlier review for the same job.'];
  const toFlag = db.prepare("SELECT id, created_at FROM reviews WHERE is_demo = 1 AND rating <= 2 ORDER BY id DESC LIMIT 30").all()
    .filter(() => rand() < 0.2).slice(0, 5);
  const flag = db.prepare('UPDATE reviews SET flagged = 1, flag_reason = ?, flagged_by = ?, flagged_at = ? WHERE id = ?');
  toFlag.forEach((r) => flag.run(pick(flagReasons), staffIds.mechanic_manager, iso(Math.min(Date.parse(r.created_at) + int(1, 48) * HOUR, NOW - MIN)), r.id));

  // Support tickets, linked to real (demo) customers and their requests.
  const reqs = db.prepare(`SELECT r.id, r.user_id, r.mechanic_id, r.status, r.created_at, rv.rating
    FROM requests r LEFT JOIN reviews rv ON rv.request_id = r.id
    WHERE r.is_demo = 1 AND r.status IN ('completed','cancelled') AND r.created_at >= ?`).all(iso(NOW - 120 * DAY));
  const userIds = db.prepare('SELECT id, registered_at FROM users WHERE is_demo = 1').all();
  const insT = db.prepare(`INSERT INTO support_tickets (id, type, category, subject, description, user_id, request_id, mechanic_id, status,
    priority, channel, assigned_to, resolution, created_at, updated_at, resolved_at, is_demo) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,1)`);
  const insA = db.prepare('INSERT INTO ticket_activity (ticket_id, kind, body, staff_id, created_at) VALUES (?,?,?,?,?)');
  const agents = [staffIds.support_executive, staffIds.support_executive, staffIds.operations_manager];
  const agentName = (id) => (id === staffIds.operations_manager ? 'Demo Operations Manager' : 'Demo Support Executive');

  const specs = [];
  for (let i = 0; i < 118; i++) specs.push(NOW - Math.pow(rand(), 1.6) * 120 * DAY);
  specs.sort((a, b) => a - b);
  specs.forEach((createdAt, i) => {
    const id = `SM-T-${String(i + 1).padStart(6, '0')}`;
    const type = rand() < 0.65 ? 'complaint' : 'support';
    let category, request = null, userId;
    if (type === 'complaint') {
      const candidates = reqs.filter((r) => Date.parse(r.created_at) < createdAt);
      request = candidates.length ? pick(candidates.slice(-60)) : null;
      category = request?.status === 'cancelled' ? pick(['service_delay', 'general'])
        : request?.rating != null && request.rating <= 2 ? pick(['service_quality', 'mechanic_issue'])
        : weighted([['service_delay', 3], ['payment', 2], ['service_quality', 2], ['mechanic_issue', 2], ['general', 1]]);
      userId = request?.user_id ?? pick(userIds).id;
    } else {
      category = weighted([['account', 3], ['app_issue', 3], ['request_help', 2], ['feedback', 2], ['other', 1]]);
      const eligible = userIds.filter((u) => Date.parse(u.registered_at) < createdAt);
      userId = pick(eligible.length ? eligible : userIds).id;
    }
    const subject = pick(TICKET_TEXT[type][category]);
    const ageDays = (NOW - createdAt) / DAY;
    const status = ageDays > 14 ? weighted([['resolved', 7], ['closed', 3]])
      : ageDays > 3 ? weighted([['resolved', 4], ['in_progress', 3], ['waiting', 2], ['closed', 1]])
      : weighted([['open', 5], ['in_progress', 3], ['waiting', 1], ['resolved', 1]]);
    const priority = category === 'mechanic_issue' || category === 'payment' ? weighted([['high', 2], ['urgent', 1], ['normal', 2]])
      : weighted([['normal', 6], ['low', 2], ['high', 1]]);
    const assignee = status === 'open' && rand() < 0.6 ? null : pick(agents);

    let cursor = createdAt;
    const acts = [];
    const act = (...a) => acts.push(a);
    const step = () => { cursor = Math.min(cursor + int(20, 600) * MIN, NOW - int(1, 30) * MIN); return iso(cursor); };
    act(id, 'created', `Raised via ${type === 'complaint' && request ? 'the app' : pick(['the app', 'phone'])}`, null, iso(createdAt));
    if (assignee) act(id, 'assignment', `Assigned to ${agentName(assignee)}`, assignee, step());
    if (status !== 'open') act(id, 'status', 'Open → In Progress', assignee, step());
    if (status !== 'open' && rand() < 0.8) act(id, 'note', pick(NOTES), assignee, step());
    if (status === 'waiting') act(id, 'status', 'In Progress → Waiting for Response: asked the customer for more details', assignee, step());
    let resolution = null, resolvedAt = null;
    if (status === 'resolved' || status === 'closed') {
      resolution = pick(RESOLUTIONS);
      resolvedAt = step();
      act(id, 'status', `In Progress → Resolved: ${resolution}`, assignee, resolvedAt);
      if (status === 'closed') act(id, 'status', 'Resolved → Closed', assignee, step());
    }
    insT.run(id, type, category, subject, `${subject}. ${pick(TICKET_DETAIL)}`, userId, request?.id ?? null, request?.mechanic_id ?? null,
      status, priority, type === 'complaint' && request ? 'app' : pick(['app', 'phone']), assignee, resolution,
      iso(createdAt), iso(cursor), resolvedAt);
    for (const a of acts) insA.run(...a);
  });
  return specs.length;
}

// ---------- write ----------
const password = process.env.SM_DEMO_PASSWORD || generatePassword();
const passwordHash = await hashPassword(password);

const result = tx(() => {
  if (values.reset) {
    db.exec(`
      DELETE FROM transactions WHERE is_demo = 1;
      DELETE FROM payouts WHERE is_demo = 1;
      DELETE FROM ai_conversations WHERE is_demo = 1;
      DELETE FROM kb_articles WHERE is_demo = 1;
      DELETE FROM support_tickets WHERE is_demo = 1;
      DELETE FROM notifications WHERE id IN (SELECT notification_id FROM notification_recipients r
        WHERE (r.recipient_type = 'user' AND r.recipient_id IN (SELECT id FROM users WHERE is_demo = 1))
           OR (r.recipient_type = 'mechanic' AND r.recipient_id IN (SELECT id FROM mechanics WHERE is_demo = 1)));
      DELETE FROM reviews WHERE is_demo = 1;
      DELETE FROM request_events WHERE request_id IN (SELECT id FROM requests WHERE is_demo = 1);
      DELETE FROM requests WHERE is_demo = 1;
      DELETE FROM mechanics WHERE is_demo = 1;
      DELETE FROM users WHERE is_demo = 1;
      DELETE FROM staff WHERE is_demo = 1;`);
  }

  // Staff: one demo account per role.
  const staffIds = {};
  const insStaff = db.prepare(`INSERT INTO staff (email, name, role, password_hash, created_at, password_changed_at, is_demo)
    VALUES (?,?,?,?,?,?,1)`);
  const staffNames = {
    super_admin: 'Demo Super Admin', operations_manager: 'Demo Operations Manager', mechanic_manager: 'Demo Mechanic Manager',
    support_executive: 'Demo Support Executive', finance_manager: 'Demo Finance Manager', analyst: 'Demo Analyst',
  };
  for (const role of Object.keys(ROLES)) {
    const email = `${role.replace('_', '.')}@saarthimitra.demo`;
    staffIds[role] = Number(insStaff.run(email, staffNames[role], role, passwordHash, iso(NOW - 400 * DAY), iso(NOW)).lastInsertRowid);
  }

  // Users — registration density rises toward the present (growth curve).
  const insUser = db.prepare(`INSERT INTO users (name, email, phone, city, vehicle_type, vehicle_number, vehicle_model,
    status, blocked, block_reason, registered_at, last_active_at, is_demo) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,1)`);
  const users = [];
  for (let i = 0; i < 320; i++) {
    const c = pickCity();
    const first = pick(FIRST), last = pick(LAST);
    const [vtype, models] = weighted(VEHICLES.map((v) => [v, v[2]]));
    const reg = NOW - Math.pow(rand(), 1.7) * 420 * DAY;
    const lastActive = rand() < 0.62 ? NOW - rand() * 29 * DAY : reg + rand() * (NOW - reg);
    const blocked = rand() < 0.02;
    const status = rand() < 0.06 ? 'inactive' : 'active';
    const vnum = plate(c), model = pick(models);
    const id = Number(insUser.run(`${first} ${last}`, `${first}.${last}${int(1, 99)}@example.com`.toLowerCase(), phone(), c.name,
      vtype, vnum, model, status, blocked ? 1 : 0,
      blocked ? 'Repeated fake emergency requests.' : null, iso(reg), iso(Math.max(reg, lastActive))).lastInsertRowid);
    users.push({ id, city: c, reg, vtype, vnum, model });
  }
  users.sort((a, b) => a.reg - b.reg);

  // Mechanics
  const insMech = db.prepare(`INSERT INTO mechanics (name, email, phone, business_name, city, area, service_radius_km, lat, lng,
    experience_years, verification_status, status_reason, availability, location_sharing, location_updated_at, applied_at, verified_at, is_demo)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,1)`);
  const insMC = db.prepare('INSERT INTO mechanic_categories (mechanic_id, category_id) VALUES (?,?)');
  const insDoc = db.prepare(`INSERT INTO mechanic_documents (mechanic_id, doc_type, file_name, file_path, mime_type, uploaded_at)
    VALUES (?,?,?,NULL,?,?)`);
  const insHist = db.prepare(`INSERT INTO mechanic_status_history (mechanic_id, from_status, to_status, reason, staff_id, created_at)
    VALUES (?,?,?,?,?,?)`);
  const mechanics = [];
  const reviewer = staffIds.mechanic_manager;
  for (let i = 0; i < 72; i++) {
    const c = pickCity();
    const first = pick(FIRST.slice(0, 26).concat(FIRST.slice(38))), last = pick(LAST);
    const applied = NOW - Math.pow(rand(), 1.3) * 400 * DAY;
    const ageDays = (NOW - applied) / DAY;
    let status;
    if (ageDays < 12) status = weighted([['pending', 6], ['under_review', 3], ['rejected', 1]]);
    else status = weighted([['verified', 85], ['rejected', 9], ['suspended', 6]]);
    // Every derived timestamp is clamped so nothing lands in the future.
    const past = (ms) => Math.min(ms, NOW - int(20, 600) * MIN);
    const verifiedAt = ['verified', 'suspended'].includes(status) ? past(applied + int(1, 6) * DAY) : null;
    const online = status === 'verified' && rand() < 0.55;
    const sharing = status === 'verified' && rand() < 0.75;
    const area = pick(c.areas);
    const baseLat = jitter(c.lat, 0.07), baseLng = jitter(c.lng, 0.07);
    const reason = status === 'rejected' ? pick(['Driving licence image unreadable; applicant asked to re-apply.', 'Identity document name does not match application.'])
      : status === 'suspended' ? pick(['Multiple customer complaints about overcharging under investigation.', 'Repeated no-shows after accepting requests.']) : null;
    const id = Number(insMech.run(`${first} ${last}`, `${first}.${last}.mech${int(1, 99)}@example.com`.toLowerCase(), phone(),
      rand() < 0.6 ? `${last} ${pick(['Auto Works', 'Motors', 'Garage', 'Tyre Point', 'Auto Care'])}` : null,
      c.name, area, pick([5, 10, 15, 20]), baseLat, baseLng, int(1, 22), status, reason,
      online ? 'online' : 'offline', sharing ? 1 : 0, null,
      iso(applied), verifiedAt ? iso(verifiedAt) : null).lastInsertRowid);

    const cats = new Set(['general_roadside']);
    while (cats.size < int(2, 4)) cats.add(weighted(CATEGORY_W));
    if (rand() < 0.35) cats.add('flat_tyre');
    cats.forEach((cat) => insMC.run(id, cat));

    const docAt = iso(applied + 10 * MIN);
    insDoc.run(id, 'id_proof', 'aadhaar-card.pdf', 'application/pdf', docAt);
    if (!(status === 'pending' && rand() < 0.35)) insDoc.run(id, 'driving_license', 'driving-licence.jpg', 'image/jpeg', docAt);
    insDoc.run(id, 'workshop_photo', 'workshop-front.jpg', 'image/jpeg', docAt);
    if (rand() < 0.5) insDoc.run(id, 'certification', 'iti-certificate.pdf', 'application/pdf', docAt);

    insHist.run(id, null, 'pending', 'Application submitted', null, iso(applied));
    const reviewAt = Math.min(applied + 12 * HOUR, applied + (NOW - applied) / 3);
    if (status !== 'pending') insHist.run(id, 'pending', 'under_review', null, reviewer, iso(reviewAt));
    if (status === 'rejected') insHist.run(id, 'under_review', 'rejected', reason, reviewer, iso(reviewAt + rand() * Math.min(3 * DAY, NOW - reviewAt - MIN)));
    if (status === 'verified' || status === 'suspended') insHist.run(id, 'under_review', 'verified', null, reviewer, iso(verifiedAt));
    if (status === 'suspended') insHist.run(id, 'verified', 'suspended', reason, reviewer, iso(verifiedAt + rand() * (NOW - verifiedAt)));

    mechanics.push({ id, city: c, status, online, sharing, baseLat, baseLng, applied, verifiedAt, cats, quality: 0.6 + rand() * 0.4 });
  }

  // Requests
  const insReq = db.prepare(`INSERT INTO requests (id, user_id, category_id, vehicle_type, vehicle_number, vehicle_model, description,
    address, city, lat, lng, mechanic_id, status, priority, created_at, updated_at, completed_at, cancelled_at, cancel_reason, cancelled_by, is_demo)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,1)`);
  const insEv = db.prepare(`INSERT INTO request_events (request_id, status, note, actor_type, actor_id, created_at) VALUES (?,?,?,?,?,?)`);
  const insRev = db.prepare(`INSERT INTO reviews (request_id, user_id, mechanic_id, rating, comment, flagged, created_at, is_demo)
    VALUES (?,?,?,?,?,?,?,1)`);

  const verified = mechanics.filter((m) => m.verifiedAt);
  const busy = new Set();
  const activeAssign = [];
  const specs = [];
  for (let i = 0; i < 1250; i++) specs.push({ at: NOW - (2 * DAY + Math.pow(rand(), 1.5) * 363 * DAY), active: false });
  const ACTIVE_FLOW = ['pending', 'pending', 'pending', 'accepted', 'mechanic_assigned', 'mechanic_assigned', 'on_the_way', 'on_the_way',
    'arrived', 'in_progress', 'in_progress', 'pending', 'on_the_way', 'accepted'];
  ACTIVE_FLOW.forEach((s, i) => specs.push({ at: NOW - (10 + i * 9 + int(0, 8)) * MIN, active: s }));
  // A day of recent completed / cancelled history for the "last 2 days" window.
  for (let i = 0; i < 16; i++) specs.push({ at: NOW - (2 * HOUR + rand() * 44 * HOUR), active: false });
  specs.sort((a, b) => a.at - b.at);

  let seq = 0, reviews = 0;
  const FLOW = ['pending', 'accepted', 'mechanic_assigned', 'on_the_way', 'arrived', 'in_progress', 'completed'];
  for (const s of specs) {
    const eligibleUsers = users.filter((u) => u.reg < s.at);
    if (!eligibleUsers.length) continue;
    const u = pick(eligibleUsers);
    const cat = weighted(CATEGORY_W);
    const id = `SM-R-${String(++seq).padStart(6, '0')}`;
    const lat = jitter(u.city.lat, 0.12), lng = jitter(u.city.lng, 0.12);
    const address = `${pick(ROADS)}, near ${pick(u.city.areas)}, ${u.city.name}`;
    const priority = cat === 'emergency' ? 'emergency' : rand() < 0.12 ? 'high' : 'normal';

    let status, mech = null;
    const pool = verified.filter((m) => m.verifiedAt < s.at && m.cats.has(cat));
    const local = pool.filter((m) => m.city === u.city);
    if (s.active) {
      status = s.active;
      if (FLOW.indexOf(status) >= 2) {
        const free = verified.filter((m) => m.online && !busy.has(m.id) && m.status === 'verified');
        mech = free.find((m) => m.city === u.city) ?? free[0] ?? null;
        if (!mech) status = 'accepted';
        else busy.add(mech.id);
      }
    } else {
      status = rand() < 0.86 ? 'completed' : 'cancelled';
      if (status === 'completed') {
        mech = pick(local.length ? local : pool.length ? pool : verified);
        if (!mech) status = 'cancelled';
      }
    }

    const t = { pending: s.at };
    let cursor = s.at;
    const steps = { accepted: [1, 3], mechanic_assigned: [2, 6], on_the_way: [1, 3], arrived: [10, 38], in_progress: [2, 6], completed: [20, 70] };
    const lastIdx = status === 'cancelled' ? int(0, 3) : FLOW.indexOf(status);
    for (let k = 1; k <= lastIdx; k++) {
      const st = FLOW[k];
      cursor += int(...steps[st]) * MIN;
      if (s.active) cursor = Math.min(cursor, NOW - (lastIdx - k + 1) * MIN);
      t[st] = cursor;
    }
    if (status === 'cancelled' && !mech && lastIdx >= 2) mech = pick(local.length ? local : verified);

    let cancel = null;
    if (status === 'cancelled') {
      cancel = lastIdx === 0 && rand() < 0.4 ? CANCEL_REASONS[4] : pick(CANCEL_REASONS.filter((_, i) => i !== 4));
      if (cancel[0] === 'mechanic' && !mech) cancel = CANCEL_REASONS[0];
      cursor += int(3, 25) * MIN;
    }
    const updated = status === 'cancelled' ? cursor : t[status];
    insReq.run(id, u.id, cat, u.vtype, u.vnum, u.model, pick(DESCRIPTIONS[cat]), address, u.city.name, lat, lng,
      mech?.id ?? null, status, priority, iso(s.at), iso(updated),
      status === 'completed' ? iso(t.completed) : null,
      status === 'cancelled' ? iso(cursor) : null, cancel?.[1] ?? null, cancel?.[0] ?? null);

    if (s.active && mech) activeAssign.push({ mech, status, lat, lng });
    insEv.run(id, 'pending', 'Request raised from customer app', 'customer', u.id, iso(t.pending));
    for (let k = 1; k <= lastIdx; k++) {
      const st = FLOW[k];
      const actor = ['on_the_way', 'arrived', 'in_progress', 'completed'].includes(st) ? ['mechanic', mech.id] : ['system', null];
      const note = st === 'mechanic_assigned' ? `Auto-assigned to ${mech ? 'nearest available mechanic' : 'mechanic'}` : null;
      insEv.run(id, st, note, actor[0], actor[1], iso(t[st]));
    }
    if (status === 'cancelled') {
      const actor = cancel[0] === 'customer' ? ['customer', u.id] : cancel[0] === 'mechanic' ? ['mechanic', mech.id] : ['system', null];
      insEv.run(id, 'cancelled', cancel[1], actor[0], actor[1], iso(cursor));
    }

    if (status === 'completed' && rand() < 0.68) {
      const r = rand() < mech.quality ? weighted([[5, 60], [4, 32], [3, 8]]) : weighted([[3, 30], [2, 35], [1, 35]]);
      insRev.run(id, u.id, mech.id, r, pick(REVIEW_TEXT[r]) || null, 0, iso(Math.min(t.completed + int(10, 600) * MIN, NOW - MIN)));
      reviews++;
    }
  }
  const tickets = seedPhase2(staffIds, mechanics, activeAssign);
  const p3 = seedPhase3(db, { rand, pick, int, weighted, NOW, DAY, MIN, iso, staffIds });
  return { users: users.length, mechanics: mechanics.length, requests: seq, reviews, tickets, ...p3 };
});

console.log(`Demo data seeded: ${result.users} customers, ${result.mechanics} mechanics, ${result.requests} requests, ${result.reviews} reviews, ${result.tickets} support tickets, ${result.conversations} AI conversations, ${result.articles} knowledge-base articles.`);
console.log('No finance records are generated: payments and settlements exist only when staff record them.');
console.log('\nDemo staff accounts (one per role):');
for (const role of Object.keys(ROLES)) console.log(`  ${ROLES[role].label.padEnd(28)} ${role.replace('_', '.')}@saarthimitra.demo`);
if (process.env.SM_DEMO_PASSWORD) console.log('\nPassword: the value of SM_DEMO_PASSWORD');
else console.log(`\nShared demo password (shown once): ${password}`);
