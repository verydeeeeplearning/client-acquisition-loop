import test from 'node:test';
import assert from 'node:assert/strict';
import { startMcpStdio } from './helpers/mcp-stdio.mjs';

test('T32: a timeout observes the same live child and explicit close terminates it', async () => {
  const server = startMcpStdio({ args: ['-e', 'setInterval(()=>{},1000);process.stdin.resume();'], timeoutMs: 100 });
  try {
    await assert.rejects(server.request('ping'), { code: 'STDIO_TIMEOUT' });
    assert.equal(server.child.exitCode, null);
    assert.equal(server.trace.length, 1);
    assert.equal(server.trace[0].observation_timeout, true);
  } finally { await server.close(); }
  assert.equal(server.child.signalCode, 'SIGTERM');
});

test('T32: stdout contamination and early EOF fail pending requests without a second child', async () => {
  for (const [source, code] of [['process.stdin.once("data",()=>{console.log("stray output");process.exit(0);});', 'STDIO_PROTOCOL'], ['process.stdin.once("data",()=>process.exit(2));', 'STDIO_CLOSED']]) {
    const server = startMcpStdio({ args: ['-e', source], timeoutMs: 3000 });
    try { await assert.rejects(server.request('ping'), { code }); }
    finally { await server.close(); }
    assert.equal(server.trace.length, 1);
  }
});
