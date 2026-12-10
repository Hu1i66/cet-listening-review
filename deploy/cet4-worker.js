function reply(body, type, status = 200, maxAge = 0) {
  return new Response(body, {
    status,
    headers: {
      'Content-Type': type,
      'Cache-Control': maxAge
        ? `public, max-age=${maxAge}, s-maxage=${maxAge}, stale-while-revalidate=86400${maxAge >= 604800 ? ', immutable' : ''}`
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

function jsonReply(value, status = 200, maxAge = 0) {
  return reply(JSON.stringify(value), 'application/json; charset=utf-8', status, maxAge);
}

function cleanDictionaryText(value) {
  if (Array.isArray(value)) return value.map(cleanDictionaryText).filter(Boolean).join(' ');
  if (value && typeof value === 'object') return cleanDictionaryText(value.i ?? value);
  return String(value || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

async function translateWord(query) {
  const youdao = (async () => {
    const dictionaries = encodeURIComponent('{"count":1,"dicts":[["ec"]]}');
    const url = `https://dict.youdao.com/jsonapi?q=${encodeURIComponent(query)}&dicts=${dictionaries}`;
    const upstream = await fetch(url, {
      headers: {
        Accept: 'application/json',
        Referer: 'https://www.youdao.com/',
        'User-Agent': 'Mozilla/5.0',
      },
      signal: AbortSignal.timeout(9000),
      cf: {cacheEverything: true, cacheTtl: 86400},
    });
    if (!upstream.ok) throw new Error(`Youdao translation returned ${upstream.status}`);
    const data = await upstream.json();
    const word = data?.ec?.word?.[0] || data?.simple?.word?.[0] || {};
    const definitions = (word?.trs || [])
      .flatMap(entry => entry?.tr || [])
      .map(entry => cleanDictionaryText(entry?.l))
      .filter(Boolean);
    if (!definitions.length) throw new Error('Youdao translation returned no result');
    return {
      query,
      phonetic: cleanDictionaryText(word.ukphone || word.usphone || ''),
      translation: definitions[0].slice(0, 320),
      definitions: [...new Set(definitions)].slice(0, 3).map(text => text.slice(0, 320)),
      source: 'youdao',
    };
  })();

  const fallback = (async () => {
    const response = await fetch(
      `https://api.mymemory.translated.net/get?q=${encodeURIComponent(query)}&langpair=en%7Czh-CN`,
      {
      headers: {Accept: 'application/json', 'User-Agent': 'Mozilla/5.0'},
      signal: AbortSignal.timeout(9000),
      cf: {cacheEverything: true, cacheTtl: 86400},
      },
    );
    if (!response.ok) throw new Error(`Fallback translation returned ${response.status}`);
    const data = await response.json();
    const translation = cleanDictionaryText(data?.responseData?.translatedText);
    if (!translation) throw new Error('Fallback translation returned no result');
    return {
      query,
      translation,
      definitions: [translation],
      source: 'mymemory',
    };
  })();

  try {
    return await Promise.any([youdao, fallback]);
  } catch {
    throw new Error('All translation providers failed');
  }
}

export default {
  async fetch(request) {
    const plain = 'text/plain; charset=utf-8';
    if (!['GET', 'HEAD'].includes(request.method)) return reply('Method not allowed', plain, 405);

    const requestUrl = new URL(request.url);
    const {pathname, searchParams} = requestUrl;
    if (pathname === '/api/translate') {
      const query = String(searchParams.get('q') || '').replace(/\s+/g, ' ').trim();
      if (!query || query.length > 80 || !/^[A-Za-z0-9'’\-\s.,;:!?()[\]{}&/]+$/.test(query)
        || (query.match(/[A-Za-z]/g) || []).length < 2) {
        return jsonReply({error: '请选择有效的英文词或短语。'}, 400);
      }
      if (request.method === 'HEAD') return jsonReply({query}, 200, 86400);
      try {
        return jsonReply(await translateWord(query), 200, 86400);
      } catch (error) {
        console.error('Selection translation failed', error.message);
        return jsonReply({error: '翻译暂时不可用，请稍后重试。'}, 502);
      }
    }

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

    if (!pathname.endsWith('/') && Object.hasOwn(ASSETS, `${pathname}/index.html`)) {
      const redirect = new URL(request.url);
      redirect.pathname = `${pathname}/`;
      return Response.redirect(redirect, 308);
    }

    const path = pathname === '/' ? '/index.html'
      : pathname.endsWith('/') ? `${pathname}index.html`
        : pathname;
    if (!Object.hasOwn(ASSETS, path)) return reply('Not found', plain, 404);
    const [type, body] = ASSETS[path];
    const maxAge = path.includes('/vendor/') || path.endsWith('.json') || /\.(?:js|css)$/.test(path)
      ? 31536000
        : 0;
    return reply(request.method === 'HEAD' ? null : body, type, 200, maxAge);
  },
};
