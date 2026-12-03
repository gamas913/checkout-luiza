// v8: checkout com bem-estar e sono. v7: painel de Ajustes. v6: bloqueio. v5: aba Projetos.
const CACHE='checkout-luiza-v8';
const FILES=[
  './','./index.html','./assets/css/style.css','./assets/js/lock.js',
  './assets/js/records.js','./assets/js/projects.js','./assets/js/app.js','./assets/js/progress.js',
  './assets/js/export-xlsx.js','./assets/js/projects-ui.js',
  './assets/vendor/xlsx.mini.min.js',
  './manifest.webmanifest','./assets/icons/icon-192.png','./assets/icons/icon-512.png'
];

self.addEventListener('install',event=>{
  self.skipWaiting();
  // {cache:'reload'} ignora o cache HTTP do navegador: a versão nova nunca nasce com arquivos antigos.
  event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll(FILES.map(f=>new Request(f,{cache:'reload'})))));
});

self.addEventListener('activate',event=>{
  // Apaga os caches das versões anteriores (checkout-luiza-v1 … v7).
  event.waitUntil(
    caches.keys()
      .then(keys=>Promise.all(keys.filter(key=>key!==CACHE).map(key=>caches.delete(key))))
      .then(()=>self.clients.claim())
  );
});

self.addEventListener('fetch',event=>{
  if(event.request.method!=='GET') return;
  const sameOrigin=new URL(event.request.url).origin===self.location.origin;
  // Rede primeiro (revalidando arquivos do próprio app), cache quando offline.
  const network=(sameOrigin && event.request.mode!=='navigate')
    ? fetch(event.request,{cache:'no-cache'})
    : fetch(event.request);
  event.respondWith(
    network
      .then(response=>{
        if(response && (response.ok || response.type==='opaque')){
          const copy=response.clone();
          caches.open(CACHE).then(cache=>cache.put(event.request,copy));
        }
        return response;
      })
      .catch(()=>caches.match(event.request,{ignoreSearch:true}).then(cached=>cached||caches.match('./index.html')))
  );
});
