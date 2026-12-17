/* 星宠成长记 · 离线缓存（添加到主屏幕后断网也能打开）
   页面：联网优先（拿最新），断网才回落本机缓存 —— 避免换版后一直吐旧页面。
   宠物图：先出本机缓存（秒开），同时后台确认；有新版本就替换。
   外部图片（CDN）与 GitHub API 不拦截。
   v44 修复：
     1) manifest.json 不进缓存，否则 imgVer 永久卡旧值（v43 已修）；
     2) 页面改「联网优先」，旧策略是缓存优先，导致换版后平板永远先看到旧页面/旧图；
     3) 激活时若发现版本换代，主动把已打开的页面整页刷新一次 —— 用户不用手动刷两次。 */
const CACHE = 'xingchong-page-v3.31';     /* 页面缓存：换版本号会让旧页面缓存整体作废 */
const IMGC  = 'xingchong-imgs-v3.31';     /* 宠物图缓存：换版本会把旧立绘桶整体清掉 */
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

    /* 版本换代：把已经开着的页面整页刷一次，免得用户看到旧版还以为没更新。
       只在标记变化时触发一次，不会循环刷新。 */
    try {
      const mark = 'sw-mark:' + CACHE;
      if (localStorage.getItem('__xc_sw_mark') !== mark) {
        localStorage.setItem('__xc_sw_mark', mark);
        if (localStorage.getItem('__xc_no_nav') === '1') {
          localStorage.removeItem('__xc_no_nav');   /* 用户刚点过「一键重建」，本身已经在跳转，别再刷第二次 */
        } else {
          const cls = await self.clients.matchAll({type: 'window'});
          for (const cl of cls) { try { await cl.navigate(cl.url); } catch (err) {} }
        }
      }
    } catch (err) {}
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
      new Response('{"imgVer":"3.31"}', {headers: {'Content-Type': 'application/json'}})));
    return;
  }

  const isPage = req.mode === 'navigate' || /index\.html/.test(u.pathname) || u.pathname.endsWith('/');
  const isPet  = /\/pets(_clean)?\//.test(u.pathname);

  if (isPage) {
    /* 联网优先：拿到最新页面；断网时回落本机缓存 */
    e.respondWith((async () => {
      try {
        const res = await fetch(req, {cache: 'no-store'});
        if (res && res.ok) {
          try { const c = await caches.open(CACHE); await c.put('./index.html', res.clone()); } catch (err) {}
          return res;
        }
      } catch (err) {}
      const c = await caches.open(CACHE);
      const hit = (await c.match('./index.html')) || (await c.match(req, {ignoreSearch: true}));
      return hit || new Response('<h1>星宠成长记</h1><p>当前离线，联网后再打开即可。</p>',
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
