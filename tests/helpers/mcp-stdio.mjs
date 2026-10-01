import { spawn } from 'node:child_process';
import readline from 'node:readline';

// One real child, finite observations, and explicit shutdown. A request timeout does not restart the server.
export function startMcpStdio({ args, cwd, env = process.env, timeoutMs = 60000, command = process.execPath }) {
  const child = spawn(command, args, { cwd, env, stdio: ['pipe', 'pipe', 'pipe'] });
  const pending = new Map(), trace = [], stray = [];
  let id = 0, stderr = '', fatal, terminal = false;
  const rejectPending = error => { for (const waiter of pending.values()) { clearTimeout(waiter.timer); waiter.reject(error); } pending.clear(); };
  child.stderr.on('data', chunk => { stderr = (stderr + chunk).slice(-16000); });
  child.on('error', error => { fatal = error; rejectPending(error); });
  child.stdin.on('error', error => { fatal = error; rejectPending(error); });
  const lines = readline.createInterface({ input: child.stdout });
  lines.on('line', line => {
    if (!line.trim()) return;
    let response;
    try { response = JSON.parse(line); if (response.jsonrpc !== '2.0') throw new Error('Not JSON-RPC'); }
    catch { stray.push(line); fatal = Object.assign(new Error('MCP stdout contains non-protocol output'), { code: 'STDIO_PROTOCOL' }); rejectPending(fatal); return; }
    const waiter = pending.get(response.id);
    if (!waiter) return;
    clearTimeout(waiter.timer); pending.delete(response.id);
    waiter.record.response = response; waiter.record.finished_at = new Date().toISOString();
    waiter.resolve(response);
  });
  const closed = new Promise(resolve => child.once('close', (code, signal) => {
    terminal = true; lines.close();
    rejectPending(Object.assign(new Error(`MCP child closed (${code ?? signal})`), { code: 'STDIO_CLOSED' }));
    resolve({ code, signal });
  }));
  const request = (method, params) => {
    if (fatal || terminal) return Promise.reject(fatal ?? Object.assign(new Error('MCP is closed'), { code: 'STDIO_CLOSED' }));
    const request = { jsonrpc: '2.0', id: ++id, method, ...(params ? { params } : {}) };
    const record = { request, started_at: new Date().toISOString() }; trace.push(record);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { pending.delete(request.id); record.observation_timeout = true; reject(Object.assign(new Error(`MCP observation timed out: ${method}`), { code: 'STDIO_TIMEOUT', pid: child.pid })); }, timeoutMs);
      pending.set(request.id, { resolve, reject, timer, record });
      child.stdin.write(JSON.stringify(request) + '\n');
    });
  };
  const tool = async (name, args = {}) => {
    const response = await request('tools/call', { name, arguments: args });
    if (response.error) throw Object.assign(new Error(response.error.message), { code: 'RPC_ERROR', rpc_code: response.error.code });
    const value = response.result?.structuredContent;
    if (!value || response.result.isError) throw Object.assign(new Error(value?.error?.message ?? 'Missing tool result'), { code: value?.error?.code ?? 'INVALID_TOOL_RESULT', details: value?.error?.details });
    return value;
  };
  async function close() {
    if (terminal) return closed;
    child.stdin.end();
    let timer;
    try {
      const result = await Promise.race([closed, new Promise(resolve => { timer = setTimeout(() => resolve(null), 5000); })]);
      if (result) return result;
    } finally { clearTimeout(timer); }
    child.kill();
    try { return await Promise.race([closed, new Promise((_, reject) => { timer = setTimeout(() => reject(Object.assign(new Error('MCP child did not terminate'), { code: 'STDIO_SHUTDOWN' })), 5000); })]); }
    finally { clearTimeout(timer); }
  }
  return { child, launch: { command, args, cwd, pid: child.pid }, request, tool, trace, stray, closed, close, stderr: () => stderr, initialize: () => request('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'cal-stdio-verifier', version: '0.8' } }) };
}
