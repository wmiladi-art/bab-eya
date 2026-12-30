import http from 'node:http';
import {readFile} from 'node:fs/promises';
import {createHmac,createHash,timingSafeEqual} from 'node:crypto';

const {DATABASE_URL,KID_CODE,PARENT_CODE,SECRET,PORT=10000}=process.env;
if(!DATABASE_URL||!KID_CODE||!PARENT_CODE||(SECRET||'').length<32){console.error('Variables manquantes : DATABASE_URL, KID_CODE, PARENT_CODE, SECRET (32+)');process.exit(1)}
const {default:pg}=await import('pg');
const pool=new pg.Pool({connectionString:DATABASE_URL,max:3});
pool.on('error',e=>console.error('pg',e.message));
await pool.query('create table if not exists docs(id text primary key, kind text not null, data jsonb not null, updated_at timestamptz not null default now())');
/* prénom fourni par l'environnement, jamais dans le code */
const esc=s=>String(s||'').replace(/[&<>"'`\\{}$]/g,'').trim(),AR=esc(process.env.CHILD_AR)||'بطلة',FR=esc(process.env.CHILD_FR)||'élève';
const app=(await readFile(new URL('./public/app.html',import.meta.url),'utf8')).replaceAll('{{AR}}',()=>AR).replaceAll('{{FR}}',()=>FR),login=await readFile(new URL('./public/login.html',import.meta.url));

const sha=s=>createHash('sha256').update(String(s)).digest(),same=(a,b)=>timingSafeEqual(sha(a),sha(b));
const norm=s=>String(s||'').trim().toUpperCase(),sign=v=>createHmac('sha256',SECRET).update(v).digest('hex');
const token=(role,sec)=>{const v=role+'.'+(Math.floor(Date.now()/1000)+sec);return v+'.'+sign(v)};
const cookie=(role,sec)=>`${role}=${sec?token(role,sec):''}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${sec}`;
function has(req,role){const m=(req.headers.cookie||'').split(/;\s*/).find(c=>c.startsWith(role+'='));if(!m)return false;const [r,x,s]=m.slice(role.length+1).split('.');return r===role&&!!s&&same(s,sign(r+'.'+x))&&+x>Date.now()/1000}
/* limite globale : 20 codes faux par quart d'heure */
let fails=[];const blocked=()=>{fails=fails.filter(t=>t>Date.now()-9e5);return fails.length>=20};
const body=req=>new Promise((ok,no)=>{let n=0,b=[];req.on('data',d=>{n+=d.length;if(n>65536){no(Object.assign(new Error('trop grand'),{code:413}));req.destroy()}else b.push(d)});req.on('end',()=>{try{ok(JSON.parse(Buffer.concat(b).toString()||'{}'))}catch{no(Object.assign(new Error('json'),{code:400}))}});req.on('error',no)});
const HEAD={'X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY','Referrer-Policy':'no-referrer','X-Robots-Tag':'noindex, nofollow','Cache-Control':'no-store'};
const json=(res,code,o,h={})=>{res.writeHead(code,{...HEAD,'Content-Type':'application/json; charset=utf-8',...h});res.end(JSON.stringify(o))};
const html=(res,b)=>{res.writeHead(200,{...HEAD,'Content-Type':'text/html; charset=utf-8'});res.end(b)};

http.createServer(async(req,res)=>{try{
 const path=new URL(req.url,'http://x').pathname,M=req.method,parent=has(req,'parent'),kid=parent||has(req,'kid');
 if(path==='/healthz')return json(res,200,{ok:true});
 if(path==='/'&&M==='GET')return html(res,kid?app:login);
 if(path==='/api/login'&&M==='POST'){if(blocked())return json(res,429,{error:'attendre'});const {code}=await body(req),c=norm(code);
  if(same(c,norm(PARENT_CODE)))return json(res,200,{role:'parent'},{'Set-Cookie':[cookie('kid',180*86400),cookie('parent',1800)]});
  if(same(c,norm(KID_CODE)))return json(res,200,{role:'kid'},{'Set-Cookie':cookie('kid',180*86400)});
  fails.push(Date.now());return json(res,401,{error:'code'})}
 if(!kid)return json(res,401,{error:'connexion'});
 if(path==='/api/leave'&&M==='POST')return json(res,200,{ok:true},{'Set-Cookie':cookie('parent',0)});
 if(path==='/api/data'&&M==='GET'){const {rows}=await pool.query('select id,kind,data from docs');return json(res,200,{log:rows.filter(r=>r.kind!=='cfg').map(r=>r.data),cfg:rows.find(r=>r.kind==='cfg')?.data||null})}
 if(path==='/api/cfg'&&M==='PUT'){if(!parent)return json(res,403,{error:'parent'});const b=await body(req);if(![6,8,10].includes(b.n)||![10,15,20].includes(b.lot))return json(res,400,{error:'valeur'});
  await pool.query("insert into docs(id,kind,data) values('cfg','cfg',$1) on conflict(id) do update set data=excluded.data,updated_at=now()",[{n:b.n,lot:b.lot}]);return json(res,200,{ok:true})}
 const m=path.match(/^\/api\/log\/([su][a-z0-9]{5,30})$/);
 if(m&&M==='PUT'){const b=await body(req),k=m[1][0];if(b.id!==m[1]||b.k!==k)return json(res,400,{error:'format'});
  if(k==='u'){if(!parent)return json(res,403,{error:'parent'});if(![10,15,20].includes(b.cost))return json(res,400,{error:'valeur'});
   await pool.query("insert into docs(id,kind,data) values($1,'u',$2) on conflict do nothing",[b.id,{id:b.id,k,t:+b.t||Date.now(),cost:b.cost}]);return json(res,200,{ok:true})}
  if(!Array.isArray(b.items)||b.items.length>12||!Number.isInteger(b.tok)||b.tok<0||b.tok>b.items.length*4)return json(res,400,{error:'format'});
  /* une copie plus ancienne ne remplace jamais une séance plus avancée */
  await pool.query("insert into docs(id,kind,data) values($1,'s',$2) on conflict(id) do update set data=excluded.data,updated_at=now() where jsonb_array_length(excluded.data->'items')>=jsonb_array_length(docs.data->'items')",[b.id,b]);return json(res,200,{ok:true})}
 json(res,404,{error:'introuvable'})
}catch(e){if(!e.code||e.code!==413&&e.code!==400)console.error(e.message);if(!res.headersSent)json(res,e.code===413||e.code===400?e.code:500,{error:'erreur'})}}).listen(PORT,'0.0.0.0',()=>console.log('port '+PORT));
