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

async function call(method: string, path: string, opts: { body?: unknown; token?: string; ip?: string } = {}) {
  const res = await fetch(base + path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      'X-Forwarded-For': opts.ip || ip(),
      ...(opts.token && { Authorization: `Bearer ${opts.token}` }),
    },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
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

test('tracking and slips need the matching last name', async () => {
  const { data } = await call('POST', '/requests', { body: person('Tracy') });
  const url = `/tracking/${data.trackingId}`;
  assert.equal((await call('GET', url)).status, 404);
  assert.equal((await call('GET', `${url}?lastName=Santos`)).status, 404);
  const ok = await call('GET', `${url}?lastName=%20dela%20cruz`);
  assert.equal(ok.status, 200);
  assert.equal(ok.data.id, undefined);
  assert.equal(ok.data.statusHistory[0].staffId, undefined);

  const slip = `/pdf/dts-slip-public/${data.trackingId}`;
  assert.equal((await call('GET', slip)).status, 404);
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
