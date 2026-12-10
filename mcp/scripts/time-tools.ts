// Times the read-only tools over stdio and prints the numbers. Calls only read tools.
//   KNITTING_AGENT_API_KEY=<key> node scripts/time-tools.ts
import { spawn } from 'node:child_process';
import { performance } from 'node:perf_hooks';

const child = spawn('node', ['src/main.ts'], { stdio: ['pipe', 'pipe', 'ignore'], env: process.env });
const waiting = new Map<number, (message: any) => void>();
let buffer = '';

child.stdout.on('data', (chunk) => {
  buffer += chunk;
  for (let i = buffer.indexOf('\n'); i >= 0; i = buffer.indexOf('\n')) {
    const line = buffer.slice(0, i);

    buffer = buffer.slice(i + 1);
    if (!line.trim()) continue;

    const message = JSON.parse(line);

    waiting.get(message.id)?.(message);
  }
});

let nextId = 1;
const request = (method: string, params: object = {}) =>
  new Promise<any>((resolve) => {
    const id = nextId++;

    waiting.set(id, resolve);
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
  });

const timed = async (label: string, method: string, params?: object) => {
  const start = performance.now();
  const reply = await request(method, params);
  const ms = Math.round(performance.now() - start);
  const failed = reply.error || reply.result?.isError;

  console.log(`${label.padEnd(28)} ${String(ms).padStart(6)} ms ${failed ? ' (returned an error)' : ''}`);

  return { reply, ms };
};

await request('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'timing', version: '1' } });
child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })}\n`);

const list = await timed('tools/list', 'tools/list');

console.log(`tools listed: ${list.reply.result.tools.length}`);

const runs = Number(process.env.RUNS ?? 10);
const times: number[] = [];

for (let i = 0; i < runs; i++) {
  times.push((await timed(`search_companies #${i + 1}`, 'tools/call', { name: 'search_companies', arguments: { limit: 25 } })).ms);
}
await timed('get_budget_status', 'tools/call', { name: 'get_budget_status', arguments: {} });

times.sort((a, b) => a - b);
console.log(`\nsearch_companies over ${runs} runs: median ${times[Math.floor(runs / 2)]} ms, slowest ${times[runs - 1]} ms`);
child.stdin.end();
