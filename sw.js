const key='ksks-v1.0.0', paths=['./','index.html','app.js','style.css','manifest.webmanifest','icon.png','demo.json']
self.addEventListener('install',e=>e.waitUntil(caches.open(key).then(c=>c.addAll(paths)).then(()=>self.skipWaiting())))
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('ksks-')&&k!==key).map(k=>caches.delete(k)))).then(()=>self.clients.claim())))
self.addEventListener('fetch',e=>{
 if(e.request.method==='GET'&&paths.some(p=>new URL(p,self.registration.scope).href===e.request.url))
 e.respondWith(caches.open(key).then(c=>c.match(e.request)).then(r=>r||fetch(e.request)))
})
