export const studySubjects = Object.freeze(['국어', '영어', '수학', '과학', '사회', '기타']);
export const scienceDisciplines = Object.freeze(['물리학', '화학', '생명과학', '지구과학']);
export const studyGenre = (subject, genre) =>
  (['국어', '영어'].includes(subject) && ['문학', '비문학'].includes(genre) ||
    subject === '과학' && scienceDisciplines.includes(genre) ||
    subject === '영어' && genre === '문법·어휘') ? genre : undefined;
export const englishReadingDepth = (subject, genre, value) =>
  subject === '영어' && genre === '비문학' && (value === 'simple' || value === 'structured') ? value : undefined;

export const studyOpeningPrefix = question => ['[사고 모드 시작]\n', '[첨부 문제]\n']
  .find(value => question.startsWith(value));

const incompletePassage = /\[(?:지문 뒷부분 미첨부|첨부 잘림|판독 불가|나머지 생략)\]/u;
export const sourceHasReadingSections = body => !incompletePassage.test(body) &&
  (body.match(/\b[A-Za-z]{2,}\b/gu)?.length ?? 0) >= 55 &&
  (body.match(/[.!?][”’"]?(?=\s|$)/gu)?.length ?? 0) >= 4;

function englishChoiceMaterial(text) {
  const source = text.split(/\[(?:학생 필기|첨부 풀이)\]/u, 1)[0];
  if (incompletePassage.test(source)) return null;
  const choices = [...source.matchAll(/([①②③④⑤])\s*(?=[^\s①②③④⑤])|^[ \t]*\(?([1-5])[.)][ \t]+(?=\S)/gmu)];
  const numbers = choices.map(([, circled, digit]) => digit ?? ('①②③④⑤'.indexOf(circled) + 1)).join('');
  return numbers === '12345' ? {source, passage: source.slice(0, choices[0].index).trim()} : null;
}

export function completeEnglishBlank(text) {
  const passage = englishChoiceMaterial(text)?.passage;
  return passage && /_{3,}/u.test(passage) && (passage.match(/\b[A-Za-z]{2,}\b/gu)?.length ?? 0) >= 42
    ? {summary: /요약하/u.test(passage) || (/\(A\)/u.test(passage) && /\(B\)/u.test(passage))} : null;
}

export function completeEnglishReadingQuestion(text) {
  const material = englishChoiceMaterial(text);
  if (!material || /\[그림\]|도표|그래프|들어가기에|이어질\s+글의\s+순서/u.test(material.passage)) return false;
  if (completeEnglishBlank(text)) return true;
  if (/전체\s*흐름과\s*관계\s*없는/u.test(material.passage)) {
    return (material.source.match(/\b[A-Za-z]{2,}\b/gu)?.length ?? 0) >= 50;
  }
  return /(?:글의\s*(?:주제|요지|제목|내용|목적)|다음\s*글(?:에서|에)?\s*(?:필자|드러난|나타난)|다음\s*안내문)/u.test(material.passage) &&
    (material.passage.match(/\b[A-Za-z]{2,}\b/gu)?.length ?? 0) >= 30;
}

export function uploadedStudyMaterial(question) {
  const prefix = studyOpeningPrefix(question);
  if (!prefix) return null;
  try {
    const {subject, fileName, context, intent, genre, readingDepth, allowPartial, checkedOriginal} = JSON.parse(question.slice(prefix.length));
    if (typeof fileName === 'string' && fileName.trim() &&
        typeof context === 'string' && context.trim() && studySubjects.includes(subject)) {
      const depth = englishReadingDepth(subject, genre, readingDepth);
      return {subject, intent, genre: studyGenre(subject, genre), ...(depth && {readingDepth: depth}),
        ...(allowPartial === true && {allowPartial}), ...(checkedOriginal === true && {checkedOriginal})};
    }
  } catch { /* Older records may contain plain text. */ }
  return null;
}

export const uploadedStudySubject = question => uploadedStudyMaterial(question)?.subject ?? null;

export const usesMathTutor = (mode, question) => mode === 'think' &&
  (uploadedStudySubject(question) ?? '수학') === '수학';
