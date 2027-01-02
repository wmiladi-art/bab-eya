import http from 'node:http';
import {readFile} from 'node:fs/promises';
import {createHmac,createHash,timingSafeEqual} from 'node:crypto';

const {DATABASE_URL,KID_CODE,KID2_CODE,PARENT_CODE,SECRET,PORT=10000}=process.env;
if(!DATABASE_URL||!KID_CODE||!PARENT_CODE||(SECRET||'').length<32){console.error('Variables manquantes : DATABASE_URL, KID_CODE, PARENT_CODE, SECRET (32+)');process.exit(1)}
const {default:pg}=await import('pg');
const pool=new pg.Pool({connectionString:DATABASE_URL,max:3});
pool.on('error',e=>console.error('pg',e.message));
await pool.query('create table if not exists docs(id text primary key, kind text not null, data jsonb not null, updated_at timestamptz not null default now())');
await pool.query('alter table docs add column if not exists kid smallint not null default 1');
/* prénom fourni par l'environnement, jamais dans le code */
const esc=s=>String(s||'').replace(/[&<>"'`\\{}$]/g,'').trim(),E=process.env,NIV2=E.NIV2==='4'?4:2;
const KIDS=[{k:1,niv:4,ar:esc(E.CHILD_AR)||'بطلة',fr:esc(E.CHILD_FR)||'élève'},...(KID2_CODE||E.CHILD2_AR||E.CHILD2_FR?[{k:2,niv:NIV2,ar:esc(E.CHILD2_AR)||'بطلة',fr:esc(E.CHILD2_FR)||'élève 2'}]:[])],LIST=KIDS.map(({k,fr})=>({k,fr}));
const pg1=async f=>{const t=await readFile(new URL('./public/'+f,import.meta.url),'utf8');return Object.fromEntries(KIDS.map(x=>[x.k,t.replaceAll('{{AR}}',()=>x.ar).replaceAll('{{FR}}',()=>x.fr).replace('<script src="/store.js">',()=>`<script>window.KID=${x.k};window.NIV=${x.niv};window.KIDS=${JSON.stringify(LIST)}</script><script src="/store.js">`)]))};
const app=await pg1('app.html'),course=await pg1('course.html'),quiz=await pg1('quiz.html'),login=await readFile(new URL('./public/login.html',import.meta.url));

const sha=s=>createHash('sha256').update(String(s)).digest(),same=(a,b)=>timingSafeEqual(sha(a),sha(b));
const norm=s=>String(s||'').trim().toUpperCase(),sign=v=>createHmac('sha256',SECRET).update(v).digest('hex');
const token=(role,sec)=>{const v=role+'.'+(Math.floor(Date.now()/1000)+sec);return v+'.'+sign(v)};
const cookie=(role,sec,name=role)=>`${name}=${sec?token(role,sec):''}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${sec}`;
const kidCookie=k=>cookie(k===2?'kid2':'kid',180*86400,'kid');
function has(req,role,name=role){const m=(req.headers.cookie||'').split(/;\s*/).find(c=>c.startsWith(name+'='));if(!m)return false;const [r,x,s]=m.slice(name.length+1).split('.');return r===role&&!!s&&same(s,sign(r+'.'+x))&&+x>Date.now()/1000}
/* limite globale : 20 codes faux par quart d'heure */
let fails=[];const blocked=()=>{fails=fails.filter(t=>t>Date.now()-9e5);return fails.length>=20};
const body=req=>new Promise((ok,no)=>{let n=0,b=[];req.on('data',d=>{n+=d.length;if(n>65536){no(Object.assign(new Error('trop grand'),{code:413}));req.destroy()}else b.push(d)});req.on('end',()=>{try{ok(JSON.parse(Buffer.concat(b).toString()||'{}'))}catch{no(Object.assign(new Error('json'),{code:400}))}});req.on('error',no)});
const best=b=>Number.isInteger(b.best)&&b.best>=0&&b.best<=1e5?b.best:0;
const MENU=`<!DOCTYPE html><html lang="fr"><meta charset="utf-8"><title>Test des jeux</title><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:0;min-height:100vh;display:grid;place-content:center;gap:16px;background:#1565b8;color:#fff;font:20px/1.5 Tahoma,sans-serif;text-align:center;padding:20px}h1{margin:0}a{background:#ffc531;color:#0d2b4a;border-radius:18px;padding:18px 28px;font-weight:700;text-decoration:none}</style><h1>Test des jeux</h1><a href="/essai/course">Course arc-en-ciel</a><a href="/essai/quiz">Quiz des héros</a><p>Aucun jeton utilisé, rien n’est enregistré.</p>`;
const HEAD={'X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY','Referrer-Policy':'no-referrer','X-Robots-Tag':'noindex, nofollow','Cache-Control':'no-store'};
const json=(res,code,o,h={})=>{res.writeHead(code,{...HEAD,'Content-Type':'application/json; charset=utf-8',...h});res.end(JSON.stringify(o))};
const html=(res,b,page)=>{res.writeHead(200,{...HEAD,'Content-Type':'text/html; charset=utf-8',...(page?{'X-Page':'1'}:{})});res.end(b)};
const FILES=Object.fromEntries(await Promise.all([['store.js','text/javascript; charset=utf-8'],['sw.js','text/javascript; charset=utf-8'],['manifest.webmanifest','application/manifest+json; charset=utf-8'],['icon-192.png','image/png'],['icon-512.png','image/png']].map(async([f,t])=>['/'+f,[await readFile(new URL('./public/'+f,import.meta.url)),t]])));

http.createServer(async(req,res)=>{try{
 const path=new URL(req.url,'http://x').pathname,M=req.method,parent=has(req,'parent'),own=has(req,'kid')?1:KIDS.length>1&&has(req,'kid2','kid')?2:0,who=own||1,kid=parent||!!own;
 if(path==='/healthz')return json(res,200,{ok:true});
 if(FILES[path]&&M==='GET'){res.writeHead(200,{...HEAD,'Content-Type':FILES[path][1]});return res.end(FILES[path][0])}
 if(path==='/login'&&M==='GET')return html(res,login);
 if(path==='/'&&M==='GET')return html(res,kid?app[who]:login,kid);
 if((path==='/course'||path==='/quiz')&&M==='GET'){if(kid)return html(res,(path==='/quiz'?quiz:course)[who],1);res.writeHead(302,{...HEAD,Location:'/'});return res.end()}
 /* mode test des jeux : code parent, aucun jeton, rien d'enregistré */
 if(['/essai','/essai/course','/essai/quiz'].includes(path)&&M==='GET')return html(res,!parent?login:path==='/essai'?MENU:(path==='/essai/quiz'?quiz:course)[who].replace('<script>','<script>window.ESSAI=true;</script><script>'));
 if(path==='/api/login'&&M==='POST'){if(blocked())return json(res,429,{error:'attendre'});const {code}=await body(req),c=norm(code);
  if(same(c,norm(PARENT_CODE)))return json(res,200,{role:'parent',own,kids:LIST},{'Set-Cookie':[...(own||KIDS.length>1?[]:[kidCookie(1)]),cookie('parent',1800)]});
  if(same(c,norm(KID_CODE)))return json(res,200,{role:'kid'},{'Set-Cookie':kidCookie(1)});
  if(KID2_CODE&&same(c,norm(KID2_CODE)))return json(res,200,{role:'kid'},{'Set-Cookie':kidCookie(2)});
  fails.push(Date.now());return json(res,401,{error:'code'})}
 if(!kid)return json(res,401,{error:'connexion'});
 if(path==='/api/leave'&&M==='POST')return json(res,200,{ok:true},{'Set-Cookie':cookie('parent',0)});
 if(path==='/api/child'&&M==='POST'){if(!parent)return json(res,403,{error:'parent'});const b=await body(req);if(!KIDS.some(x=>x.k===b.k))return json(res,400,{error:'valeur'});return json(res,200,{ok:true},{'Set-Cookie':kidCookie(b.k)})}
 if(path==='/api/suivi'&&M==='GET'){if(!parent)return json(res,403,{error:'parent'});const {rows}=await pool.query("select kid,data from docs where kind in('s','u') order by updated_at desc limit 400");return json(res,200,{kids:KIDS.map(x=>({k:x.k,fr:x.fr,log:rows.filter(y=>y.kid===x.k).map(y=>y.data)}))})}
 /* une page gardée sur l'appareil pour une enfant ne doit jamais écrire chez l'autre */
 if(+(req.headers['x-kid']||1)!==who)return json(res,409,{error:'autre compte'});
 const X=who===1?'':'-'+who;
 if(path==='/api/data'&&M==='GET'){const {rows}=await pool.query('select id,kind,data from docs where kid=$1',[who]);return json(res,200,{log:rows.filter(r=>r.kind==='s'||r.kind==='u').map(r=>r.data),cfg:rows.find(r=>r.kind==='cfg')?.data||null,pet:rows.find(r=>r.kind==='pet')?.data||null,hero:rows.find(r=>r.kind==='hero')?.data||null})}
 if(path==='/api/cfg'&&M==='PUT'){if(!parent)return json(res,403,{error:'parent'});const b=await body(req);b.min??=5;if(![3,5,10].includes(b.min)||![6,8,10].includes(b.n)||![10,15,20].includes(b.lot))return json(res,400,{error:'valeur'});
  await pool.query("insert into docs(id,kind,data,kid) values($2,'cfg',$1,$3) on conflict(id) do update set data=excluded.data,updated_at=now()",[{n:b.n,lot:b.lot,min:b.min},'cfg'+X,who]);return json(res,200,{ok:true})}
 if(path==='/api/pet'&&M==='PUT'){const b=await body(req),d={name:String(b.name||'').trim().slice(0,12),scarf:[0,1,2,3,4,5].includes(b.scarf)?b.scarf:0,best:best(b)};await pool.query("insert into docs(id,kind,data,kid) values($2,'pet',$1,$3) on conflict(id) do update set data=docs.data||excluded.data||jsonb_build_object('best',greatest(coalesce((docs.data->>'best')::int,0),(excluded.data->>'best')::int)),updated_at=now()",[d,'pet'+X,who]);return json(res,200,{ok:true})}
 if(path==='/api/hero'&&M==='PUT'){const b=await body(req),l=b.look||[0,0,1,0];if(!Array.isArray(l)||l.length!==4||l.some((v,i)=>!Number.isInteger(v)||v<0||v>=[6,4,4,4][i]))return json(res,400,{error:'format'});await pool.query("insert into docs(id,kind,data,kid) values($2,'hero',$1,$3) on conflict(id) do update set data=docs.data||excluded.data||jsonb_build_object('best',greatest(coalesce((docs.data->>'best')::int,0),(excluded.data->>'best')::int)),updated_at=now()",[{look:l,best:best(b)},'hero'+X,who]);return json(res,200,{ok:true})}
 const m=path.match(/^\/api\/log\/([su][a-z0-9]{5,30})$/);
 if(m&&M==='PUT'){const b=await body(req),k=m[1][0];if(b.id!==m[1]||b.k!==k)return json(res,400,{error:'format'});
  if(k==='u'&&b.game!==undefined){/* partie jouée, parfois hors connexion : le temps restant ne peut que baisser */
   const int=(v,x)=>Number.isInteger(v)&&v>=0&&v<=x;if(!['course','quiz'].includes(b.game)||![10,15,20].includes(b.cost)||!int(b.left,600)||!int(b.score,1e5))return json(res,400,{error:'format'});
   await pool.query("insert into docs(id,kind,data,kid) values($1,'u',$2,$3) on conflict(id) do update set data=docs.data||jsonb_build_object('left',excluded.data->'left','score',excluded.data->'score','game',excluded.data->'game'),updated_at=now() where docs.kid=excluded.kid and docs.data ? 'game' and (excluded.data->>'left')::int<=(docs.data->>'left')::int",[b.id,{id:b.id,k,t:+b.t||Date.now(),cost:b.cost,game:b.game,left:b.left,score:b.score},who]);return json(res,200,{ok:true})}
  if(k==='u'){if(!parent)return json(res,403,{error:'parent'});if(![10,15,20].includes(b.cost))return json(res,400,{error:'valeur'});
   await pool.query("insert into docs(id,kind,data,kid) values($1,'u',$2,$3) on conflict do nothing",[b.id,{id:b.id,k,t:+b.t||Date.now(),cost:b.cost},who]);return json(res,200,{ok:true})}
  if(!Array.isArray(b.items)||b.items.length>12||!Number.isInteger(b.tok)||b.tok<0||b.tok>b.items.length*4||b.rep!==undefined&&(!Array.isArray(b.rep)||b.rep.length>12))return json(res,400,{error:'format'});
  /* une copie plus ancienne ne remplace jamais une séance plus avancée */
  await pool.query("insert into docs(id,kind,data,kid) values($1,'s',$2,$3) on conflict(id) do update set data=excluded.data,updated_at=now() where docs.kid=excluded.kid and jsonb_array_length(excluded.data->'items')>=jsonb_array_length(docs.data->'items')",[b.id,b,who]);return json(res,200,{ok:true})}
 json(res,404,{error:'introuvable'})
}catch(e){if(!e.code||e.code!==413&&e.code!==400)console.error(e.message);if(!res.headersSent)json(res,e.code===413||e.code===400?e.code:500,{error:'erreur'})}}).listen(PORT,'0.0.0.0',()=>console.log('port '+PORT));
