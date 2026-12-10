import {updateNextMissed} from './missed-navigation.js?v=1';
import {setupGrading} from './grading.js?v=20261210-16';

const $ = (id) => document.getElementById(id);
const audio = $('audio');
let papers = [], paper, current, clip = null, loadVersion = 0, transcriptOpen = false, transcriptState = null, activeTranscriptLine = -1, activeTranscriptWord = -1;
let transcriptFrame = null, numberFocusSync = 0;
let hls = null;
const prefetchedPapers = new Set();
const saved = (() => { try { return JSON.parse(localStorage.getItem('cet-listening-progress')) || {}; } catch { return {}; } })();
const sections = {
  4: [['短篇新闻', 1, 7], ['长对话', 8, 15], ['听力篇章', 16, 25]],
  6: [['长对话', 1, 8], ['听力篇章', 9, 15], ['讲话 / 讲座', 16, 25]],
};
const levelNames = {4: '四级', 6: '六级'};
const paperLevel = item => item.level ?? (item.id === 'demo' ? 0 : 6);
const paperSections = () => sections[paperLevel(paper)] ?? sections[6];
const progressByLevel = {...saved.byLevel};
const dataVersion = '20261210-8';
let onlineTextReady = null;
function getOnlineText() {
  onlineTextReady ??= import(`./online-text.js?v=${dataVersion}`).then(
    module => ({module}),
    error => ({error}),
  );
  return onlineTextReady;
}
const format = (seconds) => `${Math.floor(Math.max(0, seconds) / 60)}:${String(Math.floor(Math.max(0, seconds) % 60)).padStart(2, '0')}`;
const node = (tag, text, className) => { const el = document.createElement(tag); el.textContent = text; if (className) el.className = className; return el; };
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const gradingPanel = $('grading');
const workspace = document.querySelector('.workspace');
const loadingPanel = $('loading-panel');
let lastLoad = null;
let retryChoice = null;
const grading = setupGrading((number, choice) => {
  const direction = number - current.number;
  withPageTransition(() => {
    setGradingOpen(false);
    setTranscriptOpen(false);
    $('grade-return').hidden = false;
    selectQuestion(number, true, choice);
  }, {content: true, direction, layout: true});
  $('question-title').focus({preventScroll: true});
  document.querySelector('.question-top').scrollIntoView({block: 'nearest'});
});
const layoutMotionElements = ['.intro', '.notice', '.navigator', '.question-top', '.player', '.passage-controls', '.question-preview', '.review-actions', 'footer'];
function cancelLayoutMotion() {
  for (const element of document.querySelectorAll('.motion-shift, .motion-enter, .motion-content-left, .motion-content-right')) {
    element.classList.remove('motion-shift', 'motion-enter', 'motion-content-left', 'motion-content-right');
  }
}
function restartMotion(element, className) {
  element.classList.remove('motion-shift', 'motion-enter', 'motion-content-left', 'motion-content-right');
  void element.offsetWidth;
  element.classList.add(className);
}
function withPageTransition(action, options = {}) {
  if (reducedMotion.matches) { action(); return; }
  cancelLayoutMotion();
  const before = new Map();
  for (const selector of layoutMotionElements) {
    for (const element of document.querySelectorAll(selector)) {
      if (!element.hidden && element.getClientRects().length) before.set(element, element.getBoundingClientRect());
    }
  }
  const result = action();
  for (const [element, oldRect] of before) {
    if (element.hidden || !element.isConnected) continue;
    const newRect = element.getBoundingClientRect();
    const x = oldRect.left - newRect.left, y = oldRect.top - newRect.top;
    if (Math.abs(x) < .5 && Math.abs(y) < .5) continue;
    element.style.setProperty('--motion-x', `${x}px`);
    element.style.setProperty('--motion-y', `${y}px`);
    restartMotion(element, 'motion-shift');
  }
  for (const selector of ['.transcript-panel', '.explanation']) {
    for (const element of document.querySelectorAll(selector)) {
      if (element.hidden || [...before.keys()].includes(element)) continue;
      restartMotion(element, 'motion-enter');
    }
  }
  if (options.content) {
    const question = document.querySelector('.question');
    const direction = Math.sign(options.direction || 1);
    restartMotion(question, direction < 0 ? 'motion-content-left' : 'motion-content-right');
  }
  if (options.layout) syncNumberFocusForLayout();
  return result;
}
function message(text) { $('status').textContent = text; $('status').hidden = !text; }
function setLoading(title, detail, progress, state = 'loading') {
  loadingPanel.hidden = false;
  loadingPanel.classList.toggle('is-slow', state === 'slow');
  loadingPanel.classList.toggle('is-error', state === 'error');
  loadingPanel.setAttribute('aria-busy', String(state !== 'error'));
  $('loading-title').textContent = title;
  $('loading-detail').textContent = detail;
  $('loading-progress').style.width = `${progress}%`;
  $('loading-retry').hidden = state !== 'error';
  document.body.classList.toggle('is-loading', state !== 'error');
}
function finishLoading() {
  loadingPanel.hidden = true;
  loadingPanel.setAttribute('aria-busy', 'false');
  document.body.classList.remove('is-loading');
}
$('loading-retry').addEventListener('click', () => {
  if (!lastLoad?.id) {
    location.reload();
    return;
  }
  loadPaper(lastLoad.id, lastLoad.restore);
});
const audioError = '录音加载失败，可检查网络或打开页底的录音出处。';
function playAudio() {
  audio.play().catch(error => {
    if (error.name === 'AbortError') return;
    message(error.name === 'NotAllowedError' ? '请点击播放按钮开始播放' : audioError);
  });
}
function setAudio(url, Hls) {
  hls?.destroy();
  hls = null;
  if (!Hls) {
    audio.src = url;
    return;
  }
  audio.removeAttribute('src');
  audio.load();
  hls = new Hls({maxBufferLength: 30, maxMaxBufferLength: 60});
  hls.on(Hls.Events.ERROR, (_, error) => { if (error.fatal) message(audioError); });
  hls.loadSource(url);
  hls.attachMedia(audio);
}
function save() {
  const progress = {paper: paper.id, number: current.number};
  progressByLevel[paperLevel(paper)] = progress;
  try { localStorage.setItem('cet-listening-progress', JSON.stringify({...progress, byLevel: progressByLevel})); } catch {}
}
function setClip(start, end, label, autoplay = true, practice = false) {
  clip = {start, end, practice};
  audio.pause(); audio.currentTime = start; $('track-label').textContent = label; update();
  if (autoplay) playAudio();
}
function update() {
  const start = clip?.start ?? 0, end = clip?.end ?? (Number.isFinite(audio.duration) ? audio.duration : 0);
  const duration = Math.max(0, end - start), position = Math.max(0, Math.min(duration, audio.currentTime - start));
  $('skip-controls').disabled = $('progress').disabled || !duration;
  $('progress').max = duration || 1; $('progress').value = position;
  $('time').textContent = `${format(position)} / ${format(duration)}`;
  $('toggle').innerHTML = audio.paused ? '<span aria-hidden="true">▶</span>' : '<span aria-hidden="true">Ⅱ</span>';
  $('toggle').setAttribute('aria-label', audio.paused ? '播放' : '暂停');
  updateTranscriptHighlight();
  followTranscript();
}
function currentTranscriptGroup() {
  return paper?.transcripts?.find(group => group.range[0] <= current?.number && current.number <= group.range[1]);
}
function transcriptGroupName(group) {
  const first = group.range[0];
  const [label, start] = paperSections().find(([, lower, upper]) => lower <= first && first <= upper);
  const groups = paper.passagePractice ?? paper.transcripts ?? [];
  const index = groups.filter(({range: [number]}) => start <= number && number <= first).length;
  return `${label} ${index}`;
}
function renderTranscript() {
  const root = $('transcript-lines'); root.replaceChildren();
  root.append(node('span', '', 'transcript-focus'));
  const group = currentTranscriptGroup(); transcriptState = null; activeTranscriptLine = -1; activeTranscriptWord = -1;
  if (!group) {
    root.append(node('p', '本篇原文暂不可用。', 'transcript-empty'));
    $('transcript-meta').textContent = '';
    return;
  }
  $('transcript-meta').textContent = `${transcriptGroupName(group)} · ${group.sentences.length} 句`;
  transcriptState = group.sentences;
  const marks = questionWordHighlights();
  group.sentences.forEach((sentence, sentenceIndex) => {
    const line = node('button', '', 'transcript-line');
    line.type = 'button';
    line.title = '播放这一句';
    line.addEventListener('click', () => { message(''); setClip(sentence.start, sentence.end, '听力原文'); });
    const wordPattern = /[A-Za-z0-9]+(?:['’][A-Za-z]+)?/g;
    let cursor = 0, wordIndex = 0;
    for (const match of sentence.text.matchAll(wordPattern)) {
      if (match.index > cursor) line.append(document.createTextNode(sentence.text.slice(cursor, match.index)));
      const className = marks.evidenceLines.has(sentenceIndex)
        ? highlightedWordClass(englishWordKey(match[0]), 'source', null, sentenceIndex)
        : '';
      const word = node('span', match[0], `transcript-word${className ? ` ${className}` : ''}`);
      word.dataset.word = wordIndex++;
      line.append(word);
      cursor = match.index + match[0].length;
    }
    if (cursor < sentence.text.length) line.append(document.createTextNode(sentence.text.slice(cursor)));
    root.append(line);
  });
}
function setTranscriptFocus(word, immediate = false) {
  const lines = $('transcript-lines'), focus = lines?.querySelector('.transcript-focus');
  if (!word || !focus) return;
  const linesRect = lines.getBoundingClientRect(), wordRect = word.getBoundingClientRect();
  const left = wordRect.left - linesRect.left + lines.scrollLeft - 3;
  const top = wordRect.top - linesRect.top + lines.scrollTop - 2;
  if (immediate) focus.style.transition = 'none';
  focus.style.width = `${wordRect.width + 6}px`;
  focus.style.height = `${wordRect.height + 4}px`;
  focus.style.transform = `translate3d(${left}px, ${top}px, 0)`;
  focus.classList.add('is-visible');
  if (immediate) {
    void focus.offsetWidth;
    focus.style.removeProperty('transition');
  }
}
function updateTranscriptHighlight() {
  if (!transcriptOpen || !transcriptState) return;
  const time = audio.currentTime;
  let index = -1;
  for (let i = 0; i < transcriptState.length; i++) {
    if (transcriptState[i].start > time) break;
    index = i;
  }
  if (index >= 0 && time > transcriptState[index].end + 1.25) index = -1;
  const lines = $('transcript-lines');
  if (index < 0) {
    lines.querySelector('.transcript-focus')?.classList.remove('is-visible');
    lines.querySelector('.is-active')?.classList.remove('is-active');
    lines.querySelector('.is-active')?.removeAttribute('aria-current');
    lines.querySelector('.is-word-active')?.classList.remove('is-word-active');
    activeTranscriptLine = activeTranscriptWord = -1;
    return;
  }
  const words = transcriptState[index]?.words ?? [];
  let wordIndex = -1;
  for (let i = 0; i < words.length; i++) {
    if (words[i].start > time) break;
    wordIndex = i;
  }
  const lineChanged = index !== activeTranscriptLine;
  if (!lineChanged && wordIndex === activeTranscriptWord) return;

  const sentenceLines = lines.querySelectorAll('.transcript-line');
  const previousLine = sentenceLines[activeTranscriptLine];
  const line = sentenceLines[index];
  const focusWasVisible = Boolean(lines.querySelector('.transcript-focus.is-visible'));
  previousLine?.querySelector('.is-word-active')?.classList.remove('is-word-active');
  const word = line?.querySelector(`[data-word="${wordIndex}"]`);
  word?.classList.add('is-word-active');
  activeTranscriptWord = wordIndex;
  setTranscriptFocus(word, !focusWasVisible);
  if (lineChanged) {
    previousLine?.classList.remove('is-active');
    previousLine?.removeAttribute('aria-current');
    activeTranscriptLine = index;
    if (!line) return;
    line.classList.add('is-active');
    line.setAttribute('aria-current', 'true');
    const lineTop = line.getBoundingClientRect().top - lines.getBoundingClientRect().top + lines.scrollTop;
    lines.scrollTo({top: Math.max(0, lineTop - 12), behavior: reducedMotion.matches ? 'auto' : 'smooth'});
  }
}
function followTranscript() {
  if (!transcriptOpen || audio.paused) {
    if (transcriptFrame !== null) cancelAnimationFrame(transcriptFrame);
    transcriptFrame = null;
  } else if (transcriptFrame === null) {
    // Playback progress events alone can skip words shorter than the event interval.
    transcriptFrame = requestAnimationFrame(() => {
      transcriptFrame = null;
      updateTranscriptHighlight();
      followTranscript();
    });
  }
}
audio.addEventListener('timeupdate', () => {
  if (clip && audio.currentTime >= clip.end) {
    audio.pause();
    if (audio.currentTime > clip.end) audio.currentTime = clip.end;
    if (clip.practice) message('本段练习结束，可选题号逐题复盘。');
  }
  update();
});
for (const event of ['seeking', 'seeked']) audio.addEventListener(event, updateTranscriptHighlight);
for (const event of ['play', 'pause', 'loadedmetadata', 'durationchange', 'ended']) audio.addEventListener(event, update);
audio.addEventListener('error', () => message(audioError));
$('skip-controls').addEventListener('click', event => {
  const button = event.target.closest('button[data-seconds]');
  if (!button || $('skip-controls').disabled) return;
  const start = clip?.start ?? 0;
  const end = clip?.end ?? audio.duration;
  if (!Number.isFinite(end)) return;
  audio.currentTime = Math.max(start, Math.min(end, audio.currentTime + Number(button.dataset.seconds)));
  update();
});
$('progress').addEventListener('input', e => { audio.currentTime = (clip?.start ?? 0) + Number(e.target.value); });
$('toggle').addEventListener('click', () => { if (!audio.paused) return audio.pause(); if (clip && audio.currentTime >= clip.end - .1) { audio.currentTime = clip.start; message(''); } playAudio(); });
function review() { if (!current?.review) return; message(''); setClip(...current.review, '重做本题'); }
function normaliseEnglish(text) {
  return text.toLocaleLowerCase().replaceAll('’', "'").replace(/[^a-z0-9' ]+/g, ' ').replace(/\s+/g, ' ').trim();
}
const WORD_PATTERN = /[A-Za-z]+(?:['’][A-Za-z]+)?|\d+(?:,\d{3})*(?:st|nd|rd|th)?/g;
const WORD_STOPWORDS = new Set([
  'a', 'about', 'after', 'all', 'also', 'an', 'and', 'any', 'are', 'as', 'at', 'be', 'been', 'before',
  'being', 'both', 'but', 'by', 'can', 'could', 'did', 'do', 'does', 'during', 'each', 'every', 'for',
  'from', 'had', 'has', 'have', 'he', 'her', 'here', 'herself', 'himself', 'his', 'how', 'i', 'if',
  'in', 'into', 'is', 'it', 'itself',
  'its', 'just', 'may', 'more', 'most', 'not', 'of', 'on', 'only', 'or', 'other', 'our', 'she', 'should',
  'so', 'some', 'such', 'than', 'that', 'the', 'their', 'them', 'themselves', 'then', 'there', 'they',
  'this', 'those',
  'to', 'very', 'was', 'we', 'were', 'what', 'when', 'where', 'which', 'who', 'why', 'will', 'with',
  'would', 'you', 'your',
]);
const HIGHLIGHT_META_WORDS = new Set([
  'answer', 'conversation', 'dialogue', 'example', 'man', 'passage', 'people', 'person', 'question',
  'speaker', 'speakers', 'woman', 'women', 'men', 'someone', 'somebody', 'anyone', 'everyone',
  'something', 'anything', 'everything', 'thing', 'things', 'here', 'there',
]);
const HIGHLIGHT_TIME_WORDS = new Set([
  'today', 'tomorrow', 'yesterday', 'last', 'next',
  'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday',
  'january', 'february', 'march', 'april', 'may', 'june', 'july', 'august',
  'september', 'october', 'november', 'december',
]);
let wordHighlightCache = null;

function englishWordKey(value) {
  return value.toLocaleLowerCase().replaceAll('’', "'").replace(/'s$/, '');
}

function contentWordKeys(text) {
  return new Set((text.match(WORD_PATTERN) || [])
    .map(englishWordKey)
    .filter(key => !WORD_STOPWORDS.has(key)));
}

function paraphrasePairs(text) {
  return [...(text || '').matchAll(/↔/g)].flatMap(arrow => {
    const source = text.slice(0, arrow.index).match(/[A-Za-z][^\u3400-\u9fff]*$/)?.[0].trim();
    const target = text.slice(arrow.index + 1).match(/^[^\u3400-\u9fff]+/)?.[0].trim();
    return source && target ? [{source, target}] : [];
  });
}

function optionForParaphrase(target) {
  const targetKeys = contentWordKeys(target);
  if (!targetKeys.size) return null;
  let best = null;
  for (const [letter, text] of Object.entries(current.options || {})) {
    const optionKeys = contentWordKeys(text);
    const shared = [...targetKeys].filter(key => optionKeys.has(key)).length;
    const score = shared / targetKeys.size;
    if (!best || score > best.score) best = {letter, score};
  }
  return best?.score >= .5 ? best.letter : null;
}

function usefulHighlightKey(key, optionFrequency = null) {
  if (!key || WORD_STOPWORDS.has(key) || HIGHLIGHT_META_WORDS.has(key)) return false;
  if (/^\d+/.test(key)) return true;
  if (key.length < 3) return false;
  return !optionFrequency || optionFrequency.get(key)?.size <= 1;
}

function replacementKeys(sourceKeys, targetKeys) {
  const source = [...sourceKeys];
  const target = [...targetKeys];
  const table = Array.from({length: source.length + 1}, () => Array(target.length + 1).fill(0));
  for (let i = source.length - 1; i >= 0; i--) {
    for (let j = target.length - 1; j >= 0; j--) {
      table[i][j] = source[i] === target[j]
        ? table[i + 1][j + 1] + 1
        : Math.max(table[i + 1][j], table[i][j + 1]);
    }
  }
  const matches = [];
  let i = 0;
  let j = 0;
  while (i < source.length && j < target.length) {
    if (source[i] === target[j]) {
      matches.push([i++, j++]);
    } else if (table[i + 1][j] >= table[i][j + 1]) {
      i++;
    } else {
      j++;
    }
  }
  const changedSource = new Set();
  const changedTarget = new Set();
  let sourceLeft = 0;
  let targetLeft = 0;
  for (const [sourceMatch, targetMatch] of [...matches, [source.length, target.length]]) {
    const sourceBlock = source.slice(sourceLeft, sourceMatch);
    const targetBlock = target.slice(targetLeft, targetMatch);
    if (sourceBlock.length && targetBlock.length) {
      const pairedSource = sourceBlock.length > targetBlock.length
        ? sourceBlock.slice(-targetBlock.length)
        : sourceBlock;
      pairedSource.forEach(key => changedSource.add(key));
      targetBlock.forEach(key => changedTarget.add(key));
    }
    sourceLeft = sourceMatch + 1;
    targetLeft = targetMatch + 1;
  }
  return {source: changedSource, target: changedTarget};
}

function evidenceLineForOption(letter) {
  const sentences = currentTranscriptGroup()?.sentences || [];
  if (!sentences.length) return -1;
  const notes = current?.reviewNotes;
  if (letter === current?.answer) {
    const step = [...(notes?.steps || [])].reverse().find(item => ['decide', 'hold'].includes(item.stage));
    return Number.isInteger(step?.line) && sentences[step.line] ? step.line : -1;
  }
  const wrong = current?.optionAnalysis?.incorrect?.[letter];
  const reason = wrong?.sourceQuote || wrong?.reason || notes?.reasons?.[letter] || '';
  const fragment = englishFragments(reason);
  if (!fragment) return -1;
  return sentences.findIndex(sentence => normaliseEnglish(sentence.text).includes(fragment));
}

function evidenceLinesForOption(letter, keys, optionFrequency) {
  const sentences = currentTranscriptGroup()?.sentences || [];
  const lines = new Set();
  const preferred = evidenceLineForOption(letter);
  if (preferred >= 0 && sentences[preferred]) lines.add(preferred);
  if (letter !== current?.answer) return lines;
  const stepLines = [...new Set((current?.reviewNotes?.steps || []).map(step => step.line))]
    .filter(line => Number.isInteger(line) && sentences[line]);
  for (const line of stepLines) {
    const sourceKeys = contentWordKeys(sentences[line].text);
    if ([...keys].some(key => sourceKeys.has(key) && usefulHighlightKey(key, optionFrequency))) {
      lines.add(line);
    }
  }
  return lines;
}

function questionWordHighlights() {
  const cacheKey = `${paper?.id}:${current?.number}`;
  if (wordHighlightCache?.key === cacheKey) return wordHighlightCache.value;
  const group = currentTranscriptGroup();
  const sentences = group?.sentences || [];
  const letters = Object.keys(current?.options || {});
  const evidenceLines = new Set();
  const optionKeys = {};
  const optionFrequency = new Map();
  for (const letter of letters) {
    optionKeys[letter] = contentWordKeys(current.options[letter] || '');
    for (const key of optionKeys[letter]) {
      if (!optionFrequency.has(key)) optionFrequency.set(key, new Set());
      optionFrequency.get(key).add(letter);
    }
  }
  const exactOptionKeys = {A: new Set(), B: new Set(), C: new Set(), D: new Set()};
  const exactSourceKeysByLine = new Map();
  for (const letter of letters) {
    for (const line of evidenceLinesForOption(letter, optionKeys[letter], optionFrequency)) {
      evidenceLines.add(line);
      const sourceKeys = contentWordKeys(sentences[line].text);
      for (const key of optionKeys[letter]) {
        if (!sourceKeys.has(key) || !usefulHighlightKey(key, optionFrequency)) continue;
        exactOptionKeys[letter].add(key);
        if (!exactSourceKeysByLine.has(line)) exactSourceKeysByLine.set(line, new Set());
        exactSourceKeysByLine.get(line).add(key);
      }
    }
  }
  const equivalentOptionKeys = {A: new Set(), B: new Set(), C: new Set(), D: new Set()};
  const equivalentSourceKeysByLine = new Map();
  for (const pair of paraphrasePairs(current?.paraphrase || '')) {
    const sourceKeys = contentWordKeys(pair.source);
    const targetKeys = contentWordKeys(pair.target);
    const letter = optionForParaphrase(pair.target);
    if (!letter) continue;
    const optionTargetKeys = new Set(
      [...targetKeys].filter(key => optionKeys[letter].has(key)),
    );
    if (!optionTargetKeys.size) continue;
    const stepLines = [...new Set((current?.reviewNotes?.steps || []).map(step => step.line))];
    const line = stepLines
      .filter(index => Number.isInteger(index) && sentences[index])
      .map(index => ({
        index,
        overlap: [...sourceKeys].filter(key => contentWordKeys(sentences[index].text).has(key)).length,
      }))
      .sort((left, right) => right.overlap - left.overlap)[0]?.index;
    if (!Number.isInteger(line) || !sentences[line]) continue;
    const sourceLineKeys = contentWordKeys(sentences[line].text);
    const targetHasTime = [...optionTargetKeys].some(key => HIGHLIGHT_TIME_WORDS.has(key));
    const replacementSourceKeys = new Set(
      [...sourceKeys].filter(key => targetHasTime || !HIGHLIGHT_TIME_WORDS.has(key)),
    );
    const replacements = replacementKeys(replacementSourceKeys, optionTargetKeys);
    for (const key of replacements.target) {
      if (usefulHighlightKey(key, optionFrequency)) equivalentOptionKeys[letter].add(key);
    }
    for (const key of replacements.source) {
      if (!sourceLineKeys.has(key) || !usefulHighlightKey(key)) continue;
      evidenceLines.add(line);
      if (!equivalentSourceKeysByLine.has(line)) equivalentSourceKeysByLine.set(line, new Set());
      equivalentSourceKeysByLine.get(line).add(key);
    }
  }
  const value = {
    evidenceLines,
    exactOptionKeys,
    exactSourceKeysByLine,
    equivalentOptionKeys,
    equivalentSourceKeysByLine,
    hasLocator: Object.values(exactOptionKeys).some(keys => keys.size),
    hasEquivalent: Object.values(equivalentOptionKeys).some(keys => keys.size),
  };
  wordHighlightCache = {key: cacheKey, value};
  return value;
}

function highlightedWordClass(key, scope, letter = null, lineIndex = null) {
  const marks = questionWordHighlights();
  if (scope === 'option' && letter) {
    if (marks.exactOptionKeys[letter]?.has(key)) return 'word-locator';
    if (marks.equivalentOptionKeys[letter]?.has(key)) return 'word-equivalent';
  }
  if (scope === 'source' && Number.isInteger(lineIndex) && marks.evidenceLines.has(lineIndex)) {
    if (marks.exactSourceKeysByLine.get(lineIndex)?.has(key)) return 'word-locator';
    if (marks.equivalentSourceKeysByLine.get(lineIndex)?.has(key)) return 'word-equivalent';
  }
  return '';
}

function renderHighlightedEnglish(root, text, scope, letter = null, lineIndex = null) {
  root.replaceChildren();
  let cursor = 0;
  for (const match of (text || '').matchAll(WORD_PATTERN)) {
    if (match.index > cursor) root.append(document.createTextNode(text.slice(cursor, match.index)));
    const className = highlightedWordClass(englishWordKey(match[0]), scope, letter, lineIndex);
    if (className) {
      const mark = node('span', match[0], className);
      mark.title = className === 'word-equivalent' ? '选项同义替换' : '选项判断原词';
      root.append(mark);
    } else {
      root.append(document.createTextNode(match[0]));
    }
    cursor = match.index + match[0].length;
  }
  if (cursor < text.length) root.append(document.createTextNode(text.slice(cursor)));
}
function englishFragments(text) {
  const fragments = text.match(/[A-Za-z][A-Za-z'’-]*(?:[ ,;:“”"']+[A-Za-z][A-Za-z'’-]*){1,14}/g) || [];
  return [...new Set(fragments.map(normaliseEnglish))]
    .filter(fragment => fragment.split(' ').length >= 2 && fragment.length >= 9)
    .sort((a, b) => b.length - a.length);
}
function optionEvidence(correct, reason) {
  const sentences = currentTranscriptGroup()?.sentences || [];
  if (!sentences.length) return null;
  if (correct) {
    const step = [...current.reviewNotes.steps].reverse().find(item => ['decide', 'hold'].includes(item.stage));
    if (step) return {...sentences[step.line], explanation: step.text};
  }
  const candidates = sentences.map(sentence => ({...sentence, normalised: normaliseEnglish(sentence.text)}));
  const fragments = englishFragments(reason).find(fragment => candidates.some(sentence => sentence.normalised.includes(fragment)));
  if (!fragments) return null;
  return candidates.find(sentence => sentence.normalised.includes(fragments)) || null;
}
function learnerReason(reason, option) {
  let text = reason.trim();
  const optionText = option.trim();
  for (const prefix of [`选项 ${optionText}`, optionText, optionText.replace(/[.。]$/, '')]) {
    if (!prefix || !text.startsWith(prefix)) continue;
    const rest = text.slice(prefix.length).replace(/^[.。\s]+/, '');
    text = `这一项${rest}`;
    break;
  }
  return text
    .replace(/^选项\s*/, '')
    .replace(/在\s*P\d+\s*段/g, '在后文')
    .replace(/P\d+\s*段/g, '后文')
    .replace(/第\s*\d+\s*段/g, '后文')
    .replace(/P\d+/g, '录音')
    .replace(/属原词陷阱|是典型原词陷阱/g, '原因是只抓到了熟词')
    .replace(/属未提及/g, '原声里没有这项内容')
    .replace(/属张冠李戴/g, '这一项把人物或事件对错了')
    .replace(/属答非所问/g, '这一项答的不是题目问的内容')
    .replace(/属偷换概念/g, '这一项把原意换了')
    .replace(/属过度推断/g, '这一项超出了原声内容')
    .replace(/与原文相反/g, '与原声方向相反');
}
function optionReview(letter) {
  const correct = letter === current.answer;
  const notes = current.reviewNotes;
  const source = current.optionAnalysis || {};
  const wrong = source.incorrect?.[letter];
  const trapLabels = {
    原词陷阱: '熟词误导',
    偷换概念: '对象换了',
    未提及: '原声没提',
    与原文相反: '方向相反',
    张冠李戴: '人物错位',
    答非所问: '答错问题',
    过度推断: '想多了',
  };
  const translation = source.translations?.[letter] || notes.choices[letter];
  const reason = correct ? notes.reasons[letter] : wrong?.reason || notes.reasons[letter];
  return {
    correct,
    translation,
    sourceType: wrong?.type || '',
    verdict: correct ? '正确项' : trapLabels[wrong?.type] || wrong?.type || '原声不符',
    reason: learnerReason(reason, current.options[letter]),
    evidence: optionEvidence(correct, wrong?.sourceQuote || reason),
  };
}
function renderQuestionPreview() {
  const blind = retryChoice && $('explanation').hidden;
  const stem = current.stem || current.spokenQuestion || current.reviewNotes?.spoken || '';
  if (blind) $('question-stem').textContent = stem;
  else renderHighlightedEnglish($('question-stem'), stem, 'stem');
  const options = Object.entries(current.options || {}).map(([letter, text]) => {
    const item = node('li', '');
    const label = node('span', text, '');
    const meaning = current.optionAnalysis?.translations?.[letter] || current.reviewNotes?.choices?.[letter];
    if (meaning) label.dataset.choiceMeaning = meaning;
    if (!blind) renderHighlightedEnglish(label, text, 'option', letter);
    item.append(node('span', letter, 'option-letter'), label);
    return item;
  });
  $('question-options').replaceChildren(...options);
  const marks = questionWordHighlights();
  $('word-legend').hidden = Boolean(blind) || (!marks.hasLocator && !marks.hasEquivalent);
  $('question-preview').hidden = !$('question-stem').textContent && options.length === 0;
}
function renderExplanation() {
  const root = $('explanation'); root.replaceChildren();
  const letters = ['A', 'B', 'C', 'D'];
  const notes = current.reviewNotes;
  if (!notes) {
    root.append(node('p', '本题讲解暂未载入。', 'status'));
    return;
  }
  const summary = node('section', '', 'review-summary');
  const choices = node('ul', '', 'choice-preview');
  for (const letter of letters) {
    const item = node('li', '');
    item.append(node('span', letter, 'option-letter'), document.createTextNode(notes.choices[letter]));
    choices.append(item);
  }
  summary.append(node('h3', '先看选项'), choices);
  if (notes.listen) summary.append(node('p', notes.listen, 'listen-cue'));

  const evidence = node('section', '', 'evidence-panel');
  evidence.append(node('h3', '按原声顺序听'));
  const sentences = currentTranscriptGroup()?.sentences ?? [];
  const stageLabels = {mark: '先标记', decide: '听到这里可定', hold: '先保留'};
  for (const step of notes.steps) {
    const sentence = sentences[step.line];
    if (!sentence) continue;
    const box = node('section', '', 'quote');
    const header = node('div', '', 'quote-header');
    const button = node('button', '听这句', 'button'); button.type = 'button';
    button.addEventListener('click', () => {
      message('');
      setClip(sentence.start, sentence.end, '听原声线索');
    });
    header.append(node('strong', stageLabels[step.stage], 'step-label'), button);
    const quote = node('blockquote');
    renderHighlightedEnglish(quote, sentence.text, 'source', null, step.line);
    box.append(header, quote);
    if (step.text) box.append(node('p', step.text, 'step-note'));
    evidence.append(box);
  }
  if (!evidence.querySelector('.quote')) evidence.append(node('p', '这道题的原声定位待核对。', 'step-note'));

  const options = node('section', '', 'option-panel');
  options.append(node('h3', '逐项排除'), node('p', '先看中文，再点 A–D。核对三件事：题目问的是谁或什么；原声有没有这个意思；你听到的词是在说同一件事。', 'option-help'));
  const tabs = node('div', '', 'option-tabs');
  tabs.setAttribute('role', 'tablist');
  tabs.setAttribute('aria-label', '选择要查看的选项');
  const detail = node('section', '', 'option-detail');
  detail.id = 'option-detail';
  detail.setAttribute('role', 'tabpanel');
  detail.setAttribute('aria-live', 'polite');
  let active = null;
  const showOption = (letter, focus = false) => {
    active = letter;
    const review = optionReview(letter);
    for (const button of tabs.querySelectorAll('[data-letter]')) {
      const selected = button.dataset.letter === letter;
      button.setAttribute('aria-selected', String(selected));
      button.tabIndex = selected ? 0 : -1;
    }
    if (focus) tabs.querySelector(`[data-letter="${letter}"]`).focus({preventScroll: true});
    detail.replaceChildren();
    const head = node('div', '', 'option-detail-head');
    const title = node('div', '', 'option-detail-title');
    const optionText = node('span', '', 'option-text');
    if (review.translation) optionText.dataset.choiceMeaning = review.translation;
    renderHighlightedEnglish(optionText, current.options[letter], 'option', letter);
    title.append(node('span', retryChoice === letter ? `你选的 ${letter}` : letter, 'option-letter'), optionText);
    head.append(title, node('span', review.verdict, `option-verdict${review.correct ? ' is-correct' : ''}`));
    const meaning = node('p', '', 'option-meaning');
    meaning.append(node('strong', '中文：'), document.createTextNode(review.translation));
    const explanation = node('p', '', 'option-reason');
    explanation.append(node('strong', review.correct ? '怎么确定：' : '容易误听：'), document.createTextNode(review.reason));
    detail.append(head, meaning);
    if (review.evidence) {
      const evidence = node('section', '', 'option-evidence');
      const evidenceHead = node('div', '', 'option-evidence-head');
      const listen = node('button', '听这句', 'button');
      listen.type = 'button';
      listen.addEventListener('click', () => {
        message('');
        setClip(review.evidence.start, review.evidence.end, `听 ${letter} 项线索`);
      });
      evidenceHead.append(node('strong', '对应原声'), listen);
      const quote = node('blockquote');
      renderHighlightedEnglish(quote, review.evidence.text, 'source', letter);
      evidence.append(evidenceHead, quote);
      if (review.evidence.explanation) evidence.append(node('p', review.evidence.explanation, 'option-evidence-note'));
      detail.append(evidence);
    } else if (['未提及', '原声没提'].includes(review.sourceType)) {
      detail.append(node('p', '这一项在录音里没有对应内容。', 'option-evidence-empty'));
    }
    detail.append(explanation);
    restartMotion(detail, 'motion-enter');
  };
  for (const letter of letters) {
    const review = optionReview(letter);
    const button = node('button', '', `option-tab${review.correct ? ' is-correct' : ''}`);
    button.type = 'button';
    button.dataset.letter = letter;
    button.setAttribute('role', 'tab');
    button.setAttribute('aria-controls', 'option-detail');
    button.append(node('span', letter, 'option-letter'), node('span', review.translation, 'option-tab-text'));
    button.addEventListener('click', () => showOption(letter));
    button.addEventListener('keydown', event => {
      if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
      event.preventDefault();
      const direction = ['ArrowRight', 'ArrowDown'].includes(event.key) ? 1 : -1;
      const next = letters[(letters.indexOf(active) + direction + letters.length) % letters.length];
      showOption(next, true);
    });
    tabs.append(button);
  }
  options.append(tabs, detail);
  showOption(retryChoice || current.answer);

  const confirm = node('details', '', 'confirm-question');
  const spoken = node('p');
  renderHighlightedEnglish(spoken, current.spokenQuestion || notes.spoken || current.stem, 'stem');
  spoken.lang = 'en';
  confirm.append(node('summary', '确认题意'), spoken);
  if (notes.stemZh) confirm.append(node('p', notes.stemZh));
  root.append(summary, evidence, options, confirm);
}
function refreshNextMissed() {
  updateNextMissed($('next-missed'), grading.missed, current.number, grading.retry);
}
function selectQuestion(number, autoplay = true, choice = null) {
  retryChoice = choice;
  audio.pause(); current = paper.questions.find(q => q.number === number) || paper.questions[0];
  document.querySelectorAll('.number').forEach(button => button.setAttribute('aria-current', String(Number(button.dataset.number) === current.number)));
  setNumberFocus(!document.querySelector('.number-focus.is-visible'));
  $('question-title').textContent = `第 ${current.number} 题`;
  $('part').textContent = paperSections().find(([, first, last]) => first <= current.number && current.number <= last)[0];
  const passage = paper.passagePractice?.find(({range: [first, last]}) => first <= current.number && current.number <= last);
  if (passage) $('passage').value = passage.range[0];
  refreshNextMissed();
  $('previous').disabled = current.number === 1; $('next').disabled = current.number === paper.questions.length;
  setExplanationOpen(false);
  $('replay').disabled = !current.review; $('reveal').disabled = false; $('toggle').disabled = !current.review; $('progress').disabled = !current.review;
  $('explanation').replaceChildren(); save();
  if (transcriptOpen) renderTranscript(); else { transcriptState = null; activeTranscriptLine = activeTranscriptWord = -1; }
  if (!current.review) { clip = null; message('该题的录音位置正在校对'); update(); }
  else if (autoplay) review();
  else { setClip(...current.review, '重做本题', false); message(''); }
}
function renderGrid() {
  const grid = $('grid'); grid.replaceChildren();
  for (const [label, start, end] of paperSections()) {
    const group = node('div', '', 'group'), numbers = node('div', '', 'numbers'); group.append(node('p', label, 'group-label'), numbers);
    for (let n = start; n <= end; n++) { const b = node('button', n, 'number'); b.dataset.number = n; b.setAttribute('aria-label', `第 ${n} 题`); b.addEventListener('click', () => withPageTransition(() => selectQuestion(n), {content: true, direction: n - current.number})); numbers.append(b); }
    grid.append(group);
  }
  grid.append(node('span', '', 'number-focus'));
}
function setNumberFocus(immediate = false) {
  const grid = $('grid'), selected = grid.querySelector('.number[aria-current="true"]'), focus = grid.querySelector('.number-focus');
  if (!selected || !focus) return;
  const gridRect = grid.getBoundingClientRect(), rect = selected.getBoundingClientRect();
  if (immediate) focus.style.transition = 'none';
  focus.style.width = `${rect.width}px`;
  focus.style.height = `${rect.height}px`;
  focus.style.transform = `translate3d(${rect.left - gridRect.left}px, ${rect.top - gridRect.top}px, 0)`;
  focus.classList.add('is-visible');
  if (immediate) {
    void focus.offsetWidth;
    focus.style.removeProperty('transition');
  }
  if (!immediate) selected.scrollIntoView?.({block: 'nearest'});
}
function syncNumberFocusForLayout() {
  const token = ++numberFocusSync;
  const started = performance.now();
  const follow = (now) => {
    if (token !== numberFocusSync) return;
    setNumberFocus(true);
    if (now - started < 360) requestAnimationFrame(follow);
  };
  requestAnimationFrame(follow);
}
function renderPaperSelection(item) {
  const level = paperLevel(item);
  const options = papers.filter(candidate => paperLevel(candidate) === level).map(candidate => {
    const option = node('option', candidate.title);
    option.value = candidate.id;
    return option;
  });
  const select = $('set');
  select.replaceChildren(...options);
  select.value = item.id;
  select.disabled = false;
  const levelSwitch = $('level-switch');
  levelSwitch.dataset.level = level;
  for (const button of levelSwitch.querySelectorAll('button')) {
    button.setAttribute('aria-pressed', String(Number(button.dataset.level) === level));
  }
}
function rememberLevelInLink() {
  const level = paperLevel(paper);
  if (!levelNames[level]) return;
  const url = new URL(location.href);
  url.searchParams.set('level', level);
  if (url.searchParams.get('paper') !== paper.id) url.searchParams.delete('paper');
  history.replaceState(null, '', url);
}
function startSourceRequest(url) {
  return fetch(url, {signal: AbortSignal.timeout(26000)}).then(
    response => ({response}),
    error => ({error}),
  );
}
function prefetchPaper(id) {
  if (!id || prefetchedPapers.has(id) || navigator.connection?.saveData) return;
  prefetchedPapers.add(id);
  fetch(`data/${encodeURIComponent(id)}.json?v=${dataVersion}`)
    .then(response => {
      if (!response.ok) throw new Error('prefetch');
      return response.arrayBuffer();
    })
    .catch(() => prefetchedPapers.delete(id));
}
function prefetchNeighbourPapers() {
  const choices = papers.filter(item => paperLevel(item) === paperLevel(paper));
  const index = choices.findIndex(item => item.id === paper.id);
  if (index < 0) return;
  const neighbours = [choices[index + 1]?.id, choices[index - 1]?.id].filter(Boolean);
  const schedule = window.requestIdleCallback ?? (callback => setTimeout(callback, 800));
  schedule(() => neighbours.forEach(prefetchPaper), {timeout: 2500});
}
async function loadPaper(id, restore = false) {
  const version = ++loadVersion;
  lastLoad = {id, restore};
  audio.pause();
  message('');
  setLoading('正在打开套卷', '正在读取题库信息…', 18);
  const startedAt = performance.now();
  const slowTimer = setTimeout(() => {
    if (version === loadVersion) setLoading(
      '试卷来源响应较慢',
      `已等待 ${Math.round((performance.now() - startedAt) / 1000)} 秒，正在继续读取，请稍候…`,
      48,
      'slow',
    );
  }, 6000);
  $('grade-toggle').disabled = true;
  gradingPanel.inert = true;
  try {
    const response = await fetch(`data/${encodeURIComponent(id)}.json?v=${dataVersion}`); if (!response.ok) throw new Error('data');
    let data = await response.json();
    if (version !== loadVersion) return;
    if (data.textSource && !data.textEmbedded) {
      setLoading('正在读取旧版题目', '当前题库未内置原文，正在获取兼容数据…', 52);
      const [onlineText, sourceResult] = await Promise.all([
        getOnlineText(),
        startSourceRequest(data.textSource),
      ]);
      if (onlineText.error) throw onlineText.error;
      if (sourceResult.error) throw sourceResult.error;
      const {hydratePaper} = onlineText.module;
      const {response: source} = sourceResult;
      if (!source.ok) throw new Error('试卷原文暂时无法读取');
      data = await hydratePaper(data, await source.text());
      if (version !== loadVersion) return;
      setLoading('正在整理套卷', '题面与录音已载入，正在准备播放器和逐题解析…', 82);
    }
    let Hls;
    const audioURL = new URL(data.audio, location.href);
    if (audioURL.pathname.endsWith('.m3u8') && !audio.canPlayType('application/vnd.apple.mpegurl')) {
      ({default: Hls} = await import('./vendor/hls-1.7.5/hls.light.min.js'));
    }
    if (version !== loadVersion) return;
    setLoading('正在准备复盘', '正在恢复上次进度并整理题目导航…', 93);
    paper = data;
    setAudio(paper.audio, Hls?.isSupported() ? Hls : null);
    $('paper-title').textContent = paper.title; $('paper').href = paper.paper; $('source').href = paper.source;
    $('audio-source').hidden = !paper.audioSource;
    if (paper.audioSource) $('audio-source').href = paper.audioSource;
    const passages = paper.passagePractice ?? [];
    $('passage').replaceChildren(...passages.map(passage => {
      const [first, last] = passage.range;
      const option = node('option', `${transcriptGroupName(passage)} · ${first}–${last} 题`);
      option.value = first;
      return option;
    }));
    $('passage').disabled = $('practice').disabled = passages.length === 0;
    $('full').disabled = false;
    renderPaperSelection(paper);
    renderGrid();
    grading.load(paper);
    const previous = progressByLevel[paperLevel(paper)] ?? saved;
    selectQuestion(restore && previous.paper === id ? previous.number : 1, false);
    $('grade-return').hidden = true;
    rememberLevelInLink();
    finishLoading();
    prefetchNeighbourPapers();
  } catch (error) {
    if (version !== loadVersion) return;
    console.warn('套卷加载失败', id, error);
    if (paper) $('set').value = paper.id;
    if (!gradingPanel.hidden) $('grade-paper').textContent = '套卷加载失败，请重新选择。';
    setLoading(
      '这次没有载入成功',
      error?.name === 'TimeoutError'
        ? '试卷来源超过 26 秒仍未返回。点「重新加载」再试一次。'
        : '试卷来源暂时没有响应。点「重新加载」再试一次。',
      100,
      'error',
    );
    message('');
  } finally {
    clearTimeout(slowTimer);
    if (version === loadVersion) {
      $('grade-toggle').disabled = !paper;
      gradingPanel.inert = false;
    }
  }
}
function setGradingOpen(open) {
  gradingPanel.hidden = !open;
  workspace.hidden = open;
  document.querySelector('.intro').hidden = open;
  document.querySelector('.notice').hidden = open;
  document.querySelector('footer').hidden = open;
  if (open) {
    audio.pause();
    setTranscriptOpen(false);
    setExplanationOpen(false);
    if (!reducedMotion.matches) restartMotion(gradingPanel, 'motion-enter');
  }
}
$('grade-toggle').addEventListener('click', () => {
  setGradingOpen(true);
  $('grade-title').focus();
});
$('grade-close').addEventListener('click', () => {
  $('grade-return').hidden = true;
  setGradingOpen(false);
  refreshNextMissed();
  setNumberFocus(true);
  if (!reducedMotion.matches) restartMotion(workspace, 'motion-enter');
  $('grade-toggle').focus();
});
$('grade-return').addEventListener('click', () => {
  setGradingOpen(true);
  grading.focusAnswer(current.number);
});
$('set').addEventListener('change', e => withPageTransition(() => loadPaper(e.target.value)));
$('level-switch').addEventListener('click', event => {
  const level = Number(event.target.closest('button')?.dataset.level);
  if (!levelNames[level] || (paper && paperLevel(paper) === level && !$('grade-toggle').disabled)) return;
  const target = paperForLevel(level);
  if (target) withPageTransition(() => loadPaper(target.id, true));
});
$('previous').addEventListener('click', () => withPageTransition(() => selectQuestion(current.number - 1), {content: true, direction: -1}));
$('next').addEventListener('click', () => withPageTransition(() => selectQuestion(current.number + 1), {content: true, direction: 1}));
$('replay').addEventListener('click', review);
$('practice').addEventListener('click', () => {
  const passage = paper.passagePractice.find(item => item.range[0] === Number($('passage').value));
  if (!passage) return;
  const [first, last] = passage.range;
  withPageTransition(() => {
    setTranscriptOpen(false);
    selectQuestion(first, false);
    $('toggle').disabled = $('progress').disabled = false;
    message('');
    setClip(passage.start, passage.end, `整段练习 · ${first}–${last} 题`, true, true);
  }, {layout: true});
});
$('reveal').addEventListener('click', () => {
  withPageTransition(() => setExplanationOpen($('explanation').hidden), {layout: true});
});
function setExplanationOpen(showing) {
  if (showing && !$('explanation').childElementCount) renderExplanation();
  $('explanation').hidden = !showing;
  if (current) renderQuestionPreview();
  $('question-options').hidden = showing && Boolean(current.reviewNotes);
  if (!showing) $('explanation').querySelector('details')?.removeAttribute('open');
  document.body.classList.toggle('review-open', showing);
  $('reveal').setAttribute('aria-expanded', String(showing));
  $('reveal').textContent = showing ? '收起讲解' : '看原文和讲解';
}
function setTranscriptOpen(open) {
  transcriptOpen = open;
  $('transcript-panel').hidden = !open;
  $('transcript-toggle').setAttribute('aria-pressed', String(open));
  document.body.classList.toggle('transcript-open', open);
  if (open) { renderTranscript(); updateTranscriptHighlight(); }
  else { transcriptState = null; activeTranscriptLine = activeTranscriptWord = -1; }
  followTranscript();
}
$('transcript-toggle').addEventListener('click', () => {
  withPageTransition(() => setTranscriptOpen(!transcriptOpen), {layout: true});
});
$('full').addEventListener('click', () => {
  message(paper.audioNotice || (paper.id.startsWith('2024-12') ? '这套录音开头的考试说明重复了一次。' : ''));
  clip = null;
  audio.pause();
  audio.currentTime = 0;
  $('toggle').disabled = $('progress').disabled = false;
  $('track-label').textContent = '整套录音';
  playAudio();
  update();
});
async function loadCatalog(path) {
  const response = await fetch(path);
  if (response.status === 404) return [];
  if (!response.ok) throw new Error('index');
  return response.json();
}
function embeddedCatalog() {
  try {
    const value = JSON.parse($('catalog-bootstrap')?.textContent || 'null');
    return Array.isArray(value?.cet4) && Array.isArray(value?.cet6) ? value : null;
  } catch {
    return null;
  }
}
function paperForLevel(level) {
  const choices = papers.filter(item => paperLevel(item) === level);
  const previous = progressByLevel[level] ?? saved;
  return choices.find(item => item.id === previous.paper) ?? choices[0];
}
try {
  const embedded = embeddedCatalog();
  papers = embedded
    ? [...embedded.cet4, ...embedded.cet6]
    : (await Promise.all([
      loadCatalog(`data/index.json?v=${dataVersion}`),
      loadCatalog(`data/index-cet4.json?v=${dataVersion}`),
    ])).flat();
  if (!papers.length) {
    papers = [{id: 'demo', title: '原创演示卷'}];
    $('hint').textContent = '先听原创演示录音，或选题体验回听。';
    document.querySelector('.notice').textContent = '原创演示卷 · 录音为合成语音。';
  }
  $('level-switch').hidden = ![4, 6].every(level => papers.some(item => paperLevel(item) === level));
  const params = new URLSearchParams(location.search);
  const linkedPaper = papers.find(item => item.id === params.get('paper'));
  const levelPaper = params.has('level') && paperForLevel(Number(params.get('level')));
  const savedPaper = papers.find(item => item.id === saved.paper);
  const initialPaper = linkedPaper || levelPaper || savedPaper || papers[0];
  renderPaperSelection(initialPaper);
  await loadPaper(initialPaper.id, true);
} catch {
  setLoading('题库载入失败', '题库索引暂时没有返回。点「重新加载」再试一次。', 100, 'error');
  lastLoad = {id: papers[0]?.id, restore: true};
}
let resizeFrame = null;
addEventListener('resize', () => {
  cancelAnimationFrame(resizeFrame);
  resizeFrame = requestAnimationFrame(() => {
    setNumberFocus(true);
    const word = document.querySelector('.transcript-word.is-word-active');
    if (word) setTranscriptFocus(word, true);
  });
});
