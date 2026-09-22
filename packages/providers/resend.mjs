import { createHmac, timingSafeEqual } from 'node:crypto';
import { ProviderError, assert, object, requireValue, requestJson, boundedBytes } from './common.mjs';
export class ResendProvider {
  constructor({ apiKey, fetcher = fetch, timeoutMs = 15000, maxBytes = 1024 * 1024, clock = () => new Date() } = {}) {
    this.apiKey = requireValue(apiKey, 'Resend API key'); Object.assign(this, { fetcher, timeoutMs, maxBytes, clock });
  }
  async send({ to, from, subject, html, text, replyTo, idempotencyKey, signal, headers = {}, tags }) {
    for (const [name, value] of Object.entries({ from, subject, html, text, idempotencyKey })) requireValue(value, name);
    assert(idempotencyKey.length <= 256 && !/[\r\n]/.test(idempotencyKey), 'Invalid idempotency key');
    const recipients = Array.isArray(to) ? to : [to];
    assert(recipients.length > 0 && recipients.length <= 50 && recipients.every(v => typeof v === 'string' && /^[^\s@]+@[^\s@]+$/.test(v)), 'Invalid recipients');
    assert(!/[\r\n]/.test(from + subject + (replyTo ?? '')), 'Invalid message headers');
    assert(object(headers) && Object.entries(headers).every(([k, v]) => /^[A-Za-z0-9-]+$/.test(k) && typeof v === 'string' && !/[\r\n]/.test(v)), 'Invalid custom email headers');
    if (tags !== undefined) assert(Array.isArray(tags) && tags.every(tag => object(tag) && ['name', 'value'].every(k => typeof tag[k] === 'string' && /^[A-Za-z0-9_-]{1,256}$/.test(tag[k]))), 'Invalid email tags');
    const body = JSON.stringify({ from, to: recipients, subject, html, text, headers, ...(tags ? { tags: tags.map(({ name, value }) => ({ name, value })) } : {}), ...(replyTo ? { reply_to: replyTo } : {}) }); boundedBytes(body, this.maxBytes);
    signal?.throwIfAborted();
    try {
      const data = await requestJson(this.fetcher, 'https://api.resend.com/emails', { method: 'POST', headers: { Authorization: `Bearer ${this.apiKey}`, 'Content-Type': 'application/json', 'Idempotency-Key': idempotencyKey }, body }, { ...this, signal });
      requireValue(data.id, 'Resend response id');
      return { status: 'accepted', provider_id: data.id, accepted_at: this.clock().toISOString() };
    } catch (cause) {
      // 409 may describe an earlier in-flight request. A timeout/5xx/invalid success body may follow acceptance.
      const definite = [400, 401, 403, 404, 405, 413, 422, 429].includes(cause.status);
      throw new ProviderError('Resend send failed', { cause, status: cause.status, certainty: definite ? 'not_accepted' : 'unknown', retryable: definite && cause.status === 429 });
    }
  }
  async lookup(providerId, { signal } = {}) {
    assert(typeof providerId === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(providerId), 'Invalid provider ID');
    const data = await requestJson(this.fetcher, `https://api.resend.com/emails/${providerId}`, { headers: { Authorization: `Bearer ${this.apiKey}` } }, { ...this, signal });
    assert(data.id === providerId && typeof data.last_event === 'string', 'Invalid Resend lookup response');
    return { provider_id: data.id, status: data.last_event, created_at: data.created_at, raw: data };
  }
  async getReceivedEmail(providerId, { signal } = {}) {
    assert(typeof providerId === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(providerId), 'Invalid provider ID');
    const data = await requestJson(this.fetcher, `https://api.resend.com/emails/receiving/${providerId}`, { headers: { Authorization: `Bearer ${this.apiKey}` } }, { ...this, signal });
    assert(data.id === providerId && Array.isArray(data.to) && typeof data.from === 'string', 'Invalid received email');
    return data;
  }
  async listReceived({ after, limit = 100, signal } = {}) {
    assert(Number.isInteger(limit) && limit >= 1 && limit <= 100, 'Received email limit must be 1..100');
    if (after !== undefined) assert(typeof after === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(after), 'Invalid received email cursor');
    const query = new URLSearchParams({ limit: String(limit), ...(after ? { after } : {}) });
    const result = await requestJson(this.fetcher, `https://api.resend.com/emails/receiving?${query}`, { method: 'GET', headers: { Authorization: `Bearer ${this.apiKey}` } }, { ...this, signal });
    assert(object(result) && result.object === 'list' && typeof result.has_more === 'boolean' && Array.isArray(result.data) && result.data.length <= limit, 'Invalid received email list');
    assert(!result.has_more || result.data.length > 0, 'Received email cursor cannot advance');
    for (const item of result.data) assert(object(item) && typeof item.id === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(item.id) && Array.isArray(item.to) && item.to.every(v => typeof v === 'string') && typeof item.from === 'string' && typeof item.subject === 'string' && typeof item.created_at === 'string' && Number.isFinite(Date.parse(item.created_at)), 'Invalid received email list item');
    assert(new Set(result.data.map(item => item.id)).size === result.data.length && !result.data.some(item => item.id === after), 'Received email cursor repeated');
    return { data: result.data, has_more: result.has_more };
  }
}
export function verifyWebhook({ rawBody, headers, secret, now = Date.now() }) {
  requireValue(secret, 'Webhook secret');
  assert(/^whsec_[A-Za-z0-9+/]+={0,2}$/.test(secret), 'Invalid webhook secret');
  const get = name => headers instanceof Headers ? headers.get(name) : Object.entries(headers ?? {}).find(([key]) => key.toLowerCase() === name)?.[1];
  const id = get('svix-id'), timestamp = get('svix-timestamp'), signatures = get('svix-signature');
  assert(typeof id === 'string' && /^[A-Za-z0-9_-]{1,256}$/.test(id) && typeof timestamp === 'string' && /^\d{1,12}$/.test(timestamp) && typeof signatures === 'string' && signatures.length < 4096, 'Missing/invalid webhook headers');
  const time = now instanceof Date ? now.getTime() : now;
  assert(Number.isFinite(time) && Math.abs(time / 1000 - Number(timestamp)) <= 300, 'Stale webhook timestamp');
  const bytes = boundedBytes(rawBody, 1024 * 1024);
  const expected = createHmac('sha256', Buffer.from(secret.slice(6), 'base64')).update(`${id}.${timestamp}.`).update(bytes).digest();
  const valid = signatures.split(' ').some(part => {
    const [version, value] = part.split(','); if (version !== 'v1' || !value || !/^[A-Za-z0-9+/]+={0,2}$/.test(value)) return false;
    const actual = Buffer.from(value, 'base64'); return actual.length === expected.length && timingSafeEqual(actual, expected);
  });
  assert(valid, 'Invalid webhook signature');
  const event = JSON.parse(bytes.toString('utf8'));
  assert(object(event) && typeof event.type === 'string' && object(event.data), 'Invalid webhook event');
  return { ...event, provider_event_id: id };
}
