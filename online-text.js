const LETTERS = ['A', 'B', 'C', 'D'];
const WORD = /[A-Za-z0-9]+(?:['’][A-Za-z]+)?/g;
const SENTENCE_BOUNDARY = /(?<!\bDr\.)(?<!\bMr\.)(?<!\bMs\.)(?<!\bMrs\.)(?<!\bSt\.)(?<=[.!?])["”]?\s+(?=[A-Z"“])/;
const clean = value => value.trim().replace(/\s+/g, ' ');
const text = (root, selector) => clean(root.querySelector(selector)?.textContent ?? '');

async function signature(value) {
  const input = new TextEncoder().encode(JSON.stringify(value));
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', input));
  return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
}

function parseQuestion(block, question, level) {
  const stem = text(block, '.rp-stem-en');
  const options = Object.fromEntries(LETTERS.map(letter => [letter, text(block, `[data-pdh-letter="${letter}"]`)]));
  const answer = text(block, '.rp-ans');
  const choices = {};
  for (const item of block.querySelectorAll('.lqp-trans-choices li')) {
    const label = item.querySelector('.lqp-trans-letter');
    if (!label) continue;
    const letter = clean(label.textContent).replace(/\)$/, '');
    label.remove();
    choices[letter] = clean(item.textContent);
  }
  const incorrect = {};
  for (const item of block.querySelectorAll('.rp-verdict.is-bad')) {
    const letter = text(item, '.rp-verdict-letter').replace(/\)$/, '');
    incorrect[letter] = {
      type: text(item, '.rp-flag--bad'),
      sourceQuote: text(item, '.lqp-source').replace(/^借用原文：\s*/, ''),
    };
  }
  if (!stem || answer !== question.answer || LETTERS.some(letter => !options[letter] || !choices[letter])) {
    throw new Error(`原站第 ${question.number} 题与录音题库不一致`);
  }
  return {
    ...question,
    stem,
    options,
    reviewNotes: {...question.reviewNotes, choices: level === 6 ? question.reviewNotes.choices : choices,
      stemZh: text(block, '.lqp-trans-stem')},
    optionAnalysis: {incorrect},
  };
}

async function parseGroup(group, paragraphs, level) {
  const lines = paragraphs.map(paragraph => {
    // 题号标记插在英语段落中间，仅清除这些标记。
    for (const marker of paragraph.querySelectorAll('.exam-pno')) marker.remove();
    return clean(paragraph.textContent).replace(/\b(?:M|W):\s*/g, '');
  });
  let sentences;
  if (level === 6) {
    // 保留录音校对时采用的句子划分，避免缩写和引号改变回听定位。
    const paragraphText = lines.join(' ');
    const characters = Array.from(paragraphText);
    let position = 0;
    sentences = group.sentences.map(({length}) => {
      const line = characters.slice(position, position + length).join('');
      position += length + 1;
      return line;
    });
    if (sentences.join(' ') !== paragraphText) throw new Error('原站正文已更新，需要重新核对录音定位');
  } else {
    sentences = lines.flatMap(line => line.split(SENTENCE_BOUNDARY).map(sentence => sentence.trim()).filter(Boolean));
  }
  const [first, last] = group.range;
  if (sentences.length !== group.sentences.length || await signature(sentences) !== group.signature) {
    throw new Error(`原站第 ${first}–${last} 题的正文与录音定位不一致`);
  }
  return {range: group.range, sentences: sentences.map((line, index) => {
    const {start, end, words} = group.sentences[index];
    const tokens = line.match(WORD) ?? [];
    if (tokens.length !== words.length) throw new Error(`第 ${first}–${last} 题缺少词级位置`);
    return {text: line, start, end, words: words.map(([left, right], word) => ({
      text: tokens[word], start: left, end: right,
    }))};
  })};
}

export async function hydratePaper(data, html) {
  // 只读原站文字，不将远端节点插入练习页面。
  const template = document.createElement('template');
  template.innerHTML = html;
  const source = template.content.querySelector('#qa');
  const blocks = source?.querySelectorAll('.lqp-unit[id^="q-"]');
  if (!blocks || blocks.length !== data.questions.length) throw new Error('原站题目数量与套卷不一致');
  const questions = data.questions.map((question, index) => {
    const block = blocks[index];
    if (block.id !== `q-${question.number}`) throw new Error('原站题目顺序与套卷不一致');
    return parseQuestion(block, question, data.level);
  });
  const signatures = questions.map(({stem, options, answer}) => [
    data.level === 6 ? stem.replace(/-\s+(?=[a-z])/g, '-') : stem,
    LETTERS.map(letter => options[letter]), answer,
  ]);
  if (await signature(signatures) !== data.questionSignature) {
    throw new Error('原站题面与录音题库不一致');
  }
  for (const question of questions) {
    if (question.stemCorrection) {
      question.stem = question.stemCorrection.text;
      question.reviewNotes.stemZh = question.stemCorrection.meaning;
    }
  }
  const transcripts = await Promise.all(data.transcripts.map(group => parseGroup(group,
    Array.from(source.querySelectorAll(`.lt-en[id^="p-${group.range[0]}-"]`)), data.level)));
  return {...data, questions, transcripts};
}
