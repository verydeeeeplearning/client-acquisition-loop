import fs from 'node:fs/promises';
import path from 'node:path';
import dns from 'node:dns/promises';
import { BlockList, isIP } from 'node:net';
import { spawnSync } from 'node:child_process';
import { chromium } from 'playwright';

export const root = path.resolve(import.meta.dirname, '..');
export async function json(file, data) { await fs.writeFile(file, JSON.stringify(data, null, 2)); }
export const readJson = async file => JSON.parse(await fs.readFile(file, 'utf8'));
export function command(bin, args, options = {}) {
  const r = spawnSync(bin, args, { encoding: 'utf8', timeout: 180000, maxBuffer: 32e6, ...options });
  if (r.error || r.status !== 0) throw new Error(`${bin} failed (${r.status ?? r.error?.code}). Check installation, network and repository permissions.`);
  return r.stdout;
}
export function githubURL(raw) {
  const u = new URL(raw);
  if (u.protocol !== 'https:' || u.hostname !== 'github.com' || u.username || u.password || u.port || u.search || u.hash || !/^\/[\w.-]+\/[\w.-]+\/?$/.test(u.pathname)) throw new Error('Repository must be https://github.com/OWNER/REPO (no credentials, branch path or query).');
  return `https://github.com${u.pathname.replace(/\/$/, '').replace(/\.git$/, '')}`;
}
const blocked = new BlockList();
for (const [net, bits] of [['0.0.0.0',8],['10.0.0.0',8],['100.64.0.0',10],['127.0.0.0',8],['169.254.0.0',16],['172.16.0.0',12],['192.168.0.0',16],['192.0.0.0',24],['198.18.0.0',15],['224.0.0.0',4],['240.0.0.0',4]]) blocked.addSubnet(net,bits,'ipv4');
for (const [net,bits] of [['::',128],['::1',128],['fc00::',7],['fe80::',10],['ff00::',8]]) blocked.addSubnet(net,bits,'ipv6');
export function publicIP(ip) { return !blocked.check(ip, isIP(ip) === 6 ? 'ipv6' : 'ipv4'); }
export async function publicURL(raw) {
  const u = new URL(raw);
  if (!['https:','http:'].includes(u.protocol) || u.username || u.password || (u.port && !['80','443'].includes(u.port))) throw new Error('Public HTTP(S) website only; credentials and custom ports are blocked.');
  const host = u.hostname.replace(/^\[|\]$/g, '');
  if (host === 'localhost' || host.endsWith('.local') || host.endsWith('.localhost')) throw new Error('Local addresses are blocked.');
  const ips = isIP(host) ? [{address: host}] : await dns.lookup(host, { all: true });
  if (!ips.length || ips.some(x => !publicIP(x.address))) throw new Error('Private/reserved network address is blocked.');
  return u.href;
}
export function browser() { return chromium.launch({headless:true, ...(process.env.BROWSER_EXECUTABLE ? {executablePath:process.env.BROWSER_EXECUTABLE} : {})}); }
export function redact(text) {
  return text.replace(/-----BEGIN [^-]*PRIVATE KEY-----[\s\S]*?-----END [^-]*PRIVATE KEY-----/g,'[REDACTED PRIVATE KEY]')
    .replace(/\b(?:sk-[\w-]{16,}|gh[pousr]_[\w]{20,}|github_pat_[\w]{20,}|AKIA[A-Z0-9]{16})\b/g,'[REDACTED TOKEN]')
    .replace(/((?:api[_-]?key|secret|password|access[_-]?token)\s*[=:]\s*)["']?[^\s"',;]{8,}/gi,'$1[REDACTED]');
}
export const esc = value => String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function positiveEnv(name, fallback, max = 100000000) {
  const n = Number(process.env[name] ?? fallback);
  if (!Number.isInteger(n) || n < 1 || n > max) throw new Error(`Invalid ${name}`);
  return n;
}
