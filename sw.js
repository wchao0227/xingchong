/* 星宠成长记 · 离线缓存（添加到主屏幕后断网也能打开）
   页面：联网优先（拿最新），断网才回落本机缓存 —— 避免换版后一直吐旧页面。
   宠物图：本机优先（秒开），缺了才联网补一张。
   v3.32 起：
     1) 图片缓存桶改「固定名 xingchong-pets」，不再随版本号换 —— 换版本不再把孩子的图整体清掉；
     2) 图片地址带「内容指纹」?h=xxxx，图没变地址就不变，缓存直接命中，只补真正改过的；
     3) 删掉旧的按版本分桶（xingchong-imgs-v*），但绝不动 xingchong-pets*（含历史版本桶，
        由页面先搬家到固定桶，再自己清）。 */
const CACHE = 'xingchong-page-v3.53';     /* 页面缓存：换版本号会让旧页面缓存整体作废 */
const IMGB  = 'xingchong-pets';           /* 图片缓存：固定桶，页面与 SW 共用，永不随版本清 */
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
    await Promise.all(keys.map(k => {
      if (k === CACHE || k === IMGB) return null;
      /* 历史遗留：页面桶、按版本分的图片桶 → 删；xingchong-pets*（含 v 后缀）留给页面搬家 */
      if (/^xingchong-pets/.test(k)) return null;
      return caches.delete(k);
    }));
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

  /* 版本清单与图片指纹表必须每次联网取最新，绝不能吃缓存：
     imgVer 卡旧 = 全站读旧图；指纹卡旧 = 改了图还读旧图 */
  if (/\/manifest\.json$/.test(u.pathname)) {
    e.respondWith(fetch(req, {cache: 'no-store'}).catch(() =>
      new Response('{"imgVer":"3.53"}', {headers: {'Content-Type': 'application/json'}})));
    return;
  }
  if (/\/pets_clean\/imgv\.json$/.test(u.pathname)) {
    e.respondWith(fetch(req, {cache: 'no-store'}).catch(() => new Response('', {status: 504})));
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
    /* 本机优先。地址自带指纹：同地址=同内容，永远不用再问网络。
       v3.37 加固：只认 image/* 的响应才写缓存；命中缓存若类型不对（历史脏条目）就删掉重取 ——
       以前把一次 200 但内容不是图片（或半截）的响应存进固定桶，会让这张图永久白板，换版也不消失。 */
    e.respondWith((async () => {
      const c = await caches.open(IMGB);
      let hit = null;
      try { hit = await c.match(req); } catch (err) {}
      if (hit) {
        const ct = (hit.headers.get('content-type') || '').toLowerCase();
        if (ct.indexOf('image/') === 0) return hit;
        try { await c.delete(req); } catch (err) {}
      }
      try {
        const res = await fetch(req, {cache: 'no-store'});
        const ct = (res && res.headers.get('content-type') || '').toLowerCase();
        if (res && res.status === 200 && ct.indexOf('image/') === 0) {
          try { await c.put(req, res.clone()); } catch (err) {}
        }
        return res;
      } catch (err) {
        return new Response('', {status: 504});
      }
    })());
    return;
  }

  e.respondWith((async () => {
    const c = await caches.open(IMGB);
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
