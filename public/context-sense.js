// Match a dictionary sense to the Chinese attached to this occurrence.
const english = new Intl.Segmenter('en', {granularity: 'sentence'});
const chinese = new Intl.Segmenter('zh', {granularity: 'sentence'});
const tokens = text => text.toLowerCase().match(/[a-z]+(?:['’-][a-z]+)*/g) || [];

// Common modern equivalents of the older wording in ECDICT. An equivalent
// still has to occur in this sentence's translation to qualify.
const equivalents = {
  快乐: ['愉悦'], 得到: ['获得'], 机会: ['机遇'],
  危险: ['风险'], 允许: ['准许'], 困难: ['难处'], 妇女: ['女性'],
  顾客: ['客户'], 连系: ['联系'], 餐馆: ['餐厅'], 账户: ['账号'],
  薪水: ['薪资'], 购买: ['购入'],
};

function definitions(word, dictionary) {
  const entry = dictionary?.[word];
  if (!entry) return [];
  const senses = entry.translation.replace(/\[[^\]]*\]|[（(][^()（）]*[）)]/g, '')
    .split(/[,，;；]/)
    .map(part => part.replace(/^(?:\s*[a-z]+\.)+\s*/i, '').trim().replaceAll('帐', '账'))
    .filter(part => /^[\p{Script=Han}]{2,10}$/u.test(part));
  return [...new Set(senses.flatMap(sense => [sense, ...(equivalents[sense] || [])]))];
}

export function bilingualSense(word, sentence, paragraph, translation, dictionary) {
  if (!translation || !dictionary) return '';
  word = word.toLowerCase();
  const words = tokens(sentence);
  if (words.filter(token => token === word).length !== 1) return '';
  let line = translation;
  const otherWords = [...new Set(words.filter(token => token !== word))];
  if (sentence !== paragraph) {
    const en = [...english.segment(paragraph)].map(x => x.segment.trim());
    const zh = [...chinese.segment(translation)].map(x => x.segment.trim());
    const index = en.indexOf(sentence);
    if (index < 0 || en.length !== zh.length || en.lastIndexOf(sentence) !== index) return '';
    line = zh[index];
    // Equal sentence counts alone are insufficient to align a bilingual paragraph.
    if (!otherWords.some(token => definitions(token, dictionary).some(sense => line.includes(sense)
      && zh.every((other, i) => i === index || !other.includes(sense))))) return '';
  }
  const present = definitions(word, dictionary).filter(sense => line.includes(sense));
  const matches = present.filter(sense => !present.some(other => other !== sense && other.includes(sense)));
  if (matches.length !== 1) return '';
  const [sense] = matches;
  if (otherWords.some(token => definitions(token, dictionary).includes(sense))) return '';
  return sense;
}

// These patterns include the selected occurrence. For example, “charge”
// in “in charge of” and “free of charge” takes two different senses.
const constructions = [
  [/in 【charge】 of/i, '负责，主管'],
  [/free of 【charge】/i, '费用'],
  [/take.{1,55} into 【account】/i, '考虑（把……考虑在内）'],
  [/on 【account】 of/i, '缘故（由于……）'],
  [/【blind(?:s|ed|ing)?】 (?:us|them|him|her|people) to/i, '使……忽视'],
  [/play(?:s|ed|ing)? (?:a |the |video |computer )*【games?】/i, '游戏'],
  [/meet(?:s|ing)? (?:the |their |our )?【needs】/i, '需求'],
  [/【meet】 (?:the |their |our )?(?:requirements|criteria|standards)\b/i, '符合，达到'],
  [/by no 【means】/i, '方式（by no means 意为“绝不”）'],
  [/financial 【aid】/i, '资助'],
  [/a (?:medical|clinical) 【trial】/i, '试验'],
  [/【subjected】 to/i, '使遭受'],
  [/【address(?:es|ed|ing)?】 (?:the |this |these )?(?:issues?|problems?|challenges?)\b/i, '着手处理'],
  [/at 【stake】/i, '处于风险之中'],
];
export function constructionSense(marked) {
  return constructions.find(([pattern]) => pattern.test(marked))?.[1] || '';
}

export function annotatedSense(marked) {
  // Only use a gloss printed immediately after this specific English word.
  return marked.match(/】\s*[（(]([\p{Script=Han}]{1,12})[）)]/u)?.[1] || '';
}
