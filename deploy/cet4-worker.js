function reply(body, type, status = 200, maxAge = 0) {
  return new Response(body, {
    status,
    headers: {
      'Content-Type': type,
      'Cache-Control': maxAge
        ? `public, max-age=${maxAge}, s-maxage=${maxAge}, stale-while-revalidate=86400`
        : 'no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

function examFragment(html) {
  const opening = /<section\b[^>]*\bid=["']qa["'][^>]*>/i.exec(html);
  if (!opening) return null;
  const start = opening.index + opening[0].length;
  const end = html.indexOf('</section>', start);
  if (end < 0) return null;
  return `<section id="qa">${html.slice(start, end)}</section>`;
}

export default {
  async fetch(request) {
    const plain = 'text/plain; charset=utf-8';
    if (!['GET', 'HEAD'].includes(request.method)) return reply('Method not allowed', plain, 405);

    const {pathname} = new URL(request.url);
    const source = /^\/source\/(?:(cet6)\/)?(\d{4}-\d{2}-[12])$/.exec(pathname);
    const [, exam = 'cet4', slug] = source ?? [];
    const paperId = exam === 'cet6' ? slug : `cet4-${slug}`;
    if (slug && Object.hasOwn(ASSETS, `/data/${paperId}.json`)) {
      try {
        const upstream = await fetch(`https://english-exam.lazynote.cn/${exam}/sections/listening/${slug}/`, {
          redirect: 'manual',
          signal: AbortSignal.timeout(20000),
          cf: {cacheEverything: true, cacheTtl: 86400},
        });
        if (upstream.ok && upstream.headers.get('content-type')?.startsWith('text/html')) {
          // The client reads exam text from an inert document. Never serve upstream HTML as a page.
          const fragment = request.method === 'HEAD' ? null : examFragment(await upstream.text());
          if (request.method !== 'HEAD' && !fragment) throw new Error('Question section not found');
          return reply(fragment, plain, 200, 86400);
        }
      } catch (error) {
        console.error('Exam source unavailable', exam, slug, error.message);
      }
      return reply('试卷来源暂时无法访问，请稍后重试。', plain, 502);
    }

    const path = pathname === '/' ? '/index.html' : pathname;
    if (!Object.hasOwn(ASSETS, path)) return reply('Not found', plain, 404);
    const [type, body] = ASSETS[path];
    const maxAge = path.includes('/vendor/') ? 86400
      : path.startsWith('/data/') || /\.(?:js|css)$/.test(path) ? 300
        : 0;
    return reply(request.method === 'HEAD' ? null : body, type, 200, maxAge);
  },
};
