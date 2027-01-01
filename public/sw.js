/* Garde les pages sur l'appareil : tout s'ouvre sans Internet. */
const C='bab-v1',PAGES=['/','/course','/quiz'],FILES=['/store.js','/manifest.webmanifest','/icon-192.png','/icon-512.png'],FONT='https://fonts.googleapis.com/css2?family=Baloo+Bhaijaan+2:wght@500;700;800&display=swap';
let last=0,job=null;
async function shell(){const got=await Promise.all([...PAGES,...FILES].map(async p=>{const r=await fetch(p,{credentials:'same-origin',redirect:'manual',cache:'no-store'});if(!r.ok||PAGES.includes(p)&&r.headers.get('x-page')!=='1')throw new Error(p);return [p,r]}));const c=await caches.open(C);await Promise.all(got.map(([p,r])=>c.put(p,r)));
 try{if(!await c.match(FONT)){const r=await fetch(FONT,{mode:'cors',credentials:'omit'}),t=await r.clone().text();await Promise.all([...t.matchAll(/url\((https:[^)]+)\)/g)].map(async m=>{const f=await fetch(m[1],{mode:'cors',credentials:'omit'});if(f.ok)await c.put(m[1],f)}));await c.put(FONT,r)}}catch(e){}}
const refresh=()=>job||(job=shell().then(()=>{last=Date.now();return true},()=>false).finally(()=>{job=null}));
addEventListener('install',()=>skipWaiting());
addEventListener('activate',e=>e.waitUntil((async()=>{for(const k of await caches.keys())if(k!==C)await caches.delete(k);await clients.claim()})()));
const ready=async()=>{const c=await caches.open(C);return (await Promise.all([...PAGES,...FILES].map(p=>c.match(p)))).every(Boolean)};
addEventListener('message',e=>{if(e.data==='pret')e.waitUntil((async()=>{await refresh();e.source?.postMessage({pret:await ready()})})())});
addEventListener('fetch',e=>{const q=e.request,u=new URL(q.url);if(q.method!=='GET')return;
 if(u.origin===location.origin){if(![...PAGES,...FILES].includes(u.pathname))return;e.respondWith((async()=>{const r=await (await caches.open(C)).match(u.pathname);if(r){if(PAGES.includes(u.pathname)&&Date.now()-last>6e4)e.waitUntil(refresh());return r}return fetch(q)})())}
 else if(u.hostname==='fonts.googleapis.com'||u.hostname==='fonts.gstatic.com')e.respondWith((async()=>await (await caches.open(C)).match(q.url)||fetch(q))())});
