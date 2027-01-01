/* Données de l'appareil d'abord, envoi au serveur dès qu'il y a Internet. */
const Bab=(()=>{const KID=window.KID||1,K='bab-'+KID,mem={};
const rd=k=>{try{const v=localStorage.getItem(k);if(v!==null)return JSON.parse(v)}catch(e){}return mem[k]??null},wr=(k,v)=>{mem[k]=v;try{localStorage.setItem(k,JSON.stringify(v))}catch(e){}};
const load=()=>{const d=rd(K)||{};return {log:d.log||{},cfg:{n:window.NIV===2?6:8,lot:15,min:5,...d.cfg}}},store=(log,cfg)=>wr(K,{log,cfg});
const size=r=>(r.items||[]).length+(r.rep||[]).length,mark=r=>r.k==='s'?size(r)+':'+(r.end?1:0):(r.left??'-')+':'+(r.score??'-')+':'+(r.game??'-');
const newer=(a,b)=>a.k==='s'?size(a)>size(b)||size(a)===size(b)&&!!a.end&&!b.end:(a.left??0)<(b.left??0)||a.left===b.left&&a.left>0&&a.game!==b.game;
const bal=log=>Object.values(log).reduce((s,r)=>s+(r.k==='s'?r.tok||0:-(r.cost||0)),0),open=log=>Object.values(log).filter(r=>r.k==='u'&&r.left>0).sort((a,b)=>b.t-a.t)[0];
const extra=k=>rd(K+'-'+k)||{},setExtra=(k,o)=>wr(K+'-'+k,{...extra(k),...o,d:1});
/* partie : on reprend celle qui est entamée, sinon on en paie une */
function start(game){const {log,cfg}=load();let u=open(log);if(u){if(u.game!==game){u.game=game;u.score=0}}else{if(bal(log)<cfg.lot)return null;u={id:'u'+Date.now().toString(36)+Math.random().toString(36).slice(2,8),k:'u',t:Date.now(),cost:cfg.lot,game,left:(cfg.min||5)*60,score:0};log[u.id]=u}store(log,cfg);soon();return u}
function save(id,left,score){const {log,cfg}=load(),u=log[id];if(!u)return;u.left=Math.min(u.left,Math.max(0,Math.ceil(left)));u.score=score;store(log,cfg);const k=u.game==='quiz'?'hero':'pet';if(score>(extra(k).best||0))setExtra(k,{best:score})}
const send=(m,u,b)=>fetch(u,{method:m,headers:{'x-kid':String(KID)},cache:'no-store',body:b?JSON.stringify(b):undefined});
const pending=()=>{const {log}=load(),s=rd(K+'-envoi')||{};return Object.values(log).filter(r=>s[r.id]!==mark(r)).length+(extra('pet').d?1:0)+(extra('hero').d?1:0)};
let run=null,again=false,timer=0;const subs=[];
async function once(){let r=await send('GET','/api/data');if(r.status===401){location.href='/login';return false}if(r.status===409){/* l'appareil a changé de compte : on recharge la bonne page */try{await caches.delete('bab-v1')}catch(e){}if(document.visibilityState==='visible')location.reload();return false}if(!r.ok)return false;const d=await r.json();
 const {log,cfg}=load(),s=rd(K+'-envoi')||{};for(const v of d.log){const l=log[v.id];if(!l||newer(v,l))log[v.id]=v;if(!l||!newer(l,v))s[v.id]=mark(log[v.id])}const far=new Set(d.log.map(v=>v.id));for(const id in log)if(!far.has(id))delete s[id];store(log,{...cfg,...d.cfg});wr(K+'-envoi',s);
 for(const k of['pet','hero']){const a=extra(k),b=d[k]||{},best=Math.max(a.best||0,b.best||0);wr(K+'-'+k,a.d?{...b,...a,best}:{...b,best,...(best>(b.best||0)?{d:1}:{})})}
 let ok=true;for(const rec of Object.values(log)){const m=mark(rec);if(s[rec.id]===m)continue;r=await send('PUT','/api/log/'+rec.id,rec);if(r.ok){const t=rd(K+'-envoi')||{};t[rec.id]=m;wr(K+'-envoi',t)}else ok=false}
 for(const k of['pet','hero']){const a=extra(k);if(!a.d)continue;r=await send('PUT','/api/'+k,a);if(r.ok){const b=extra(k);if(JSON.stringify(a)===JSON.stringify(b)){delete b.d;wr(K+'-'+k,b)}}else ok=false}
 if(ok)wr(K+'-date',Date.now());return ok}
function sync(){if(run){again=true;return run}run=(async()=>{let ok=false;try{do{again=false;ok=await once()}while(again)}catch(e){ok=false}run=null;subs.forEach(f=>f(ok));return ok})();return run}
function soon(){clearTimeout(timer);timer=setTimeout(sync,1200)}
addEventListener('online',sync);document.addEventListener('visibilitychange',()=>{if(!document.hidden)soon()});addEventListener('pageshow',e=>{if(e.persisted)location.reload()});
return {load,store,bal,open,extra,setExtra,start,save,sync,soon,pending,last:()=>rd(K+'-date'),on:f=>subs.push(f)}})();
