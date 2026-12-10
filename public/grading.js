const questionCount = 25;
const letters = ['A', 'B', 'C', 'D'];
const optionPattern = /^[a-d]$/i;

function parseAnswers(raw) {
  return [...raw.replace(/\s/g, '')].map(letter => optionPattern.test(letter) ? letter.toUpperCase() : letter);
}

export function scoreListening(questions, answers) {
  const missed = [];
  let lostWeight = 0;
  for (const {number, answer} of questions) {
    if (answers[number - 1] === answer) continue;
    missed.push(number);
    lostWeight += number <= 15 ? 1 : 2;
  }
  return {estimate: Number(((35 - lostWeight) * 249 / 35).toFixed(1)), missed};
}

export function setupGrading(onRetry) {
  const $ = id => document.getElementById(id);
  const input = $('grade-input'), feedback = $('grade-input-hint');
  const submit = $('grade-submit'), grid = $('grade-grid'), editor = $('grade-editor');
  const choiceList = $('grade-choices'), missedList = $('grade-missed');
  let paper, storageKey, draft = '', answers = [], submitted = '', editing = -1;

  const slots = Array.from({length: questionCount}, (_, index) => {
    const button = document.createElement('button');
    const number = document.createElement('span');
    const letter = document.createElement('strong');
    number.textContent = index + 1;
    button.type = 'button';
    button.className = 'grade-slot';
    button.append(number, letter);
    button.addEventListener('click', () => editAnswer(index));
    return {button, letter};
  });
  grid.append(...slots.map(({button}) => button));

  const choiceButtons = letters.map(letter => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'button';
    button.textContent = letter;
    button.addEventListener('click', () => {
      if (editing < 0 || editing > answers.length) return;
      answers[editing] = letter;
      input.value = answers.join('');
      updateDraft();
    });
    return button;
  });
  choiceList.append(...choiceButtons);

  function editAnswer(index) {
    editing = index;
    renderDraft();
    choiceButtons[Math.max(0, letters.indexOf(answers[index]))].focus();
  }

  function save() {
    try { localStorage.setItem(storageKey, JSON.stringify({draft, submitted})); } catch {}
  }

  function renderDraft() {
    const invalid = answers.findIndex(answer => !letters.includes(answer));
    const validCount = answers.filter(answer => letters.includes(answer)).length;
    if (editing > answers.length) editing = -1;
    $('grade-count').textContent = `${validCount} / ${questionCount}`;
    const error = invalid !== -1
      ? `第 ${invalid + 1} 个选项需填写 A、B、C 或 D。`
      : answers.length > questionCount ? `多输入了 ${answers.length - questionCount} 个选项，请核对第 26 个及之后的输入。` : '';
    feedback.textContent = error || (answers.length
      ? (answers.length < questionCount ? `还差 ${questionCount - answers.length} 题。点下方题号可改单题。` : '已录满 25 题。点下方题号可改单题。')
      : '连续输入即可，支持大小写、空格和换行。');
    input.setAttribute('aria-invalid', String(Boolean(error)));
    submit.disabled = Boolean(error) || answers.length !== questionCount;
    submit.textContent = submitted ? '重新判分' : '判分';
    $('grade-pending').hidden = !submitted || (!error && answers.join('') === submitted);

    for (const [index, {button, letter}] of slots.entries()) {
      const answer = answers[index], valid = letters.includes(answer);
      const value = valid ? answer : answer === undefined ? '–' : '?';
      letter.textContent = value;
      button.disabled = index > answers.length;
      button.classList.toggle('grade-slot-invalid', value === '?');
      button.setAttribute('aria-pressed', String(index === editing));
      button.setAttribute('aria-label', `修改第 ${index + 1} 题，${valid ? `当前选 ${value}` : value === '?' ? '需核对' : '待填写'}`);
    }
    editor.hidden = editing === -1;
    if (editing !== -1) {
      $('grade-editor-label').textContent = `第 ${editing + 1} 题`;
      for (const button of choiceButtons) button.setAttribute('aria-pressed', String(button.textContent === answers[editing]));
    }
  }

  function updateDraft() {
    draft = input.value;
    answers = parseAnswers(draft);
    renderDraft();
    save();
  }

  let missedNumbers = [];
  function retry(number) {
    onRetry(number, submitted[number - 1]);
  }

  function renderResult() {
    $('grade-empty').hidden = Boolean(submitted);
    $('grade-result-body').hidden = !submitted;
    missedList.replaceChildren();
    missedNumbers = [];
    if (!submitted) return;
    const {estimate, missed} = scoreListening(paper.questions, submitted);
    missedNumbers = missed;
    $('grade-score').textContent = estimate;
    $('grade-summary').textContent = `答对 ${questionCount - missed.length} / ${questionCount} 题 · ${missed.length ? `错 ${missed.length} 题` : '全部正确'}`;
    if (missed.length) {
      const label = document.createElement('p');
      label.textContent = '错题 · 点题号回听';
      missedList.append(label);
    }
    for (const number of missed) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'button';
      button.textContent = number;
      button.setAttribute('aria-label', `回听第 ${number} 题`);
      button.addEventListener('click', () => retry(number));
      missedList.append(button);
    }
  }

  input.addEventListener('input', updateDraft);
  input.addEventListener('paste', event => {
    const pasted = event.clipboardData?.getData('text/plain');
    if (!pasted || !/[\r\n]/.test(pasted)) return;
    event.preventDefault();
    input.setRangeText(pasted.replace(/[\r\n]+/g, ' '), input.selectionStart, input.selectionEnd, 'end');
    updateDraft();
  });
  $('grade-form').addEventListener('submit', event => {
    event.preventDefault();
    if (submit.disabled) return;
    submitted = answers.join('');
    renderDraft();
    renderResult();
    save();
    const heading = $('grade-result-title');
    heading.focus({preventScroll: true});
    heading.scrollIntoView({block: 'nearest'});
  });

  return {
    retry,
    get missed() { return missedNumbers; },
    load(data) {
      paper = data;
      storageKey = `cet-listening-grading:${paper.id}`;
      let stored;
      try { stored = JSON.parse(localStorage.getItem(storageKey)); } catch {}
      draft = typeof stored?.draft === 'string' ? stored.draft : '';
      submitted = /^[A-D]{25}$/.test(stored?.submitted ?? '') ? stored.submitted : '';
      answers = parseAnswers(draft);
      input.value = draft;
      editing = -1;
      $('grade-paper').textContent = paper.title;
      renderDraft();
      renderResult();
    },
    focusAnswer(number) {
      if (number <= answers.length + 1) editAnswer(number - 1);
      else $('grade-title').focus();
    }
  };
}
