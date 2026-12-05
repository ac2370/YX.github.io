/* =========================================================================
 * sw.js — 小手机的 Service Worker
 * 只干一件事：接住服务端推来的消息，在通知栏弹出来；点通知回到 App。
 * 必须放在根目录，作用域才是整个站。
 * ========================================================================= */

self.addEventListener('install', function () {
  self.skipWaiting();
});

self.addEventListener('activate', function (e) {
  e.waitUntil(self.clients.claim());
});

function readPayload(e) {
  if (!e.data) return {};
  try {
    var d = e.data.json();
    return d && typeof d === 'object' ? d : { body: String(d) };
  } catch (err) {
    return { body: e.data.text() };
  }
}

self.addEventListener('push', function (e) {
  var d = readPayload(e);
  var title = d.title || '小手机';
  var body = d.body || '有人在等你';
  var url = d.url || './';

  e.waitUntil(
    self.registration.showNotification(title, {
      body: body,
      tag: d.tag || 'miya-bridge',
      renotify: true,
      silent: false,
      lang: 'zh-CN',
      icon: './assets/icon-192.png',
      badge: './assets/icon-192.png',
      data: { url: url, at: Date.now() }
    })
  );
});

self.addEventListener('notificationclick', function (e) {
  e.notification.close();
  var target = (e.notification.data && e.notification.data.url) || './';

  e.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (list) {
      for (var i = 0; i < list.length; i++) {
        var c = list[i];
        if (c.url && c.url.indexOf(self.registration.scope) === 0) {
          if (c.focus) c.focus();
          if (c.navigate) return c.navigate(target);
          return c;
        }
      }
      if (self.clients.openWindow) return self.clients.openWindow(target);
    })
  );
});