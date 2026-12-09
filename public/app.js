import {setupGrading} from './grading.js?v=20261209-14';

const $ = (id) => document.getElementById(id);
const audio = $('audio');
let papers = [], paper, current, clip = null, loadVersion = 0, transcriptOpen = false, transcriptState = null, activeTranscriptLine = -1, activeTranscriptWord = -1;
let transcriptFrame = null, numberFocusSync = 0;
const saved = (() => { try { return JSON.parse(localStorage.getItem('cet-listening-progress')) || {}; } catch { return {}; } })();
const format = (seconds) => `${Math.floor(Math.max(0, seconds) / 60)}:${String(Math.floor(Math.max(0, seconds) % 60)).padStart(2, '0')}`;
const node = (tag, text, className) => { const el = document.createElement(tag); el.textContent = text; if (className) el.className = className; return el; };
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const gradingPanel = $('grading');
const workspace = document.querySelector('.workspace');
const grading = setupGrading(number => {
  const direction = number - current.number;
  withPageTransition(() => {
    setGradingOpen(false);
    setTranscriptOpen(false);
    $('grade-return').hidden = false;
    selectQuestion(number);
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
function save() { try { localStorage.setItem('cet-listening-progress', JSON.stringify({paper: paper.id, number: current.number})); } catch {} }
function setClip(start, end, label, autoplay = true, practice = false) {
  clip = {start, end, practice};
  audio.pause(); audio.currentTime = start; $('track-label').textContent = label; update();
  if (autoplay) audio.play().catch(() => message('请点击播放按钮开始播放'));
}
function update() {
  const start = clip?.start ?? 0, end = clip?.end ?? (Number.isFinite(audio.duration) ? audio.duration : 0);
  const duration = Math.max(0, end - start), position = Math.max(0, Math.min(duration, audio.currentTime - start));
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
  return first <= 8 ? `长对话 ${group.range[0] === 1 ? 1 : 2}` : first <= 15 ? `听力篇章 ${group.range[0] <= 11 ? 1 : 2}` : `讲话 / 讲座 ${group.range[0] <= 18 ? 1 : group.range[0] <= 21 ? 2 : 3}`;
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
  for (const sentence of group.sentences) {
    const line = node('button', '', 'transcript-line');
    line.type = 'button';
    line.title = '播放这一句';
    line.addEventListener('click', () => { message(''); setClip(sentence.start, sentence.end, '听力原文'); });
    const wordPattern = /[A-Za-z0-9]+(?:['’][A-Za-z]+)?/g;
    let cursor = 0, wordIndex = 0;
    for (const match of sentence.text.matchAll(wordPattern)) {
      if (match.index > cursor) line.append(document.createTextNode(sentence.text.slice(cursor, match.index)));
      const word = node('span', match[0], 'transcript-word');
      word.dataset.word = wordIndex++;
      line.append(word);
      cursor = match.index + match[0].length;
    }
    if (cursor < sentence.text.length) line.append(document.createTextNode(sentence.text.slice(cursor)));
    root.append(line);
  }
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
for (const event of ['play', 'pause', 'loadedmetadata', 'ended']) audio.addEventListener(event, update);
audio.addEventListener('error', () => message('录音加载失败，请检查网络后重试。'));
$('progress').addEventListener('input', e => { audio.currentTime = (clip?.start ?? 0) + Number(e.target.value); });
$('toggle').addEventListener('click', () => { if (!audio.paused) return audio.pause(); if (clip && audio.currentTime >= clip.end - .1) { audio.currentTime = clip.start; message(''); } audio.play().catch(() => message('请点击播放按钮开始播放')); });
function review() { if (!current?.review) return; message(''); setClip(...current.review, '重做本题'); }
function renderQuestionPreview() {
  $('question-stem').textContent = current.stem || current.spokenQuestion || current.reviewNotes?.spoken || '';
  const options = Object.entries(current.options || {}).map(([letter, text]) => {
    const item = node('li', '');
    item.append(node('span', letter, 'option-letter'), node('span', text));
    return item;
  });
  $('question-options').replaceChildren(...options);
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
  summary.append(node('h3', '先看选项'), choices, node('p', notes.listen, 'listen-cue'));

  const evidence = node('section', '', 'evidence-panel');
  evidence.append(node('h3', '按原声顺序听'));
  const sentences = currentTranscriptGroup().sentences;
  const stageLabels = {mark: '先标记', decide: '听到这里可定', hold: '先保留'};
  for (const step of notes.steps) {
    const sentence = sentences[step.line];
    const box = node('section', '', 'quote');
    const header = node('div', '', 'quote-header');
    const button = node('button', '听这句', 'button'); button.type = 'button';
    button.addEventListener('click', () => {
      message('');
      setClip(sentence.start, sentence.end, '听原声线索');
    });
    header.append(node('strong', stageLabels[step.stage], 'step-label'), button);
    box.append(header, node('blockquote', sentence.text), node('p', step.text, 'step-note'));
    evidence.append(box);
  }

  const options = node('section', '', 'option-panel');
  options.append(node('h3', '各选项解析'));
  const list = node('div', '', 'option-list');
  for (const letter of letters) {
    const correct = letter === current.answer;
    const card = node('section', '', `option-card${correct ? ' is-correct' : ''}`);
    const title = node('div', '', 'option-title');
    title.append(node('span', letter, 'option-letter'), node('span', current.options[letter], 'option-text'));
    if (correct) title.append(node('span', '正确', 'option-result'));
    card.append(title, node('p', notes.reasons[letter], 'option-reason'));
    list.append(card);
  }
  options.append(list);

  const confirm = node('details', '', 'confirm-question');
  const spoken = node('p', current.spokenQuestion || notes.spoken || current.stem);
  spoken.lang = 'en';
  confirm.append(node('summary', '确认题意'), spoken);
  root.append(summary, evidence, options, confirm);
}
function selectQuestion(number, autoplay = true) {
  audio.pause(); current = paper.questions.find(q => q.number === number) || paper.questions[0];
  document.querySelectorAll('.number').forEach(button => button.setAttribute('aria-current', String(Number(button.dataset.number) === current.number)));
  setNumberFocus(!document.querySelector('.number-focus.is-visible'));
  $('question-title').textContent = `第 ${current.number} 题`;
  const part = current.number <= 8 ? '长对话' : current.number <= 15 ? '听力篇章' : '讲话 / 讲座'; $('part').textContent = part;
  const passage = paper.passagePractice?.find(({range: [first, last]}) => first <= current.number && current.number <= last);
  if (passage) $('passage').value = passage.range[0];
  $('previous').disabled = current.number === 1; $('next').disabled = current.number === paper.questions.length;
  setExplanationOpen(false);
  $('replay').disabled = !current.review; $('reveal').disabled = false; $('toggle').disabled = !current.review; $('progress').disabled = !current.review;
  renderQuestionPreview(); renderExplanation(); save();
  if (transcriptOpen) renderTranscript(); else { transcriptState = null; activeTranscriptLine = activeTranscriptWord = -1; }
  if (!current.review) { clip = null; message('该题的录音位置正在校对'); update(); }
  else if (autoplay) review();
  else { setClip(...current.review, '重做本题', false); message(''); }
}
function renderGrid() {
  const grid = $('grid'); grid.replaceChildren();
  for (const [label, start, end] of [['长对话',1,8], ['听力篇章',9,15], ['讲话 / 讲座',16,25]]) {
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
async function loadPaper(id, restore = false) {
  const version = ++loadVersion; audio.pause(); message('正在加载套卷…');
  $('grade-toggle').disabled = true;
  gradingPanel.inert = true;
  try {
    const response = await fetch(`data/${encodeURIComponent(id)}.json`); if (!response.ok) throw new Error('data');
    const data = await response.json(); if (version !== loadVersion) return; paper = data;
    audio.src = paper.audio; $('paper-title').textContent = paper.title; $('paper').href = paper.paper; $('source').href = paper.source;
    const passages = paper.passagePractice ?? [];
    $('passage').replaceChildren(...passages.map(passage => {
      const [first, last] = passage.range;
      const option = node('option', `${transcriptGroupName(passage)} · ${first}–${last} 题`);
      option.value = first;
      return option;
    }));
    $('passage').disabled = $('practice').disabled = passages.length === 0;
    $('full').disabled = false; $('set').value = id; renderGrid();
    selectQuestion(restore && saved.paper === id ? saved.number : 1, false);
    $('grade-return').hidden = true;
    grading.load(paper);
  } catch {
    if (version !== loadVersion) return;
    if (paper) $('set').value = paper.id;
    if (!gradingPanel.hidden) $('grade-paper').textContent = '套卷加载失败，请重新选择。';
    message('套卷加载失败，请刷新后重试。');
  } finally {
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
  setNumberFocus(true);
  if (!reducedMotion.matches) restartMotion(workspace, 'motion-enter');
  $('grade-toggle').focus();
});
$('grade-return').addEventListener('click', () => {
  setGradingOpen(true);
  grading.focusAnswer(current.number);
});
$('set').addEventListener('change', e => withPageTransition(() => loadPaper(e.target.value)));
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
  $('explanation').hidden = !showing;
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
  message(paper.id.startsWith('2024-12') ? '这套录音开头的考试说明重复了一次。' : '');
  clip = null;
  audio.pause();
  audio.currentTime = 0;
  $('track-label').textContent = '整套录音';
  audio.play().catch(() => message('请点击播放按钮开始播放'));
  update();
});
try {
  const response = await fetch('data/index.json');
  if (response.status === 404) {
    papers = [{id: 'demo', title: '原创演示卷'}];
    $('hint').textContent = '先听原创演示录音，或选题体验回听。';
    document.querySelector('.notice').textContent = '原创演示卷 · 录音为合成语音。';
  } else {
    if (!response.ok) throw new Error('index');
    papers = await response.json();
  }
  $('set').replaceChildren(...papers.map(p => { const option = node('option', p.title); option.value = p.id; return option; })); $('set').disabled = false;
  await loadPaper(papers.some(p => p.id === saved.paper) ? saved.paper : papers[0].id, true);
} catch { message('资料加载失败，请刷新后重试。'); }
let resizeFrame = null;
addEventListener('resize', () => {
  cancelAnimationFrame(resizeFrame);
  resizeFrame = requestAnimationFrame(() => {
    setNumberFocus(true);
    const word = document.querySelector('.transcript-word.is-word-active');
    if (word) setTranscriptFocus(word, true);
  });
});
