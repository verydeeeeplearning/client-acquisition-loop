import { assert, object, requireValue, requestJson, boundedBytes } from './common.mjs';
const structured = value => typeof value === 'string' || (value !== null && typeof value === 'object');
const probability = value => Number.isFinite(value) && value >= 0 && value <= 1;
const sameKeys = (a, b) => Object.keys(a).sort().join('\0') === Object.keys(b).sort().join('\0');
export class JevClient {
  constructor({ apiKey, fetcher = fetch, model = 'jev-1.13.0', timeoutMs = 15000, maxBytes = 1024 * 1024 } = {}) {
    this.apiKey = requireValue(apiKey, 'TypeSafe API key');
    assert(/^jev-\d+\.\d+\.\d+$/.test(model), 'A pinned JEV model version is required');
    Object.assign(this, { fetcher, model, timeoutMs, maxBytes });
  }
  async decide({ state, questions, signal }) {
    this.lastUsage = null;
    assert(structured(state) && object(questions) && Object.keys(questions).length > 0, 'Invalid JEV state/questions');
    for (const q of Object.values(questions)) {
      assert(object(q) && ['noul', 'choice', 'score'].includes(q.type) && structured(q.instructions), 'Invalid typed question');
      if (q.type === 'choice') assert(object(q.criteria) && Object.keys(q.criteria).length >= 1 && Object.keys(q.criteria).length <= 255 && Object.values(q.criteria).every(v => v === null || structured(v)), 'Invalid choice criteria');
      if (q.type === 'score') assert(Array.isArray(q.criteria) && q.criteria.length >= 2 && q.criteria.length <= 10 && q.criteria.every(structured), 'Invalid score criteria');
      if (q.type === 'noul' && q.criteria !== undefined) assert(object(q.criteria) && Object.entries(q.criteria).every(([k, v]) => ['true', 'false'].includes(k) && structured(v)), 'Invalid noul criteria');
    }
    const body = JSON.stringify({ state, questions, model: this.model }); boundedBytes(body, this.maxBytes);
    const result = await requestJson(this.fetcher, 'https://api.typesafe.ai/v1/systemone', { method: 'POST', headers: { Authorization: `Bearer ${this.apiKey}`, 'Content-Type': 'application/json' }, body }, { ...this, signal });
    assert(result.model === this.model && object(result.answers) && sameKeys(result.answers, questions), 'JEV response model/answer mismatch');
    assert(object(result.usage) && ['input_tokens', 'output_tokens'].every(k => Number.isInteger(result.usage[k]) && result.usage[k] >= 0), 'Invalid JEV usage');
    for (const [id, q] of Object.entries(questions)) {
      const a = result.answers[id]; assert(object(a) && a.type === q.type, 'JEV answer type mismatch');
      if (q.type === 'noul') { assert(probability(a.noul), 'Invalid noul answer'); continue; }
      const keys = q.type === 'choice' ? q.criteria : Object.fromEntries(q.criteria.map((_, i) => [String(i), true]));
      assert(probability(a.confidence) && object(a.probabilities) && sameKeys(a.probabilities, keys) && Object.values(a.probabilities).every(probability), 'Invalid JEV distribution');
      assert(Math.abs(Object.values(a.probabilities).reduce((x, y) => x + y, 0) - 1) <= 0.001, 'JEV probabilities must sum to one');
      if (q.type === 'choice') assert(Object.hasOwn(q.criteria, a.choice), 'Unknown JEV choice');
      else assert(Number.isFinite(a.score) && a.score >= 0 && a.score <= q.criteria.length - 1 && object(a.legend) && sameKeys(a.legend, keys) && Object.values(a.legend).every(v => typeof v === 'string'), 'Invalid JEV score');
    }
    this.lastUsage = result.usage;
    return result;
  }
}
