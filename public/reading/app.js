import {findEvidence, markLocator, matchLabel, renderOverview, renderRouteProof} from './study-route.js?v=3';
import {clozeVocabulary} from './cloze-vocabulary.js?v=1';
import {preloadReadingReferences} from '../selection-translate.js?v=20261211-4';
import {updateNextMissed} from '../missed-navigation.js?v=1';
import {
  SECTION_WEIGHTS,
  allowedLetters,
  parseReadingAnswers,
  readingAnswerError,
  scoreReading,
  sectionForNumber,
} from './scoring.js?v=20261210-4';

const $ = id => document.getElementById(id);
const node = (tag, text = '', className = '') => {
  const element = document.createElement(tag);
  element.textContent = text;
  if (className) element.className = className;
  return element;
};

const sectionMeta = {
  A: {title: '选词填空', weight: '5%', first: 26, last: 35},
  B: {title: '长篇阅读', weight: '10%', first: 36, last: 45},
  C: {title: '仔细阅读', weight: '20%', first: 46, last: 55},
};

let catalog = [];
let paper = null;
let questions = [];
let current = null;
let currentSection = '';
let activeArticleKey = '';
let analysisOpen = false;
let decisionOpen = false;
let submittedAnswers = '';
let scoredQuestions = [];
const scoreScope = $('score-scope');

function scoreStorageKey() {
  const suffix = scoreScope.value === 'all' ? '' : ':' + scoreScope.value;
  return 'cet6-reading-score:' + paper.id + suffix;
}

function submittedByNumber() {
  const answers = [];
  scoredQuestions.forEach((q, index) => { answers[q.number - 26] = submittedAnswers[index]; });
  return answers;
}

function loadScoreScope() {
  const start = Number(scoreScope.value);
  scoredQuestions = scoreScope.value === 'all' ? questions
    : questions.filter(q => q.number >= start && q.number < start + (start < 46 ? 10 : 5));
  $('answer-label').textContent = `按 ${scoredQuestions[0].number}–${scoredQuestions.at(-1).number} 题顺序输入 ${scoredQuestions.length} 个答案`;
  answerInput.placeholder = scoreScope.value === 'all' ? '按题序输入 30 个字母' : '按本篇题序输入答案';
  [...document.querySelector('.section-rules').children].forEach((rule, index) => {
    rule.hidden = scoreScope.value !== 'all' && 'ABC'[index] !== scoredQuestions[0].section;
  });
  setupScoreGrid();
  restoreScoreDraft();
}
let fontScaleIndex = 2;

const setSelect = $('set');
const answerInput = $('answer-input');
const scoreSlots = [];
let scoreResult = null;
let paperRequest = 0;
const dataVersion = '20261210-3';
const prefetchedPapers = new Set();
const fontScales = [0.88, 0.94, 1, 1.08, 1.16];
const fontScaleStorageKey = 'cet6-reading-font-scale';

function sectionData(section) {
  const sections = paper?.sections;
  if (Array.isArray(sections)) {
    return sections.find(item => String(item.id || item.section).toUpperCase() === section) || {};
  }
  return sections?.[section] || paper?.[`section${section}`] || {};
}

function asParagraphs(value) {
  if (!value) return [];
  if (typeof value === 'string') return value.split(/\n\s*\n/).map(text => text.trim()).filter(Boolean);
  if (Array.isArray(value)) {
    return value.flatMap(item => {
      if (typeof item === 'string') return [item];
      if (item?.paragraphs) return asParagraphs(item.paragraphs);
      return item?.text ? [item] : [];
    });
  }
  return value?.text ? [value] : [];
}

function paragraphText(paragraph) {
  return typeof paragraph === 'string' ? paragraph : paragraph?.text || paragraph?.content || '';
}

function paragraphLabel(paragraph) {
  return typeof paragraph === 'string' ? '' : paragraph?.letter || paragraph?.label || '';
}

function articleList(section) {
  const data = sectionData(section);
  if (section === 'C') {
    const articles = data?.articles || data?.passages || paper?.articles;
    if (Array.isArray(articles) && articles.length) return articles;
  }
  const paragraphs = data?.paragraphs || data?.passage?.paragraphs || data?.passage || data?.content || data?.text;
  return [{
    ...data,
    id: section,
    title: data?.title || (section === 'B'
      ? '先读段落，再找题干信息落在哪一段'
      : section === 'A' ? '选词填空原文' : '仔细阅读原文'),
    paragraphs: asParagraphs(paragraphs),
  }];
}

function questionArticle(question) {
  if (currentSection !== 'C') return articleList(currentSection)[0];
  const articles = articleList('C');
  const marker = String(question.article || question.articleId || question.passage || '');
  const explicitIndex = Number(question.articleIndex ?? question.passageIndex);
  if (Number.isInteger(explicitIndex) && explicitIndex >= 1) return articles[explicitIndex - 1];
  const markerMatch = marker.match(/(?:passage\s*)?([12])/i);
  if (markerMatch) return articles[Number(markerMatch[1]) - 1];
  return articles[question.number >= 51 ? 1 : 0] || articles[0];
}

function normalizeOptionList(options) {
  if (!options) return [];
  if (Array.isArray(options)) {
    return options.map((option, index) => {
      if (typeof option === 'string') return {letter: String.fromCharCode(65 + index), text: option};
      return {letter: option.letter || String.fromCharCode(65 + index), text: option.text || option.value || ''};
    });
  }
  return Object.entries(options).map(([letter, value]) => ({
    letter,
    text: typeof value === 'string' ? value : value?.text || value?.value || '',
  }));
}

function normalizePaper(data) {
  const normalizedQuestions = (data.questions || []).map((question, index) => {
    const number = Number(question.number || (index < 10 ? 26 : index < 20 ? 36 : 46) + (index % 10));
    const section = String(question.section || sectionForNumber(number)).toUpperCase();
    return {
      ...question,
      number,
      localNumber: Number(question.localNumber || index + 1),
      section,
      stem: question.stem || question.question || '',
      options: normalizeOptionList(question.options || question.choices),
      answer: String(question.answer || '').toUpperCase(),
      articleIndex: question.articleIndex ?? question.passageIndex ?? question.passageNumber,
      locatingSentence: question.locatingSentence || question.locationSentence || '',
      judgmentSentence: question.judgmentSentence || question.judgementSentence || question.decisionSentence || '',
      explanation: question.explanation || question.reasoning || '',
      wrongOptionNotes: question.wrongOptionNotes || question.optionNotes || question.distractors || {},
    };
  }).sort((left, right) => left.number - right.number);
  return {...data, questions: normalizedQuestions};
}

function saveProgress() {
  try {
    localStorage.setItem(`cet6-reading-progress:${paper.id}`, current.number);
    localStorage.setItem('cet6-reading-last-paper', paper.id);
  } catch {}
}

function applyFontScale() {
  const scale = fontScales[fontScaleIndex];
  document.documentElement.style.setProperty('--reading-text-scale', String(scale));
  $('font-scale').textContent = `${Math.round(scale * 100)}%`;
  $('font-decrease').disabled = fontScaleIndex === 0;
  $('font-increase').disabled = fontScaleIndex === fontScales.length - 1;
  try {
    localStorage.setItem(fontScaleStorageKey, String(fontScaleIndex));
  } catch {}
}

function restoreFontScale() {
  try {
    const raw = localStorage.getItem(fontScaleStorageKey);
    const stored = raw === null ? Number.NaN : Number(raw);
    if (Number.isInteger(stored) && stored >= 0 && stored < fontScales.length) {
      fontScaleIndex = stored;
    }
  } catch {}
  applyFontScale();
}

function saveScoreDraft() {
  try {
    localStorage.setItem(scoreStorageKey(), JSON.stringify({
      draft: answerInput.value,
      submitted: submittedAnswers,
    }));
  } catch {}
}

function restoreScoreDraft() {
  let stored;
  try { stored = JSON.parse(localStorage.getItem(scoreStorageKey())); } catch {}
  answerInput.value = typeof stored?.draft === 'string' ? stored.draft : '';
  const submitted = parseReadingAnswers(stored?.submitted);
  submittedAnswers = readingAnswerError(scoredQuestions, submitted) ? '' : submitted.join('');
  renderScoreDraft();
  renderScoreResult();
}

function allQuestionsInSection(section) {
  return questions.filter(question => question.section === section);
}

function renderQuestionGrid() {
  const grid = $('question-grid');
  grid.replaceChildren();
  for (const [section, meta] of Object.entries(sectionMeta)) {
    const block = node('section', '', 'reading-nav-section');
    const label = node('p', '', 'reading-nav-label');
    label.append(node('span', `${section} · ${meta.title}`), node('span', `${meta.first}–${meta.last}`));
    const numbers = node('div', '', 'reading-nav-numbers');
    for (const question of allQuestionsInSection(section)) {
      const button = node('button', question.number, '');
      button.type = 'button';
      button.dataset.number = question.number;
      button.setAttribute('aria-label', `第 ${question.number} 题`);
      button.setAttribute('aria-current', String(question.number === current?.number));
      button.classList.toggle('is-wrong', Boolean(scoreResult?.missed.includes(question.number)));
      button.addEventListener('click', () => {
        if (!$('grading').hidden) {
          closeGrading();
        }
        selectQuestion(question.number);
      });
      numbers.append(button);
    }
    block.append(label, numbers);
    grid.append(block);
  }
}

function appendSentenceMarks(paragraph, text, question, anchor) {
  const locating = question.locatingSentence || '';
  const judgment = question.judgmentSentence || '';
  const lower = text.toLocaleLowerCase();
  const intervalMap = new Map();
  const addInterval = (target, className, offset) => {
    if (!target) return false;
    let start = offset ?? lower.indexOf(target.toLocaleLowerCase());
    if (start < 0) {
      const compactTarget = target.replace(/\s+/g, ' ').trim().toLocaleLowerCase();
      const compactText = text.replace(/\s+/g, ' ');
      if (compactText !== text) {
        const compactStart = compactText.toLocaleLowerCase().indexOf(compactTarget);
        if (compactStart >= 0) start = compactStart;
      }
    }
    if (start < 0) return false;
    for (let index = start; index < start + target.length; index++) {
      if (!intervalMap.has(index)) intervalMap.set(index, new Set());
      intervalMap.get(index).add(className);
    }
    return true;
  };
  addInterval(locating, 'is-locator');
  addInterval(judgment, 'is-judgment');
  for (const mark of anchor?.marks || []) {
    const start = anchor.start + mark.start;
    addInterval(mark.text, 'locator-word', start);
    addInterval(mark.text, 'locator-' + mark.kind, start);
  }
  if (!intervalMap.size) {
    renderBlankMarkers(paragraph, text);
    return;
  }
  let cursor = 0;
  while (cursor < text.length) {
    const classes = intervalMap.get(cursor);
    if (!classes) {
      let next = cursor + 1;
      while (next < text.length && !intervalMap.has(next)) next++;
      renderBlankMarkers(paragraph, text.slice(cursor, next));
      cursor = next;
      continue;
    }
    let next = cursor + 1;
    while (next < text.length && sameClasses(intervalMap.get(next), classes)) next++;
    const mark = node('span', text.slice(cursor, next), `reading-sentence ${[...classes].join(' ')}`);
    mark.dataset.passageMark = [...classes].join(' ');
    paragraph.append(mark);
    cursor = next;
  }
}

function sameClasses(left, right) {
  return left && right && left.size === right.size && [...left].every(value => right.has(value));
}

function renderBlankMarkers(paragraph, text, fillWord = '') {
  const pattern = /(_{2,}\s*\d{2}\s*_{2,}|\{\{?\s*(26|27|28|29|30|31|32|33|34|35)\s*\}?\})/g;
  let cursor = 0;
  for (const match of text.matchAll(pattern)) {
    if (match.index > cursor) paragraph.append(document.createTextNode(text.slice(cursor, match.index)));
    const number = match[0].match(/\d{2}/)?.[0] || '';
    const active = current?.section === 'A' && current.number === Number(number);
    if (active && fillWord) {
      paragraph.append(node('strong', fillWord, 'filled-word'));
    } else {
      const marker = node('span', number, 'blank-marker');
      if (active) marker.setAttribute('aria-current', 'true');
      paragraph.append(marker);
    }
    cursor = match.index + match[0].length;
  }
  if (cursor < text.length) paragraph.append(document.createTextNode(text.slice(cursor)));
}

function currentArticleForView() {
  return questionArticle(current);
}

function articleKey(article, index) {
  return `${currentSection}:${index}:${article?.id || article?.title || ''}`;
}

function scrollToMark() {
  const content = $('passage-content');
  const target = currentSection === 'A' ? content.querySelector('.blank-marker[aria-current]')
    : content.querySelector('.locator-word') || content.querySelector('.is-judgment') || content.querySelector('.is-locator');
  target?.scrollIntoView({behavior: 'instant', block: 'center'});
}

function renderPassage() {
  const container = $('passage-content');
  container.replaceChildren();
  const article = currentArticleForView();
  const articles = currentSection === 'C' ? [article] : articleList(currentSection);
  if (!articles.length) {
    container.append(node('p', '这篇文章的正文暂未载入。', 'status'));
    return;
  }
  const markedArticle = article;
  for (const [index, item] of articles.entries()) {
    const articleNode = node('section', '', 'passage-article');
    if (item?.title && item.title !== $('section-title').textContent) articleNode.append(node('h3', item.title, 'passage-article-title'));
    const paragraphs = asParagraphs(item?.paragraphs || item?.content || item?.text || item);
    if (!paragraphs.length && item?.text) paragraphs.push(item.text);
    for (const [paragraphIndex, rawParagraph] of paragraphs.entries()) {
      const text = paragraphText(rawParagraph);
      if (!text) continue;
      const paragraph = node('p', '', 'passage-paragraph');
      const label = paragraphLabel(rawParagraph);
      if (label) paragraph.append(currentSection === 'B'
        ? matchLabel(paragraph, label, questions) : node('span', label, 'paragraph-label'));
      const shouldMark = !markedArticle
        || item === markedArticle
        || item?.id === markedArticle?.id;
      if (currentSection === 'A') {
        renderBlankMarkers(paragraph, text);
      } else if (shouldMark && analysisOpen && (currentSection !== 'B' || label === current.answer)) {
        const evidence = current.routeEvidence;
        const anchor = evidence?.anchor?.paragraphIndex === paragraphIndex ? evidence.anchor : null;
        if (!evidence || paragraphIndex === evidence.paragraphIndex || anchor) {
          const marks = !evidence ? current : paragraphIndex === evidence.paragraphIndex
            ? {locatingSentence: evidence.sentence, judgmentSentence: current.route.clue} : {};
          appendSentenceMarks(paragraph, text, marks, anchor);
        } else paragraph.append(text);
      } else {
        paragraph.append(document.createTextNode(text));
      }
      articleNode.append(paragraph);
    }
    container.append(articleNode);
  }
}

function renderOptions() {
  const root = $('question-options');
  root.replaceChildren();
  if (currentSection === 'A') {
    const bank = sectionData('A')?.wordBank || sectionData('A')?.words || [];
    if (bank.length) {
      const wordBank = node('section', '', 'word-bank');
      wordBank.append(node('h3', '词库'));
      const list = node('div', '', 'word-bank-grid');
      for (const [index, item] of bank.entries()) {
        const row = node('p', '');
        const letter = typeof item === 'string' ? String.fromCharCode(65 + index) : item.letter;
        const word = typeof item === 'string' ? item : item.word || item.text;
        row.append(node('strong', letter), document.createTextNode(word));
        list.append(row);
      }
      wordBank.append(list);
      root.append(wordBank);
    }
    return;
  }
  if (currentSection === 'B' && current.options.length && current.options.every(({letter, text}) => text.trim() === `Paragraph ${letter}`)) {
    const letters = allowedLetters('B', current);
    root.append(node('p', `在原文 A–${letters.at(-1)} 段中找出与题干意思一致的一段。`, 'pane-instructions'));
    return;
  }
  if (!current.options.length) {
    if (currentSection === 'B') {
      root.append(node('p', '从 A–O 段落中选择与题干信息对应的段落。', 'pane-instructions'));
    }
    return;
  }
  for (const option of current.options) {
    const row = node('div', '', 'reading-option');
    row.append(node('span', option.letter, 'reading-option-letter'), node('span', option.text));
    root.append(row);
  }
}

function optionNotes() {
  const notes = current.wrongOptionNotes;
  if (!notes) return [];
  if (Array.isArray(notes)) return notes;
  return Object.entries(notes).map(([letter, text]) => ({letter, text: typeof text === 'string' ? text : text?.reason || text?.text || ''}));
}

function renderClozeReview() {
  const show = analysisOpen && currentSection === 'A';
  $('cloze-review').hidden = !show;
  if (!show) return;
  const note = current.clozeNote;
  const bank = new Map(current.options.map(option => [option.letter, option.text]));
  const choiceLabel = letter => `${letter} · ${bank.get(letter)}`;
  $('cloze-frame').replaceChildren();
  renderBlankMarkers($('cloze-frame'), note?.frame || current.stem);
  $('cloze-steps').hidden = !note;
  $('cloze-basic').hidden = Boolean(note);
  if (note) {
    $('cloze-pos').textContent = note.pos;
    $('cloze-candidates').replaceChildren(...note.candidates.map(letter =>
      node('span', `${choiceLabel(letter)}　${clozeVocabulary[bank.get(letter)] || ''}`, 'cloze-choice')));
    $('cloze-decision').textContent = note.decision;
  } else {
    $('cloze-basic').textContent = current.explanation;
  }
  $('cloze-bank-guide').open = false;
  $('cloze-bank-list').replaceChildren(...current.options.map(({letter, text}) => {
    const row = node('div');
    row.append(node('strong', `${letter} · ${text}`), node('span', clozeVocabulary[text] || ''));
    return row;
  }));
  const chosen = submittedByNumber()[current.number - 26];
  $('cloze-verdict').textContent = chosen && chosen !== current.answer
    ? `你选了 ${choiceLabel(chosen)}（${clozeVocabulary[bank.get(chosen)]}）　｜　答案 ${choiceLabel(current.answer)}`
    : `答案 ${choiceLabel(current.answer)}`;
  $('cloze-context').open = false;
  $('cloze-filled').replaceChildren();
  renderBlankMarkers($('cloze-filled'), current.locatingSentence || current.stem, bank.get(current.answer));
  $('cloze-alternatives').replaceChildren(...optionNotes().map(({letter, text}) => {
    const row = node('div', '', 'review-row');
    row.append(node('strong', choiceLabel(letter)), document.createTextNode('　' + text));
    return row;
  }));
}

async function loadClozeNotes(data) {
  try {
    const response = await fetch(`cloze/${encodeURIComponent(data.id)}.json?v=1`);
    if (!response.ok) return;
    const notes = await response.json();
    if (paper !== data) return;
    for (const note of notes) {
      const question = data.questions.find(item => item.number === note.number && item.section === 'A');
      if (question && question.answer === note.answer) question.clozeNote = note;
    }
    if (analysisOpen && currentSection === 'A') renderClozeReview();
  } catch (error) {
    console.warn('选词速解未载入', error);
  }
}

async function loadStudyRoutes(data) {
  try {
    const response = await fetch(`routes/${encodeURIComponent(data.id)}.json?v=3`);
    if (!response.ok) return;
    const notes = await response.json();
    if (paper !== data) return;
    for (const note of notes) {
      const q = data.questions.find(item => item.number === note.number);
      if (!q || q.section === 'A') continue;
      q.route = note;
      const paragraphs = q.section === 'B' ? data.sections.B.paragraphs
        : data.sections.C.articles[q.articleIndex - 1].paragraphs;
      q.routeEvidence = findEvidence(q, paragraphs);
    }
    const workspace = $('workspace');
    if (currentSection !== 'A' && !workspace.matches(':active') && window.getSelection()?.isCollapsed) {
      renderStudyPreview();
      if (analysisOpen) renderAnalysis();
    }
  } catch (error) {
    console.warn('逐题阅读提示未载入', error);
  }
}

function renderStudyPreview() {
  renderOverview(paper, current, selectQuestion);
  if (current.route?.locator) {
    markLocator($('question-stem'), current.stem, current.route, 0);
  } else if (currentSection === 'B') markLocator($('question-stem'), current.stem, current.route, 0, current.route?.keys);
  const contrast = $('route-contrast');
  contrast.hidden = !current.route?.contrast;
  if (!contrast.hidden) contrast.querySelector('p').textContent = current.route.contrast;
}

function renderEvidence() {
  const fallback = currentSection === 'C' ? {label: '原文', sentence: current.locatingSentence} : null;
  renderRouteProof(current, analysisOpen && (current.routeEvidence || fallback), submittedByNumber(), decisionOpen);
}

function renderAnalysis() {
  $('analysis').hidden = !analysisOpen;
  renderClozeReview();
  renderEvidence();
  if (analysisOpen) $('study-overview').open = false;
  document.body.classList.toggle('is-analyzing', analysisOpen && $('grading').hidden);
  $('analysis-toggle').setAttribute('aria-expanded', String(analysisOpen));
  $('analysis-toggle').textContent = analysisOpen ? '收起解析'
    : currentSection === 'A' ? '看选词解析' : currentSection === 'B' ? '看匹配依据' : '看定位句';
  $('answer-cue').hidden = analysisOpen;
  $('passage-analysis').hidden = currentSection === 'A';
  if (!analysisOpen || currentSection === 'A') {
    $('clear-marks').hidden = true;
    renderPassage();
    return;
  }
  $('clear-marks').hidden = false;
  markLocator($('locating-sentence'), current.locatingSentence || '暂无可靠定位句', current.route, 1);
  markLocator($('judgment-sentence'), current.judgmentSentence || current.locatingSentence || '暂无判断句', current.route, 1);
  $('answer-line').textContent = current.answer
    ? `答案 ${current.answer}${answerTextForCurrent() ? ` · ${answerTextForCurrent()}` : ''}`
    : '答案暂未载入';
  $('explanation').textContent = current.explanation || '暂无解析。';
  const review = $('option-review');
  review.replaceChildren();
  for (const note of optionNotes()) {
    if (!note?.letter || !note?.text) continue;
    const row = node('div', '', `review-row${note.letter === current.answer ? ' is-correct' : ''}`);
    row.append(node('strong', `${note.letter} `), document.createTextNode(note.text));
    review.append(row);
  }
  renderPassage();
}

function answerTextForCurrent() {
  if (current.answerText) return current.answerText;
  if (currentSection === 'B') return current.answer ? `${current.answer} 段` : '';
  if (currentSection === 'C') {
    return current.options.find(option => option.letter === current.answer)?.text || '';
  }
  const bank = sectionData('A')?.wordBank || sectionData('A')?.words || [];
  const item = bank.find(word => (
    typeof word === 'string'
      ? String.fromCharCode(65 + bank.indexOf(word)) === current.answer
      : word.letter === current.answer
  ));
  return typeof item === 'string' ? item : item?.word || item?.text || '';
}

function refreshNextMissed() {
  updateNextMissed($('next-missed'), scoreResult?.missed || [], current.number, selectQuestion);
}

function renderQuestion() {
  refreshNextMissed();
  currentSection = current.section;
  const meta = sectionMeta[currentSection];
  const cloze = currentSection === 'A';
  $('sentence-legend').hidden = cloze;
  $('answer-cue').querySelector('strong').textContent = cloze ? '五分钟怎么分' : currentSection === 'B' ? '从第一段往下读' : '带着选项差别回原文';
  $('answer-cue').querySelector('span').textContent = cloze
    ? '前 40 秒给词库粗分词性；接着用 3 分钟填有把握的空；最后 80 秒划掉确定用过的词。两个候选都陌生，先记字母跳过。'
    : currentSection === 'B' ? '先记每条陈述划线的词。碰到相似信息，想好题号，再点段首字母核对。'
    : '先找题干问的对象，再核对原句中的动作、范围或态度。找到依据后点「看定位句」，想好选哪项再核对。';
  $('section-kicker').textContent = `${currentSection} / ${meta.title} / ${meta.weight}`;
  $('section-title').textContent = sectionData(currentSection)?.title || meta.title;
  $('section-instructions').textContent = sectionData(currentSection)?.instructions || '';
  $('question-kicker').textContent = `第 ${current.number} 题 · ${meta.title}`;
  $('question-title').textContent = `阅读第 ${current.number} 题`;
  $('question-instruction').textContent = current.instruction || current.task || '';
  $('question-stem').replaceChildren();
  renderBlankMarkers($('question-stem'), current.stem);
  $('previous').disabled = current.number <= 26;
  $('next').disabled = current.number >= 55;
  analysisOpen = false;
  decisionOpen = false;
  $('read-passage').hidden = cloze;
  $('back-to-question').hidden = cloze;
  renderOptions();
  renderStudyPreview();
  renderQuestionGrid();
  renderAnalysis();
  saveProgress();
}

function selectQuestion(number, focus = true) {
  current = questions.find(question => question.number === Number(number)) || questions[0];
  if (!current) return;
  renderQuestion();
  if (!focus) return;
  $('question-title').focus({preventScroll: true});
  document.querySelector('.question-card')?.scrollIntoView({block: 'nearest'});
}

function renderScoreDraft() {
  const answers = parseReadingAnswers(answerInput.value);
  let error = '';
  if (answers.length > scoredQuestions.length) {
    error = `多输入了 ${answers.length - scoredQuestions.length} 个答案。`;
  } else {
    const invalid = scoredQuestions.find((question, index) => (
      answers[index] && !allowedLetters(question.section, question).includes(answers[index])
    ));
    if (invalid) error = `第 ${invalid.number} 题需填写 ${allowedLetters(invalid.section, invalid).split('').join('、')} 中的一项。`;
  }
  const complete = answers.length === scoredQuestions.length;
  const changed = submittedAnswers && answers.join('') !== submittedAnswers;
  $('score-result-title').textContent = changed ? '上次判分结果' : '练习结果';
  $('score-submit').textContent = submittedAnswers ? '重新判分' : '计算阅读分';
  $('answer-feedback').textContent = error
    || (changed && complete ? '答案已修改，重新判分后更新错题。' : '')
    || (complete ? `已录满 ${scoredQuestions.length} 题，可开始计算。` : `已录 ${answers.length} 题，还差 ${scoredQuestions.length - answers.length} 题。`);
  $('answer-feedback').classList.toggle('is-error', Boolean(error));
  answerInput.setAttribute('aria-invalid', String(Boolean(error)));
  $('score-submit').disabled = Boolean(error) || !complete;
  scoreSlots.forEach((slot, index) => {
    const answer = answers[index] || '';
    slot.letter.textContent = answer || '–';
    const valid = !answer || allowedLetters(scoredQuestions[index].section, scoredQuestions[index]).includes(answer);
    slot.button.classList.toggle('is-invalid', !valid);
    slot.letter.setAttribute('title', valid ? '' : `第 ${scoredQuestions[index].number} 题不能使用 ${answer}`);
  });
}

function renderScoreResult() {
  const hasResult = Boolean(submittedAnswers);
  $('score-empty').hidden = hasResult;
  $('score-body').hidden = !hasResult;
  if (!hasResult) {
    scoreResult = null;
    renderQuestionGrid();
    return;
  }
  const answers = parseReadingAnswers(submittedAnswers);
  scoreResult = scoreReading(scoredQuestions, answers);
  const correct = scoredQuestions.length - scoreResult.missed.length;
  $('score-total').textContent = scoreResult.estimate.toFixed(1);
  const max = scoreReading(scoredQuestions, scoredQuestions.map(q => q.answer)).estimate;
  $('score-max').textContent = ' / ' + max.toFixed(1);
  const scopeName = scoreScope.value === 'all' ? '整套阅读' : '本篇';
  $('score-summary').textContent = `答对 ${correct} / ${scoredQuestions.length} 题 · ${scopeName}练习估分`;
  const breakdown = $('section-breakdown');
  breakdown.replaceChildren();
  for (const [section, result] of Object.entries(scoreResult.bySection)) {
    if (!result.total) continue;
    const weight = SECTION_WEIGHTS[section];
    breakdown.append(node('span', `${section} ${result.correct}/${result.total} · 权重分 ${result.correct * weight}/${result.total * weight}`));
  }
  const missed = $('missed-questions');
  missed.replaceChildren();
  if (scoreResult.missed.length) {
    missed.append(node('p', '错题 · 点题号重新做', 'eyebrow'));
    for (const number of scoreResult.missed) {
      const button = node('button', number, 'button compact-button');
      button.type = 'button';
      button.addEventListener('click', () => {
        closeGrading();
        selectQuestion(number);
      });
      missed.append(button);
    }
  } else {
    missed.append(node('p', `${scopeName}全部正确。`, 'status'));
  }
  renderQuestionGrid();
}

function openGrading() {
  $('workspace').hidden = true;
  $('grading').hidden = false;
  document.body.classList.remove('is-analyzing');
  $('analysis-toggle').hidden = true;
  $('grade-toggle').hidden = true;
  $('grading-title').focus();
}

function closeGrading() {
  refreshNextMissed();
  $('grading').hidden = true;
  $('workspace').hidden = false;
  document.body.classList.toggle('is-analyzing', analysisOpen);
  $('analysis-toggle').hidden = false;
  $('grade-toggle').hidden = false;
  $('analysis-toggle').focus();
}

function setupScoreGrid() {
  const root = $('score-grid');
  root.replaceChildren();
  scoreSlots.length = 0;
  for (const [index, question] of scoredQuestions.entries()) {
    const button = node('button', '', 'score-slot');
    button.type = 'button';
    const number = node('span', question.number);
    const letter = node('strong', '–');
    button.append(number, letter);
    button.setAttribute('aria-label', `修改第 ${question.number} 题`);
    button.addEventListener('click', () => {
      answerInput.focus();
      const offset = [...answerInput.value.matchAll(/\S/g)][index]?.index ?? answerInput.value.length;
      answerInput.setSelectionRange(offset, offset + 1);
    });
    scoreSlots.push({button, letter});
    root.append(button);
  }
}

function renderSectionRules() {
  const sectionRules = document.querySelector('.section-rules');
  if (!sectionRules) return;
  const sectionA = questions.find(question => question.section === 'A');
  const sectionB = questions.find(question => question.section === 'B');
  const sectionC = questions.find(question => question.section === 'C');
  const range = (question, fallback) => {
    const letters = question ? allowedLetters(question.section, question) : fallback;
    return `${letters[0]}–${letters[letters.length - 1]}`;
  };
  sectionRules.replaceChildren(
    node('span', '', 'section-rule'),
    node('span', '', 'section-rule'),
    node('span', '', 'section-rule'),
  );
  const [a, b, c] = sectionRules.children;
  a.append(node('strong', 'A '), document.createTextNode(`26–35 · ${range(sectionA, 'A–O')} · 每题 1 倍`));
  b.append(node('strong', 'B '), document.createTextNode(`36–45 · ${range(sectionB, 'A–O')} · 每题 2 倍`));
  c.append(node('strong', 'C '), document.createTextNode(`46–55 · ${range(sectionC, 'A–D')} · 每题 4 倍`));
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
  const index = catalog.findIndex(item => item.id === paper.id);
  if (index < 0) return;
  const neighbours = [catalog[index + 1]?.id, catalog[index - 1]?.id].filter(Boolean);
  const schedule = window.requestIdleCallback ?? (callback => setTimeout(callback, 800));
  schedule(() => neighbours.forEach(prefetchPaper), {timeout: 2500});
}

async function loadPaper(id) {
  preloadReadingReferences(id);
  const request = ++paperRequest;
  $('grading').hidden = true;
  $('analysis-toggle').hidden = false;
  $('grade-toggle').hidden = false;
  document.body.classList.remove('is-analyzing');
  $('loading').hidden = false;
  $('load-error').hidden = true;
  $('workspace').hidden = true;
  try {
    const response = await fetch(`data/${encodeURIComponent(id)}.json?v=${dataVersion}`);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = normalizePaper(await response.json());
    if (request !== paperRequest) return;
    if (data.questions.length !== 30) throw new Error(`题目数量为 ${data.questions.length}，应为 30`);
    paper = data;
    questions = paper.questions;
    setSelect.value = paper.id;
    $('paper-title').textContent = paper.title;
    $('paper-link').href = paper.pdf || paper.paper || paper.source || '#';
    $('paper-link').hidden = !$('paper-link').href || $('paper-link').getAttribute('href') === '#';
    $('source-label').textContent = paper.sourceLabel || '真题 PDF 来自懒笔记，答案与解析经过交叉核对。';
    $('source-link').href = paper.source || paper.pdf || paper.paper || '';
    $('source-link').hidden = !$('source-link').href;
    $('verified-badge').textContent = paper.verified === false ? '含待核验项' : '解析已核验';
    $('verified-badge').classList.toggle('is-unverified', paper.verified === false);
    renderSectionRules();
    scoreScope.value = localStorage.getItem('cet6-reading-scope:' + paper.id) || 'all';
    if (!scoreScope.value) scoreScope.value = 'all';
    loadScoreScope();
    const savedNumber = Number(localStorage.getItem(`cet6-reading-progress:${paper.id}`));
    $('loading').hidden = true;
    $('workspace').hidden = false;
    selectQuestion(questions.some(question => question.number === savedNumber) ? savedNumber : 26, false);
    loadClozeNotes(data);
    loadStudyRoutes(data);
    prefetchNeighbourPapers();
  } catch (error) {
    if (request !== paperRequest) return;
    $('loading').hidden = true;
    $('load-error').hidden = false;
    $('load-error').textContent = `这套阅读暂时未能载入：${error.message}`;
  }
}

function setupInput() {
  scoreScope.addEventListener('change', () => {
    try { localStorage.setItem('cet6-reading-scope:' + paper.id, scoreScope.value); } catch {}
    loadScoreScope();
    refreshNextMissed();
    if (analysisOpen) renderAnalysis();
  });
  let composition = null;
  let confirmingCandidate = false;
  const normalize = value => value.normalize('NFKC').toUpperCase().replace(/[、，,；;]/g, ' ');
  function commitInput() {
    const value = answerInput.value;
    const normalized = normalize(value);
    if (value !== normalized) {
      const start = normalize(value.slice(0, answerInput.selectionStart)).length;
      const end = normalize(value.slice(0, answerInput.selectionEnd)).length;
      answerInput.value = normalized;
      answerInput.setSelectionRange(start, end);
    }
    renderScoreDraft();
    saveScoreDraft();
  }
  answerInput.addEventListener('compositionstart', () => {
    composition = {start: answerInput.selectionStart, letters: ''};
  });
  answerInput.addEventListener('compositionupdate', event => {
    const raw = normalize(event.data || '').replace(/['’ ]/g, '');
    if (composition && /^[A-Z]+$/.test(raw)) composition.letters = raw;
  });
  answerInput.addEventListener('compositionend', event => {
    const entry = composition;
    composition = null;
    confirmingCandidate = true;
    setTimeout(() => { confirmingCandidate = false; }, 0);
    // Some pinyin IMEs commit a Chinese candidate for the typed answer letters.
    if (entry?.letters && /\p{Script=Han}/u.test(event.data) &&
        answerInput.value.startsWith(event.data, entry.start)) {
      answerInput.setRangeText(entry.letters, entry.start, entry.start + event.data.length, 'end');
    }
    commitInput();
  });
  answerInput.addEventListener('input', event => {
    if (!composition && !event.isComposing) commitInput();
  });
  $('grading-form').addEventListener('submit', event => {
    event.preventDefault();
    if (composition || confirmingCandidate) return;
    const answers = parseReadingAnswers(answerInput.value);
    const error = readingAnswerError(scoredQuestions, answers);
    if (error) {
      renderScoreDraft();
      return;
    }
    submittedAnswers = answers.join('');
    saveScoreDraft();
    renderScoreDraft();
    renderScoreResult();
    if (analysisOpen) {
      if (currentSection === 'A') renderClozeReview();
      else renderEvidence();
    }
    $('score-result-title').focus();
  });
}

async function boot() {
  restoreFontScale();
  setupInput();
  try {
    try {
      const embedded = JSON.parse($('reading-catalog-bootstrap')?.textContent || 'null');
      catalog = Array.isArray(embedded) ? embedded : [];
    } catch {
      catalog = [];
    }
    if (!catalog.length) {
      const response = await fetch(`data/index.json?v=${dataVersion}`);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      catalog = await response.json();
    }
    const options = catalog.map(item => {
      const option = node('option', item.title);
      option.value = item.id;
      return option;
    });
    setSelect.replaceChildren(...options);
    setSelect.disabled = false;
    const requested = new URLSearchParams(location.search).get('paper');
    let saved = '';
    try { saved = localStorage.getItem('cet6-reading-last-paper') || ''; } catch {}
    const initial = catalog.find(item => item.id === requested)
      || catalog.find(item => item.id === saved)
      || catalog[0];
    setSelect.value = initial.id;
    await loadPaper(initial.id);
  } catch (error) {
    $('loading').hidden = true;
    $('load-error').hidden = false;
    $('load-error').textContent = `阅读题库暂时未能载入：${error.message}`;
  }
}

$('route-decide').addEventListener('click', () => {
  decisionOpen = true;
  renderEvidence();
  $('route-verdict').setAttribute('tabindex', '-1');
  $('route-verdict').focus({preventScroll: true});
});
$('read-passage').addEventListener('click', () => {
  $('study-overview').open = false;
  $('section-title').scrollIntoView({block: 'start'});
});
$('back-to-question').addEventListener('click', () => {
  $('question-title').focus({preventScroll: true});
  $('question-title').scrollIntoView({block: 'start'});
});
$('route-more').addEventListener('click', () => {
  const compact = $('analysis').classList.toggle('route-compact');
  $('route-more').setAttribute('aria-expanded', String(!compact));
  $('route-more').textContent = compact ? '展开完整解析' : '收起完整解析';
});
$('analysis-toggle').addEventListener('click', () => {
  analysisOpen = !analysisOpen;
  decisionOpen = false;
  renderAnalysis();
  if (analysisOpen && matchMedia('(min-width: 761px)').matches) scrollToMark();
});
$('clear-marks').addEventListener('click', () => {
  analysisOpen = false;
  renderAnalysis();
});
$('previous').addEventListener('click', () => selectQuestion(current.number - 1));
$('next').addEventListener('click', () => selectQuestion(current.number + 1));
$('grade-toggle').addEventListener('click', openGrading);
$('grade-close').addEventListener('click', closeGrading);
$('font-decrease').addEventListener('click', () => {
  fontScaleIndex = Math.max(0, fontScaleIndex - 1);
  applyFontScale();
});
$('font-increase').addEventListener('click', () => {
  fontScaleIndex = Math.min(fontScales.length - 1, fontScaleIndex + 1);
  applyFontScale();
});
setSelect.addEventListener('change', event => loadPaper(event.target.value));

boot();
