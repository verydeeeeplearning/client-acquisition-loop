// Stdio MCP server for Hermes: mcp_servers.cal starts
//   node --env-file=<secrets> scripts/mcp-server.mjs --config <campaign.json>
// stdout carries protocol messages only; console output goes to stderr.
import { format } from 'node:util';
import { pathToFileURL } from 'node:url';
import { safeError, requireValue } from '../packages/core/util.mjs';

for (const method of ['log', 'info', 'debug', 'warn']) console[method] = (...args) => process.stderr.write(`${format(...args)}\n`);

function options(args) {
  const out = {};
  for (let index = 0; index < args.length; index++) {
    requireValue(args[index].startsWith('--'), `Unexpected argument: ${args[index]}`);
    const key = args[index].slice(2);
    out[key] = args[index + 1] && !args[index + 1].startsWith('--') ? args[++index] : true;
  }
  return out;
}

export async function main(argv = process.argv.slice(2), { env = process.env, input = process.stdin, output = process.stdout } = {}) {
  const opt = options(argv);
  // Loaded after console is redirected: the runtime and Orchard modules print progress.
  const { createServiceFromEnv } = await import('../packages/runtime/bootstrap.mjs');
  const { createCalMcpServer } = await import('../packages/mcp/index.mjs');
  const service = await createServiceFromEnv({ env, configPath: opt.config, releasePath: opt.release, accountsPath: opt.accounts, dataDir: opt['data-dir'] });
  try {
    const server = await createCalMcpServer({ db: service.db, config: service.config, dataDir: service.dataDir, env, log: message => process.stderr.write(`${message}\n`) });
    await server.serve({ input, output });
  } finally {
    await service.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => { process.stderr.write(`${safeError(error)}\n`); process.exitCode = 1; });
}
