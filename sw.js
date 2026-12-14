/* 星宠成长记 · 离线缓存（添加到主屏幕后断网也能打开）
   页面：先出本机缓存（秒开），同时后台向服务器确认一次并更新缓存；
         下次打开就是最新版，版本切换靠 CACHE 名整体换桶，不会卡旧页面。
   宠物图：先出本机缓存（秒开），同时后台确认；有新版本就替换。
   外部图片（CDN）与 GitHub API 不拦截。
   v43 修复：manifest.json 不再进缓存，否则 imgVer 会永久卡在旧值，导致整站一直读旧立绘。 */
const CACHE = 'xingchong-page-v43';     /* 页面缓存：换版本号会让旧页面缓存整体作废 */
const IMGC  = 'xingchong-imgs-v11';     /* 宠物图缓存：换版本会把旧立绘桶整体清掉（本次素材全量重绘必须换） */
const LOCAL = ['./', './index.html', './install.html', './icon-192.png', './icon-512.png', './icon-180.png', './icon-maskable-512.png'];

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

  /* 版本清单必须每次联网取最新，绝不能吃缓存：imgVer 卡旧 = 全站读旧图 */
  if (/\/manifest\.json$/.test(u.pathname)) {
    e.respondWith(fetch(req, {cache: 'no-store'}).catch(() =>
      new Response('{"imgVer":11}', {headers: {'Content-Type': 'application/json'}})));
    return;
  }

  const isPage = req.mode === 'navigate' || /index\.html/.test(u.pathname) || u.pathname.endsWith('/');
  const isPet  = /\/pets\//.test(u.pathname);

  if (isPage) {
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
      if (hit) return hit;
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
      if (hit) { net.then(()=>{}); return hit; }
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