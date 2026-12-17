'use strict';

// 发布新版本时修改版本号，激活后自动清理旧缓存。
const CACHE_PREFIX = 'fbl-pwa-';
const CACHE_VERSION = 'v1.0.1';
const CACHE_NAME = CACHE_PREFIX + CACHE_VERSION;

const APP_ROOT = new URL('./', self.location.href);

const ASSETS = [
  './index.html',
  './manifest.webmanifest',
  './icon.svg',
  './sw.js'
].map(path => new URL(path, APP_ROOT).href);

const INDEX_URL = new URL('./index.html', APP_ROOT).href;
const ASSET_URLS = new Set(ASSETS);

// 安装阶段预缓存全部应用文件。
// 任一核心文件缓存失败时，本次安装失败，已有版本仍可继续使用。
self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);

    const requests = ASSETS.map(url => new Request(url, {
      cache: 'reload',
      credentials: 'same-origin'
    }));

    await cache.addAll(requests);
    await self.skipWaiting();
  })());
});

// 只清理本应用创建的旧缓存，不影响同域其他应用。
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const cacheNames = await caches.keys();

    await Promise.all(
      cacheNames
        .filter(name => name.startsWith(CACHE_PREFIX) && name !== CACHE_NAME)
        .map(name => caches.delete(name))
    );

    await self.clients.claim();
  })());
});

// 静态资源优先使用缓存，缺失时尝试从网络恢复。
async function serveAsset(url) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(url);

  if (cached) return cached;

  try {
    const response = await fetch(url, {
      credentials: 'same-origin',
      cache: 'no-cache'
    });

    if (response.ok && response.type === 'basic') {
      try {
        await cache.put(url, response.clone());
      } catch {
        // 缓存空间不足时仍正常返回网络响应。
      }
    }

    return response;
  } catch {
    return new Response('资源暂时不可用，请联网后重试。', {
      status: 503,
      statusText: 'Service Unavailable',
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'no-store'
      }
    });
  }
}

// 将应用根目录和 index.html 导航统一映射至缓存入口。
// 兼容子目录部署、查询参数及主屏幕启动。
self.addEventListener('fetch', event => {
  const request = event.request;

  // 不拦截 API 请求，不缓存任何密钥、课堂描述或生成结果。
  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  // 不处理外部服务请求。
  if (url.origin !== APP_ROOT.origin) return;

  // 避免处理不属于当前应用目录的资源。
  if (!url.pathname.startsWith(APP_ROOT.pathname)) return;

  const normalizedURL = new URL(url.href);
  normalizedURL.search = '';
  normalizedURL.hash = '';

  const isAppEntry =
    normalizedURL.href === APP_ROOT.href ||
    normalizedURL.href === INDEX_URL;

  if (request.mode === 'navigate' && isAppEntry) {
    event.respondWith(serveAsset(INDEX_URL));
    return;
  }

  // 只处理明确列出的静态文件。
  if (ASSET_URLS.has(normalizedURL.href)) {
    event.respondWith(serveAsset(normalizedURL.href));
  }
});
