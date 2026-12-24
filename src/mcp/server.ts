import { outputs } from './outputs.js';
import { edit, constraints } from '../rules.js';
import { CommerceError } from '../commerce-pg.js';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { z } from 'zod';
import { allTools } from '../commerce-pg.js';

const specs: Record<keyof typeof outputs, { description: string; inputSchema: unknown }> = {
  search_restaurants: {
    description:
      'Find eligible dishes in the authenticated profile city. Use query for dish words or a complete venue name. Use cuisine for a category. Filters combine on the same dish. Pass constraints.max_eta in minutes when adding or previewing to retain a delivery limit through checkout.',
    inputSchema: {
      city: z.string().optional(),
      cuisine: z.string().optional(),
      query: z.string().optional(),
      restaurant_id: z.string().optional(),
      veg: z.boolean().optional(),
      max_price: z.number().int().optional(),
      min_rating: z.number().optional(),
      min_spice: z.number().int().optional(),
      max_spice: z.number().int().optional(),
      max_eta: z.number().int().optional(),
      constraints: constraints.optional(),
    },
  },
  get_menu: {
    description: 'List menu facts and eligibility for one restaurant.',
    inputSchema: { restaurant_id: z.string() },
  },
  add_to_cart: {
    description:
      'Add by ID or edit with action set, remove or swap. For add only, optional additional_items adds up to two more distinct dishes from this restaurant in the same transaction. If any item fails, nothing changes. For swap, dish_id is the new dish and replace_dish_id the existing line. Quantity is the replacement count. Pass expected_version to detect conflicting edits. Only after explicit permission, switch_restaurant replaces a nonempty cart with one dish at a different restaurant and requires expected_version.',
    inputSchema: edit,
  },
  view_cart: { description: 'View only this user’s live cart.', inputSchema: {} },
  preview_order: {
    description: 'Revalidate and create a five minute single-use confirmation preview. Creates no order.',
    inputSchema: { constraints: constraints.optional() },
  },
  place_order: {
    description:
      'Place only using a current preview confirmation_id. Above ₹2,000 a second separate approval is required.',
    inputSchema: { confirmation_id: z.string(), second_approval: z.boolean().optional() },
  },
  track_order: {
    description: 'Track an order owned by this authenticated user.',
    inputSchema: { order_id: z.string() },
  },
  cancel_order: {
    description: 'Cancel an owned order in its first two minutes, before preparation starts.',
    inputSchema: { order_id: z.string() },
  },
};
export async function handleMcp(req: any, res: any, userId: string) {
  const server = new McpServer({ name: 'twiggy-genie', version: '1.0.0' });
  const tools = allTools(userId);
  for (const [name, spec] of Object.entries<any>(specs)) {
    server.registerTool(
      name,
      {
        description: (spec as any).description,
        inputSchema: spec.inputSchema === edit ? edit : z.strictObject(spec.inputSchema as any),
        outputSchema: { result: outputs[name as keyof typeof outputs] },
      },
      (async (args: any) => {
        try {
          const value = await (tools as any)[name](args);
          return {
            content: [{ type: 'text' as const, text: JSON.stringify(value) }],
            structuredContent: { result: value },
          };
        } catch (e: any) {
          return {
            isError: true,
            content: [
              {
                type: 'text' as const,
                text: JSON.stringify({
                  error: e instanceof CommerceError ? e.code : 'internal',
                  message:
                    e instanceof CommerceError ? e.message : 'The tool could not complete this request.',
                }),
              },
            ],
          };
        }
      }) as any,
    );
  }
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
  await server.connect(transport);
  await transport.handleRequest(req, res, req.body);
}
