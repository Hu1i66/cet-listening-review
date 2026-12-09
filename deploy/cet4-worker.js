function reply(body, type, status = 200, maxAge = 0) {
  return new Response(body, {
    status,
    headers: {
      'Content-Type': type,
      'Cache-Control': maxAge ? `public, max-age=${maxAge}` : 'no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

export default {
  async fetch(request) {
    const plain = 'text/plain; charset=utf-8';
    if (!['GET', 'HEAD'].includes(request.method)) return reply('Method not allowed', plain, 405);

    const {pathname} = new URL(request.url);
    const slug = /^\/source\/(\d{4}-\d{2}-[12])$/.exec(pathname)?.[1];
    if (slug && Object.hasOwn(ASSETS, `/data/cet4-${slug}.json`)) {
      try {
        const upstream = await fetch(`https://english-exam.lazynote.cn/cet4/sections/listening/${slug}/`, {
          redirect: 'manual',
          signal: AbortSignal.timeout(10000),
        });
        if (upstream.ok && upstream.headers.get('content-type')?.startsWith('text/html')) {
          // The client reads exam text from an inert document. Never serve upstream HTML as a page.
          const body = request.method === 'HEAD' ? null : await upstream.text();
          return reply(body, plain, 200, 300);
        }
      } catch (error) {
        console.error('Exam source unavailable', slug, error.message);
      }
      return reply('试卷来源暂时无法访问，请稍后重试。', plain, 502);
    }

    const path = pathname === '/' ? '/index.html' : pathname;
    if (!Object.hasOwn(ASSETS, path)) return reply('Not found', plain, 404);
    const [type, body] = ASSETS[path];
    return reply(request.method === 'HEAD' ? null : body, type, 200, path.includes('/vendor/') ? 86400 : 0);
  },
};
