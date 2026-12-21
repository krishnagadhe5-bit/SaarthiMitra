// Surveyed garages: Excel import in the admin portal (preview, save, update), editing, and the driver's nearby list.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';

const { setup } = await import('./helpers.js');
const ctx = await setup();
const { call, login, getDb } = ctx;

const HEADER = ['Ref', 'Garage name', 'Owner name', 'Mobile', 'Address', 'City', 'Repairs', 'Latitude', 'Longitude', 'Show to drivers', 'Call notes', 'Google Maps link'];
const SHIROLI = { lat: 16.7462, lng: 74.2818 };
const SANGLI = { lat: 16.8524, lng: 74.5815 }; // about 34 km from Shiroli

async function sheet(rows, header = HEADER) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Garages');
  ws.addRow(header);
  rows.forEach((r) => ws.addRow(r));
  wb.addWorksheet('Read me').addRow(['ignored']);
  return Buffer.from(await wb.xlsx.writeBuffer());
}
const row = (ref, name, phone, at, show = 'Yes', notes = '') => [ref, name, '', phone, `${name} road`, 'Kolhapur', 'Truck / Heavy vehicle repair', at.lat, at.lng, show, notes, 'https://maps.example'];

async function upload(cookie, bytes, dryRun = false) {
  const res = await fetch(`${ctx.base}/garages/import${dryRun ? '?dryRun=1' : ''}`, {
    method: 'POST', headers: { 'x-sm-admin': '1', cookie, 'content-type': 'application/octet-stream' }, body: bytes,
  });
  return { status: res.status, json: await res.json() };
}

async function newDriver(phone) {
  const app = (method, path, opts = {}) => call(method, `/v1${path}`, { csrf: false, ...opts });
  const reg = await app('POST', '/auth/register', { body: { fullName: 'Garage Test Driver', countryCode: '+91', phone, address: 'Shiroli', state: 'Maharashtra', city: 'Kolhapur', preferredLanguage: 'mr' } });
  const v = await app('POST', '/auth/verify-otp', { body: { countryCode: '+91', phone, otp: reg.json.devOtp, purpose: 'REGISTER' } });
  return (at, radiusKm) => app('GET', `/garages/nearby?lat=${at.lat}&lng=${at.lng}&radiusKm=${radiusKm}`, { token: v.json.accessToken });
}

test('import: preview first, then save; bad rows are listed and skipped', async () => {
  const cookie = await login('mechanic_manager');
  const bytes = await sheet([
    row('G001', 'Shiroli Truck Works', '+91 98765 43210', SHIROLI, 'Yes', 'Appointment: 8 Dec'),
    row('G002', 'Sangli Diesel Garage', '9876543211', SANGLI),
    row('G003', 'Dead Number Garage', '9876543212', { lat: 16.75, lng: 74.29 }, 'No', 'Number out of service'),
    row('G004', 'No Phone Garage', 'Not listed', SHIROLI),
    row('G005', 'Nowhere Garage', '9876543213', { lat: '', lng: '' }),
    row('G001', 'Same Ref Twice', '9876543214', SHIROLI),
  ]);

  const preview = await upload(cookie, bytes, true);
  assert.equal(preview.status, 200);
  assert.deepEqual([preview.json.dryRun, preview.json.total, preview.json.added, preview.json.skipped], [true, 6, 3, 3]);
  assert.deepEqual(preview.json.errors.map((e) => e.line), [5, 6, 7]);
  assert.match(preview.json.errors[0].message, /10-digit/);
  assert.match(preview.json.errors[2].message, /line 2/);
  assert.equal(Number((await getDb().prepare('SELECT COUNT(*) AS n FROM listed_garages').get()).n), 0, 'a preview saves nothing');

  const saved = await upload(cookie, bytes);
  assert.deepEqual([saved.json.added, saved.json.updated, saved.json.unchanged], [3, 0, 0]);
  const g1 = await getDb().prepare("SELECT * FROM listed_garages WHERE ref = 'G001'").get();
  assert.deepEqual([g1.phone, g1.city, g1.visible, g1.notes], ['9876543210', 'Kolhapur', 1, 'Appointment: 8 Dec']);
  assert.equal((await getDb().prepare("SELECT visible FROM listed_garages WHERE ref = 'G003'").get()).visible, 0);

  // The same file again changes nothing; an edited row is updated, not added twice.
  assert.deepEqual([(await upload(cookie, bytes)).json.unchanged, (await upload(cookie, bytes)).json.added], [3, 0]);
  const edited = await upload(cookie, await sheet([row('G001', 'Shiroli Truck Works', '9876543210', SHIROLI, 'Yes', 'Met on 8 Dec'), row('G006', 'New Garage', '9876543215', SHIROLI)]));
  assert.deepEqual([edited.json.added, edited.json.updated], [1, 1]);
  assert.equal((await getDb().prepare("SELECT notes FROM listed_garages WHERE ref = 'G001'").get()).notes, 'Met on 8 Dec');

  const audit = await getDb().prepare("SELECT summary FROM audit_logs WHERE action = 'garage.import' ORDER BY id DESC").get();
  assert.match(audit.summary, /1 added, 1 updated/);
});

test('import refuses files it cannot use', async () => {
  const cookie = await login('mechanic_manager');
  assert.equal((await upload(cookie, Buffer.from('not a spreadsheet'))).json.error.code, 'bad_file');
  const noCoords = await upload(cookie, await sheet([['Kolhapur Garage', '9876543210']], ['Garage name', 'Mobile']));
  assert.equal(noCoords.json.error.code, 'bad_columns');
  assert.match(noCoords.json.error.message, /Latitude, Longitude/);
  assert.equal((await upload(cookie, Buffer.alloc(0))).status, 400);
  const support = await login('support_executive');
  assert.equal((await upload(support, await sheet([row('X1', 'A Garage', '9876543210', SHIROLI)]))).status, 403, 'needs mechanics.manage');
  assert.equal((await call('GET', '/garages', { cookie: support })).status, 200, 'support staff may look');
  assert.equal((await call('GET', '/garages', { cookie: await login('finance_manager') })).status, 403, 'needs mechanics.view');
});

test('staff list, edit, hide and delete', async () => {
  const cookie = await login('mechanic_manager');
  const list = await call('GET', '/garages?q=shiroli', { cookie });
  assert.equal(list.status, 200);
  assert.deepEqual(list.json.items.map((g) => g.ref), ['G001']);
  assert.equal(list.json.counts.total, 4);
  const id = list.json.items[0].id;

  assert.equal((await call('PATCH', `/garages/${id}`, { cookie, body: { phone: '123' } })).status, 400);
  assert.equal((await call('PATCH', `/garages/${id}`, { cookie, body: { ref: 'G002' } })).json.error.code, 'ref_taken');
  const ok = await call('PATCH', `/garages/${id}`, { cookie, body: { owner_name: 'Ramesh Patil', visible: false } });
  assert.deepEqual([ok.status, ok.json.owner_name, ok.json.visible], [200, 'Ramesh Patil', 0]);
  assert.equal((await call('PATCH', `/garages/${id}`, { cookie, body: { visible: true } })).json.visible, 1);

  const extra = (await call('GET', '/garages?q=new%20garage', { cookie })).json.items[0];
  assert.equal((await call('DELETE', `/garages/${extra.id}`, { cookie })).status, 200);
  assert.equal((await call('DELETE', `/garages/${extra.id}`, { cookie })).status, 404);
});

test('drivers see visible garages within the distance, nearest first, never staff notes', async () => {
  const near = await newDriver('9811100001');
  const r10 = await near(SHIROLI, 10);
  assert.equal(r10.status, 200);
  assert.deepEqual(r10.json.items.map((g) => g.name), ['Shiroli Truck Works'], 'Sangli (34 km) is outside 10 km; the hidden garage is never shown');
  const g = r10.json.items[0];
  assert.deepEqual([g.id.startsWith('sm-garage-'), g.phone, g.location.lat, g.distanceKm < 1], [true, '9876543210', SHIROLI.lat, true]);
  assert.equal(JSON.stringify(r10.json).includes('Met on 8 Dec'), false, 'staff notes stay in the admin portal');
  assert.deepEqual((await near(SHIROLI, 50)).json.items.map((x) => x.name), ['Shiroli Truck Works', 'Sangli Diesel Garage']);
  assert.equal((await near({ lat: 18.52, lng: 73.85 }, 50)).json.items.length, 0, 'a driver in Pune sees none of them');
  assert.equal((await near({ lat: 'x', lng: 74 }, 10)).status, 400);
  assert.equal((await call('GET', `/v1/garages/nearby?lat=${SHIROLI.lat}&lng=${SHIROLI.lng}`, { csrf: false })).status, 401, 'signed-in drivers only');
});

test('mechanics who come to the driver are listed first between Shiroli and Sangli, at any distance', async () => {
  const cookie = await login('mechanic_manager');
  const header = [...HEADER, 'Comes to driver'];
  const none = { lat: '', lng: '' };
  const saved = await upload(cookie, await sheet([
    [...row('T1', 'Travelling Mistri', '9876500001', none), 'Shiroli-Sangli'],
    [...row('T2', 'Roadside Motor Garage', '9876500005', { lat: 16.74, lng: 74.283 }), 'shiroli to sangli'],
    [...row('T3', 'Hidden Mistri', '9876500002', none, 'No'), 'Shiroli-Sangli'],
    [...row('T4', 'Lost Garage', '9876500003', none), ''],
    [...row('T5', 'Elsewhere', '9876500004', none), 'Pune-Mumbai'],
  ], header));
  assert.deepEqual([saved.json.added, saved.json.errors.map((e) => e.line)], [3, [5, 6]], 'without a place they need a known area');
  assert.match(saved.json.errors[1].message, /Shiroli-Sangli/);
  assert.equal((await upload(cookie, await sheet([[...row('T1', 'Travelling Mistri', '9876500001', none), 'Shiroli-Sangli']], header))).json.unchanged, 1);

  const near = await newDriver('9811100003');
  const list = async (...a) => (await near(...a)).json.items;
  const sangli = await list(SANGLI, 5);
  assert.deepEqual(sangli.slice(0, 2).map((g) => [g.name, g.comesTo]), [['Roadside Motor Garage', 'Shiroli – Sangli'], ['Travelling Mistri', 'Shiroli – Sangli']], 'first, although the first is 34 km away');
  assert.deepEqual([sangli[1].location, sangli[1].distanceKm], [null, null], 'no invented place or distance');
  assert.equal(sangli[2].name, 'Sangli Diesel Garage', 'then the garages nearby');
  assert.deepEqual((await list({ lat: 16.745, lng: 74.44 }, 5)).map((g) => g.name), ['Roadside Motor Garage', 'Travelling Mistri'], 'half way, with no garage within 5 km');
  assert.deepEqual((await list({ lat: 18.52, lng: 73.85 }, 50)), [], 'not in Pune');
  const shiroli = (await list(SHIROLI, 10)).map((g) => g.name);
  assert.equal(shiroli.filter((n) => n === 'Roadside Motor Garage').length, 1, 'never listed twice');

  const t1 = (await call('GET', '/garages?q=travelling', { cookie })).json.items[0];
  assert.equal((await call('PATCH', `/garages/${t1.id}`, { cookie, body: { travel_area: '' } })).status, 400, 'must keep a place or an area');
  assert.equal((await call('PATCH', `/garages/${t1.id}`, { cookie, body: { travel_area: '', lat: '16.75', lng: '74.3' } })).json.travel_area, null);
});

test('a mechanic with a range comes first only for drivers within that many km of the garage', async () => {
  const cookie = await login('mechanic_manager');
  const shop = { lat: 17.6, lng: 74.0 }; // away from the other test garages
  const north = (km) => ({ lat: shop.lat + km / 111.2, lng: shop.lng });
  const saved = await upload(cookie, await sheet([
    [...row('R1', 'Ten Km Mistri', '9876500011', shop), '10 km'],
    [...row('R2', 'Shop Next Door', '9876500012', north(12)), ''],
    [...row('R3', 'No Shop Given', '9876500013', { lat: '', lng: '' }), '20km'],
    [...row('R4', 'Too Far', '9876500014', shop), '900 km'],
  ], [...HEADER, 'Comes to driver']));
  assert.deepEqual([saved.json.added, saved.json.errors.map((e) => e.line)], [2, [4, 5]]);
  assert.match(saved.json.errors[0].message, /Latitude/, 'a range needs the place it is measured from');
  const near = await newDriver('9811100004');
  const list = async (...a) => (await near(...a)).json.items.map((g) => [g.name, g.comesTo]);
  assert.deepEqual(await list(north(9), 5), [['Ten Km Mistri', '10 km'], ['Shop Next Door', null]], '9 km away: first, although the driver chose 5 km');
  assert.deepEqual(await list(north(11), 5), [['Shop Next Door', null]], '11 km away: he does not come');
  assert.deepEqual(await list(north(11), 20), [['Shop Next Door', null], ['Ten Km Mistri', null]], 'then he is an ordinary garage');
  const g = (await call('GET', '/garages?q=ten%20km', { cookie })).json.items[0];
  assert.deepEqual([g.travel_km, g.travel_area], [10, null]);
  const area = await call('PATCH', `/garages/${g.id}`, { cookie, body: { travel_area: 'Shiroli-Sangli' } });
  assert.deepEqual([area.json.travel_km, area.json.travel_area], [null, 'Shiroli-Sangli'], 'one or the other');
});

test('a large import stays quick and the phone gets at most 100 garages', async () => {
  const cookie = await login('mechanic_manager');
  const rows = Array.from({ length: 1500 }, (_, i) => row(`B${i}`, `Bulk Garage ${i}`, `9${String(700000000 + i)}`, { lat: SHIROLI.lat + (i % 50) * 0.001, lng: SHIROLI.lng + Math.floor(i / 50) * 0.001 }));
  const started = Date.now();
  const saved = await upload(cookie, await sheet(rows));
  assert.equal(saved.json.added, 1500);
  assert.ok(Date.now() - started < 30000, `import took ${Date.now() - started} ms`);
  const near = await newDriver('9811100002');
  const r = await near(SHIROLI, 50);
  assert.equal(r.json.items.length, 100);
  const garages = r.json.items.filter((x) => !x.comesTo);
  assert.ok(garages.length >= 98 && garages.every((x, i, a) => i === 0 || a[i - 1].distanceKm <= x.distanceKm), 'nearest first');
});
