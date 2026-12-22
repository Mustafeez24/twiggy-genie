import { randomUUID } from 'node:crypto';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { z } from 'zod';
import { allTools } from '../commerce-pg.js';

const specs:any={
 search_restaurants:{description:'Find eligible dishes in the authenticated profile city. Filters combine on the same dish.',inputSchema:{city:z.string().optional(),query:z.string().optional(),restaurant_id:z.string().optional(),veg:z.boolean().optional(),max_price:z.number().int().optional(),min_rating:z.number().optional(),min_spice:z.number().int().optional(),max_spice:z.number().int().optional(),max_eta:z.number().int().optional(),constraints:z.object({allergens:z.array(z.string()).optional()}).optional()}},
 get_menu:{description:'List menu facts and eligibility for one restaurant.',inputSchema:{restaurant_id:z.string()}},
 add_to_cart:{description:'Add a dish by ID. The server validates availability, profile restrictions, cart restaurant and budget.',inputSchema:{dish_id:z.string(),quantity:z.number().int().min(1).max(20).optional(),constraints:z.object({allergens:z.array(z.string()).optional()}).optional()}},
 view_cart:{description:'View only this user’s live cart.',inputSchema:{}},preview_order:{description:'Revalidate and create a five minute single-use confirmation preview. Creates no order.',inputSchema:{}},
 place_order:{description:'Place only using a current preview confirmation_id. Above ₹2,000 a second separate approval is required.',inputSchema:{confirmation_id:z.string(),second_approval:z.boolean().optional()}},track_order:{description:'Track an order owned by this authenticated user.',inputSchema:{order_id:z.string()}},cancel_order:{description:'Cancel an owned order during the two minute early window.',inputSchema:{order_id:z.string()}}
};
export async function handleMcp(req:any,res:any,userId:string){const server=new McpServer({name:'twiggy-genie',version:'1.0.0'});const tools=allTools(userId);for(const [name,spec] of Object.entries(specs)){server.registerTool(name,{description:(spec as any).description,inputSchema:(spec as any).inputSchema,outputSchema:{result:z.json()}},(async(args:any)=>{try{const value=await (tools as any)[name](args);return {content:[{type:'text' as const,text:JSON.stringify(value)}],structuredContent:{result:value}};}catch(e:any){return {isError:true,content:[{type:'text' as const,text:JSON.stringify({error:e.code??'internal',message:e.message})}]};}}) as any);}const transport=new StreamableHTTPServerTransport({sessionIdGenerator:undefined});await server.connect(transport);await transport.handleRequest(req,res,req.body);}
