// Only plain launches get a fallback. Never intercept sign-in redirects, API requests or attachments.
self.addEventListener('fetch', event => {
  const {request} = event;
  if (request.mode !== 'navigate' || request.method !== 'GET' ||
      request.url !== self.location.origin + '/') return;
  event.respondWith(fetch(request).catch(() => new Response(`<!doctype html>
    <html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
    <title>Linker · 인터넷 연결 확인</title><style>
    body{color-scheme:light dark;margin:0;min-height:100dvh;display:grid;place-items:center;text-align:center;
      background:Canvas;color:CanvasText;font:16px/1.6 system-ui}main{padding:24px}h1{font-size:21px}
    a{display:inline-block;margin-top:12px;border-radius:12px;padding:12px 24px;text-decoration:none;background:CanvasText;color:Canvas}
    </style><main><strong>Linker</strong><h1>인터넷 연결을 확인해 주세요</h1>
    <p>네트워크에 연결하면 학습을 이어갈 수 있어요.</p><a href="/">다시 시도</a></main></html>`, {
    headers: {'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store'}
  })));
});
