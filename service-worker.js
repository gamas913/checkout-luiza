const CACHE='checkout-luiza-v3';
const FILES=[
  './','./index.html','./assets/css/style.css',
  './assets/js/records.js','./assets/js/app.js','./assets/js/progress.js','./assets/js/export-xlsx.js',
  './assets/vendor/xlsx.mini.min.js',
  './manifest.webmanifest','./assets/icons/icon-192.png','./assets/icons/icon-512.png'
];

self.addEventListener('install',event=>{
  self.skipWaiting();
  event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll(FILES)));
});

self.addEventListener('activate',event=>{
  event.waitUntil(
    caches.keys()
      .then(keys=>Promise.all(keys.filter(key=>key!==CACHE).map(key=>caches.delete(key))))
      .then(()=>self.clients.claim())
  );
});

self.addEventListener('fetch',event=>{
  if(event.request.method!=='GET') return;
  event.respondWith(
    fetch(event.request)
      .then(response=>{
        const copy=response.clone();
        caches.open(CACHE).then(cache=>cache.put(event.request,copy));
        return response;
      })
      .catch(()=>caches.match(event.request).then(cached=>cached||caches.match('./index.html')))
  );
});
