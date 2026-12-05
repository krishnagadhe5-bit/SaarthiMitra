// Phase 3 demo data: AI assistant conversation summaries and a few knowledge-base
// articles. Everything is is_demo = 1. No finance rows are ever generated:
// payments and settlements only exist when staff record them.

const TOPICS = [
  { topic: 'Flat tyre', w: 18, outcomes: [['answered', 80], ['unresolved', 8], ['escalated', 10], ['failed', 2]], q: [
    'How do I change a flat tyre?', 'My tyre is punctured, what should I do?', 'Is it safe to drive on a flat tyre?', 'Where is the nearest puncture shop?'] },
  { topic: 'Battery', w: 15, outcomes: [['answered', 74], ['unresolved', 12], ['escalated', 12], ['failed', 2]], q: [
    'Car won\'t start, clicking sound', 'How do I jump start my car?', 'Battery warning light is on', 'Bike battery dead in the morning'] },
  { topic: 'Engine overheating', w: 10, outcomes: [['answered', 62], ['unresolved', 14], ['escalated', 22], ['failed', 2]], q: [
    'Engine temperature is very high', 'Steam coming from the bonnet', 'Can I add water to the radiator?'] },
  { topic: 'Fuel', w: 8, outcomes: [['answered', 78], ['unresolved', 10], ['escalated', 10], ['failed', 2]], q: [
    'I ran out of petrol on the highway', 'Can you deliver fuel?', 'Filled the wrong fuel, what now?'] },
  { topic: 'Request status', w: 20, outcomes: [['answered', 70], ['unresolved', 18], ['escalated', 10], ['failed', 2]], q: [
    'Where is my mechanic?', 'How long will the mechanic take?', 'Mechanic has not arrived yet', 'How do I cancel my request?'] },
  { topic: 'Account & login', w: 9, outcomes: [['answered', 72], ['unresolved', 20], ['escalated', 6], ['failed', 2]], q: [
    'I am not getting the OTP', 'How do I change my phone number?', 'How do I add another vehicle?'] },
  { topic: 'Payments', w: 9, outcomes: [['answered', 48], ['unresolved', 32], ['escalated', 16], ['failed', 4]], q: [
    'How much does a tyre change cost?', 'Mechanic asked for extra money', 'Can I pay by UPI?', 'How do I get a receipt?'] },
  { topic: 'Accident / emergency', w: 6, outcomes: [['answered', 22], ['unresolved', 6], ['escalated', 70], ['failed', 2]], q: [
    'I had an accident, need help', 'Car stopped in the middle of the road at night', 'Someone is injured'] },
  { topic: null, w: 5, outcomes: [['answered', 40], ['unresolved', 40], ['escalated', 5], ['failed', 15]], q: [
    'Hello', 'Can I talk to a person?', 'What services do you offer?'] },
];

const KB = [
  {
    category: 'faq', language: 'en', safety: 0, status: 'published',
    title: 'What to share when you request roadside help',
    body: `To get a mechanic to you quickly, include:

1. Your exact location: allow location access, or describe a landmark, highway name and direction of travel.
2. Your vehicle: type (car, bike, auto), model and registration number.
3. The problem: what happened and any warning lights or sounds.
4. A phone number you can be reached on.

The more precise the location, the faster a nearby mechanic can be assigned.`,
  },
  {
    category: 'service_info', language: 'en', safety: 0, status: 'published',
    title: 'Assistance categories explained',
    body: `When raising a request, choose the closest category:

- Vehicle Breakdown: the vehicle has stopped and won't restart.
- Flat Tyre / Puncture: a damaged or deflated tyre.
- Battery Problems: no start, clicking sound, or battery warning light.
- Engine Problems: overheating, smoke, unusual noises or loss of power.
- Fuel Emergency: out of fuel, or the wrong fuel was filled.
- General Roadside Assistance: anything else on the road.
- Emergency Assistance: you or others are in danger. These requests are prioritised.`,
  },
  {
    category: 'safety', language: 'en', safety: 1, status: 'in_review',
    title: 'Staying safe after a breakdown on a highway',
    body: `If your vehicle breaks down on a highway:

1. Switch on hazard lights immediately.
2. If you can, steer to the far left shoulder, away from moving traffic.
3. Get everyone out on the side away from traffic and wait behind the crash barrier, not in front of or behind the vehicle.
4. Place a reflective warning triangle well behind the vehicle if it is safe to walk there.
5. If anyone is injured or the vehicle is in a live lane, call 112 first, then raise an Emergency request.

Do not attempt repairs in a live lane.`,
  },
  {
    category: 'troubleshooting', language: 'en', safety: 1, status: 'in_review',
    title: 'Engine overheating: what to do',
    body: `If the temperature gauge rises or steam appears:

1. Turn off the air conditioning and turn the heater to maximum to draw heat from the engine.
2. Pull over safely and switch off the engine.
3. Do not open the radiator cap while the engine is hot: pressurised coolant can cause serious burns.
4. Wait at least 30 minutes before checking coolant levels.
5. Raise an Engine Problems request so a mechanic can inspect it.`,
  },
  {
    category: 'troubleshooting', language: 'en', safety: 0, status: 'draft',
    title: 'Car won\'t start: battery checks before calling a mechanic',
    body: `Signs of a weak battery include a clicking sound, dim dashboard lights, or the engine turning over slowly.

Before requesting help:
- Check that all lights and accessories are switched off.
- Look for loose or corroded battery terminals (do not touch them if you see damage or leakage).

If the car still won't start, raise a Battery Problems request.`,
  },
];

export async function seedPhase3(db, { rand, pick, int, weighted, NOW, DAY, MIN, iso, staffIds }) {
  /* AI conversations: 90 days, more on weekends and in the evening. */
  const userIds = (await db.prepare('SELECT id FROM users WHERE is_demo = 1').all()).map((u) => u.id);
  const ins = db.prepare(`INSERT INTO ai_conversations (id, user_id, language, channel, topic, first_question, message_count, outcome, started_at, ended_at, received_at, is_demo)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,1)`);
  let n = 0;
  for (let d = 89; d >= 0; d--) {
    const dayStart = NOW - d * DAY;
    const dow = new Date(dayStart).getUTCDay();
    const volume = Math.round((14 + (89 - d) * 0.12) * (dow === 0 || dow === 6 ? 1.35 : 1) * (0.8 + rand() * 0.4));
    for (let i = 0; i < volume; i++) {
      const t = weighted(TOPICS.map((x) => [x, x.w]));
      const hour = weighted([[8, 3], [10, 4], [12, 4], [14, 4], [17, 6], [19, 7], [21, 5], [23, 2], [2, 1]]);
      const started = Math.min(dayStart - (dayStart % DAY) + (hour * 60 + int(0, 119) - 330) * MIN, NOW - int(5, 600) * MIN);
      const outcome = weighted(t.outcomes);
      const msgs = outcome === 'failed' ? int(1, 3) : outcome === 'escalated' ? int(3, 9) : int(2, 12);
      const lang = weighted([['en', 50], ['hi', 30], ['mr', 18], ['other', 2]]);
      n++;
      await ins.run(`demo-ai-${String(n).padStart(6, '0')}`, rand() < 0.85 ? pick(userIds) : null, lang, weighted([['app', 85], ['web', 15]]),
        t.topic, pick(t.q), msgs, outcome, iso(started), iso(started + msgs * int(20, 70) * 1000), iso(started + 2 * MIN));
    }
  }

  /* Knowledge base */
  const author = staffIds.support_executive, mm = staffIds.mechanic_manager, approver = staffIds.operations_manager;
  const insA = db.prepare(`INSERT INTO kb_articles (category, language, safety_critical, title, body, status, version, last_edited_by, submitted_by, submitted_at,
    published_title, published_body, published_version, published_at, published_by, created_by, created_at, updated_at, is_demo)
    VALUES (?,?,?,?,?,?,1,?,?,?,?,?,?,?,?,?,?,?,1) RETURNING id`);
  const insR = db.prepare('INSERT INTO kb_revisions (article_id, version, title, body, event, note, staff_id, created_at) VALUES (?,?,?,?,?,?,?,?)');
  for (const [i, a] of KB.entries()) {
    const by = a.category === 'troubleshooting' ? mm : author;
    const created = NOW - (40 - i * 6) * DAY;
    const submitted = a.status === 'draft' ? null : created + 2 * DAY;
    const published = a.status === 'published' ? created + 3 * DAY : null;
    const id = Number((await insA.run(a.category, a.language, a.safety, a.title, a.body, a.status, by, submitted ? by : null, submitted ? iso(submitted) : null,
      published ? a.title : null, published ? a.body : null, published ? 1 : null, published ? iso(published) : null, published ? approver : null,
      by, iso(created), iso(published ?? submitted ?? created))).lastInsertRowid);
    await insR.run(id, 1, a.title, a.body, 'created', null, by, iso(created));
    if (submitted) await insR.run(id, 1, a.title, a.body, 'submitted', null, by, iso(submitted));
    if (published) await insR.run(id, 1, a.title, a.body, 'approved', 'Checked against current service categories.', approver, iso(published));
  }
  return { conversations: n, articles: KB.length };
}
