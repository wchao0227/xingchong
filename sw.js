/* 星宠成长记 · 离线缓存（添加到主屏幕后断网也能打开）
   页面：先出本机缓存（秒开），同时后台向服务器确认一次并更新缓存；
         下次打开就是最新版，版本切换靠 CACHE 名整体换桶，不会卡旧页面。
   宠物图：先出本机缓存（秒开），同时后台确认；有新版本就替换。
   外部图片（CDN）与 GitHub API 不拦截。 */
const CACHE = 'xingchong-page-v42';     /* 页面缓存：换版本号会让旧页面缓存整体作废 */
const IMGC  = 'xingchong-imgs-v10';         /* 宠物图缓存：跨版本保留，避免每次发版都重下 400+ 张立绘 */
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
    await Promise.all(keys.filter(k => k !== CACHE && k !== IMGC).map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const u = new URL(req.url);
  if (u.origin !== self.location.origin) return;          /* 外部资源交给浏览器 */
  const isPage = req.mode === 'navigate' || /index\.html/.test(u.pathname) || u.pathname.endsWith('/');
  const isPet  = /\/pets\//.test(u.pathname);

  if (isPage) {
    /* 后台刷新：立刻发出，不阻塞页面显示；成功后写回缓存供下次使用 */
    const netP = fetch(req, {cache: 'no-store'}).then(async res => {
      if (res && res.ok) {
        try { const c = await caches.open(CACHE); await c.put('./index.html', res.clone()); } catch (err) {}
      }
      return res;
    }).catch(() => null);
    e.waitUntil(netP);

    e.respondWith((async () => {
      const c = await caches.open(CACHE);
      const hit = (await c.match('./index.html')) || (await c.match(req, {ignoreSearch: true}));
      if (hit) return hit;                                /* 有缓存立刻出，页面秒开 */
      const res = await netP;
      return res || (await c.match('./index.html')) ||
        new Response('<h1>星宠成长记</h1><p>当前离线，联网后再打开即可。</p>',
          {headers: {'Content-Type': 'text/html; charset=utf-8'}});
    })());
    return;
  }

  if (isPet) {
    e.respondWith((async () => {
      const c = await caches.open(IMGC);
      const hit = await c.match(req);
      const net = fetch(req, {cache: 'no-store'}).then(res => {
        if (res && res.status === 200) c.put(req, res.clone());
        return res;
      }).catch(() => null);
      if (hit) { net.then(()=>{}); return hit; }            /* 有缓存先出图，网络在后台更新 */
      const res = await net;
      return res || new Response('', {status: 504});
    })());
    return;
  }

  e.respondWith((async () => {
    const c = await caches.open(IMGC);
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
