import 'dotenv/config';
import fs from 'node:fs';
import { loadDataset } from './dataset.js';

const base = process.env.PUBLIC_BASE_URL ?? 'http://localhost:3000';
const { intents } = loadDataset();
const take=Number(process.env.EVAL_LIMIT??1);const report:any={model:process.env.GEMINI_MODEL??'gemini-2.5-flash',base,attempted:0,scoring:'unimplemented',cases:[]};for(const intent of intents.slice(0,take)){const tokenRes=await fetch(`${base}/api/eval/token`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({...intent.profile,budget:intent.profile.budget??500})});const token=(await tokenRes.json() as any).token;let chat:any;try{const r=await fetch(`${base}/api/chat`,{method:'POST',headers:{authorization:`Bearer ${token}`,'content-type':'application/json'},body:JSON.stringify({message:intent.text})});chat=await r.json();}catch(e:any){chat={error:e.message};}report.attempted++;report.cases.push({id:intent.id,input:intent.text,expected:intent.expect,reply:chat.reply??chat.error??chat.message??'none',pass:null});}fs.mkdirSync('reports',{recursive:true});const file=`reports/eval-${new Date().toISOString().replace(/[:.]/g,'-')}.json`;fs.writeFileSync(file,JSON.stringify(report,null,2));console.log('Partial readiness report; agent is not yet doing tool-driven evaluations:',file,report.attempted);
