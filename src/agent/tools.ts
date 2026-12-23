import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { Guidance } from './planner.js';

export type Trace = {
  tool: string;
  state: 'started' | 'completed' | 'blocked' | 'failed';
  duration_ms?: number;
  step: number;
};
export type Emit = (event: object) => void;

export class Tools {
  client = new Client({ name: 'twiggy-genie', version: '2.0.0' });
  names = new Set<string>();
  events: Trace[] = [];
  constructor(
    private emit: Emit,
    readonly signal: AbortSignal,
    private readonly searchOnly = false,
  ) {}

  async open(url: URL, authorization: string) {
    await this.client.connect(
      new StreamableHTTPClientTransport(url, {
        requestInit: { headers: { authorization }, redirect: 'error' },
      }),
      { signal: this.signal, timeout: 12000 },
    );
    const { tools } = await this.client.listTools({}, { signal: this.signal, timeout: 12000 });
    this.names = new Set(tools.map((t) => t.name));
  }

  async call<T>(tool: string, args: Record<string, unknown> = {}): Promise<T> {
    this.signal.throwIfAborted();
    if (this.searchOnly && !['view_cart', 'search_restaurants', 'get_menu'].includes(tool))
      throw new Guidance(
        'Please review and send this action manually. Your cart is unchanged.',
        'voice_search_only',
      );
    if (!this.names.has(tool) || this.events.length >= 8) throw new Guidance('Please try a simpler request.');
    const event: Trace = { tool, state: 'started', step: this.events.length + 1 };
    this.events.push(event);
    this.emit({ type: 'tool', ...event });
    const start = Date.now();
    try {
      const read = ['search_restaurants', 'view_cart', 'track_order', 'get_menu'].includes(tool);
      const run = () =>
        this.client.callTool({ name: tool, arguments: args }, undefined, {
          signal: this.signal,
          timeout: 12000,
        });
      const result = await run().catch((err) => {
        if (!read || this.signal.aborted) throw err;
        return run();
      });
      if (result.isError) {
        const first = Array.isArray(result.content) && result.content[0];
        let detail;
        try {
          detail = JSON.parse(first.text);
        } catch {
          /* SDK validation failure */
        }
        throw new Guidance(
          (detail?.error && detail?.message) || 'Please check your selection and try again.',
          detail?.error || 'blocked',
        );
      }
      const data = result.structuredContent as { result?: T };
      if (data?.result == null) throw new Error('Missing result');
      event.state = 'completed';
      return data.result;
    } catch (error) {
      event.state = error instanceof Guidance ? 'blocked' : 'failed';
      throw error;
    } finally {
      event.duration_ms = Date.now() - start;
      this.emit({ type: 'tool', ...event });
    }
  }
}
