import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { request as httpRequest } from 'node:http';
import { createApp } from '../apps/portal/app.mjs';
const adminToken = 'test-admin-token-with-at-least-32-characters';
const publicBaseUrl = 'https://portal.example.test';
const token = 'public-token-123';
function fakeService() {
  const calls = [];
  return {
    calls,
    overview: async () => ({ overview: { accounts: 1 }, members: [] }),
    health: async () => ({ status: 'ok', git_sha: 'test-sha', api_contract_versions: ['1'], database_schema: 1, private_key: 'never-show' }),
    getPublicPack: async value => value === token ? { account: { name: '<Test Company>' }, pack: { id: 'pack-verified-123', token, manifest: { files: [] } } } : null,
    getArtifact: async (value, name) => { calls.push(['artifact', value, name]); return value === token && name === 'summary.html' ? { body: Buffer.from('<h1>Allowed summary</h1>'), contentType: 'text/html', sha256: 'a'.repeat(64) } : null; },
    ingestEvent: async (event, context) => { calls.push(['ingest', event, context]); return { duplicate: false }; },
    command: async (...args) => { calls.push(['command', ...args]); return { queued: true }; },
    optOut: async value => { calls.push(['optout', value]); },
    trackDemo: async (...args) => { calls.push(['demo', ...args]); }
  };
}
async function serve(t, options = {}) {
  const service = fakeService();
  const app = createApp({ service, mode: 'live', adminToken, publicBaseUrl, ...options });
  const server = app.listen(0, '127.0.0.1'); await new Promise(resolve => server.once('listening', resolve));
  t.after(() => new Promise(resolve => { server.closeAllConnections(); server.close(resolve); }));
  const url = `http://127.0.0.1:${server.address().port}`;
  return { service, url, fetch: (path, opts) => fetch(url + path, { redirect: 'manual', ...opts }) };
}
test('portal dashboard requires auth; health leaks no private configuration', async t => {
  const ctx = await serve(t);
  assert.equal((await ctx.fetch('/')).status, 401);
  assert.equal((await ctx.fetch('/', { headers: { authorization: 'Bearer wrong' } })).status, 401);
  const dashboard = await ctx.fetch('/', { headers: { authorization: `Bearer ${adminToken}` } }); assert.equal(dashboard.status, 200);
  assert.ok(!(await dashboard.text()).includes(adminToken));
  const health = await (await ctx.fetch('/api/health')).json(); assert.equal(health.git_sha, 'test-sha'); assert.equal(health.private_key, undefined);
  assert.equal((await ctx.fetch('/api/commands/pause', { method: 'POST', headers: { authorization: `Bearer ${adminToken}`, 'content-type': 'application/json' }, body: '{}' })).status, 202);
  assert.equal(ctx.service.calls[0][3].actor, 'admin-token');
});
test('signed HttpOnly sessions permit same-origin mutations and reject CSRF/tampering', async t => {
  const ctx = await serve(t);
  assert.equal((await ctx.fetch('/login', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', origin: 'https://evil.example' }, body: new URLSearchParams({ token: adminToken }) })).status, 403);
  const login = await ctx.fetch('/login', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', origin: publicBaseUrl }, body: new URLSearchParams({ token: adminToken }) });
  assert.equal(login.status, 303); const setCookie = login.headers.get('set-cookie'); assert.match(setCookie, /HttpOnly/); assert.match(setCookie, /Secure/); assert.match(setCookie, /SameSite=Strict/); assert.ok(!setCookie.includes(adminToken));
  const cookie = setCookie.split(';')[0]; assert.equal((await ctx.fetch('/', { headers: { cookie } })).status, 200);
  for (const origin of [undefined, 'https://evil.example']) assert.equal((await ctx.fetch('/api/commands/pause', { method: 'POST', headers: { cookie, 'content-type': 'application/json', ...(origin ? { origin } : {}) }, body: '{}' })).status, 403);
  assert.equal((await ctx.fetch('/api/commands/pause', { method: 'POST', headers: { cookie, origin: publicBaseUrl, 'content-type': 'application/json' }, body: '{}' })).status, 202);
  assert.equal((await ctx.fetch('/', { headers: { cookie: cookie + 'x' } })).status, 401);
  assert.equal(ctx.service.calls.filter(c => c[0] === 'command').length, 1);
});
test('public artifact access only calls allowlisted service and rejects traversal', async t => {
  const ctx = await serve(t);
  const landing = await ctx.fetch(`/p/${token}`); assert.equal(landing.status, 200); assert.match(await landing.text(), /&lt;Test Company&gt;/);
  assert.equal(landing.headers.get('x-cal-pack-id'), 'pack-verified-123');
  const summary = await ctx.fetch(`/p/${token}/summary`); assert.equal(summary.status, 200); assert.match(await summary.text(), /Allowed summary/);
  assert.equal((await ctx.fetch(`/p/${token}/files/secret.env`)).status, 404);
  const before = ctx.service.calls.length;
  assert.equal((await ctx.fetch(`/p/${token}/files/%2e%2e%2fsecret`)).status, 404);
  assert.equal(ctx.service.calls.length, before);
  assert.equal((await ctx.fetch('/p/bad%3Ctoken%3E')).status, 404);
});
test('webhook authenticates exact raw bytes before durable ingest', async t => {
  const key = Buffer.from('webhook-test-secret'); const secret = `whsec_${key.toString('base64')}`;
  const ctx = await serve(t, { webhookSecret: secret });
  const rawBody = '{ "type": "email.received", "data": {"email_id":"email1"} }'; const timestamp = String(Math.floor(Date.now() / 1000));
  const signature = createHmac('sha256', key).update(`msg_1.${timestamp}.${rawBody}`).digest('base64');
  const headers = { 'content-type': 'application/json', 'svix-id': 'msg_1', 'svix-timestamp': timestamp, 'svix-signature': `v1,${signature}` };
  assert.equal((await ctx.fetch('/api/webhooks/resend', { method: 'POST', headers, body: rawBody })).status, 200);
  assert.equal(ctx.service.calls[0][1].provider_event_id, 'msg_1'); assert.equal(ctx.service.calls[0][2].provider, 'resend');
  ctx.service.ingestEvent = async () => ({ deduplicated: true });
  const repeated = await ctx.fetch('/api/webhooks/resend', { method: 'POST', headers, body: rawBody });
  assert.deepEqual(await repeated.json(), { received: true, duplicate: true });
  assert.equal((await ctx.fetch('/api/webhooks/resend', { method: 'POST', headers, body: rawBody + ' ' })).status, 400);
  assert.equal(ctx.service.calls.length, 1);
});
test('optout GET never mutates, POST suppresses; demo event rejects cross-origin data', async t => {
  const ctx = await serve(t);
  assert.equal((await ctx.fetch(`/u/${token}`)).status, 200); assert.equal(ctx.service.calls.length, 0);
  assert.equal((await ctx.fetch(`/u/${token}`, { method: 'POST' })).status, 200); assert.equal(ctx.service.calls[0][0], 'optout');
  assert.equal((await ctx.fetch(`/p/${token}/events`, { method: 'POST', headers: { origin: 'https://evil.example', 'content-type': 'application/json' }, body: '{"type":"demo_completed"}' })).status, 403);
  assert.equal((await ctx.fetch(`/p/${token}/events`, { method: 'POST', headers: { origin: publicBaseUrl, 'content-type': 'application/json' }, body: '{"type":"demo_completed","secret":"discard"}' })).status, 202);
  assert.equal(ctx.service.calls[1][2].event, 'demo_completed'); assert.match(ctx.service.calls[1][2].event_id, /^[a-f0-9-]{36}$/); assert.equal(ctx.service.calls[1][2].secret, undefined);
});
test('fixture requests are loopback-only and fixture cannot initialize on Vercel', async t => {
  const ctx = await serve(t, { mode: 'fixture' });
  assert.equal((await ctx.fetch('/')).status, 200);
  const status = await new Promise((resolve, reject) => {
    const request = httpRequest(ctx.url, { headers: { host: 'evil.example' } }, response => { response.resume(); resolve(response.statusCode); });
    request.on('error', reject); request.end();
  });
  assert.equal(status, 403);
  assert.equal((await ctx.fetch('/', { headers: { 'x-forwarded-for': '203.0.113.1' } })).status, 403);
  const previous = process.env.VERCEL; process.env.VERCEL = '1';
  try { assert.throws(() => createApp({ service: fakeService() }), /cannot run on Vercel/); }
  finally { if (previous === undefined) delete process.env.VERCEL; else process.env.VERCEL = previous; }
});
test('dry_run accepts campaign mode while retaining live authentication requirements', async t => {
  const ctx = await serve(t, { mode: 'dry_run' });
  assert.equal((await ctx.fetch('/')).status, 401);
  assert.equal((await ctx.fetch('/', { headers: { authorization: `Bearer ${adminToken}` } })).status, 200);
  assert.equal((await (await ctx.fetch('/health')).json()).mode, 'dry_run');
  assert.throws(() => createApp({ service: fakeService(), mode: 'dry_run', publicBaseUrl }), /admin token/);
  assert.throws(() => createApp({ service: fakeService(), mode: 'shadow', adminToken, publicBaseUrl }), /Invalid portal mode/);
});
