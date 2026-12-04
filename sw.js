const V="touchline-v52",PRE=["./","index.html","manifest.webmanifest","icon-180.png","icon-192.png","icon-512.png","icon-maskable-512.png","menu-bg.jpg"];
self.addEventListener("install",e=>{e.waitUntil(caches.open(V).then(c=>Promise.all(PRE.map(u=>c.add(new Request(u,{cache:"reload"})).catch(()=>{})))).then(()=>self.skipWaiting()))});
self.addEventListener("activate",e=>{e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x.startsWith("touchline-")&&x!==V).map(x=>caches.delete(x)))).then(()=>self.clients.claim()))});
self.addEventListener("fetch",e=>{
const r=e.request;
if(r.method!=="GET")return;
const u=new URL(r.url);
if(u.origin!==location.origin)return;
e.respondWith(r.mode==="navigate"?nav(r):swr(e));
});
// Pages: network first (4s), fall back to the cached game when offline or slow.
async function nav(r){
const c=await caches.open(V);
const net=fetch(r).then(res=>{if(res&&res.ok&&res.status===200)c.put("index.html",res.clone()).catch(()=>{});return res});
net.catch(()=>{});
try{return await Promise.race([net,new Promise((_,j)=>setTimeout(j,4000))])}
catch(_){
const hit=await c.match("index.html");
if(hit)return hit;
try{return await net}catch(__){return Response.error()}
}
}
// Other same-origin files: serve the cache at once, refresh it in the background.
async function swr(e){
const c=await caches.open(V),hit=await c.match(e.request,{ignoreSearch:true});
const net=fetch(e.request).then(res=>{if(res&&res.ok&&res.status===200&&res.type==="basic")c.put(e.request,res.clone()).catch(()=>{});return res}).catch(()=>null);
if(hit){e.waitUntil(net);return hit}
return (await net)||Response.error();
}
