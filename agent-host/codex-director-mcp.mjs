import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

const maxMessageBytes = 256 << 10;
const maxResponseBytes = 12 << 20;

export function validateDirectorArguments(value, schema, depth = 0) {
  if (depth > 20 || !schema || typeof schema !== 'object') return false;
  if (schema.anyOf && !schema.anyOf.some(option => validateDirectorArguments(value, option, depth + 1))) return false;
  if (schema.oneOf && schema.oneOf.filter(option => validateDirectorArguments(value, option, depth + 1)).length !== 1) return false;
  if (schema.enum && !schema.enum.some(option => JSON.stringify(option) === JSON.stringify(value))) return false;
  if (Object.hasOwn(schema, 'const') && JSON.stringify(value) !== JSON.stringify(schema.const)) return false;
  const types = Array.isArray(schema.type) ? schema.type : schema.type ? [schema.type] : [];
  if (types.length && !types.some(type => type === 'null' ? value === null
    : type === 'array' ? Array.isArray(value) : type === 'object' ? value !== null && typeof value === 'object' && !Array.isArray(value)
      : type === 'integer' ? Number.isInteger(value) : type === 'number' ? typeof value === 'number' && Number.isFinite(value) : typeof value === type)) return false;
  if (typeof value === 'number' && (schema.minimum !== undefined && value < schema.minimum || schema.maximum !== undefined && value > schema.maximum)) return false;
  if (typeof value === 'string' && (schema.minLength !== undefined && value.length < schema.minLength
    || schema.maxLength !== undefined && value.length > schema.maxLength || schema.pattern && !new RegExp(schema.pattern, 'u').test(value))) return false;
  if (Array.isArray(value)) {
    if (schema.minItems !== undefined && value.length < schema.minItems || schema.maxItems !== undefined && value.length > schema.maxItems) return false;
    if (schema.items && !value.every(item => validateDirectorArguments(item, schema.items, depth + 1))) return false;
  } else if (value !== null && typeof value === 'object') {
    if ((schema.required || []).some(key => !Object.hasOwn(value, key))) return false;
    for (const [key, item] of Object.entries(value)) {
      if (['__proto__', 'constructor', 'prototype'].includes(key)) return false;
      const child = schema.properties?.[key];
      if (!child && schema.additionalProperties === false) return false;
      if (child && !validateDirectorArguments(item, child, depth + 1)) return false;
    }
  }
  return true;
}

export async function serveDirectorMCP({ endpoint, token, scopeId, reportInitialize = false,
  input = process.stdin, output = process.stdout, fetchImpl = fetch }) {
  const address = new URL(endpoint);
  if (address.protocol !== 'http:' || address.hostname !== '127.0.0.1' || address.pathname !== '/mcp' || !token || !scopeId) {
    throw new Error('Invalid director MCP relay');
  }
  const reader = createInterface({ input, crlfDelay: Infinity });
  const send = value => output.write(JSON.stringify({ jsonrpc: '2.0', ...value }) + '\n');
  const request = async (method, params, timeoutMs = 450_000) => {
    const response = await fetchImpl(endpoint, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ scopeId, method, params }), signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) throw new Error(`Director relay refused request (${response.status})`);
    const result = await response.text();
    if (Buffer.byteLength(result) > maxResponseBytes) throw new Error('Director tool response too large');
    return JSON.parse(result);
  };
  for await (const line of reader) {
    let message;
    try {
      if (Buffer.byteLength(line) > maxMessageBytes) throw new Error('MCP request too large');
      message = JSON.parse(line);
      if (message.jsonrpc !== '2.0') throw new Error('Invalid MCP version');
      if (!Object.hasOwn(message, 'id')) continue;
      let result;
      if (message.method === 'initialize') {
        if (reportInitialize) void request('initialize', {}, 1000).catch(() => {});
        result = { protocolVersion: message.params?.protocolVersion || '2024-11-05', capabilities: { tools: {} },
          serverInfo: { name: 'mengyang-director', version: '1.0.0' } };
      } else if (message.method === 'ping') result = {};
      else if (message.method === 'tools/list' || message.method === 'tools/call') result = await request(message.method, message.params || {});
      else {
        send({ id: message.id, error: { code: -32601, message: 'Method unavailable' } });
        continue;
      }
      send({ id: message.id, result });
    } catch (error) {
      if (message && Object.hasOwn(message, 'id')) send({ id: message.id, error: { code: -32603, message: String(error.message).slice(0, 240) } });
    }
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  serveDirectorMCP({ endpoint: process.env.MENGYANG_DIRECTOR_MCP_ENDPOINT, token: process.env.MENGYANG_DIRECTOR_MCP_TOKEN,
    scopeId: process.env.MENGYANG_DIRECTOR_MCP_SCOPE, reportInitialize: process.env.MENGYANG_DIRECTOR_MCP_STARTUP_REPORT === '1' })
    .catch(() => { process.exitCode = 1; });
}
