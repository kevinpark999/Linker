import { studyOpeningPrefix, uploadedStudySubject } from './study-subjects.mjs';

const clean = text => text.trim().replace(/\s+/g, ' ');
const limit = (text, size) => Array.from(text).slice(0, size).join('');

export function studyQuestionDetails(question) {
  const opening = studyOpeningPrefix(question);
  if (opening) {
    try {
      const data = JSON.parse(question.slice(opening.length));
      return Object.fromEntries(['description', 'fileName', 'context', 'response'].map(key => [
        key, typeof data?.[key] === 'string' ? clean(data[key]) : ''
      ]));
    } catch { /* A plain question can start with the same words. */ }
  }
  return {description: clean(question), fileName: '', context: '', response: ''};
}

const topics = [
  [/역함수.*(?:적분|넓이)|(?:적분|넓이).*역함수/, '역함수와 정적분'],
  [/부분적분/, '부분적분'], [/치환적분/, '치환적분'],
  [/등비수열|공비/, '등비수열'], [/등차수열|공차/, '등차수열'],
  [/삼각함수|삼각방정식|\\(?:sin|cos|tan)\b/, '삼각함수'],
  [/이차함수|포물선/, '이차함수'], [/접선/, '접선의 방정식'],
  [/극대|극소|증가와 감소/, '함수의 극값'], [/도함수|미분/, '도함수'],
  [/정적분|\\int\b|∫/, '정적분'], [/적분/, '적분'],
  [/함수의 극한|\\lim\b|극한/, '함수의 극한'], [/연속함수|연속성/, '함수의 연속'],
  [/확률|조건부확률/, '확률'], [/경우의 수|순열|조합/, '경우의 수'],
  [/로그|\\log\b/, '로그'], [/제곱근|거듭제곱|지수법칙|\\sqrt\b|√/, '지수와 근호']
];

export function studyTitle(question) {
  const {description, context, fileName} = studyQuestionDetails(question);
  const text = [description, context].join(' ');
  const examText = text.replace(/대학수학능력시험/g, '수능');
  const exam = examText.match(/(?:(20\d{2})(?:학년도|년)?\s*)?(수능|(?:[369]|10)월\s*(?:모의평가|학력평가|모의고사))[^.!?]{0,35}?(\d{1,2})\s*번/);
  if (exam) return [exam[1] && exam[1] + '학년도', exam[2], exam[3] + '번'].filter(Boolean).join(' ');
  const subject = uploadedStudySubject(question);
  const topic = (!subject || subject === '수학') && topics.find(([pattern]) => pattern.test(text));
  if (topic) return topic[1];
  const file = fileName.replace(/\.[^.]+$/, '');
  if (file && !/^(?:img|image|dsc|pxl|screenshot|사진|스크린샷)[_\s-]*\d*$/i.test(file)) return limit(file, 28);
  const title = description.replace(/^\[검색으로 찾은 문제\]\s*/, '').split(/출처:|https?:\/\//)[0]
    .replace(/(?:을|를)?\s*(?:구하시오|풀어\s*주세요|찾아\s*줘|설명해\s*줘)[.!?]*$/, '').trim();
  return title ? limit(title, 28) + (Array.from(title).length > 28 ? '…' : '') : '첨부 문제';
}

export function displayStudyTitle(title, question) {
  if (!question) return title;
  const {description, fileName} = studyQuestionDetails(question);
  const original = studyOpeningPrefix(question) ? description || fileName || '사고 모드 문제' : clean(question);
  return title === limit(original, 100) ? studyTitle(question) : title;
}
