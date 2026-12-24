// From the project root: node --import tsx scripts/gemini-check.ts --live
// Only use --live with a verified free-tier Gemini project and a development database.
import 'dotenv/config';
import { once } from 'node:events';
import { GoogleGenAI, FunctionCallingConfigMode } from '@google/genai';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { z } from 'zod';

const validModel = /^gemini-[a-z0-9._-]+$/i;
const toolName = 'search_restaurants';
const dishName = 'Mysore Masala Dosa';
const querySchema = z.object({ query: z.literal(dishName) }).strict();
const dish = z.object({
  id: z.string(), name: z.string(), price: z.number(),
  veg_type: z.string(), allergens: z.array(z.string())
});
let stage = 'configuration';
let attempts = 0;
const start = Date.now();

async function check() {
  const apiKey = process.env.GEMINI_API_KEY?.trim() || process.env.GOOGLE_API_KEY?.trim();
  const model = process.env.GEMINI_MODEL?.trim();
  const jwt = process.env.JWT_SECRET?.trim();
  const flags = {
    googleKeyPresent: Boolean(apiKey),
    modelConfigured: !!model && validModel.test(model),
    databaseConfigured: !!process.env.DATABASE_URL && !process.env.DATABASE_URL.includes('USER:PASSWORD@'),
    jwtConfigured: !!jwt && jwt !== 'replace-with-a-long-random-secret',
    noConflictingKey: !process.env.GOOGLE_API_KEY || process.env.GOOGLE_API_KEY.trim() === apiKey
  };
  console.log('Configuration', flags);
  if (!apiKey || !model || !Object.values(flags).every(Boolean)) {
    throw new Error('configuration');
  }
  if (!process.argv.includes('--live')) {
    console.log('Configuration only. No database or Gemini requests.');
    return;
  }

  // Import the current app without starting its usual public listener.
  stage = 'local server startup';
  process.env.NODE_ENV = 'test';
  const { app } = await import('../src/server-pg.js');
  const { closeDatabase } = await import('../src/db.js');
  const server = app.listen(0, '127.0.0.1');
  const client = new Client({ name: 'twiggy-gemini-check', version: '1.0.0' });
  let base = '';
  let token = '';
  try {
    await once(server, 'listening');
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('listen');
    base = 'http://127.0.0.1:' + address.port;
    stage = 'database and seed readiness';
    const ready = await fetch(base + '/api/ready', { signal: AbortSignal.timeout(20000) });
    if (!ready.ok || !(await ready.json()).ok) throw new Error('seed');

    stage = 'test profile';
    const profile = await fetch(base + '/api/eval/token', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ diet: 'veg', allergens: ['peanut'], city: 'Bengaluru', budget: 500 }),
      signal: AbortSignal.timeout(15000)
    });
    if (!profile.ok) throw new Error('profile');
    token = z.object({ token: z.string().min(1) }).parse(await profile.json()).token;

    stage = 'MCP discovery';
    await client.connect(new StreamableHTTPClientTransport(new URL(base + '/mcp'), {
      requestInit: { headers: { Authorization: 'Bearer ' + token } }
    }));
    const { tools } = await client.listTools();
    const tool = tools.find(t => t.name === toolName);
    if (!tool?.inputSchema.properties?.query) throw new Error('tool missing');
    console.log('Database ready. Authenticated MCP search discovered.');

    // Project the real tool to the single safe argument this test needs.
    stage = 'Gemini request';
    const ai = new GoogleGenAI({
      apiKey, vertexai: false,
      httpOptions: {
        baseUrl: 'https://generativelanguage.googleapis.com',
        timeout: 30000, retryOptions: { attempts: 1 }
      }
    });
    attempts++;
    const reply = await ai.models.generateContent({
      model, contents: 'Search for the dish "' + dishName + '". Use its exact name as query.',
      config: {
        maxOutputTokens: 512,
        tools: [{ functionDeclarations: [{
          name: tool.name, description: 'Search the food catalogue by dish name.',
          parametersJsonSchema: {
            type: 'object', properties: { query: { type: 'string', enum: [dishName] } },
            required: ['query']
          }
        }] }],
        toolConfig: { functionCallingConfig: {
          mode: FunctionCallingConfigMode.ANY, allowedFunctionNames: [toolName]
        } }
      }
    });
    console.log('Gemini responded. Total tokens reported:', reply.usageMetadata?.totalTokenCount ?? 'unknown');
    stage = 'Gemini tool selection';
    const calls = reply.functionCalls ?? [];
    if (calls.length !== 1 || calls[0].name !== toolName) throw new Error('unexpected tool');
    const args = querySchema.parse(calls[0].args);
    stage = 'MCP search';
    const result = await client.callTool({ name: toolName, arguments: args }, undefined, { timeout: 15000 });
    if (result.isError) throw new Error('tool error');
    const { result: rows } = z.object({ result: z.array(dish).min(1) }).parse(result.structuredContent);
    if (!rows.some(d => d.id === 'D0001' && d.name === dishName && d.price === 343) ||
        rows.some(d => d.veg_type !== 'veg' || d.allergens.includes('peanut'))) {
      throw new Error('unexpected catalogue result');
    }
    console.log('PASS: Gemini requested search_restaurants and authenticated MCP returned D0001 at INR 343.');
  } finally {
    await client.close().catch(() => {});
    if (token) {
      const logout = await fetch(base + '/api/auth/logout', {
        method: 'POST', headers: { Authorization: 'Bearer ' + token }, signal: AbortSignal.timeout(5000)
      }).catch(() => null);
      if (!logout?.ok) console.warn('Test session logout could not be confirmed.');
    }
    server.close();
    server.closeAllConnections();
    await closeDatabase();
  }
}

try {
  await check();
} catch (error) {
  // Never print exception bodies, connection strings or request headers.
  const status = (error as { status?: unknown })?.status;
  const code = typeof status === 'number' ? status : undefined;
  console.error('FAIL at', stage, code ? 'HTTP ' + code : '');
  if (code === 429) console.error('Rate limit or quota reached. Check AI Studio before retrying.');
  if (code === 403 || code === 401) console.error('Check project access and API key restrictions privately.');
  if (code === 404) console.error('Check model availability in this project.');
  process.exitCode = 1;
} finally {
  console.log('Gemini SDK calls:', attempts, '| elapsed ms:', Date.now() - start);
}
