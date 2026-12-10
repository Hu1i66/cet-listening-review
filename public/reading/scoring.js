export const SECTION_RANGES = {
  A: [26, 35],
  B: [36, 45],
  C: [46, 55],
};

export const SECTION_WEIGHTS = {
  A: 1,
  B: 2,
  C: 4,
};

export const READING_TOTAL = 249;
const TOTAL_WEIGHT = 70;

export function sectionForNumber(number) {
  return Object.entries(SECTION_RANGES)
    .find(([, [first, last]]) => first <= number && number <= last)?.[0] ?? '';
}

export function allowedLetters(section, question = null) {
  if (section === 'B' && Array.isArray(question?.options) && question.options.length) {
    const letters = question.options
      .map(option => typeof option === 'string' ? '' : option.letter)
      .filter(letter => /^[A-Z]$/.test(letter));
    if (letters.length) return letters.join('');
  }
  return section === 'C' ? 'ABCD' : 'ABCDEFGHIJKLMNO';
}

export function parseReadingAnswers(raw) {
  return [...String(raw || '').replace(/\s/g, '').toUpperCase()];
}

export function readingAnswerError(questions, answers) {
  if (answers.length < questions.length) return `还差 ${questions.length - answers.length} 题。`;
  if (answers.length > questions.length) return `多输入了 ${answers.length - questions.length} 个答案。`;
  for (const [index, question] of questions.entries()) {
    const section = question.section || sectionForNumber(question.number);
    const allowed = allowedLetters(section, question);
    if (!allowed.includes(answers[index] || '')) {
      return `第 ${question.number} 题需填写 ${allowed.split('').join('、')} 中的一项。`;
    }
  }
  return '';
}

export function scoreReading(questions, answers) {
  let earnedWeight = 0;
  const missed = [];
  const bySection = {
    A: {correct: 0, total: 0},
    B: {correct: 0, total: 0},
    C: {correct: 0, total: 0},
  };
  for (const [index, question] of questions.entries()) {
    const section = question.section || sectionForNumber(question.number);
    bySection[section].total += 1;
    if (answers[index] !== String(question.answer || '').toUpperCase()) {
      missed.push(question.number);
      continue;
    }
    bySection[section].correct += 1;
    earnedWeight += SECTION_WEIGHTS[section];
  }
  return {
    estimate: Number((earnedWeight * READING_TOTAL / TOTAL_WEIGHT).toFixed(1)),
    missed,
    bySection,
  };
}
