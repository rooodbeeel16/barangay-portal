/**
 * API tests against the Firestore and Auth emulators. Run with `npm test`.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';

// Never run against real services
assert.ok(process.env.FIRESTORE_EMULATOR_HOST && process.env.FIREBASE_AUTH_EMULATOR_HOST, 'Run with `npm test`');
process.env.SMTP_USER = ''; // no email is sent
process.env.SMTP_PASS = '';
process.env.TRUST_PROXY_HOPS = '1'; // lets each test use its own client IP
process.env.NODE_ENV = 'test';

/* eslint-disable @typescript-eslint/no-var-requires */
const app = require('../src/index').default;
const cloud = require('../src/services/cloudinary.service');

// No real uploads: keep ID photos in memory
const stored = new Map<string, Buffer>();
cloud.uploadIdImage = async (buffer: Buffer) => {
  const publicId = `id-${stored.size + 1}`;
  stored.set(publicId, buffer);
  return { publicId, format: 'jpg' };
};
cloud.downloadIdImage = async ({ publicId }: { publicId: string }) => ({ buffer: stored.get(publicId), contentType: 'image/jpeg' });
cloud.deleteIdImage = async ({ publicId }: { publicId: string }) => { stored.delete(publicId); };
const { db, auth } = require('../src/config/firebase');

let server: Server;
let base: string;
let staff: string;
let admin: string;
let noRole: string;

async function signIn(email: string, role?: string): Promise<{ token: string; uid: string }> {
  const password = 'password123';
  const { uid } = await auth().createUser({ email, password });
  if (role) await auth().setCustomUserClaims(uid, { role });
  const res = await fetch(
    `http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=fake`,
    { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password, returnSecureToken: true }) },
  );
  return { token: ((await res.json()) as any).idToken, uid };
}

let nextIp = 1;
const ip = () => `10.0.0.${nextIp++}`;

async function call(method: string, path: string, opts: { body?: any; token?: string; ip?: string; noId?: boolean } = {}) {
  // Public submissions are multipart with an ID photo, like the form sends them
  let body: any = opts.body ? JSON.stringify(opts.body) : undefined;
  const upload = method === 'POST' && path === '/requests' && !opts.body.isWalkIn;
  if (upload) {
    body = new FormData();
    const id = opts.noId ? {} : { idType: 'Passport', idConsent: true };
    body.append('data', JSON.stringify({ ...id, ...opts.body }));
    if (!opts.noId) body.append('idFront', new Blob(['photo'], { type: 'image/jpeg' }), 'front.jpg');
  }
  const res = await fetch(base + path, {
    method,
    headers: {
      ...(!upload && { 'Content-Type': 'application/json' }),
      'X-Forwarded-For': opts.ip || ip(),
      ...(opts.token && { Authorization: `Bearer ${opts.token}` }),
    },
    body,
  });
  const type = res.headers.get('content-type') || '';
  return { status: res.status, data: type.includes('json') ? ((await res.json()) as any) : null, type };
}

const person = (firstName: string, extra: object = {}) => ({
  documentType: 'BARANGAY_CLEARANCE',
  firstName,
  lastName: 'Dela Cruz',
  birthdate: '1990-01-01',
  age: 36,
  gender: 'Female',
  civilStatus: 'Single',
  purokSitio: 'Purok 1',
  purpose: 'Employment requirement',
  ...(extra as any).isWalkIn && { idChecked: true },
  ...extra,
});

before(async () => {
  server = app.listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
  staff = (await signIn('staff@test.local', 'staff')).token;
  admin = (await signIn('admin@test.local', 'admin')).token;
  noRole = (await signIn('stranger@test.local')).token;
});

after(() => server.close());

test('accounts without a staff role are refused', async () => {
  assert.equal((await call('GET', '/admin/requests')).status, 401);
  assert.equal((await call('GET', '/admin/requests', { token: noRole })).status, 403);
  assert.equal((await call('GET', '/admin/requests', { token: staff })).status, 200);
  assert.equal((await call('GET', '/admin/audit-logs', { token: staff })).status, 403);
});

test('a deactivated account loses access at once', async () => {
  const leaver = await signIn('leaver@test.local', 'staff');
  await auth().updateUser(leaver.uid, { disabled: true });
  assert.equal((await call('GET', '/admin/requests', { token: leaver.token })).status, 401);
});

test('tracking needs only the ID and hides names; slips need the last name', async () => {
  const { data } = await call('POST', '/requests', { body: person('Tracy') });
  // Random, not counted up
  assert.match(data.trackingId, /^BRGY-SIR-\d{4}-[2-9A-HJKMNP-Z]{8}$/);
  const url = `/tracking/${data.trackingId}`;
  const ok = await call('GET', url);
  assert.equal(ok.status, 200);
  assert.equal(ok.data.id, undefined);
  assert.equal(ok.data.firstName, undefined);
  assert.equal(ok.data.lastName, undefined);
  assert.equal(ok.data.residentName, 'T•••• D••• C•••');
  assert.equal(ok.data.statusHistory[0].staffId, undefined);

  const slip = `/pdf/dts-slip-public/${data.trackingId}`;
  assert.equal((await call('GET', slip)).status, 404);
  assert.equal((await call('GET', `${slip}?lastName=Santos`)).status, 404);
  assert.match((await call('GET', `${slip}?lastName=Dela%20Cruz`)).type, /pdf/);
});

test('duplicate replies reveal the tracking ID to staff only', async () => {
  const first = await call('POST', '/requests', { body: person('Dupe') });
  const again = await call('POST', '/requests', { body: person('Dupe') });
  assert.equal(again.status, 409);
  assert.equal(again.data.trackingId, undefined);
  const byStaff = await call('POST', '/requests', { body: person('Dupe', { isWalkIn: true }), token: staff });
  assert.equal(byStaff.data.trackingId, first.data.trackingId);
});

test('walk-ins need a staff login and are not limited to 5 an hour', async () => {
  const walkIn = person('Anon', { isWalkIn: true });
  assert.equal((await call('POST', '/requests', { body: walkIn })).status, 401);
  assert.equal((await call('POST', '/requests', { body: walkIn, token: noRole })).status, 403);

  const one = ip();
  for (let i = 0; i < 7; i++) {
    const res = await call('POST', '/requests', { body: person(`Walk${i}`, { isWalkIn: true }), token: staff, ip: one });
    assert.equal(res.status, 201);
  }
  const publicOne = ip();
  const statuses: number[] = [];
  for (let i = 0; i < 6; i++) {
    statuses.push((await call('POST', '/requests', { body: person(`Public${i}`), ip: publicOne })).status);
  }
  assert.deepEqual(statuses, [201, 201, 201, 201, 201, 429]);
});

test('booking a pickup takes name and document from the record', async () => {
  const { data } = await call('POST', '/requests', { body: person('Bella') });
  const booking = { trackingId: data.trackingId, lastName: 'Dela Cruz', appointmentDate: '2027-01-05', appointmentTime: '09:00' };
  assert.equal((await call('POST', '/appointments', { body: booking })).status, 400); // not ready yet
  await db().collection('requests').doc(data.requestId).update({ status: 'READY_FOR_RELEASE' });
  assert.equal((await call('POST', '/appointments', { body: { ...booking, lastName: 'Wrong' } })).status, 404);
  const ok = await call('POST', '/appointments', { body: { ...booking, residentName: 'Someone Else' } });
  assert.equal(ok.status, 201);
  const saved = (await db().collection('appointments').doc(ok.data.appointmentId).get()).data();
  assert.equal(saved.residentName, 'Bella Dela Cruz');
  assert.equal(saved.requestId, data.requestId);
});

test('bulk status update works and follows the workflow', async () => {
  const { data } = await call('POST', '/requests', { body: person('Bulk') });
  const body = (newStatus: string) => ({ requestIds: [data.requestId], newStatus });
  assert.equal((await call('PATCH', '/admin/requests/bulk/status', { body: body('RELEASED'), token: staff })).status, 400);
  assert.equal((await call('PATCH', '/admin/requests/bulk/status', { body: body('FOR_SIGNATURE'), token: staff })).status, 200);
});

test('only admins can blacklist, using the route the page calls', async () => {
  const { data } = await call('POST', '/requests', { body: person('Black') });
  const url = `/admin/requests/${data.requestId}/blacklist`;
  assert.equal((await call('PATCH', url, { body: { blacklisted: true }, token: staff })).status, 403);
  assert.equal((await call('PATCH', url, { body: { blacklisted: true }, token: admin })).status, 200);
});

test('blotter updates drop fields that are not editable', async () => {
  const ref = await db().collection('blotter').add({ caseNumber: 'T-1', isArchived: false, status: 'OPEN' });
  const res = await call('PATCH', `/blotter/${ref.id}`, { body: { narrative: 'An updated narrative.', status: 'SETTLED' }, token: staff });
  assert.equal(res.status, 200);
  const saved = (await ref.get()).data();
  assert.equal(saved.status, 'OPEN');
  assert.equal(saved.narrative, 'An updated narrative.');
});

test('online requests need an ID, and walk-ins need it checked', async () => {
  assert.equal((await call('POST', '/requests', { body: person('NoId'), noId: true })).status, 400);
  const unchecked = person('Unchecked', { isWalkIn: true, idChecked: false });
  assert.equal((await call('POST', '/requests', { body: unchecked, token: staff })).status, 400);
});

test('only staff can open an uploaded ID', async () => {
  const { data } = await call('POST', '/requests', { body: person('Ida') });
  const url = `/admin/requests/${data.requestId}/id-image/front`;
  assert.equal((await call('GET', url)).status, 401);
  assert.equal((await call('GET', url, { token: noRole })).status, 403);
  assert.match((await call('GET', url, { token: staff })).type, /image/);
});

test('releasing needs an ID check, and expired ID photos are deleted', async () => {
  const { data } = await call('POST', '/requests', { body: person('Rel') });
  const ref = db().collection('requests').doc(data.requestId);
  const url = `/admin/requests/${data.requestId}/status`;
  const set = (body: object) => call('PATCH', url, { body, token: staff });
  const days = async () => Math.round(((await ref.get()).data().idPurgeAt.toMillis() - Date.now()) / 86400000);

  assert.equal((await set({ newStatus: 'READY_FOR_RELEASE' })).status, 200);
  assert.equal(await days(), 90);
  assert.equal((await set({ newStatus: 'RELEASED' })).status, 400);
  assert.equal((await set({ newStatus: 'RELEASED', idChecked: true, representativeName: 'Juan' })).status, 200);
  assert.equal(await days(), 30);
  const released = (await ref.get()).data();
  assert.equal(released.representativeName, 'Juan');
  assert.ok(released.idVerification.staffId);

  const { publicId } = released.idImages.front;
  await ref.update({ idPurgeAt: new Date(Date.now() - 1000) });
  await require('../src/services/idRetention.service').purgeExpiredIds();
  const purged = (await ref.get()).data();
  assert.equal(stored.has(publicId), false);
  assert.equal(purged.idImages, undefined);
  assert.equal(purged.idType, 'Passport');
});

test('the suffix is saved, and Sr. and Jr. are not duplicates', async () => {
  const jr = await call('POST', '/requests', { body: person('Sonny', { suffix: 'Jr.' }) });
  assert.equal((await db().collection('requests').doc(jr.data.requestId).get()).data().suffix, 'Jr.');
  assert.equal((await call('POST', '/requests', { body: person('Sonny', { suffix: 'Sr.' }) })).status, 201);
  assert.equal((await call('POST', '/requests', { body: person('Sonny', { suffix: 'jr' }) })).status, 409);
});

test('closed requests are archived, can be restored, and expire', async () => {
  const { runRetention } = require('../src/services/retention.service');
  const { data } = await call('POST', '/requests', { body: person('Archie') });
  const ref = db().collection('requests').doc(data.requestId);
  const url = `/admin/requests/${data.requestId}/archive`;
  const listed = async (query: string) =>
    (await call('GET', `/admin/requests${query}`, { token: staff })).data.requests.some((r: any) => r.id === data.requestId);
  const longAgo = new Date(Date.now() - 40 * 86400000);

  assert.equal((await call('PATCH', url, { body: { archived: true }, token: staff })).status, 400);
  await ref.update({ status: 'RELEASED', updatedAt: longAgo });
  await runRetention();
  assert.equal(await listed(''), false);
  assert.equal(await listed('?archived=true'), true);

  assert.equal((await call('PATCH', url, { body: { archived: false }, token: staff })).status, 200);
  await runRetention(); // restoring restarts the countdown
  assert.equal(await listed(''), true);

  assert.equal((await call('PATCH', url, { body: { archived: true }, token: staff })).status, 200);
  const { publicId } = (await ref.get()).data().idImages.front;
  await ref.update({ deleteAfter: new Date(Date.now() - 1000) });
  await runRetention();
  assert.equal((await ref.get()).exists, false);
  assert.equal(stored.has(publicId), false);
});

test('older numbered tracking IDs still need the last name', async () => {
  const { data } = await call('POST', '/requests', { body: person('Oldie') });
  await db().collection('requests').doc(data.requestId).update({ trackingId: 'BRGY-SIR-2026-000040' });
  const url = '/tracking/BRGY-SIR-2026-000040';
  assert.equal((await call('GET', url)).status, 400);
  assert.equal((await call('GET', `${url}?lastName=Santos`)).status, 404);
  assert.equal((await call('GET', `${url}?lastName=Dela%20Cruz`)).status, 200);
});
