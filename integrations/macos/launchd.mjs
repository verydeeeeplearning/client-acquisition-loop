import * as fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { run, readJson, requireMac } from '../../scripts/mac/deployment.mjs';

const escapeXml = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&apos;');
export function renderPlist({ label, node, launcher, config, root }) {
  if (!/^local\.clientacquisition\.[a-z0-9.-]+$/.test(label)) throw new Error('Refusing unowned service label');
  const args = [node, launcher, '--config', config];
  return `<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd"><plist version="1.0"><dict><key>Label</key><string>${escapeXml(label)}</string><key>ProgramArguments</key><array>${args.map(arg => `<string>${escapeXml(arg)}</string>`).join('')}</array><key>RunAtLoad</key><true/><key>KeepAlive</key><true/><key>StandardOutPath</key><string>${escapeXml(path.join(root, 'logs', 'worker.log'))}</string><key>StandardErrorPath</key><string>${escapeXml(path.join(root, 'logs', 'worker-error.log'))}</string></dict></plist>\n`;
}
export class LaunchdService {
  constructor({ root, config, node = process.execPath, launcher, label = 'local.clientacquisition.worker', runner = run, uid = process.getuid?.(), platform = process.platform, arch = process.arch, home = os.homedir(), sleep = ms => new Promise(resolve => setTimeout(resolve, ms)) }) {
    Object.assign(this, { root, config, node, launcher, label, runner, uid, platform, arch, sleep });
    this.plist = path.join(home, 'Library', 'LaunchAgents', `${label}.plist`);
    this.target = `gui/${uid}/${label}`;
    renderPlist(this); // Validate ownership before any launchctl command.
  }
  async setup() {
    requireMac(this.platform, this.arch);
    await fs.mkdir(path.dirname(this.plist), { recursive: true });
    await fs.mkdir(path.join(this.root, 'logs'), { recursive: true });
    const content = renderPlist(this);
    try { if (await fs.readFile(this.plist, 'utf8') !== content) throw new Error('Existing launchd definition differs; inspect ownership before replacement'); }
    catch (e) { if (e.code !== 'ENOENT') throw e; await fs.writeFile(this.plist, content, { mode: 0o600 }); }
    await this.runner('/usr/bin/plutil', ['-lint', this.plist]);
    return { plist: this.plist, registered: false };
  }
  async status() {
    try { const text = await this.runner('/bin/launchctl', ['print', this.target]); return { loaded: true, pid: Number(text.match(/\bpid = (\d+)/)?.[1]) || null }; }
    catch (error) { if (/could not find service|service not found/i.test(`${error.stderr} ${error.message}`)) return { loaded: false, pid: null }; throw error; }
  }
  async stop() {
    requireMac(this.platform, this.arch);
    const previous = await this.status();
    if (previous.loaded) await this.runner('/bin/launchctl', ['bootout', this.target]);
    for (let i = 0; i < 100; i++) {
      let running = false;
      if (previous.pid) { try { await this.runner('/bin/ps', ['-p', String(previous.pid), '-o', 'pid=']); running = true; } catch (e) { if (e.code !== 1) throw e; } }
      if (!(await this.status()).loaded && !running) return previous;
      await this.sleep(100);
    }
    throw new Error('Owned worker termination was not confirmed');
  }
  async start() {
    requireMac(this.platform, this.arch);
    await fs.rm(path.join(this.root, 'state', 'worker-evidence.json'), { force: true });
    await this.runner('/bin/launchctl', ['bootstrap', `gui/${this.uid}`, this.plist]);
    await this.runner('/bin/launchctl', ['kickstart', this.target]);
  }
  async verify(release, sha) {
    for (let i = 0; i < 100; i++) {
      const status = await this.status();
      let evidence;
      try { evidence = await readJson(path.join(this.root, 'state', 'worker-evidence.json')); } catch (e) { if (e.code !== 'ENOENT') throw e; }
      if (evidence && status.loaded && status.pid === evidence.pid && evidence.sha === sha && evidence.release === release && evidence.startedAt) return evidence;
      await this.sleep(100);
    }
    throw new Error('Worker PID/SHA/release evidence missing or mismatched');
  }
}
