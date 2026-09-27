// Stdio MCP server: JSON-RPC 2.0 messages, one per line. It answers initialize, ping,
// tools/list and tools/call only and declares no sampling, resources or prompts, so a
// client can reach nothing but the listed tools (system design v0.7, section 8.1).
// Tool failures come back as results with isError, which the model can read and fix.
import readline from 'node:readline';
import { safeError } from '../core/util.mjs';
import { validateJson } from './schema.mjs';

export const PROTOCOL_VERSIONS = Object.freeze(['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05']);
const ERRORS = { parse: -32700, request: -32600, method: -32601, params: -32602, internal: -32603, uninitialized: -32002 };

const failure = (id, code, message) => ({ jsonrpc: '2.0', id: id ?? null, error: { code, message } });
const toolResult = value => ({ content: [{ type: 'text', text: JSON.stringify(value) }], structuredContent: value });
const toolError = error => {
  const value = { error: { code: error.code ?? 'TOOL_FAILED', message: safeError(error), ...(Array.isArray(error.details) ? { details: error.details.slice(0, 30) } : {}) } };
  return { content: [{ type: 'text', text: JSON.stringify(value) }], structuredContent: value, isError: true };
};

// tools: [{name, title, description, inputSchema, annotations, handler(args)}]
export function createMcpServer({ name, version, instructions, tools, log = () => {} }) {
  const byName = new Map(tools.map(tool => [tool.name, tool]));
  let initialized = false;

  async function callTool(params) {
    const tool = byName.get(params?.name);
    if (!tool) return { error: [ERRORS.params, `Unknown tool: ${params?.name}`] };
    const args = params.arguments ?? {};
    const problems = validateJson(tool.inputSchema, args, 'arguments');
    if (problems.length) return { result: toolError(Object.assign(new Error(`Invalid arguments for ${tool.name}: ${problems.slice(0, 3).map(problem => `${problem.path} ${problem.message}`).join('; ')}`), { code: 'INVALID_ARGUMENTS', details: problems })) };
    try { return { result: toolResult(await tool.handler(args)) }; }
    catch (error) {
      log(`${tool.name} failed: ${error.code ?? ''} ${safeError(error)}`);
      return { result: toolError(error) };
    }
  }

  // Returns the response for one message, or null for notifications.
  async function handle(message) {
    if (!message || typeof message !== 'object' || Array.isArray(message) || message.jsonrpc !== '2.0' || typeof message.method !== 'string') {
      return failure(message?.id, ERRORS.request, 'Invalid JSON-RPC request');
    }
    const { id, method, params } = message;
    const notification = !Object.hasOwn(message, 'id');
    if (notification) {
      if (method === 'notifications/initialized') initialized = true;
      return null;
    }
    if (method === 'initialize') {
      const requested = params?.protocolVersion;
      initialized = true;
      return { jsonrpc: '2.0', id, result: {
        protocolVersion: PROTOCOL_VERSIONS.includes(requested) ? requested : PROTOCOL_VERSIONS[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name, version },
        ...(instructions ? { instructions } : {}),
      } };
    }
    if (method === 'ping') return { jsonrpc: '2.0', id, result: {} };
    if (!['tools/list', 'tools/call'].includes(method)) return failure(id, ERRORS.method, `Method not found: ${method}`);
    if (!initialized) return failure(id, ERRORS.uninitialized, 'Server not initialized');
    if (method === 'tools/list') {
      return { jsonrpc: '2.0', id, result: { tools: tools.map(({ name: toolName, title, description, inputSchema, annotations }) => ({ name: toolName, title, description, inputSchema, ...(annotations ? { annotations } : {}) })) } };
    }
    const outcome = await callTool(params);
    return outcome.error ? failure(id, ...outcome.error) : { jsonrpc: '2.0', id, result: outcome.result };
  }

  async function handleLine(line) {
    let message;
    try { message = JSON.parse(line); }
    catch { return failure(null, ERRORS.parse, 'Parse error'); }
    try { return await handle(message); }
    catch (error) {
      log(`internal error: ${safeError(error)}`);
      return failure(message?.id, ERRORS.internal, 'Internal error');
    }
  }

  // Reads requests until input ends. Requests run concurrently; each response is one
  // line written when its request finishes. stdout must carry nothing else.
  async function serve({ input = process.stdin, output = process.stdout } = {}) {
    const lines = readline.createInterface({ input, crlfDelay: Infinity });
    const pending = new Set();
    for await (const line of lines) {
      if (!line.trim()) continue;
      const task = handleLine(line)
        .then(response => { if (response) output.write(`${JSON.stringify(response)}\n`); })
        .catch(error => log(`write failed: ${safeError(error)}`));
      pending.add(task);
      task.then(() => pending.delete(task));
    }
    await Promise.allSettled([...pending]);
  }

  return { handle, handleLine, serve };
}
