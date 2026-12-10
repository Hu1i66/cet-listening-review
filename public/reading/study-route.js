// The pre-reading view uses only the statements or stems. Evidence is rendered on reveal.
function element(tag, text, className) {
  const el = document.createElement(tag);
  if (text) el.textContent = text;
  if (className) el.className = className;
  return el;
}

export function markPhrases(container, text, phrases = []) {
  const matches = phrases.map(phrase => ({start: text.indexOf(phrase), phrase}))
    .filter(item => item.start >= 0)
    .sort((a, b) => a.start - b.start || b.phrase.length - a.phrase.length);
  let cursor = 0;
  container.replaceChildren();
  for (const {start, phrase} of matches) {
    if (start < cursor) continue;
    container.append(text.slice(cursor, start), element('mark', phrase, 'route-key'));
    cursor = start + phrase.length;
  }
  container.append(text.slice(cursor));
}

export function renderOverview(paper, current, selectQuestion) {
  const panel = document.getElementById('study-overview');
  panel.hidden = current.section === 'A';
  if (panel.hidden) {
    delete panel.dataset.group;
    return;
  }
  const matching = current.section === 'B';
  const group = paper.questions.filter(q => q.section === current.section
    && (matching || q.articleIndex === current.articleIndex));
  const key = paper.id + '/' + group[0].number;
  if (key !== panel.dataset.group) {
    panel.dataset.group = key;
    panel.open = true;
  }
  panel.querySelector('summary').textContent = matching
    ? '先扫 10 条陈述 · 划关键词'
    : `先读本篇 5 个题干 · ${group[0].number}–${group.at(-1).number}`;
  const rows = group.map(q => {
    const li = element('li');
    const button = element('button', String(q.number));
    button.type = 'button';
    button.setAttribute('aria-label', `转到第 ${q.number} 题`);
    button.setAttribute('aria-current', String(q.number === current.number));
    button.onclick = () => { panel.open = false; selectQuestion(q.number); };
    const stem = element('span');
    stem.lang = 'en';
    markPhrases(stem, q.stem, matching ? q.route?.keys : []);
    li.append(button, stem);
    return li;
  });
  panel.querySelector('ol').replaceChildren(...rows);
}

const sentences = new Intl.Segmenter('en', {granularity: 'sentence'});

export function findEvidence(q, paragraphs) {
  if (!q.route) return null;
  const clue = q.route.clue;
  const index = paragraphs.findIndex(p => (q.section !== 'B' || p.letter === q.answer) && p.text.includes(clue));
  if (index < 0) return null;
  const text = paragraphs[index].text;
  const start = text.indexOf(clue);
  const parts = [...sentences.segment(text)].filter(s => s.index < start + clue.length && s.index + s.segment.length > start);
  return {label: q.section === 'B' ? `${q.answer} 段` : `第 ${index + 1} 段`, sentence: parts.map(p => p.segment).join('').trim()};
}

export function renderRouteProof(q, evidence, submitted, decisionOpen) {
  const panel = document.getElementById('route-proof');
  panel.hidden = !evidence;
  document.getElementById('analysis').classList.toggle('route-compact', Boolean(evidence));
  if (!evidence) return;
  document.getElementById('route-place').textContent = `${evidence.label} · 定位原句`;
  markPhrases(document.getElementById('route-sentence'), evidence.sentence, q.route ? [q.route.clue] : []);
  const pending = q.section === 'C' && !decisionOpen;
  document.getElementById('route-decide').hidden = !pending;
  for (const id of ['route-why', 'route-verdict', 'route-more']) {
    document.getElementById(id).hidden = pending;
  }
  document.getElementById('route-why').textContent = q.route?.why || q.explanation;
  const verdict = q.section === 'B' ? `匹配 ${q.answer} 段` : `选 ${q.answer} · ${q.answerText || q.options.find(o => o.letter === q.answer)?.text || ''}`;
  const choice = submitted[q.number - 26];
  document.getElementById('route-verdict').textContent = choice && choice !== q.answer
    ? `上次选 ${choice}　｜　${verdict}` : verdict;
  const more = document.getElementById('route-more');
  more.setAttribute('aria-expanded', 'false');
  more.textContent = q.section === 'C' ? '查看逐项排除与完整解析' : '查看其他段落与完整解析';
}

export function matchLabel(paragraph, label, questions) {
  const button = element('button', label, 'paragraph-label match-label');
  button.type = 'button';
  button.setAttribute('aria-label', `核对 ${label} 段匹配`);
  button.setAttribute('aria-expanded', 'false');
  button.title = `核对 ${label} 段匹配`;
  let result;
  button.onclick = () => {
    if (result) {
      result.remove();
      result = null;
    } else {
      result = element('aside', '', 'paragraph-match');
      const matches = questions.filter(q => q.section === 'B' && q.answer === label);
      for (const q of matches) {
        result.append(element('strong', `${label} 段 → 第 ${q.number} 题`));
        const stem = element('p');
        stem.lang = 'en';
        markPhrases(stem, q.stem, q.route?.keys);
        result.append(stem, element('p', q.route?.why || q.explanation));
      }
      if (!matches.length) result.textContent = '本段没有对应陈述，继续读下一段。';
      paragraph.after(result);
    }
    button.setAttribute('aria-expanded', String(Boolean(result)));
  };
  return button;
}
