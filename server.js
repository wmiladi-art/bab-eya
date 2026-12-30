import http from 'node:http';
import {readFile} from 'node:fs/promises';
import {randomBytes,createHmac,createHash,timingSafeEqual} from 'node:crypto';

const {DATABASE_URL,KID_CODE,PARENT_CODE,SECRET,PORT=10000}=process.env;
if(!DATABASE_URL||!KID_CODE||!PARENT_CODE||(SECRET||'').length<32){console.error('Variables manquantes : DATABASE_URL, KID_CODE, PARENT_CODE, SECRET (32+)');process.exit(1)}
const {default:pg}=await import('pg');
const pool=new pg.Pool({connectionString:DATABASE_URL,max:3});
pool.on('error',e=>console.error('pg',e.message));
await pool.query('create table if not exists docs(id text primary key, kind text not null, data jsonb not null, updated_at timestamptz not null default now())');
/* prénom fourni par l'environnement, jamais dans le code */
const esc=s=>String(s||'').replace(/[&<>"'`\\{}$]/g,'').trim(),AR=esc(process.env.CHILD_AR)||'بطلة',FR=esc(process.env.CHILD_FR)||'élève';
const app=(await readFile(new URL('./public/app.html',import.meta.url),'utf8')).replaceAll('{{AR}}',()=>AR).replaceAll('{{FR}}',()=>FR),course=await readFile(new URL('./public/course.html',import.meta.url)),quiz=await readFile(new URL('./public/quiz.html',import.meta.url)),login=await readFile(new URL('./public/login.html',import.meta.url));

const sha=s=>createHash('sha256').update(String(s)).digest(),same=(a,b)=>timingSafeEqual(sha(a),sha(b));
const norm=s=>String(s||'').trim().toUpperCase(),sign=v=>createHmac('sha256',SECRET).update(v).digest('hex');
const token=(role,sec)=>{const v=role+'.'+(Math.floor(Date.now()/1000)+sec);return v+'.'+sign(v)};
const cookie=(role,sec)=>`${role}=${sec?token(role,sec):''}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${sec}`;
function has(req,role){const m=(req.headers.cookie||'').split(/;\s*/).find(c=>c.startsWith(role+'='));if(!m)return false;const [r,x,s]=m.slice(role.length+1).split('.');return r===role&&!!s&&same(s,sign(r+'.'+x))&&+x>Date.now()/1000}
/* limite globale : 20 codes faux par quart d'heure */
let fails=[];const blocked=()=>{fails=fails.filter(t=>t>Date.now()-9e5);return fails.length>=20};
const body=req=>new Promise((ok,no)=>{let n=0,b=[];req.on('data',d=>{n+=d.length;if(n>65536){no(Object.assign(new Error('trop grand'),{code:413}));req.destroy()}else b.push(d)});req.on('end',()=>{try{ok(JSON.parse(Buffer.concat(b).toString()||'{}'))}catch{no(Object.assign(new Error('json'),{code:400}))}});req.on('error',no)});
/* achat d'une partie : solde vérifié ici, une partie entamée est reprise */
async function buy({game}){if(!['course','quiz'].includes(game))return null;const c=await pool.connect();try{await c.query('begin');await c.query('select pg_advisory_xact_lock(4207)');
 const a=await c.query("select data from docs where kind='u' and (data->>'left')::int>0 order by updated_at desc limit 1");if(a.rowCount){let d=a.rows[0].data;/* le temps restant sert pour l'un ou l'autre jeu */if(d.game!==game){d={...d,game,score:0};await c.query('update docs set data=$2 where id=$1',[d.id,d])}await c.query('commit');return d}
 const cfg=(await c.query("select data from docs where id='cfg'")).rows[0]?.data||{},lot=cfg.lot||15;
 const sum=(await c.query("select coalesce(sum(case when kind='s' then (data->>'tok')::int else -(data->>'cost')::int end),0)::int n from docs where kind in ('s','u')")).rows[0].n;
 if(sum<lot){await c.query('commit');return null}
 const d={id:'u'+Date.now().toString(36)+randomBytes(3).toString('hex'),k:'u',t:Date.now(),cost:lot,game,left:(cfg.min||5)*60,score:0};
 await c.query("insert into docs(id,kind,data) values($1,'u',$2)",[d.id,d]);await c.query('commit');return d}catch(e){await c.query('rollback').catch(()=>{});throw e}finally{c.release()}}
const MENU=`<!DOCTYPE html><html lang="fr"><meta charset="utf-8"><title>Test des jeux</title><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:0;min-height:100vh;display:grid;place-content:center;gap:16px;background:#1565b8;color:#fff;font:20px/1.5 Tahoma,sans-serif;text-align:center;padding:20px}h1{margin:0}a{background:#ffc531;color:#0d2b4a;border-radius:18px;padding:18px 28px;font-weight:700;text-decoration:none}</style><h1>Test des jeux</h1><a href="/essai/course">Course arc-en-ciel</a><a href="/essai/quiz">Quiz des héros</a><p>Aucun jeton utilisé, rien n’est enregistré.</p>`;
const HEAD={'X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY','Referrer-Policy':'no-referrer','X-Robots-Tag':'noindex, nofollow','Cache-Control':'no-store'};
const json=(res,code,o,h={})=>{res.writeHead(code,{...HEAD,'Content-Type':'application/json; charset=utf-8',...h});res.end(JSON.stringify(o))};
const html=(res,b)=>{res.writeHead(200,{...HEAD,'Content-Type':'text/html; charset=utf-8'});res.end(b)};

http.createServer(async(req,res)=>{try{
 const path=new URL(req.url,'http://x').pathname,M=req.method,parent=has(req,'parent'),kid=parent||has(req,'kid');
 if(path==='/healthz')return json(res,200,{ok:true});
 if(path==='/'&&M==='GET')return html(res,kid?app:login);
 if((path==='/course'||path==='/quiz')&&M==='GET'){if(kid)return html(res,path==='/quiz'?quiz:course);res.writeHead(302,{...HEAD,Location:'/'});return res.end()}
 /* mode test des jeux : code parent, aucun jeton, rien d'enregistré */
 if(['/essai','/essai/course','/essai/quiz'].includes(path)&&M==='GET')return html(res,!parent?login:path==='/essai'?MENU:String(path==='/essai/quiz'?quiz:course).replace('<script>','<script>window.ESSAI=true;</script><script>'));
 if(path==='/api/login'&&M==='POST'){if(blocked())return json(res,429,{error:'attendre'});const {code}=await body(req),c=norm(code);
  if(same(c,norm(PARENT_CODE)))return json(res,200,{role:'parent'},{'Set-Cookie':[cookie('kid',180*86400),cookie('parent',1800)]});
  if(same(c,norm(KID_CODE)))return json(res,200,{role:'kid'},{'Set-Cookie':cookie('kid',180*86400)});
  fails.push(Date.now());return json(res,401,{error:'code'})}
 if(!kid)return json(res,401,{error:'connexion'});
 if(path==='/api/leave'&&M==='POST')return json(res,200,{ok:true},{'Set-Cookie':cookie('parent',0)});
 if(path==='/api/data'&&M==='GET'){const {rows}=await pool.query('select id,kind,data from docs');return json(res,200,{log:rows.filter(r=>r.kind==='s'||r.kind==='u').map(r=>r.data),cfg:rows.find(r=>r.kind==='cfg')?.data||null,pet:rows.find(r=>r.kind==='pet')?.data||null,hero:rows.find(r=>r.kind==='hero')?.data||null})}
 if(path==='/api/cfg'&&M==='PUT'){if(!parent)return json(res,403,{error:'parent'});const b=await body(req);b.min??=5;if(![3,5,10].includes(b.min)||![6,8,10].includes(b.n)||![10,15,20].includes(b.lot))return json(res,400,{error:'valeur'});
  await pool.query("insert into docs(id,kind,data) values('cfg','cfg',$1) on conflict(id) do update set data=excluded.data,updated_at=now()",[{n:b.n,lot:b.lot,min:b.min}]);return json(res,200,{ok:true})}
 if(path==='/api/pet'&&M==='PUT'){const b=await body(req),d={name:String(b.name||'').trim().slice(0,12),scarf:[0,1,2,3,4,5].includes(b.scarf)?b.scarf:0};await pool.query("insert into docs(id,kind,data) values('pet','pet',$1) on conflict(id) do update set data=docs.data||excluded.data,updated_at=now()",[d]);return json(res,200,{ok:true})}
 if(path==='/api/hero'&&M==='PUT'){const {look:l}=await body(req);if(!Array.isArray(l)||l.length!==4||l.some((v,i)=>!Number.isInteger(v)||v<0||v>=[6,4,4,4][i]))return json(res,400,{error:'format'});await pool.query("insert into docs(id,kind,data) values('hero','hero',$1) on conflict(id) do update set data=docs.data||excluded.data,updated_at=now()",[{look:l}]);return json(res,200,{ok:true})}
 if(path==='/api/play'&&M==='POST'){const r=await buy(await body(req));return json(res,r?200:402,r||{error:'solde'})}
 const pm=path.match(/^\/api\/play\/(u[a-z0-9]{5,30})$/);
 if(pm&&M==='POST'){const b=await body(req);if(!Number.isInteger(b.left)||b.left<0||!Number.isInteger(b.score)||b.score<0||b.score>1e5)return json(res,400,{error:'format'});
  /* le temps restant ne peut que baisser */
  const q=await pool.query("update docs set data=data||jsonb_build_object('left',least((data->>'left')::int,$2::int),'score',$3::int),updated_at=now() where id=$1 and kind='u' and (data->>'left')::int>0 returning data->>'game' g",[pm[1],b.left,b.score]);
  if(q.rowCount)await pool.query("insert into docs(id,kind,data) values($2,$2,jsonb_build_object('best',$1::int)) on conflict(id) do update set data=docs.data||jsonb_build_object('best',greatest(coalesce((docs.data->>'best')::int,0),$1::int))",[b.score,q.rows[0].g==='quiz'?'hero':'pet']);return json(res,200,{ok:true})}
 const m=path.match(/^\/api\/log\/([su][a-z0-9]{5,30})$/);
 if(m&&M==='PUT'){const b=await body(req),k=m[1][0];if(b.id!==m[1]||b.k!==k)return json(res,400,{error:'format'});
  if(k==='u'){if(!parent)return json(res,403,{error:'parent'});if(![10,15,20].includes(b.cost))return json(res,400,{error:'valeur'});
   await pool.query("insert into docs(id,kind,data) values($1,'u',$2) on conflict do nothing",[b.id,{id:b.id,k,t:+b.t||Date.now(),cost:b.cost}]);return json(res,200,{ok:true})}
  if(!Array.isArray(b.items)||b.items.length>12||!Number.isInteger(b.tok)||b.tok<0||b.tok>b.items.length*4)return json(res,400,{error:'format'});
  /* une copie plus ancienne ne remplace jamais une séance plus avancée */
  await pool.query("insert into docs(id,kind,data) values($1,'s',$2) on conflict(id) do update set data=excluded.data,updated_at=now() where jsonb_array_length(excluded.data->'items')>=jsonb_array_length(docs.data->'items')",[b.id,b]);return json(res,200,{ok:true})}
 json(res,404,{error:'introuvable'})
}catch(e){if(!e.code||e.code!==413&&e.code!==400)console.error(e.message);if(!res.headersSent)json(res,e.code===413||e.code===400?e.code:500,{error:'erreur'})}}).listen(PORT,'0.0.0.0',()=>console.log('port '+PORT));
