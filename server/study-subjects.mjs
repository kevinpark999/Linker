export const studySubjects = Object.freeze(['국어', '영어', '수학', '과학', '사회', '기타']);

export const studyOpeningPrefix = question => ['[사고 모드 시작]\n', '[첨부 문제]\n']
  .find(value => question.startsWith(value));

export function uploadedStudyMaterial(question) {
  const prefix = studyOpeningPrefix(question);
  if (!prefix) return null;
  try {
    const {subject, fileName, context, intent, genre, allowPartial, checkedOriginal} = JSON.parse(question.slice(prefix.length));
    if (typeof fileName === 'string' && fileName.trim() &&
        typeof context === 'string' && context.trim() && studySubjects.includes(subject)) {
      return {subject, intent, genre: subject === '국어' && ['문학', '비문학'].includes(genre) ? genre : undefined,
        ...(allowPartial === true && {allowPartial}), ...(checkedOriginal === true && {checkedOriginal})};
    }
  } catch { /* Older records may contain plain text. */ }
  return null;
}

export const uploadedStudySubject = question => uploadedStudyMaterial(question)?.subject ?? null;

export const usesMathTutor = (mode, question) => mode === 'think' &&
  (uploadedStudySubject(question) ?? '수학') === '수학';
