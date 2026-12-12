/* 星宠成长记 · 离线缓存（添加到主屏幕后断网也能打开）
   页面与图标：在线优先、失败读缓存；外部图片（宠物立绘）与 GitHub API 不拦截 */
const CACHE = 'xingchong-v10';
const LOCAL = ['./', './index.html', './install.html', './manifest.json', './icon-192.png', './icon-512.png', './icon-180.png', './icon-maskable-512.png'];

self.addEventListener('install', e => {
  e.waitUntil((async () => {
    const c = await caches.open(CACHE);
    for (const u of LOCAL) {
      try { await c.add(new Request(u, {cache: 'reload'})); } catch (err) {}
    }
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const u = new URL(req.url);
  if (u.origin !== self.location.origin) return;          // 外部资源交给浏览器
  const isPage = req.mode === 'navigate' || /index\.html|\.\//.test(u.pathname) || u.pathname.endsWith('/');

  if (isPage) {
    e.respondWith((async () => {
      try {
        const fresh = await fetch(req, {cache: 'no-store'});
        const c = await caches.open(CACHE);
        c.put('./index.html', fresh.clone());
        return fresh;
      } catch (err) {
        const c = await caches.open(CACHE);
        return (await c.match(req)) || (await c.match('./index.html')) || (await c.match('./')) ||
          new Response('<h1>星宠成长记</h1><p>当前离线，联网后再打开即可。</p>', {headers: {'Content-Type': 'text/html; charset=utf-8'}});
      }
    })());
    return;
  }

  e.respondWith((async () => {
    const c = await caches.open(CACHE);
    const hit = await c.match(req);
    if (hit) return hit;
    try {
      const res = await fetch(req);
      if (res && res.status === 200) c.put(req, res.clone());
      return res;
    } catch (err) {
      return new Response('', {status: 504});
    }
  })());
});


