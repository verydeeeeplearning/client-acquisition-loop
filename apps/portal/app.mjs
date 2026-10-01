import express from 'express';
import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { renderDashboard, renderPackLanding } from './views.mjs';
import { verifyWebhook } from '../../packages/providers/index.mjs';

const safeEqual = (left, right) => {
  if (typeof left !== 'string' || typeof right !== 'string') return false;
  return timingSafeEqual(createHash('sha256').update(left).digest(), createHash('sha256').update(right).digest());
};
const loopback = address => ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(address);
const validToken = token => typeof token === 'string' && /^[A-Za-z0-9_-]{8,160}$/.test(token);
const validName = name => typeof name === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]{0,159}$/.test(name) && !name.endsWith('.');
const messagePage = (title, body) => `<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title><style>body{max-width:560px;margin:10vh auto;padding:24px;font:18px/1.7 system-ui;color:#183d35}input,button{font:inherit;padding:12px;display:block;margin:16px 0}input{width:90%}</style><main><h1>${title}</h1>${body}</main></html>`;

export function createApp({ service, mode = 'fixture', adminToken, webhookSecret, publicBaseUrl } = {}) {
  if (!service) throw new Error('Portal service is required');
  if (!['fixture', 'dry_run', 'live'].includes(mode)) throw new Error('Invalid portal mode');
  const fixture = mode === 'fixture';
  if (fixture && process.env.VERCEL) throw new Error('Fixture portal cannot run on Vercel');
  if (!fixture && (typeof adminToken !== 'string' || adminToken.length < 32)) throw new Error('A minimum 32-character admin token is required');
  const configuredOrigin = publicBaseUrl ? new URL(publicBaseUrl).origin : null;
  if (!fixture && (!configuredOrigin || new URL(configuredOrigin).protocol !== 'https:')) throw new Error('HTTPS publicBaseUrl is required');
  const app = express(); app.disable('x-powered-by'); app.disable('etag');
  const sessionKey = createHash('sha256').update(`cal-session-v1:${adminToken ?? randomBytes(32).toString('hex')}`).digest();
  const cookieName = 'cal_admin';
  const sign = payload => createHmac('sha256', sessionKey).update(payload).digest('base64url');
  const session = request => {
    const cookie = request.headers.cookie?.split(';').map(v => v.trim()).find(v => v.startsWith(`${cookieName}=`))?.slice(cookieName.length + 1);
    if (!cookie || cookie.length > 1024) return false;
    const [payload, signature, extra] = cookie.split('.');
    if (extra || !signature || !safeEqual(sign(payload), signature)) return false;
    try { const value = JSON.parse(Buffer.from(payload, 'base64url').toString()); return value.role === 'admin' && Number.isFinite(value.exp) && value.exp > Date.now() && value.exp <= Date.now() + 8 * 3600000; } catch { return false; }
  };
  const sameOrigin = request => {
    const origin = request.get('origin');
    if (!origin || origin === 'null') return false;
    return origin === (configuredOrigin ?? `http://${request.get('host')}`);
  };
  const auth = (request, response, next) => {
    if (fixture) { request.actor = 'local-fixture'; return next(); }
    const authorization = request.get('authorization');
    if (authorization) {
      if (!safeEqual(authorization, `Bearer ${adminToken}`)) return response.status(401).json({ error: 'Unauthorized' });
      request.actor = 'admin-token'; return next();
    }
    if (!session(request)) return response.status(401).type('html').send(messagePage('로그인이 필요합니다', '<a href="/login">운영자 로그인</a>'));
    if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method) && !sameOrigin(request)) return response.status(403).json({ error: 'Origin denied' });
    request.actor = 'admin-session'; next();
  };
  app.use((request, response, next) => {
    response.set({ 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin', 'Cache-Control': 'no-store', 'X-Frame-Options': 'DENY', 'Content-Security-Policy': "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'" });
    if (fixture) {
      let hostname;
      try { hostname = new URL(`http://${request.get('host')}`).hostname; } catch { return response.status(403).end(); }
      if (!loopback(request.socket.remoteAddress) || !['localhost', '127.0.0.1', '[::1]'].includes(hostname) || request.get('x-forwarded-for')) return response.status(403).json({ error: 'Fixture portal is local only' });
    }
    next();
  });
  // Must precede every JSON parser; compressed payloads are rejected to preserve signed bytes.
  app.post('/api/webhooks/resend', express.raw({ type: 'application/json', limit: '1mb', inflate: false }), async (request, response) => {
    if (!webhookSecret) return response.status(503).json({ error: 'Webhook verification unavailable' });
    let event;
    try { event = verifyWebhook({ rawBody: request.body, headers: request.headers, secret: webhookSecret }); }
    catch { return response.status(400).json({ error: 'Invalid webhook' }); }
    const result = await service.ingestEvent(event, { provider: 'resend' });
    response.status(200).json({ received: true, ...(result?.deduplicated ? { duplicate: true } : {}) });
  });
  app.use(express.json({ limit: '64kb' }));
  app.use(express.urlencoded({ extended: false, limit: '8kb' }));
  app.get(['/health', '/api/health'], async (request, response) => {
    const health = await service.health();
    response.status(health.status === 'ok' || health.status === 'ready' ? 200 : 503).json({ status: health.status, git_sha: health.git_sha, api_contract_versions: health.api_contract_versions, database_schema: health.database_schema, mode });
  });
  app.get('/login', (request, response) => response.type('html').send(messagePage('운영자 로그인', '<form method="post" action="/login"><label for="token">운영자 토큰</label><input id="token" name="token" type="password" autocomplete="current-password" required maxlength="512"><button type="submit">로그인</button></form>')));
  app.post('/login', (request, response) => {
    if (!sameOrigin(request)) return response.status(403).json({ error: 'Origin denied' });
    if (!fixture && !safeEqual(request.body?.token, adminToken)) return response.status(401).json({ error: 'Unauthorized' });
    const payload = Buffer.from(JSON.stringify({ role: 'admin', exp: Date.now() + 8 * 3600000, nonce: randomBytes(16).toString('hex') })).toString('base64url');
    response.cookie(cookieName, `${payload}.${sign(payload)}`, { httpOnly: true, secure: !fixture, sameSite: 'strict', path: '/', maxAge: 8 * 3600000 });
    response.redirect(303, '/');
  });
  app.post('/logout', auth, (request, response) => { response.clearCookie(cookieName, { httpOnly: true, secure: !fixture, sameSite: 'strict', path: '/' }); response.redirect(303, '/login'); });
  app.get(['/', '/admin'], auth, async (request, response) => {
    const controls = '<section class="shell" aria-label="발송 운영 제어"><div class="card"><h2>전체 발송 제어</h2><p>중지 중에도 회신과 수신거부는 계속 기록합니다. 재개 후에도 개별 연락 자격을 다시 검사합니다.</p><div class="actions"><form method="post" action="/api/commands/pause"><input type="hidden" name="scope" value="global"><button class="button" type="submit">전체 발송 중지</button></form><form method="post" action="/api/commands/resume"><input type="hidden" name="scope" value="global"><button class="button secondary" type="submit">전체 발송 재개</button></form><form method="post" action="/logout"><button class="button secondary" type="submit">로그아웃</button></form></div></div></section>';
    response.type('html').send(renderDashboard(await service.overview()).replace('</main>', `</main>${controls}`));
  });
  app.get('/api/overview', auth, async (request, response) => response.json(await service.overview()));
  app.post('/api/commands/:kind', auth, async (request, response) => {
    if (!/^[a-z][a-z0-9_]{0,63}$/.test(request.params.kind) || !request.body || Array.isArray(request.body) || typeof request.body !== 'object') return response.status(400).json({ error: 'Invalid command' });
    const result = await service.command(request.params.kind, request.body, { actor: request.actor });
    if (request.is('application/x-www-form-urlencoded')) return response.redirect(303, '/');
    response.status(202).json(result);
  });
  app.param('token', (request, response, next, token) => validToken(token) ? next() : response.status(404).end());
  app.get('/p/:token', async (request, response) => {
    const data = await service.getPublicPack(request.params.token);
    if (!data?.pack || !data?.account) return response.status(404).end();
    if (typeof data.pack.id === 'string' && /^[A-Za-z0-9_-]{1,160}$/.test(data.pack.id)) response.set('X-CAL-Pack-Id', data.pack.id);
    response.type('html').send(renderPackLanding({ ...data, baseUrl: publicBaseUrl ?? '' }));
  });
  const sendArtifact = async (request, response, name) => {
    if (!validName(name)) return response.status(404).end();
    const artifact = await service.getArtifact(request.params.token, name);
    if (!artifact || !Buffer.isBuffer(artifact.body)) return response.status(404).end();
    response.set('Content-Type', artifact.contentType || 'application/octet-stream');
    if (/^[a-f0-9]{64}$/i.test(artifact.sha256 ?? '')) response.set('ETag', `"${artifact.sha256}"`);
    response.send(artifact.body);
  };
  for (const page of ['summary', 'proposal', 'catalogue', 'demo']) app.get(`/p/:token/${page}`, async (request, response) => {
    if (page === 'catalogue' && (await service.getPublicPack(request.params.token))?.pack?.manifest?.catalogue?.format === 'product-brochure-10p') return response.redirect(307, `/p/${request.params.token}/files/catalogue.html`);
    return sendArtifact(request, response, `${page}.html`);
  });
  app.get('/p/:token/files/:name', (request, response) => sendArtifact(request, response, request.params.name));
  app.get(['/materials/:materialId/:page','/materials/:materialId'],async(request,response)=>{
    const name=({demo:'common-demo.html',catalogue:'catalogue.html','catalogue.pdf':'catalogue.pdf'})[request.params.page??'catalogue'];
    if(!/^[A-Za-z0-9_-]{1,160}$/.test(request.params.materialId)||!name)return response.status(404).end();
    const artifact=await service.getCommonArtifact(request.params.materialId,name);
    if(!artifact||!Buffer.isBuffer(artifact.body))return response.status(404).end();
    response.set('Content-Type',artifact.contentType).send(artifact.body);
  });
  app.post('/p/:token/events', async (request, response) => {
    if (!sameOrigin(request)) return response.status(403).json({ error: 'Origin denied' });
    const event = request.body?.event ?? request.body?.type;
    const event_id = request.body?.event_id ?? randomUUID();
    if (!['demo_started', 'demo_completed', 'demo_reset'].includes(event) || typeof event_id !== 'string' || !/^[A-Za-z0-9_-]{8,128}$/.test(event_id)) return response.status(400).json({ error: 'Invalid demo event' });
    await service.trackDemo(request.params.token, { event, event_id }); response.status(202).json({ recorded: true, event_id });
  });
  const optOutPaths = ['/u/:token', '/unsubscribe/:token', '/optout/:token'];
  app.get(optOutPaths, (request, response) => response.type('html').send(messagePage('연락 수신 중지', `<p>아래 버튼을 누르면 이 연락처로 보내는 후속 연락을 중지합니다.</p><form method="post" action="/unsubscribe/${request.params.token}"><button type="submit">수신 중지</button></form>`)));
  app.post(optOutPaths, async (request, response) => {
    // RFC 8058 clients omit Origin; the opaque token itself grants this narrow operation.
    if (request.get('origin') && !sameOrigin(request)) return response.status(403).json({ error: 'Origin denied' });
    await service.optOut(request.params.token);
    response.type('html').send(messagePage('수신 중지 완료', '<p>후속 연락을 중지했습니다.</p>'));
  });
  app.use((request, response) => response.status(404).json({ error: 'Not found' }));
  app.use((error, request, response, next) => {
    if (response.headersSent) return next(error);
    const status = error.code==='NOT_FOUND'?404:error.code==='INVALID_INPUT'?400:Number.isInteger(error.status) && error.status >= 400 && error.status < 500 ? error.status : 500;
    response.status(status).json({ error: status === 404 ? 'Not found' : status === 500 ? 'Request failed' : 'Invalid request' });
  });
  return app;
}
