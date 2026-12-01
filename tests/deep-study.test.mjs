import assert from 'node:assert/strict';
import test from 'node:test';
import { readTutorAnswer, tutorResponse } from '../server/deep-study.mjs';
import { studyChat, studyThread } from '../server/study.mjs';

const plan = {
  problem: 'y=x²와 y=2x로 둘러싸인 부분의 넓이',
  method: '두 곡선의 차를 정적분',
  reason: '두 식이 이미 x의 함수라 세로 길이를 바로 구할 수 있어요.',
  alternative: {
    method: '가로 띠를 정적분',
    tradeoff: '높이에 따라 왼쪽 경계가 달라져 적분 구간을 나눠요.'
  },
  steps: [
    {title: '교점 구하기', goal: '적분 구간 정하기', action: 'x² = 2x 풀기', check: 'x=0, 2'},
    {title: '위아래 함수 정하기', goal: '세로 길이 구하기', action: 'x=1에서 두 함숫값 비교', check: '2x−x²'},
    {title: '넓이 계산하기', goal: '둘러싸인 넓이 구하기', action: '0에서 2까지 세로 길이를 적분', check: '4/3'}
  ]
};
const guide = {status: 'guide', plan, step: 2, hintLevel: 1,
  reply: '교점은 맞아요. 두 교점 사이의 x=1에서 어느 함수의 값이 더 클까요?', title: '두 곡선 사이의 넓이'};

test('photo questions retain the selected steps across replies, history, and request retries', async () => {
  const id = '10000000-0000-4000-8000-000000000001';
  const turns = [];
  const db = {async query(sql, params) {
    if (sql.startsWith('insert into public.study_threads')) return {rows: []};
    if (sql.includes('select mode, turn_count')) return {rows: [{mode: 'think', turn_count: turns.length}]};
    if (sql.includes('and request_id = $3')) return {rows: turns.filter(turn => turn.requestId === params[2])
      .map(({position, question, answer}) => ({position, question, answer}))};
    if (sql.includes('position <= $3')) return {rows: turns.map(({question, answer}) => ({question, answer}))};
    if (sql.startsWith('with advanced')) {
      const [, , turnCount, requestId, question, answer, title] = params;
      const turn = {position: turnCount + 1, question, answer};
      turns.push({...turn, requestId, title});
      return {rows: [turn]};
    }
    if (sql.includes('jsonb_agg')) {
      return {rows: [{id, mode: 'think', title: turns[0].title, turns: turns.map(({question, answer}) => ({question, answer}))}]};
    }
    assert.fail('Unexpected database query');
  }};
  const opening = '[사고 모드 시작]\n' + JSON.stringify({
    fileName: '적분.png',
    context: 'y=x²와 y=2x로 둘러싸인 부분의 넓이를 구하여라.',
    response: '교점 x=0, 2는 구했는데 뭘 적분하나요?'
  });
  const request = (turnCount, question) => ({id, mode: 'think', turnCount, question,
    requestId: '20000000-0000-4000-8000-00000000000' + (turnCount + 1)});
  const model = (result, check) => async (_, options) => {
    const payload = JSON.parse(options.body);
    assert.equal(payload.text.format.type, 'json_schema');
    assert.equal(payload.text.format.strict, true);
    assert.equal(payload.store, false);
    check(payload);
    return Response.json({status: 'completed', output: [{type: 'message',
      content: [{type: 'output_text', text: JSON.stringify(result)}]}]});
  };

  const first = await studyChat(db, 'student', request(0, opening), model(guide, payload => {
    assert.deepEqual(payload.input, [{role: 'user', content: opening}]);
    assert.match(payload.instructions, /처음부터 모르겠다고 하면.*1단계/);
    assert.match(payload.instructions, /완료한 단계까지 포함한 전체 풀이/);
    assert.match(payload.instructions, /alternative에는 실제로 쓸 수 있는 다른 방법/);
    assert.match(payload.instructions, /가로 띠 적분.*x를 y에 대한 식으로 푼다/);
  }));
  assert.equal(first.status, 200);
  assert.match(first.body.answer, /풀이 방향 · 두 곡선의 차를 정적분/);
  assert.match(first.body.answer, /다른 풀이 · 가로 띠를 정적분\nx를 y에 대한 식으로 풀어/);
  assert.ok(first.body.answer.includes(plan.alternative.tradeoff));
  assert.match(first.body.answer, /2단계 \/ 3단계 · 위아래 함수 정하기/);
  assert.doesNotMatch(first.body.answer, /4\/3|심층해석 기록/);
  assert.equal(turns[0].title, guide.title);

  const moreHelp = '그래도 모르겠어요.';
  const second = await studyChat(db, 'student', request(1, moreHelp),
    model({...guide, plan: null, hintLevel: 2, reply: '포물선에 x=1을 대입하면 x²=1이에요. 직선에도 x=1을 대입해 보세요.', title: ''}, payload => {
      assert.equal(payload.input[1].content, first.body.answer);
      assert.match(payload.input.at(-2).content, /"problem":"y=x²와 y=2x/);
      assert.match(payload.input.at(-2).content, /"step":2,"hintLevel":1/);
      assert.equal(payload.input.at(-1).content, moreHelp);
      assert.match(payload.instructions, /직전 step을 그대로 유지한다/);
    }));
  assert.match(second.body.answer, /2단계 \/ 3단계/);
  assert.match(second.body.answer, /x²=1/);
  assert.doesNotMatch(second.body.answer, /풀이 방향/);
  assert.equal(readTutorAnswer(turns[1].answer).state.hintLevel, 2);

  const confirmed = await studyChat(db, 'student', request(2, '직선이 위에 있어요'),
    model({...guide, plan: null, step: 3, reply: '맞아요. 0에서 2까지 적분하려면 위 함수에서 아래 함수를 빼면 돼요. 이 순서로 적분식을 써 보세요.', title: ''}, payload => {
      assert.match(payload.input.at(-2).content, /"step":2,"hintLevel":2/);
      assert.equal(payload.input.at(-1).content, '직선이 위에 있어요');
      assert.match(payload.instructions, /적분식 세우기와 적분값 계산을 서로 다른 단계/);
      assert.match(payload.instructions, /완성된 적분식을 보여 주거나 원시함수 계산을 요청하지 않는다/);
    }));
  assert.match(confirmed.body.answer, /3단계 \/ 3단계 · 넓이 계산하기/);
  assert.match(confirmed.body.answer, /적분식을 써 보세요/);
  assert.equal(readTutorAnswer(turns[2].answer).state.hintLevel, 1);

  const saved = await studyThread(db, 'student', id);
  assert.equal(saved.body.turns[2].answer, confirmed.body.answer);
  const retry = await studyChat(db, 'student', request(1, moreHelp), () => assert.fail('retry must reuse the stored answer'));
  assert.deepEqual(retry, second);
});

test('unreadable problems request a correction and uncertain progress shows only stage names', () => {
  const clarified = readTutorAnswer(tutorResponse(JSON.stringify({
    status: 'clarify', plan: null, step: 0, hintLevel: 0, title: '',
    reply: '두 번째 함수의 식이 흐려요. 그 식만 적어 주세요.'
  }), null).stored);
  assert.equal(clarified.state.plan, null);
  assert.doesNotMatch(clarified.answer, /단계|넓이/);

  const diagnosed = readTutorAnswer(tutorResponse(JSON.stringify({
    status: 'diagnose', plan, step: 0, hintLevel: 0, title: '',
    reply: '어느 식까지 세웠나요?'
  }), clarified.state).stored);
  assert.match(diagnosed.answer, /1단계 · 교점 구하기\n2단계 · 위아래 함수 정하기\n3단계 · 넓이 계산하기/);
  assert.doesNotMatch(diagnosed.answer, /4\/3|0에서 2까지/);
});

test('invalid step references are rejected and historical plain-text answers are readable', () => {
  assert.throws(() => tutorResponse(JSON.stringify({...guide, step: 4}), null), /Invalid deep study response/);
  assert.deepEqual(readTutorAnswer('기존 설명입니다.'), {answer: '기존 설명입니다.', state: null});
});

test('control characters are removed from rendered formulas while line breaks remain', () => {
  const reply = '구간 \u001B\\(-1\u0000,3\\)\u001B을 확인해 보세요.\n다음 식을 세워 보세요.';
  const result = tutorResponse(JSON.stringify({...guide, reply}), null);
  const {answer} = readTutorAnswer(result.stored);
  assert.ok(answer.endsWith('구간 \\(-1,3\\)을 확인해 보세요.\n다음 식을 세워 보세요.'));
});
