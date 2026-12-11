import {annotatedSense, bilingualSense, constructionSense} from './context-sense.js?v=1';
import {firstTranslation, translateSentence} from './sentence-translation.js?v=2';

const MAX_SELECTION_LENGTH = 4000;
const CACHE_KEY = 'cet-selection-translation-v2';
const DICTIONARY_URL = '/dictionary/cet-site.json?v=20261210-1';

let popover = null;
let activeRequest = null;
let pendingTimer = 0;
let dragging = false;
let stopReading = () => {};
let currentText = '';
let currentKey = '';
let suppressHideUntil = 0;
let lastRect = null;
let placementFrame = 0;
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
      dictionaryPromise = null;
      return null;
    });
  return dictionaryPromise;
}

function scheduleDictionaryPreload() {
  if (navigator.connection?.saveData) return;
  loadSiteDictionary();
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

function addReadingSpeech(header) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'selection-speak';
  button.textContent = '朗读';
  button.setAttribute('aria-label', '朗读所选英文');
  header.insertBefore(button, header.lastElementChild);
  const synth = window.speechSynthesis;
  if (!synth || !window.SpeechSynthesisUtterance) {
    button.disabled = true;
    button.textContent = '此浏览器无朗读功能';
    return;
  }
  let active = null;
  const reset = () => {
    active = null;
    button.textContent = '朗读';
    button.setAttribute('aria-label', '朗读所选英文');
  };
  stopReading = () => {
    const wasActive = Boolean(active);
    reset();
    if (wasActive) synth.cancel();
  };
  button.addEventListener('mousedown', event => event.preventDefault());
  button.addEventListener('click', () => {
    if (active) { stopReading(); return; }
    if (!currentText) return;
    const speech = new SpeechSynthesisUtterance(currentText);
    const local = synth.getVoices().filter(v => v.localService && /^en(?:[-_]|$)/i.test(v.lang));
    const voice = local.find(v => v.default) || local.find(v => /Samantha|Aria|David|Zira|Alex/i.test(v.name))
      || local.find(v => /Daniel/i.test(v.name));
    speech.lang = voice?.lang || 'en-US';
    if (voice) speech.voice = voice;
    active = speech;
    button.textContent = '停止';
    button.setAttribute('aria-label', '停止朗读');
    speech.onend = () => { if (active === speech) reset(); };
    speech.onerror = () => {
      if (active !== speech) return;
      reset();
      button.textContent = '朗读失败 · 重试';
    };
    synth.speak(speech);
  });
  window.addEventListener('pagehide', stopReading);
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
    <p class="selection-translate-context" hidden></p>
    <p class="selection-translate-result" lang="zh-CN">正在翻译…</p>
    <ul class="selection-translate-definitions" hidden></ul>
    <p class="selection-translate-meta"></p>
  `;
  popover.querySelector('button').addEventListener('click', hidePopover);
  if (document.getElementById('reading-catalog-bootstrap')) addReadingSpeech(popover.querySelector('.selection-translate-head'));
  document.body.append(popover);
  return popover;
}

const readingReferences = new Map();
export function preloadReadingReferences(id) {
  if (readingReferences.has(id)) return;
  readingReferences.set(id, {});
  fetch(`../dictionary/reading/${encodeURIComponent(id)}.json?v=2`)
    .then(response => response.ok ? response.json() : {})
    .then(entries => readingReferences.set(id, entries))
    .catch(() => readingReferences.delete(id));
}

function referenceTranslation(text) {
  const entries = readingReferences.get(document.getElementById('set')?.value);
  if (!entries) return null;
  const paragraphs = text.split('\n').map(line => Object.hasOwn(entries, line) ? line : line + '.');
  if (!paragraphs.every(p => Object.hasOwn(entries, p))) return null;
  return {query: text, translation: paragraphs.map(p => entries[p]).join('\n'), source: 'reference'};
}

const sentenceSegments = new Intl.Segmenter('en', {granularity: 'sentence'});

function markedSentence(range, block, word) {
  if (!block || block.closest('.word-bank') || word.includes('\n')) return '';
  const prefix = range.cloneRange();
  prefix.selectNodeContents(block);
  prefix.setEnd(range.startContainer, range.startOffset);
  const selectedOffset = range.toString().indexOf(word);
  if (selectedOffset < 0) return '';
  const label = block.firstElementChild?.matches('.paragraph-label, .option-letter, .reading-option-letter')
    ? block.firstElementChild.textContent.length : 0;
  const source = block.textContent.slice(label);
  const start = prefix.toString().length + selectedOffset - label;
  const end = start + word.length;
  if (source.slice(start, end) !== word || /[A-Za-z]/.test(source[start - 1] || '') || /[A-Za-z]/.test(source[end] || '')) return '';
  const sentence = sentenceSegments.segment(source).containing(start);
  if (!sentence) return '';
  const before = source.slice(sentence.index, start);
  const after = source.slice(end, sentence.index + sentence.segment.length);
  if (!/[A-Za-z]/.test(before + after) || sentence.segment.length > MAX_SELECTION_LENGTH - 2
      || /[【】]/.test(sentence.segment)) return '';
  return (before + '【' + word + '】' + after).replace(/\s+/g, ' ').trim();
}

function selectedTextAndRect() {
  const selection = window.getSelection();
  if (!selection || selection.isCollapsed || !selection.rangeCount) return null;
  const range = selection.getRangeAt(0).cloneRange();
  const blockOf = node => (node.nodeType === Node.TEXT_NODE ? node.parentElement : node)
    ?.closest('p, li, blockquote, .transcript-line, .reading-option, .option-text, .review-row');
  if (popover?.contains(range.startContainer) || popover?.contains(range.endContainer)) return null;
  const first = blockOf(range.startContainer);
  const last = blockOf(range.endContainer);
  let text = selection.toString().trim();
  if (first?.classList.contains('passage-paragraph') && last?.classList.contains('passage-paragraph')
      && first.parentElement === last.parentElement) {
    const pieces = [];
    for (let paragraph = first; paragraph; paragraph = paragraph.nextElementSibling) {
      if (!paragraph.matches('.passage-paragraph')) continue;
      const part = range.cloneRange();
      if (paragraph !== first) part.setStart(paragraph, 0);
      if (paragraph !== last) part.setEnd(paragraph, paragraph.childNodes.length);
      const fragment = part.cloneContents();
      fragment.querySelectorAll('.paragraph-label').forEach(label => label.remove());
      pieces.push(fragment.textContent);
      if (paragraph === last) break;
    }
    text = pieces.join('\n').trim();
  }
  if (first && last) {
    const prefix = range.cloneRange();
    prefix.selectNodeContents(first);
    prefix.setEnd(range.startContainer, range.startOffset);
    const suffix = range.cloneRange();
    suffix.selectNodeContents(last);
    suffix.setStart(range.endContainer, range.endOffset);
    if (first !== last || /\s/.test(text)) {
      const badge = first.firstElementChild;
      const leadingText = prefix.toString().slice(badge?.matches('.option-letter, .reading-option-letter, .paragraph-label') ? badge.textContent.length : 0);
      if (/[A-Za-z]$/.test(leadingText) && /^[A-Za-z]/.test(range.toString())) {
        text = text.replace(/^[A-Za-z’'-]+[.,;:!?“”"'’)]*\s*/, '');
      }
      if (/^[A-Za-z]/.test(suffix.toString()) && /[A-Za-z]$/.test(range.toString())) {
        text = text.replace(/\s*[A-Za-z’'-]+$/, '');
      }
    }
  }
  text = text.split(/\n+/).map(line => line.trim().replace(/\s+/g, ' ')).filter(Boolean).join('\n');
  if (!/[A-Za-z]/.test(text) || (text.match(/[A-Za-z]/g) || []).length / text.length < 0.45) return null;
  if (/^[\s"'“‘(]*[A-Za-z]+[.,;:!?”’)"']*$/.test(text)) text = text.replace(/^[^A-Za-z]+|[^A-Za-z]+$/g, '');
  const node = range.commonAncestorContainer.nodeType === Node.TEXT_NODE
    ? range.commonAncestorContainer.parentElement
    : range.commonAncestorContainer;
  if (node?.closest?.('input, textarea, select, [contenteditable="true"]')) return null;
  const rects = [...range.getClientRects()].filter(rect => rect.width && rect.height);
  // A DOM Range is ordered by document position even for an upward drag.
  const focus = document.createRange();
  focus.setStart(selection.focusNode, selection.focusOffset);
  focus.collapse(true);
  const caret = focus.getBoundingClientRect();
  const backward = selection.focusNode === range.startContainer && selection.focusOffset === range.startOffset;
  const rect = caret.height ? caret : (backward ? rects[0] : rects.at(-1)) || range.getBoundingClientRect();
  if (!rect || (!rect.width && !rect.height)) return null;
  const context = first === last ? markedSentence(range, first, text) : '';
  const phrase = /\s/.test(text);
  const sentence = context.replace(/[【】]/g, '');
  const reference = phrase && context && (referenceTranslation(sentence) || referenceTranslation(first.textContent.slice(first.firstElementChild?.matches('.paragraph-label') ? first.firstElementChild.textContent.length : 0).trim()));

  const option = node?.closest('[data-choice-meaning]') || (first === last && first?.querySelector('[data-choice-meaning]'));
  if (option && text === first?.textContent.trim()) text = option.textContent.trim();
  const withoutStop = value => value.trim().replace(/[.!?]+$/, '');
  const choiceMeaning = option && withoutStop(option.textContent) === withoutStop(text) ? option.dataset.choiceMeaning : '';
  const key = context ? JSON.stringify([text, context]) : text;
  let localSense = '';
  if (context && /^[a-z]+(?:['’-][a-z]+)*$/i.test(text)) {
    localSense = annotatedSense(context) || constructionSense(context);
    if (!localSense && siteDictionary) {
      let original = sentence;
      let translation = referenceTranslation(sentence)?.translation;
      if (!translation && option?.textContent.trim() === sentence) translation = option.dataset.choiceMeaning;
      if (!translation && first?.matches('.passage-paragraph')) {
        original = first.textContent.slice(first.firstElementChild?.matches('.paragraph-label') ? first.firstElementChild.textContent.length : 0).trim();
        translation = referenceTranslation(original)?.translation;
      }
      localSense = bilingualSense(text, sentence, original, translation, siteDictionary);
    }
  }
  return {text, rect, context, key, reference, choiceMeaning, localSense};
}

function placePopover(rect) {
  if (!popover || !rect) return;
  lastRect = rect;
  if (popover.hidden) popover.style.visibility = 'hidden';
  popover.hidden = false;
  if (placementFrame) return;
  placementFrame = requestAnimationFrame(() => {
    placementFrame = 0;
    if (popover.hidden || !lastRect) return;
    const rect = lastRect;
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
  const sourceLabel = data.source === 'choice' ? '本题选项释义' : data.source === 'context-gloss' ? '本句短语释义' : data.source === 'reference' ? '真题段落对照 · 懒笔记'
    : data.source === 'google' ? 'Google 机器翻译'
    : data.source === 'local'
    ? '本地 CET 词库'
    : data.source === 'youdao' ? '有道词典'
      : data.source === 'mymemory' ? 'MyMemory 机器翻译' : '';
  popover.querySelector('.selection-translate-meta').textContent = [
    popover.querySelector('.selection-translate-context').hidden ? '' : popover.querySelector('.selection-translate-context').dataset.source, sourceLabel,
  ].filter(Boolean).join(' · ');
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

function requestTranslation(text, signal) {
  const fromSite = async active => {
    const response = await fetch(`/api/translate?q=${encodeURIComponent(text)}`, {
      signal: active, headers: {Accept: 'application/json'},
    });
    if (!response.ok) throw new Error('Translation unavailable');
    const data = await response.json();
    if (!data.translation && !data.definitions?.length) throw new Error('Empty translation');
    return data;
  };
  // Give dictionary lookups time to return phonetics and definitions.
  const delay = /^[A-Za-z]+(?:['’-][A-Za-z]+)*$/.test(text) ? 1500 : 400;
  return firstTranslation(fromSite, active => translateSentence(text, active), signal, delay);
}

async function fetchTranslation(text, key, signal, reference) {
  try {
    const data = await requestTranslation(text, signal);
    cacheTranslation(text, data);
    if (currentKey === key) setResult(data);
  } catch {
    if (signal.aborted || currentKey !== key) return;
    if (reference) setResult({query: text, translation: '原文对照 · ' + reference.translation, source: 'reference'});
    else setError();
  }
}

function alignedSense(translation, pattern) {
  const matches = [...translation.matchAll(pattern)];
  const sense = matches.length === 1 ? matches[0][1].trim() : '';
  return /\p{Script=Han}/u.test(sense) && sense.length <= 28 && !/[。！？]/.test(sense) ? sense : '';
}

async function showContext(context, key, signal, localSense) {
  const line = popover.querySelector('.selection-translate-context');
  line.hidden = false;
  line.dataset.source = localSense ? '语境依据 · 原文搭配或双语对照' : '语境翻译为机译';
  if (localSense) {
    line.textContent = '句中义 · ' + localSense;
    return;
  }
  line.textContent = '正在判断句中义…';
  try {
    let sense = translationCache.get(key)?.sense;
    if (!sense) {
      let reference = '';
      const extract = async (query, pattern, active) => {
        const data = await requestTranslation(query, active);
        const matched = alignedSense(data.translation || '', pattern);
        if (matched) return matched;
        reference ||= (data.translation || '').replace(/[【】“”]/g, '');
        throw new Error('No aligned word sense');
      };
      const quoted = context.replace(/["“”]/g, '').replace('【', '“').replace('】', '”');
      try {
        sense = await firstTranslation(
          active => extract(context, /【([^【】]+)】/g, active),
          active => extract(quoted, /[“"]([^“”"]+)[”"]/g, active),
          signal, 450,
        );
      } catch (error) {
        if (signal.aborted || key !== currentKey) return;
        if (!reference) throw error;
        line.textContent = '原句参考 · ' + reference;
        return;
      }
      if (signal.aborted || key !== currentKey) return;
      cacheTranslation(key, {sense});
    }
    line.textContent = '句中义 · ' + sense;
  } catch {
    if (!signal.aborted && key === currentKey) line.textContent = '句中义暂未取得';
  } finally {
    if (key === currentKey) placePopover(lastRect);
  }
}

function showTranslation({text, rect, context, key, reference, choiceMeaning, localSense}) {
  buildPopover();
  stopReading();
  lastRect = rect;
  activeRequest?.abort();
  activeRequest = new AbortController();
  const signal = activeRequest.signal;
  currentText = text;
  currentKey = key;
  const singleWord = /^[A-Za-z]+(?:['’-][A-Za-z]+)*$/.test(text);
  popover.querySelector('.selection-translate-context').hidden = !(singleWord && context);
  popover.querySelector('.selection-translate-query strong').textContent = text;
  popover.scrollTop = 0;
  const phonetic = popover.querySelector('.selection-translate-query span');
  phonetic.textContent = '';
  phonetic.hidden = true;
  const result = popover.querySelector('.selection-translate-result');
  result.textContent = '正在翻译…';
  result.className = 'selection-translate-result is-loading';
  popover.querySelector('.selection-translate-definitions').hidden = true;
  popover.querySelector('.selection-translate-meta').textContent = '';
  placePopover(rect);
  popover.classList.toggle('is-passage', text.length > 80);
  if (text.length > MAX_SELECTION_LENGTH) {
    setError('每次最多翻译 4000 个字符，请缩短选区。');
    return;
  }
  if (choiceMeaning) {
    setResult({query: text, translation: choiceMeaning, source: 'choice'});
    return;
  }
  const gloss = context && referenceTranslation(context);
  if (gloss) {
    setResult({query: text, translation: gloss.translation, source: 'context-gloss'});
    return;
  }
  if (singleWord && context) showContext(context, key, signal, localSense);
  const local = referenceTranslation(text) || translationCache.get(text) || localTranslation(text);
  if (local) {
    setResult(local);
  } else {
    if (reference) setResult({query: text, translation: '原文对照 · ' + reference.translation, source: 'reference'});
    fetchTranslation(text, key, signal, reference);
  }
}

function hidePopover() {
  if (!popover) return;
  stopReading();
  popover.hidden = true;
  popover.style.visibility = '';
  currentText = '';
  currentKey = '';
  lastRect = null;
  activeRequest?.abort();
}

function checkSelection() {
  const selected = selectedTextAndRect();
  if (!selected) {
    if (performance.now() > suppressHideUntil) hidePopover();
  } else if (selected.key === currentKey && popover && !popover.hidden) {
    placePopover(selected.rect);
  } else {
    showTranslation(selected);
  }
}

function scheduleSelectionCheck(delay) {
  window.clearTimeout(pendingTimer);
  pendingTimer = window.setTimeout(checkSelection, delay);
}

document.addEventListener('pointerdown', event => {
  if (popover?.contains(event.target)) {
    suppressHideUntil = performance.now() + 800;
    return;
  }
  dragging = event.pointerType === 'mouse';
  window.clearTimeout(pendingTimer);
  hidePopover();
}, true);

document.addEventListener('pointercancel', () => { dragging = false; });
document.addEventListener('pointerup', event => {
  dragging = false;
  if (popover?.contains(event.target)) return;
  window.clearTimeout(pendingTimer);
  if (event.pointerType === 'mouse') checkSelection();
  else scheduleSelectionCheck(16);
}, true);

document.addEventListener('selectionchange', () => { if (!dragging) scheduleSelectionCheck(40); });

document.addEventListener('keyup', event => {
  if (event.shiftKey || event.key.startsWith('Arrow')) scheduleSelectionCheck(80);
});

document.addEventListener('keydown', event => {
  if (event.key === 'Escape') hidePopover();
});

window.addEventListener('scroll', event => {
  if (event.target instanceof Node && popover?.contains(event.target)) return;
  clearTimeout(pendingTimer);
  hidePopover();
}, {capture: true, passive: true});
window.addEventListener('resize', hidePopover, {passive: true});
scheduleDictionaryPreload();
if (document.getElementById('reading-catalog-bootstrap') && window.speechSynthesis) {
  // Warm the system voice list without delaying the paper or starting audio.
  const warmVoices = () => window.speechSynthesis.getVoices();
  if (window.requestIdleCallback) window.requestIdleCallback(warmVoices, {timeout: 1000});
  else setTimeout(warmVoices, 0);
}
