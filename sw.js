// Guarda o app e os áudios no celular para funcionar sem internet.
// Ao publicar uma versão nova, aumente o número em V.
const V = 'fala-ai-12';
const SHELL = ['./', 'index.html', 'style.css', 'app.js', 'sync.js', 'deck.json', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png'];

self.addEventListener('install', e => e.waitUntil((async () => {
  const c = await caches.open(V);
  await c.addAll(SHELL.map(u => new Request(u, {cache: 'reload'})));
  const deck = await (await fetch('deck.json', {cache: 'no-cache'})).json();
  await c.addAll(deck.flatMap(x => [`audio/${x.id}_m.mp3`, `audio/${x.id}_h.mp3`]));
  await self.skipWaiting();
})()));

self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k !== V) await caches.delete(k);
  await self.clients.claim();
})()));

self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  const put = res => { if (res.ok && res.status === 200) { const cp = res.clone(); caches.open(V).then(c => c.put(e.request, cp)); } return res; };
  if (u.pathname.includes('/audio/')) {
    // áudio não muda: usa o guardado, senão baixa e guarda
    e.respondWith(caches.match(e.request, {ignoreSearch: true}).then(r => r || fetch(e.request).then(put)));
    return;
  }
  // resto: tenta a internet (para pegar atualizações) e usa o guardado se estiver offline
  e.respondWith(fetch(e.request, {cache: 'no-cache'}).then(put).catch(() => caches.match(e.request, {ignoreSearch: true})));
});
