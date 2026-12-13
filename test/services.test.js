import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSignIn, sign } from '../src/services/signInService.js';
import { mapSale, parseOnboardDate } from '../src/services/saleMapper.js';

const base = { baseUrl: 'https://x.test', accessKey: 'key' };

test('signature matches the example in the Intelligra guide', () => {
  assert.equal(sign(7, 1800000000, 'test-secret'), '0f9c541394fe6e716d171cf653d9503c1c7059b290179d6f5f51a3db2edaa8b2');
});

test('signed link lasts 5 minutes and leaves out the access key', () => {
  const r = buildSignIn(7, { ...base, linkSecret: 'test-secret' }, (1800000000 - 300) * 1000);
  assert.equal(r.mode, 'signed');
  assert.match(r.url, /user_id=7&exp=1800000000&sig=0f9c5413/);
  assert.ok(!r.url.includes('k=key'));
});

test('uses the ID form when there is no link secret', () => {
  assert.deepEqual(buildSignIn(7, { ...base, linkSecret: '' }), {
    mode: 'typed', userId: 7, url: 'https://x.test/ddin/authenticate?k=key',
  });
});

test('reads Kigali time, and rejects bad dates', () => {
  assert.equal(parseOnboardDate('2026-12-03 10:15:30.250 +0200').toISOString(), '2026-12-03T08:15:30.250Z');
  assert.equal(parseOnboardDate('nope'), null);
  assert.equal(parseOnboardDate(null), null);
});

test('same sale gives the same key, and a missing agent stays null', () => {
  const s = { msisdn: '1', imei: '2', onboard_date: '2026-12-03 10:15:30.250 +0200', DDIN_user_id: null };
  assert.equal(mapSale(s, false).saleKey, mapSale({ ...s, rep_name: 'changed' }, false).saleKey);
  assert.notEqual(mapSale(s, false).saleKey, mapSale({ ...s, imei: '3' }, false).saleKey);
  assert.equal(mapSale(s, false).agentId, null);
});

test('app steps keep only the submitted ID, and flag a changed one', async () => {
  const { cleanAppDetail, isFlowId } = await import('../src/services/stepLogService.js');
  assert.deepEqual(cleanAppDetail('id_submitted', { submittedAgentId: '58', extra: 'x' }, 58), { submittedAgentId: 58, changed: false });
  assert.deepEqual(cleanAppDetail('id_submitted', { submittedAgentId: 61 }, 58), { submittedAgentId: 61, changed: true });
  assert.equal(cleanAppDetail('id_submitted', { submittedAgentId: 'abc' }, 58), undefined);
  assert.equal(cleanAppDetail('frame_loaded', { anything: 1 }, 58), null);
  assert.ok(isFlowId('3f2b8c1e-9a4d-4e6f-8b7a-1c2d3e4f5a6b'));
  assert.ok(!isFlowId('not-a-uuid'));
});

test('admin date range is counted in Kigali time, both days included', async () => {
  const { parseRange } = await import('../src/services/adminService.js');
  const r = parseRange({ from: '2026-12-01', to: '2026-12-09' });
  assert.equal(r.start.toISOString(), '2026-11-30T22:00:00.000Z');
  assert.equal(r.end.toISOString(), '2026-12-09T22:00:00.000Z');
  assert.equal(parseRange({ from: '2026-12-09', to: '2026-12-01' }), null);
  const d = parseRange({ from: 'bad', to: '2026-12-30' });
  assert.equal(d.from, '2026-12-01');
});

test('dashboard passwords: hashed with a salt, checked, and rules applied', async () => {
  const { hashPassword, verifyPassword, passwordProblem, temporaryPassword } = await import('../src/services/dashboardAuthService.js');
  const a = await hashPassword('Secret12345');
  assert.notEqual(a, await hashPassword('Secret12345'));
  assert.ok(!a.includes('Secret12345'));
  assert.equal(await verifyPassword('Secret12345', a), true);
  assert.equal(await verifyPassword('secret12345', a), false);
  assert.equal(await verifyPassword('x', 'not-a-hash'), false);
  assert.equal(passwordProblem('short1'), 'Use at least 10 characters.');
  assert.equal(passwordProblem('onlyletterss'), 'Use letters and numbers.');
  assert.match(passwordProblem('amina2026xyz', 'amina'), /username/);
  assert.equal(passwordProblem('GoodPass2026'), null);
  assert.equal(passwordProblem(temporaryPassword()) === null || /letters and numbers/.test(passwordProblem(temporaryPassword())), true);
});

test('commission rates: 0 to 100, 2 decimals, at most 100 together', async () => {
  const { rateProblem } = await import('../src/services/commissionService.js');
  assert.equal(rateProblem(5, 5), null);
  assert.equal(rateProblem(7.25, 0), null);
  assert.match(rateProblem(-1, 5), /0 to 100/);
  assert.match(rateProblem('5', 5), /0 to 100/);
  assert.match(rateProblem(5.555, 5), /2 decimals/);
  assert.match(rateProblem(60, 41), /100%/);
});

test('commission status changes follow the payment rules', async () => {
  const { statusProblem } = await import('../src/services/commissionService.js');
  const finance = { role: 'finance', note: '' };
  assert.equal(statusProblem({ status: 'unpaid', agentId: 4 }, 'pending', finance), null);
  assert.equal(statusProblem({ status: 'pending', agentId: 4 }, 'paid', finance), null);
  assert.match(statusProblem({ status: 'paid', agentId: 4 }, 'paid', finance), /cannot be changed/);
  assert.match(statusProblem({ status: 'rejected', agentId: 4 }, 'paid', finance), /cannot be changed/);
  assert.match(statusProblem({ status: 'unpaid', agentId: 4 }, 'rejected', finance), /reason/);
  assert.match(statusProblem({ status: 'unpaid', agentId: null }, 'paid', finance), /no agent/);
  assert.match(statusProblem({ status: 'paid', agentId: 4 }, 'unpaid', { role: 'finance', note: 'x' }), /Only an admin/);
  assert.match(statusProblem({ status: 'paid', agentId: 4 }, 'unpaid', { role: 'admin', note: '' }), /reason/);
  assert.equal(statusProblem({ status: 'paid', agentId: 4 }, 'unpaid', { role: 'admin', note: 'wrong agent' }), null);
});
