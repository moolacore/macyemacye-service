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

test('commission rules: amounts must fit in what DDIN receives', async () => {
  const { ruleProblem } = await import('../src/services/commissionRules.js');
  const rule = {
    device: 'RIMO Plus', fromDate: '2026-12-01', isActive: true, tierLimit: 5000, tierMode: 'all', volumeGroup: 'RIMO Plus',
    ddinUpTo: 23010, ddinAbove: 26550, sellerAmount: 10000, championAmount: 3000, tcAmount: 2000, tcOnChampionSale: 0,
  };
  assert.equal(ruleProblem(rule), null);
  assert.match(ruleProblem({ ...rule, sellerAmount: 19000 }), /more than DDIN receives/);
  assert.match(ruleProblem({ ...rule, tcOnChampionSale: 14000 }), /more than DDIN receives/);
  assert.match(ruleProblem({ ...rule, sellerAmount: '10000' }), /sellerAmount/);
  assert.match(ruleProblem({ ...rule, tcAmount: undefined }), /tcAmount/);
  assert.match(ruleProblem({ ...rule, tierMode: 'some' }), /tierMode/);
  assert.match(ruleProblem({ ...rule, device: '' }), /device name/);
  assert.match(ruleProblem({ ...rule, fromDate: '2026-02-30' }), /fromDate/);
});

test('seller teams: only agents have a champion, a TC has no TC, all different people', async () => {
  const { teamProblem } = await import('../src/services/commissionRules.js');
  const team = { userId: 4, role: 'agent', championId: 5, tcId: 6, fromDate: '2026-12-01' };
  assert.equal(teamProblem(team), null);
  assert.equal(teamProblem({ ...team, championId: null }), null);
  assert.match(teamProblem({ ...team, role: 'champion' }), /Only an agent/);
  assert.equal(teamProblem({ ...team, role: 'champion', championId: null }), null);
  assert.match(teamProblem({ ...team, role: 'tc', championId: null }), /TC cannot/);
  assert.match(teamProblem({ ...team, tcId: 5 }), /different people/);
  assert.match(teamProblem({ ...team, championId: 4 }), /different people/);
  assert.match(teamProblem({ ...team, role: 'boss' }), /Role must be/);
  assert.match(teamProblem({ ...team, fromDate: '2026-02-30' }), /fromDate/);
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

test('sale notification: has the agent and the sale, never the national ID', async () => {
  const { buildPayload } = await import('../src/services/notificationService.js');
  const p = buildPayload({ id: 9, attempts: 1, saleId: 3, agentId: 4, agentName: null, repName: 'REP', nationalId: 'secret', downPayment: '100.50', loanAmount: null });
  assert.deepEqual([p.notificationId, p.attempt, p.agent.id, p.agent.name, p.sale.id], [9, 2, 4, 'REP', 3]);
  assert.deepEqual([p.sale.downPayment, p.sale.loanAmount], [100.5, null]);
  assert.equal(p.agent.username, 'agent-4');
  assert.equal(buildPayload({ agentId: 4, agentUsername: 'jane' }).agent.username, 'jane');
  assert.ok(!JSON.stringify(p).includes('secret'));
  // The docs given to the third party list exactly these fields.
  const { thirdPartySchemas } = await import('../src/docs/thirdParty.js');
  const { properties } = thirdPartySchemas.SaleNotificationBody;
  assert.deepEqual(Object.keys(properties), Object.keys(p));
  for (const part of ['agent', 'customer', 'sale']) assert.deepEqual(Object.keys(properties[part].properties), Object.keys(p[part]));
});

test('sale notification: signs the timestamp and body, and never sends the secret', async () => {
  const { signedHeaders } = await import('../src/services/notificationService.js');
  const h = signedHeaders('{"a":1}', 'top-secret', new Date(1700000000999));
  assert.equal(h['X-Phone-Timestamp'], '1700000000');
  // printf '%s' '1700000000.{"a":1}' | openssl dgst -sha256 -hmac 'top-secret'
  assert.equal(h['X-Phone-Signature'], 'sha256=d2025794836f47aaa594a141e200ddfcf1ac5c703eeec4de43cd38a72262c5f3');
  assert.ok(!JSON.stringify(h).includes('top-secret'));
  assert.deepEqual(signedHeaders('{}', ''), { 'Content-Type': 'application/json' });
});

test('sale notification: keeps the reason, hides numbers, and remembers an unregistered phone', async () => {
  const { describeFailure } = await import('../src/services/notificationService.js');
  const answer = (status, data) => ({ response: { status, data } });
  const rejected = describeFailure(answer(404, { status: 'REJECTED', error: 'No registered phone matches sale.imei.' }));
  assert.equal(rejected, 'Phone not registered. The API answered 404: No registered phone matches sale.imei.');
  assert.equal(describeFailure(answer(500, {}), rejected), 'Phone not registered. The API answered 500');
  assert.equal(describeFailure(answer(404, '<html>')), 'The API answered 404');
  assert.equal(describeFailure(answer(400, { error: 'Bad phone 250780000001' })), 'The API answered 400: Bad phone ***');
  assert.equal(describeFailure({ code: 'ECONNREFUSED' }), 'No answer (ECONNREFUSED)');
});

test('dates for raw queries are in UTC, whatever the time zone of the computer', async () => {
  const { utcSql } = await import('../src/utils/request.js');
  const { parseRange } = await import('../src/services/adminService.js');
  assert.equal(utcSql(parseRange({ from: '2026-12-09', to: '2026-12-09' }).start), '2026-12-08 22:00:00.000');
});

test('API docs list every endpoint, and nothing else', async () => {
  const { default: docs } = await import('../src/docs/openapi.js');
  const { default: admin } = await import('../src/routes/admin-routes.js');
  const { default: agent } = await import('../src/routes/macyemacye-routes.js');
  const real = [[admin, '/api/macyemacye-admin'], [agent, '/api/macyemacye']].flatMap(([router, base]) =>
    router.stack.filter((l) => l.route).flatMap(({ route }) =>
      Object.keys(route.methods).map((m) => `${m} ${base}${route.path.replace(/:(\w+)/g, '{$1}')}`)));
  const { THIRD_PARTY_PATH } = await import('../src/docs/thirdParty.js');
  const documented = Object.entries(docs.paths).filter(([path]) => path !== THIRD_PARTY_PATH).flatMap(([path, methods]) => Object.keys(methods).map((m) => `${m} ${path}`));
  assert.deepEqual(documented.sort(), [...real, 'get /health'].sort());
});

test('DDIN receives the higher amount above the monthly limit', async () => {
  const { ddinReceives } = await import('../src/services/commissionRules.js');
  const rows = (tierMode) => [1, 2, 3, 4].map((saleId) => ({
    saleId, month: saleId === 4 ? '2027-01' : '2026-12', volumeGroup: 'rimo plus', tierMode, tierLimit: 2, ddinUpTo: '100.00', ddinAbove: '150.00',
  }));
  assert.deepEqual([...ddinReceives(rows('all')).values()], [150, 150, 150, 100]);
  assert.deepEqual([...ddinReceives(rows('extra')).values()], [100, 100, 150, 100]);
});
