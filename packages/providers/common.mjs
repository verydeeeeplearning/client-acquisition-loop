export class ProviderError extends Error {
  constructor(message, { certainty = 'not_accepted', retryable = false, status, cause } = {}) {
    super(message, { cause }); this.name = 'ProviderError'; Object.assign(this, { certainty, retryable, status });
  }
}
export function requireValue(value, name) {
  if (typeof value !== 'string' || !value.trim()) throw new ProviderError(`${name} is required`);
  return value;
}
export function assert(condition, message) { if (!condition) throw new ProviderError(message); }
export const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
export function boundedBytes(value, maxBytes) {
  assert(typeof value === 'string' || value instanceof Uint8Array, 'Body must be text or bytes');
  const body = Buffer.from(value); assert(body.length <= maxBytes, 'Body exceeds size limit'); return body;
}
export async function readBody(stream, maxBytes) {
  const chunks = []; let size = 0;
  for await (const chunk of stream) {
    const bytes = Buffer.from(chunk); size += bytes.length;
    assert(size <= maxBytes, 'Response exceeds size limit'); chunks.push(bytes);
  }
  return Buffer.concat(chunks);
}
export async function requestJson(fetcher, url, options, { timeoutMs = 15000, maxBytes = 1024 * 1024, signal } = {}) {
  const bounded = AbortSignal.timeout(timeoutMs);
  const combined = signal ? AbortSignal.any([signal, bounded]) : bounded;
  const response = await fetcher(url, { ...options, redirect: 'error', signal: combined });
  if (!response.ok) throw new ProviderError(`Provider HTTP ${response.status}`, { status: response.status });
  const bytes = response.body ? await readBody(response.body, maxBytes) : boundedBytes(await response.text(), maxBytes);
  return JSON.parse(bytes.toString('utf8'));
}
