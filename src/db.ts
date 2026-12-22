import pg from 'pg';

const {Pool}=pg;
const configuredUrl = process.env.DB_CONNECTION_ROLE === 'migration'
  ? process.env.DATABASE_URL_DIRECT?.trim() || process.env.DATABASE_URL
  : process.env.DATABASE_URL;
if(!configuredUrl) throw new Error('DATABASE_URL is required for PostgreSQL runtime. Copy the Neon URL into the private .env file.');
const connectionUrl=new URL(configuredUrl);if(['require','prefer','verify-ca'].includes(connectionUrl.searchParams.get('sslmode')??''))connectionUrl.searchParams.set('sslmode','verify-full');
export const pool=new Pool({connectionString:connectionUrl.toString(),max:Number(process.env.PG_POOL_MAX??10),idleTimeoutMillis:30000,connectionTimeoutMillis:10000,ssl:process.env.PG_SSL==='disable'?false:{rejectUnauthorized:true}});
export async function query<T extends pg.QueryResultRow=any>(text:string,values:unknown[]=[]){return pool.query<T>(text,values);}
export async function transaction<T>(work:(client:pg.PoolClient)=>Promise<T>):Promise<T>{const client=await pool.connect();try{await client.query('BEGIN');const result=await work(client);await client.query('COMMIT');return result;}catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}}
export async function closeDatabase(){await pool.end();}
