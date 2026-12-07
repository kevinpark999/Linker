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

export const sourceHasReadingSections = question => {
  try {
    const {context} = JSON.parse(question.slice(studyOpeningPrefix(question).length));
    const body = context.split(/^[ \t]*①[ \t]+|\[(?:학생 필기|첨부 풀이)\]/mu, 1)[0];
    return !/\[(?:지문 뒷부분 미첨부|첨부 잘림|판독 불가|나머지 생략)\]/u.test(body) &&
      (body.match(/\b[A-Za-z]{2,}\b/gu)?.length ?? 0) >= 55 &&
      (body.match(/[.!?][”’"]?(?=\s|$)/gu)?.length ?? 0) >= 4;
  } catch { return false; }
};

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
