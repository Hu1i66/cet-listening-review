// MyMemory limits each query to 500 UTF-8 bytes. Keep whole sentences together
// and split an unusually long sentence at word boundaries.
function memoryChunks(text) {
  const encoder = new TextEncoder();
  const fits = value => encoder.encode(value).length <= 500;
  const chunks = [];
  let pending = '';
  for (const {segment} of new Intl.Segmenter('en', {granularity: 'sentence'}).segment(text)) {
    const sentence = segment.trim();
    if (!sentence) continue;
    const units = fits(sentence) ? [sentence] : sentence.split(/\s+/);
    for (const unit of units) {
      if (!fits(unit)) throw new Error('Word exceeds provider limit');
      const combined = pending ? pending + ' ' + unit : unit;
      if (fits(combined)) pending = combined;
      else { chunks.push(pending); pending = unit; }
    }
  }
  if (pending) chunks.push(pending);
  return chunks;
}

async function memoryTranslation(query, signal) {
  const params = new URLSearchParams({q: query, langpair: 'en|zh-CN'});
  const response = await fetch('https://api.mymemory.translated.net/get?' + params, {signal});
  if (!response.ok) throw new Error('Translation unavailable');
  const data = await response.json();
  const translation = data.responseData?.translatedText?.trim();
  if (Number(data.responseStatus) !== 200 || data.quotaFinished || !translation || !/\p{Script=Han}/u.test(translation)) {
    throw new Error('No Chinese translation');
  }
  return translation;
}

async function googleTranslation(query, signal) {
  const params = new URLSearchParams({client: 'gtx', sl: 'en', tl: 'zh-CN', dt: 't', q: query});
  const response = await fetch('https://translate.googleapis.com/translate_a/single?' + params, {signal});
  if (!response.ok) throw new Error('Translation unavailable');
  const data = await response.json();
  const translation = data[0].map(part => part[0] || '').join('').trim();
  if (!/\p{Script=Han}/u.test(translation)) throw new Error('No Chinese translation');
  return {query, translation, source: 'google'};
}

async function memorySentence(query, signal) {
  const chunks = memoryChunks(query);
  const translated = [];
  for (let i = 0; i < chunks.length; i += 4) {
    translated.push(...await Promise.all(chunks.slice(i, i + 4).map(text => memoryTranslation(text, signal))));
  }
  return {query, translation: translated.join(''), source: 'mymemory'};
}

export async function firstTranslation(primaryRequest, backupRequest, signal, delay) {
  const controller = new AbortController();
  const signals = [controller.signal, AbortSignal.timeout(10000)];
  if (signal) signals.push(signal);
  const combined = AbortSignal.any(signals);
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const timer = setTimeout(release, delay);
  const primary = primaryRequest(combined).catch(error => {
    release();
    throw error;
  });
  try {
    return await Promise.any([primary, gate.then(() => {
      combined.throwIfAborted();
      return backupRequest(combined);
    })]);
  } finally {
    clearTimeout(timer);
    controller.abort();
    release();
  }
}

export function translateSentence(query, signal) {
  return firstTranslation(
    active => googleTranslation(query, active),
    active => memorySentence(query, active),
    signal, 350,
  );
}
