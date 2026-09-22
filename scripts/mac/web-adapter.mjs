/** Verify an already prepared public site. This adapter never promotes a deployment. */
export async function createWebAdapter({ config, fetcher = fetch, baseUrl = process.env.CAL_PUBLIC_BASE_URL ?? config?.cloud?.public_base_url, timeoutMs = 10000 } = {}) {
  if (!baseUrl) throw new Error('CAL_PUBLIC_BASE_URL or cloud.public_base_url is required');
  const base = new URL(baseUrl);
  if (base.protocol !== 'https:' && !(base.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(base.hostname))) throw new Error('Public web health requires HTTPS (HTTP is permitted only for localhost acceptance tests)');
  if (base.username || base.password || base.search || base.hash) throw new Error('Public base URL must not contain credentials, query, or fragment');
  const endpoint = new URL('/api/health', base).href;
  async function inspect(manifest, expectedSha) {
    const response = await fetcher(endpoint, { method: 'GET', redirect: 'error', signal: AbortSignal.timeout(timeoutMs), headers: { accept: 'application/json' } });
    if (!response.ok) throw new Error(`Web health unavailable: HTTP ${response.status}`);
    const health = await response.json();
    if (health.status !== 'ok' || typeof health.git_sha !== 'string' || !/^[a-f0-9]{40,64}$/.test(health.git_sha)) throw new Error('Web health lacks a healthy immutable Git identity');
    if (!Array.isArray(manifest.api_contract_versions) || manifest.api_contract_versions.length === 0 || !Array.isArray(health.api_contract_versions) || !manifest.api_contract_versions.every(version => health.api_contract_versions.includes(version))) throw new Error('Web API contract mismatch');
    const range = manifest.database_schema;
    if (!range || !Number.isInteger(range.min) || !Number.isInteger(range.max) || !Number.isInteger(health.database_schema) || health.database_schema < range.min || health.database_schema > range.max) throw new Error('Web database schema incompatible with worker');
    if (expectedSha && health.git_sha !== expectedSha) throw new Error('Web Git SHA differs from expected prepared deployment');
    if (!['fixture', 'dry_run', 'live'].includes(health.mode)) throw new Error('Web health mode is missing or invalid');
    if (config?.cloud?.expected_web_mode && health.mode !== config.cloud.expected_web_mode) throw new Error('Web mode mismatch');
    return { endpoint, git_sha: health.git_sha, api_contract_versions: health.api_contract_versions, database_schema: health.database_schema, mode: health.mode, verified_at: new Date().toISOString() };
  }
  return {
    async ensureCompatible(manifest, { previousManifest } = {}) {
      const evidence = await inspect(manifest, manifest.web_git_sha ?? config?.cloud?.expected_web_sha);
      if (previousManifest) await inspect(previousManifest, evidence.git_sha);
      return evidence;
    },
    async verify(evidence, manifest) {
      if (!evidence?.git_sha || evidence.endpoint !== endpoint) throw new Error('Saved web evidence is missing or belongs to another endpoint');
      return inspect(manifest, evidence.git_sha);
    }
  };
}
