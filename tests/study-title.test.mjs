import assert from 'node:assert/strict';
import test from 'node:test';
import { displayStudyTitle, studyTitle } from '../server/study-title.mjs';

test('titles prioritize exam identification and use attachment contents for unnamed images', () => {
  assert.equal(studyTitle('[검색으로 찾은 문제]\n2025학년도 대학수학능력시험 수학 영역 공통 30번\n출처: https://example.com'),
    '2025학년도 수능 30번');
  const image = '[사고 모드 시작]\n' + JSON.stringify({
    fileName: 'IMG_1234.jpg', context: '역함수 g와 정적분 값을 구하시오.', response: '처음부터 모르겠어요'
  });
  assert.equal(studyTitle(image), '역함수와 정적분');
  assert.equal(displayStudyTitle('IMG_1234.jpg', image), '역함수와 정적분');
});

test('old generated titles are shortened while user-chosen names stay intact', () => {
  const question = '등비수열의 세 번째 항과 공비를 구하는 방법을 설명해 주세요.';
  assert.equal(displayStudyTitle(question, question), '등비수열');
  assert.equal(displayStudyTitle('다음 주에 다시 풀 문제', question), '다음 주에 다시 풀 문제');
});
