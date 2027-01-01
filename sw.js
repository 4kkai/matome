// まとめノート：自分のファイルはネット優先（更新がすぐ反映される）。遅いとき・オフラインのときは、前に保存したものを使う
const CACHE = 'matome-202701011223', IMG = 'matome-img', OUT = 'matome-out'
const SHELL = ["./", "app.js", "firebase-config.js", "icon-192.png", "icon-512.png", "icon-maskable-512.png", "manifest.webmanifest", "pdf-lib.js", "pdf-make.js", "sample.js", "scene-che-s.svg", "scene-che-w.svg", "scene-eng-s.svg", "scene-eng-w.svg", "scene-etc-s.svg", "scene-etc-w.svg", "scene-geo-s.svg", "scene-geo-w.svg", "scene-inf-s.svg", "scene-inf-w.svg", "scene-jpn-s.svg", "scene-jpn-w.svg", "scene-mat-s.svg", "scene-mat-w.svg", "scene-phy-s.svg", "scene-phy-w.svg", "standalone.js", "style.css", "vendor.js"]
const CDN = ['www.gstatic.com', 'cdn.jsdelivr.net', 'fonts.googleapis.com', 'fonts.gstatic.com']
const FAR = [...['app', 'auth', 'firestore'].map(m => `https://www.gstatic.com/firebasejs/13.4.0/firebase-${m}.js`), ...["https://fonts.googleapis.com/css2?family=BIZ+UDPGothic:wght@400;700&display=swap", "https://cdn.jsdelivr.net/npm/katex@0.16.21/dist/katex.min.css"]]
self.addEventListener('install', e => { e.waitUntil(caches.open(OUT).then(c => Promise.all(FAR.map(async u => await c.match(u) || c.add(u).catch(() => {}))))); e.waitUntil(caches.open(CACHE).then(c => Promise.all(SHELL.map(u => c.add(new Request(u, { cache: 'reload' })).catch(() => {}))))); self.skipWaiting() })
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('matome-') && ![CACHE, IMG, OUT].includes(k)).map(k => caches.delete(k)))).then(() => self.clients.claim())))
const old = r => caches.open(CACHE).then(c => c.match(r, { ignoreSearch: true }))
self.addEventListener('fetch', e => {
  const r = e.request, u = new URL(r.url); if (r.method !== 'GET') return
  if (u.origin === location.origin) {
    if (u.pathname.includes('/_img/')) return e.respondWith(caches.open(IMG).then(c => c.match(u.origin + u.pathname)).then(m => m || new Response('', { status: 404 })))
    const net = fetch(r).then(res => { if (res.ok) { const c2 = res.clone(); caches.open(CACHE).then(c => c.put(u.origin + u.pathname, c2)) } return res })
    e.waitUntil(net.catch(() => {}))
    return e.respondWith((async () => {
      const have = await old(r); if (!have) return net.catch(async err => { const home = r.mode === 'navigate' && await old('./'); if (home) return home; throw err })
      return Promise.race([net.catch(() => have), new Promise(ok => setTimeout(() => ok(have), 2500))])
    })())
  }
  if (CDN.includes(u.hostname)) e.respondWith(caches.open(OUT).then(async c => { const m = await c.match(r); if (m) return m; const res = await fetch(r); if (res.ok || res.type === 'opaque') c.put(r, res.clone()); return res }))
})
