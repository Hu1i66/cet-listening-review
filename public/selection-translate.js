const MAX_SELECTION_LENGTH = 80;
const MAX_SELECTION_WORDS = 12;
const CACHE_KEY = 'cet-selection-translation-v1';
const DICTIONARY_URL = '/dictionary/cet-site.json?v=20261210-1';

let popover = null;
let activeRequest = null;
let pendingTimer = 0;
let currentText = '';
let suppressHideUntil = 0;
let lastRect = null;
let siteDictionary = null;
let dictionaryPromise = null;
const translationCache = (() => {
  try {
    const cached = JSON.parse(localStorage.getItem(CACHE_KEY) || '{}');
    return new Map(Object.entries(cached).slice(-120));
  } catch {
    return new Map();
  }
})();

function cacheTranslation(text, data) {
  translationCache.delete(text);
  translationCache.set(text, data);
  while (translationCache.size > 120) translationCache.delete(translationCache.keys().next().value);
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(Object.fromEntries(translationCache)));
  } catch {}
}

function loadSiteDictionary() {
  if (siteDictionary || dictionaryPromise) return dictionaryPromise;
  dictionaryPromise = fetch(DICTIONARY_URL)
    .then(response => {
      if (!response.ok) throw new Error(`Dictionary ${response.status}`);
      return response.json();
    })
    .then(data => {
      siteDictionary = data.entries || {};
      return siteDictionary;
    })
    .catch(() => {
      siteDictionary = null;
      return null;
    });
  return dictionaryPromise;
}

function scheduleDictionaryPreload() {
  if (navigator.connection?.saveData) return;
  const start = () => setTimeout(loadSiteDictionary, 300);
  if (document.readyState === 'complete') start();
  else window.addEventListener('load', start, {once: true});
}

function localTranslation(text) {
  const key = text.toLocaleLowerCase().replace(/’/g, "'").replace(/\s+/g, ' ').trim();
  const entry = siteDictionary?.[key];
  if (!entry) return null;
  const definitions = String(entry.translation || '')
    .split('；')
    .map(value => value.trim())
    .filter(Boolean)
    .slice(0, 4);
  if (!definitions.length) return null;
  return {
    query: text,
    phonetic: entry.phonetic || '',
    translation: definitions[0],
    definitions,
    source: 'local',
  };
}

function buildPopover() {
  if (popover) return popover;
  popover = document.createElement('aside');
  popover.className = 'selection-translate-popover';
  popover.hidden = true;
  popover.setAttribute('role', 'dialog');
  popover.setAttribute('aria-label', '划词翻译');
  popover.setAttribute('aria-live', 'polite');
  popover.innerHTML = `
    <div class="selection-translate-head">
      <span>划词翻译</span>
      <button type="button" aria-label="关闭翻译">×</button>
    </div>
    <div class="selection-translate-query">
      <strong lang="en"></strong>
      <span></span>
    </div>
    <p class="selection-translate-result" lang="zh-CN">正在翻译…</p>
    <ul class="selection-translate-definitions" hidden></ul>
    <p class="selection-translate-meta"></p>
  `;
  popover.querySelector('button').addEventListener('click', hidePopover);
  document.body.append(popover);
  return popover;
}

function cleanSelectedText(value) {
  const text = String(value || '')
    .replace(/\s+/g, ' ')
    .replace(/^[\s"'“”‘’()[\]{}<>.,;:!?]+|[\s"'“”‘’()[\]{}<>.,;:!?]+$/g, '')
    .trim();
  if (!text || text.length > MAX_SELECTION_LENGTH) return '';
  if (text.split(' ').length > MAX_SELECTION_WORDS) return '';
  const latin = (text.match(/[A-Za-z]/g) || []).length;
  if (latin < 2 || latin / text.length < 0.55) return '';
  return text;
}

function selectedTextAndRect() {
  const selection = window.getSelection();
  if (!selection || selection.isCollapsed || selection.rangeCount === 0) return null;
  const text = cleanSelectedText(selection.toString());
  if (!text) return null;
  const range = selection.getRangeAt(0);
  const node = range.commonAncestorContainer.nodeType === Node.TEXT_NODE
    ? range.commonAncestorContainer.parentElement
    : range.commonAncestorContainer;
  if (node?.closest?.('input, textarea, select, [contenteditable="true"]')) return null;
  const rects = [...range.getClientRects()].filter(rect => rect.width && rect.height);
  const rect = rects.at(-1) || range.getBoundingClientRect();
  if (!rect || (!rect.width && !rect.height)) return null;
  return {text, rect};
}

function placePopover(rect) {
  if (!popover || !rect) return;
  lastRect = rect;
  popover.style.visibility = 'hidden';
  popover.hidden = false;
  requestAnimationFrame(() => {
    if (!popover || popover.hidden) return;
    const margin = 10;
    const gap = 8;
    const box = popover.getBoundingClientRect();
    const maxLeft = Math.max(margin, window.innerWidth - box.width - margin);
    const left = Math.min(Math.max(margin, rect.left + rect.width / 2 - box.width / 2), maxLeft);
    let top = rect.bottom + gap;
    if (top + box.height > window.innerHeight - margin) top = rect.top - box.height - gap;
    top = Math.min(Math.max(margin, top), Math.max(margin, window.innerHeight - box.height - margin));
    popover.style.left = `${left}px`;
    popover.style.top = `${top}px`;
    popover.style.visibility = 'visible';
  });
}

function setResult(data) {
  if (!popover) return;
  popover.querySelector('.selection-translate-query strong').textContent = data.query || currentText;
  const phonetic = popover.querySelector('.selection-translate-query span');
  phonetic.textContent = data.phonetic ? `/${data.phonetic}/` : '';
  phonetic.hidden = !data.phonetic;
  const definitions = Array.isArray(data.definitions)
    ? data.definitions.filter(Boolean).slice(0, 4)
    : [];
  const result = popover.querySelector('.selection-translate-result');
  result.textContent = definitions[0] || data.translation || '暂未找到释义';
  result.classList.remove('is-loading', 'is-error');
  const list = popover.querySelector('.selection-translate-definitions');
  const extra = definitions.slice(1);
  list.replaceChildren();
  for (const definition of extra) {
    const item = document.createElement('li');
    item.textContent = definition;
    list.append(item);
  }
  list.hidden = extra.length === 0;
  popover.querySelector('.selection-translate-meta').textContent = data.source === 'local'
    ? '本地 CET 词库'
    : data.source === 'youdao' ? '有道词典'
      : data.source === 'mymemory' ? 'MyMemory 机器翻译' : '';
  placePopover(lastRect);
}

function setError(message = '暂时无法翻译，请稍后重试') {
  if (!popover) return;
  const result = popover.querySelector('.selection-translate-result');
  result.textContent = message;
  result.classList.remove('is-loading');
  result.classList.add('is-error');
  popover.querySelector('.selection-translate-definitions').hidden = true;
  popover.querySelector('.selection-translate-meta').textContent = '';
  placePopover(lastRect);
}

async function directFallbackTranslation(text, signal) {
  const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(text)}&langpair=en%7Czh-CN`;
  const response = await fetch(url, {signal, headers: {Accept: 'application/json'}});
  if (!response.ok) throw new Error(`Translation fallback ${response.status}`);
  const data = await response.json();
  const translation = String(data?.responseData?.translatedText || '').trim();
  if (!translation) throw new Error('Translation fallback returned no result');
  return {query: text, translation, definitions: [translation], source: 'mymemory'};
}

async function fetchTranslation(text) {
  activeRequest?.abort();
  activeRequest = new AbortController();
  const signal = activeRequest.signal;
  try {
    const response = await fetch(`/api/translate?q=${encodeURIComponent(text)}`, {
      signal,
      headers: {Accept: 'application/json'},
    });
    if (!response.ok) throw new Error(`Translation ${response.status}`);
    const data = await response.json();
    cacheTranslation(text, data);
    if (text === currentText) setResult(data);
  } catch (error) {
    if (error.name === 'AbortError') return;
    try {
      const data = await directFallbackTranslation(text, signal);
      cacheTranslation(text, data);
      if (text === currentText) setResult(data);
    } catch (fallbackError) {
      if (fallbackError.name !== 'AbortError' && text === currentText) setError();
    }
  }
}

function showTranslation({text, rect}) {
  buildPopover();
  lastRect = rect;
  currentText = text;
  popover.querySelector('.selection-translate-query strong').textContent = text;
  const phonetic = popover.querySelector('.selection-translate-query span');
  phonetic.textContent = '';
  phonetic.hidden = true;
  const result = popover.querySelector('.selection-translate-result');
  result.textContent = '正在翻译…';
  result.className = 'selection-translate-result is-loading';
  popover.querySelector('.selection-translate-definitions').hidden = true;
  popover.querySelector('.selection-translate-meta').textContent = '';
  placePopover(rect);
  const cached = translationCache.get(text);
  const local = cached || localTranslation(text);
  if (local) {
    cacheTranslation(text, local);
    setResult(local);
  } else {
    fetchTranslation(text);
  }
}

function hidePopover() {
  if (!popover) return;
  popover.hidden = true;
  popover.style.visibility = '';
  currentText = '';
  lastRect = null;
  activeRequest?.abort();
}

function scheduleSelectionCheck(delay = 80) {
  window.clearTimeout(pendingTimer);
  pendingTimer = window.setTimeout(() => {
    const selected = selectedTextAndRect();
    if (!selected) {
      if (performance.now() > suppressHideUntil) hidePopover();
      return;
    }
    if (selected.text === currentText && popover && !popover.hidden) {
      lastRect = selected.rect;
      placePopover(selected.rect);
      return;
    }
    showTranslation(selected);
  }, delay);
}

document.addEventListener('pointerdown', event => {
  if (popover?.contains(event.target)) {
    suppressHideUntil = performance.now() + 800;
    return;
  }
  hidePopover();
}, true);

document.addEventListener('pointerup', event => {
  if (!popover?.contains(event.target)) scheduleSelectionCheck(16);
}, true);

document.addEventListener('selectionchange', () => scheduleSelectionCheck(80));

document.addEventListener('keyup', event => {
  if (event.shiftKey || event.key.startsWith('Arrow')) scheduleSelectionCheck(80);
});

document.addEventListener('keydown', event => {
  if (event.key === 'Escape') hidePopover();
});

window.addEventListener('scroll', hidePopover, {passive: true});
window.addEventListener('resize', hidePopover, {passive: true});
scheduleDictionaryPreload();
