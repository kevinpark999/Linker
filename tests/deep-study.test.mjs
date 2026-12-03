import assert from 'node:assert/strict';
import test from 'node:test';
import { readTutorAnswer, tutorAllowsSolution, tutorResponse } from '../server/deep-study.mjs';
import { checkedStudyProblem } from '../server/study-math.mjs';
import { studyChat, studyThread } from '../server/study.mjs';
import { askTutor, chatInput } from '../server/services.mjs';
import { storeLiteratureTurn } from '../server/literature-study.mjs';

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

function studyDatabase(id, turns, mode = 'think') {
  return {async query(sql, params) {
    if (sql.startsWith('insert into public.study_threads')) return {rows: []};
    if (sql.includes('select mode, turn_count')) return {rows: [{
      mode, turn_count: turns.length, firstQuestion: turns[0]?.question
    }]};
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
      return {rows: [{id, mode, title: turns[0].title, turns: turns.map(({question, answer}) => ({question, answer}))}]};
    }
    assert.fail('Unexpected database query');
  }};
}

function modelOutput(result) {
  return Response.json({status: 'completed', output: [{type: 'message',
    content: [{type: 'output_text', text: JSON.stringify(result)}]}]});
}

test('nonfiction deep study keeps its reading task and answers without the math tutor', async () => {
  const id = '10000000-0000-4000-8000-000000000011';
  const turns = [];
  const db = studyDatabase(id, turns);
  const opening = '[사고 모드 시작]\n' + JSON.stringify({
    fileName: '국어.pdf', context: '비문학 지문', subject: '국어', genre: '비문학', intent: 'both'
  });
  const first = {id, mode: 'think', turnCount: 0, question: opening, requestId: '20000000-0000-4000-8000-000000000011'};
  const followup = {...first, turnCount: 1, question: '문제 선지', requestId: '20000000-0000-4000-8000-000000000012'};
  const reply = '보내 주신 문제를 지문과 함께 살펴볼게요.';
  for (const [request, answer] of [[first, '문제도 올려 주세요.\n[학습 제목] 비문학 지문'], [followup, reply]]) {
    const result = await studyChat(db, 'student', request, async (_, {body}) => {
      const payload = JSON.parse(body);
      assert.match(payload.instructions, /지문을 처음부터 함께 읽는 해설을 진행한 뒤 문제를 해설/);
      assert.match(payload.instructions, /읽는 도중 학생이 질문하면 먼저 질문에 직접 답한다/);
      assert.equal(payload.input[0].content, opening);
      assert.equal(payload.input.at(-1).content, request.question);
      assert.equal(payload.text, undefined);
      return Response.json({status: 'completed', output: [{type: 'message',
        content: [{type: 'output_text', text: answer}]}]});
    });
    assert.equal(result.status, 200);
  }
  assert.equal((await studyThread(db, 'student', id)).body.turns[1].answer, reply);
});

test('literature checks hide the answer, retry locally on a wrong choice, and continue on a correct choice', async () => {
  const id = '10000000-0000-4000-8000-000000000021';
  const turns = [];
  const db = studyDatabase(id, turns);
  const opening = '[사고 모드 시작]\n' + JSON.stringify({
    fileName: '문학.txt', context: '창문 너머로 바다가 보였다.\n\n그는 밖으로 나갔다.',
    subject: '국어', genre: '문학', intent: 'passage'
  });
  const request = (turnCount, question) => ({id, mode: 'think', turnCount, question,
    requestId: '20000000-0000-4000-8000-00000000002' + turnCount});
  const check = {question: '무엇이 보였나요?', choices: ['숲', '바다', '길'], correct: 2,
    feedback: '창문 너머로 바다가 보였어요.', hint: '창문 너머에 무엇이 있는지 다시 읽어 보세요.'};
  const first = await studyChat(db, 'student', request(0, opening), async (_, options) => {
    const payload = JSON.parse(options.body);
    assert.equal(payload.text.format.name, 'literature_turn');
    assert.match(payload.instructions, /문장을 처음부터 끝까지/);
    return modelOutput({reply: '첫 문단 해설', summary: '창문 너머로 바다가 보여요.', title: '창문 너머의 바다', complete: false, check});
  });
  const publicCheck = {question: check.question, choices: check.choices};
  assert.deepEqual(first.body.readingCheck, publicCheck);
  assert.match(first.body.answer, /\*\*정리\.\*\* 창문 너머로 바다가 보여요\.$/);

  const wrong = await studyChat(db, 'student', request(1, '1번'), () => assert.fail('Wrong choices reuse the stored hint.'));
  assert.equal(wrong.body.answer, check.hint);
  assert.deepEqual(wrong.body.readingCheck, publicCheck);

  const next = await studyChat(db, 'student', request(2, '2번'), async (_, options) => {
    const payload = JSON.parse(options.body);
    assert.match(payload.instructions, /정답을 선택했다.*그 다음 문단 원문과 해설부터/);
    assert.equal(payload.input[0].content, opening);
    return modelOutput({reply: '다음 문단 해설', title: '', complete: false,
      check: {question: '그는 어디로 갔나요?', choices: ['밖', '집', '바다'], correct: 1, feedback: '밖으로 나갔어요.', hint: '나갔다는 말 앞을 보세요.'}});
  });
  assert.equal(next.body.answer, '맞아요. ' + check.feedback + '\n\n다음 문단 해설');
  assert.equal(next.body.readingCheck.question, '그는 어디로 갔나요?');
  const retry = await studyChat(db, 'student', request(2, '2번'), () => assert.fail('Retry must return the saved turn.'));
  assert.deepEqual(retry, next);
  const reopened = await studyThread(db, 'student', id);
  assert.deepEqual(reopened.body.turns[0].readingCheck, publicCheck);
  assert.deepEqual(reopened.body.turns.at(-1).readingCheck, next.body.readingCheck);
});

test('quick literature uses plain responses and retires checks from older quick transcripts', async () => {
  const id = '10000000-0000-4000-8000-000000000031';
  const opening = '[첨부 문제]\n' + JSON.stringify({
    fileName: '문학.txt', context: '창문 너머로 바다가 보였다.', subject: '국어', genre: '문학', intent: 'passage'
  });
  const check = {question: '무엇이 보였나요?', choices: ['숲', '바다', '길'], correct: 2,
    feedback: '바다가 보여요.', hint: '창문 너머를 읽어 보세요.'};
  const previous = {reply: '예전 해설', title: '문학 지문', complete: false, check};
  const turns = [{position: 1, question: opening, answer: storeLiteratureTurn(previous), title: previous.title}];
  const db = studyDatabase(id, turns, 'solve');
  const reopened = await studyThread(db, 'student', id);
  assert.deepEqual(reopened.body.turns[0], {question: opening, answer: previous.reply});
  const request = {id, mode: 'solve', turnCount: 1, question: '전체 지문을 해설해 줘.',
    requestId: '20000000-0000-4000-8000-000000000031'};
  const result = await studyChat(db, 'student', request, async (_, options) => {
    const payload = JSON.parse(options.body);
    assert.equal(payload.text, undefined);
    assert.equal(payload.input[1].content, previous.reply);
    assert.match(payload.instructions, /문학 간단해설/);
    return Response.json({status: 'completed', output: [{type: 'message',
      content: [{type: 'output_text', text: '창문 너머로 보이는 풍경을 묘사한 장면이에요.'}]}]});
  });
  assert.deepEqual(result.body, {position: 2, question: request.question, answer: '창문 너머로 보이는 풍경을 묘사한 장면이에요.'});
});

test('plain replies stream before saving and the generated title stays out of live text', async () => {
  const id = '10000000-0000-4000-8000-000000000041';
  const turns = [];
  const db = studyDatabase(id, turns, 'solve');
  const request = {id, mode: 'solve', turnCount: 0, question: '답은 얼마인가요?',
    requestId: '20000000-0000-4000-8000-000000000041'};
  const reply = '정답은 ②입니다.';
  const events = [reply, '\n[학습', ' 제목] 예제 제목'].map(delta =>
    ({type: 'response.output_text.delta', delta}));
  events.push({type: 'response.completed', response: {status: 'completed', output: [
    {type: 'message', content: [{type: 'output_text', text: reply + '\n[학습 제목] 예제 제목'}]}
  ]}});
  const bytes = new TextEncoder().encode(events.map(event => 'data: ' + JSON.stringify(event) + '\r\n\r\n').join(''));
  const deltas = [];
  const result = await studyChat(db, 'student', request, async (_, options) => {
    assert.equal(JSON.parse(options.body).stream, true);
    return new Response(new ReadableStream({start(controller) {
      for (let i = 0; i < bytes.length; i += 7) controller.enqueue(bytes.slice(i, i + 7));
      controller.close();
    }}), {headers: {'Content-Type': 'text/event-stream'}});
  }, delta => {
    assert.equal(turns.length, 0);
    deltas.push(delta);
  });
  assert.equal(deltas.join('').trim(), reply);
  assert.equal(result.body.answer, reply);
  assert.equal(turns[0].title, '예제 제목');
});

test('photo questions retain the selected steps across replies, history, and request retries', async () => {
  const id = '10000000-0000-4000-8000-000000000001';
  const turns = [];
  const db = studyDatabase(id, turns);
  const opening = '[사고 모드 시작]\n' + JSON.stringify({
    fileName: '적분.png',
    context: 'y=x²와 y=2x로 둘러싸인 부분의 넓이를 구하여라.',
    response: '교점 사이에서 뭘 적분하나요?'
  });
  const request = (turnCount, question) => ({id, mode: 'think', turnCount, question,
    requestId: '20000000-0000-4000-8000-00000000000' + (turnCount + 1)});
  const model = (result, check) => async (_, options) => {
    const payload = JSON.parse(options.body);
    assert.equal(payload.text.format.type, 'json_schema');
    assert.equal(payload.text.format.strict, true);
    assert.equal(payload.store, false);
    check(payload);
    return modelOutput({...result, calculation: null});
  };

  const first = await studyChat(db, 'student', request(0, opening), model(guide, payload => {
    assert.deepEqual(payload.input, [{role: 'user', content: opening}]);
    assert.match(payload.instructions, /처음부터 모르겠다고 하면.*1단계/);
    assert.match(payload.instructions, /완료한 단계까지 포함한 전체 풀이/);
    assert.match(payload.instructions, /alternative에는 실제로 쓸 수 있는 다른 방법/);
    assert.match(payload.instructions, /가로 띠 적분.*x를 y에 대한 식으로 푼다고 말한다/);
    assert.match(payload.instructions, /단계 번호, 단계명, 단계 목록과 풀이 방향 제목은 내부 계획에만 둔다/);
  }));
  assert.equal(first.status, 200);
  assert.equal(first.body.answer, guide.reply);
  assert.deepEqual(readTutorAnswer(turns[0].answer).state.plan, plan);
  assert.equal(turns[0].title, guide.title);

  const moreHelp = '그런가요? 잘 모르겠어요.';
  const second = await studyChat(db, 'student', request(1, moreHelp),
    model({...guide, plan: null, hintLevel: 2, reply: '포물선에 x=1을 대입하면 x²=1이에요. 직선에도 x=1을 대입해 보세요.', title: ''}, payload => {
      assert.equal(payload.input[1].content, first.body.answer);
      assert.match(payload.input.at(-2).content, /"problem":"y=x²와 y=2x/);
      assert.match(payload.input.at(-2).content, /"step":2,"hintLevel":1/);
      assert.equal(payload.input.at(-1).content, moreHelp);
      assert.match(payload.instructions, /직전 step을 그대로 유지한다/);
    }));
  assert.match(second.body.answer, /x²=1/);
  assert.doesNotMatch(second.body.answer, /단계|풀이 방향/);
  assert.equal(readTutorAnswer(turns[1].answer).state.hintLevel, 2);
  assert.equal(readTutorAnswer(turns[1].answer).state.step, 2);

  const confirmed = await studyChat(db, 'student', request(2, '그럼 적분식은 어떻게 쓰나요?'),
    model({...guide, plan: null, step: 3, reply: '맞아요. 0에서 2까지 적분하려면 위 함수에서 아래 함수를 빼면 돼요. 이 순서로 적분식을 써 보세요.', title: ''}, payload => {
      assert.match(payload.input.at(-2).content, /"step":2,"hintLevel":2/);
      assert.equal(payload.input.at(-1).content, '그럼 적분식은 어떻게 쓰나요?');
      assert.match(payload.instructions, /적분식 세우기와 적분값 계산을 서로 다른 단계/);
      assert.match(payload.instructions, /완성된 적분식을 보여 주거나 원시함수 계산을 요청하지 않는다/);
    }));
  assert.doesNotMatch(confirmed.body.answer, /단계|넓이 계산하기/);
  assert.match(confirmed.body.answer, /적분식을 써 보세요/);
  assert.equal(readTutorAnswer(turns[2].answer).state.hintLevel, 1);
  assert.equal(readTutorAnswer(turns[2].answer).state.step, 3);

  // History and request replay also remove headings from records written by earlier versions.
  const archived = [
    '풀이 방향 · ' + plan.method, plan.reason,
    '다른 풀이 · ' + plan.alternative.method,
    'x를 y에 대한 식으로 풀어 가로 띠의 왼쪽과 오른쪽 경계를 정해요. ' + plan.alternative.tradeoff,
    '', '2단계 / 3단계 · 위아래 함수 정하기', '', guide.reply
  ].join('\n');
  turns[0].answer = turns[0].answer.replace(JSON.stringify(guide.reply), JSON.stringify(archived));
  const saved = await studyThread(db, 'student', id);
  assert.equal(saved.body.turns[0].answer, guide.reply);
  assert.equal(saved.body.turns[2].answer, confirmed.body.answer);
  const firstRetry = await studyChat(db, 'student', request(0, opening), () => assert.fail('retry must reuse the stored answer'));
  assert.deepEqual(firstRetry, first);
  const retry = await studyChat(db, 'student', request(1, moreHelp), () => assert.fail('retry must reuse the stored answer'));
  assert.deepEqual(retry, second);
});

test('a repeated model explanation becomes a focused question about the current step', async () => {
  const opening = '[사고 모드 시작]\n' + JSON.stringify({context: plan.problem, response: '어디서 막혔는지 모르겠어요'});
  const messages = [{role: 'user', content: opening}];
  const first = await askTutor(chatInput({mode: 'think', messages}), null, () => modelOutput({...guide, calculation: null}));
  const {answer, state} = readTutorAnswer(first.stored);
  messages.push({role: 'assistant', content: answer}, {role: 'user', content: '맞나요? 잘 모르겠어요.'});
  const repeat = await askTutor(chatInput({mode: 'think', messages}), state, async (_, {body}) => {
    assert.match(JSON.parse(body).instructions, /같은 설명을.*반복/);
    return modelOutput({...guide, plan: null, reply: answer + ' ', calculation: null});
  });
  const retry = readTutorAnswer(repeat.stored);
  assert.notEqual(retry.answer, answer);
  assert.match(retry.answer, /어느 쪽에서 막혔나요\?/u);
  assert.equal(retry.state.step, state.step);
});

const cubicProblem = String.raw`22. 최고차항의 계수가 \(\frac{1}{2}\)인 삼차함수 \(f(x)\)와 실수 \(t\)에 대하여 방정식 \(f'(x)=0\)이 닫힌구간 \([t,t+2]\)에서 갖는 실근의 개수를 \(g(t)\)라 할 때, 함수 \(g(t)\)는 다음 조건을 만족시킨다.
(가) 모든 실수 \(a\)에 대하여 \(\lim_{t\to a^+}g(t)+\lim_{t\to a^-}g(t)\le2\)이다.
(나) \(g(f(1))=g(f(4))=2,\quad g(f(0))=1\)
\(f(5)\)의 값을 구하시오. [4점]`;

test('the original cubic conversation blocks incorrect claims without publishing or saving them', async () => {
  const id = '10000000-0000-4000-8000-000000000002';
  const opening = '[사고 모드 시작]\n' + JSON.stringify({fileName: '22.png', context: cubicProblem, response: '처음부터 모르겠어요'});
  const turns = [];
  const db = studyDatabase(id, turns);
  async function send(question, calculation, {status = 'guide', reply = ''} = {}) {
    const turnCount = turns.length;
    const requestId = '30000000-0000-4000-8000-00000000000' + (turnCount + 1);
    let modelCalls = 0;
    const result = await studyChat(db, 'student', {id, mode: 'think', turnCount, question, requestId}, async (_, options) => {
      assert.equal(++modelCalls, 1);
      assert.equal(turns.length, turnCount);
      const payload = JSON.parse(options.body);
      assert.equal(payload.input[0].content, opening);
      assert.equal(payload.input.at(-1).content, question);
      assert.match(payload.instructions, /서버가 원문 조건을 직접 계산해 답을 쓰므로/);
      return modelOutput({status, plan: null, step: 0, hintLevel: 0, reply, title: '', calculation});
    });
    assert.equal(modelCalls, 1);
    return result;
  }
  const claim = (kind, value = null, root = null) => ({kind, root, value});
  assert.equal((await send(opening, claim('start'))).status, 200);
  assert.match((await send('두 실근 사이에 거리가 2보다 긴가요?', claim('distance', '2'))).body.answer, /간격은 정확히 2/);
  const explanation = await send('(나)에서 길이 2인 구간에 두 실근이 함께 들어가야 한다고? 그런말은안보이는데 거리가 2라고도 안나와있고', claim('equal-values'));
  assert.ok(explanation.body.answer.includes('\\(f(1)=f(4)=\\alpha\\)'));

  const question = '둘다 알파여야해요';
  const blocked = await send(question, null, {reply: '이 적분을 계산하면 0이 될 수 없어 조건과 모순돼요.'});
  assert.equal(blocked.status, 422);
  assert.equal(blocked.body.answer, undefined);
  assert.equal(turns.length, 3);
  assert.equal((await send(question, claim('contradiction'))).status, 422);
  const next = await send(question, claim('integral'));
  assert.ok(next.body.answer.includes('\\(f(1)=f(4)=\\alpha\\)'));
  assert.match(next.body.answer, /\\int_\{1\}\^\{4\} f\\prime\(x\)\\,dx=0/);
  assert.doesNotMatch(next.body.answer, /모순|\[\?m|f\(5\)=9/);

  const wrongValue = await send('f(5)는 8인가요?', claim('complete', '9', '1'), {status: 'complete'});
  assert.match(wrongValue.body.answer, /함숫값과 달라요.*다시 계산해 보세요/u);
  assert.doesNotMatch(wrongValue.body.answer, /f\(5\)=9/u);
  const wrongRoot = await send('알파=2인가요?', claim('candidate'));
  assert.match(wrongRoot.body.answer, /작은 근의 조건을 모두 만족하지 않아요.*다시 대입해 보세요/u);
  assert.doesNotMatch(wrongRoot.body.answer, /작은 근은|\\alpha=1/u);

  const full = '검산을 포함해 전체 해설을 보여 주세요. f(5)는 얼마인가요?';
  assert.equal((await send(full, claim('complete', '(19+5sqrt(3))/2', '(3-sqrt(3))/2'), {status: 'complete'})).status, 422);
  assert.equal((await send(full, claim('complete', '9', '2'), {status: 'complete'})).status, 422);
  assert.equal((await send(full, claim('complete', '8', '1'), {status: 'complete'})).status, 422);
  assert.equal(turns.length, 6);
  const final = await send(full, claim('complete', '9', '1'), {status: 'complete', reply: '잘못된 자유 형식 초안 \\(f(5)=8\\)'});
  assert.equal(final.status, 200);
  assert.match(final.body.answer, /f\(5\)=9/);
  assert.ok(final.body.answer.includes('\\frac{9}{2}(\\alpha-1)(\\alpha-2)'));
  assert.doesNotMatch(final.body.answer, /f\(5\)=8/);
  assert.match(final.body.answer, /g\(f\(0\)\)=1/);
  const stored = await studyThread(db, 'student', id);
  assert.equal(stored.body.turns.length, 7);
  assert.equal(stored.body.turns[6].answer, final.body.answer);
});

test('the checker evaluates the target from the supplied original conditions', () => {
  const problem = content => checkedStudyProblem([{role: 'user', content}]);
  const checked = problem(cubicProblem);
  assert.deepEqual(checked.candidates.map(({root, singleCount}) => [root, singleCount]), [['1', 1], ['2', 0]]);
  assert.equal(checked.solution.value, '9');
  assert.equal(problem(cubicProblem.replace('f(5)', 'f(6)')).solution.value, '26');
  const scaled = cubicProblem.replace('{1}{2}', '{1}{8}').replace('[t,t+2]', '[t,t+4]')
    .replace('g(f(4))', 'g(f(8))').replace('g(f(1))', 'g(f(2))').replace('f(5)', 'f(10)');
  assert.deepEqual([problem(scaled).solution.root, problem(scaled).solution.value], ['2', '18']);
  assert.equal(problem(cubicProblem.replace('\\le2', '\\le1')), null);
  assert.equal(tutorResponse(JSON.stringify({...guide, status: 'complete', reply: '정답은 4/3입니다.'}), null), null);
});

test('polynomial equations and definite integrals check claims against the original attachment', async t => {
  const examples = [
    {
      mode: 'equation', context: '다음 방정식의 해를 구하시오. \\(x^{2}-x-6=0\\)',
      wrongQuestion: 'x=-2 또는 x=4가 해인가요?', feedback: /양변이 다른 값이 있어요.*다시 풀어 보세요/u,
      correctQuestion: 'x=-2인가요?', correctFeedback: /식을 만족해요.*다른 해가 있는지도/u,
      hidden: /x=-2,\\ 3|x=3/u, wrong: '3,4', answer: '-2,3', verified: /x=-2,\\ 3.*원래 식에 대입/u
    },
    {
      mode: 'integral', context: '다음 정적분의 값을 구하시오. \\(\\int_{-1}^{2}(3x^{2}+2x+1)\\,dx\\)',
      wrongQuestion: '적분값이 14인가요?', feedback: /정적분값과 달라요.*하한을 대입한 값도 구해서 빼 보세요/u,
      correctQuestion: '답은 15인 것 같아요.', correctFeedback: /^맞아요/u,
      hidden: /15|F\(2\)|F\(-1\)/u, wrong: '14', answer: '15', verified: /F\(x\)=x\^\{3\}\+x\^\{2\}\+x.*정적분값은 \\\(15\\\)/u
    }
  ];
  for (const [index, example] of examples.entries()) {
    await t.test(example.mode, async () => {
      const id = '40000000-0000-4000-8000-00000000000' + (index + 1);
      const turns = [];
      const db = studyDatabase(id, turns);
      const opening = '[사고 모드 시작]\n' + JSON.stringify({fileName: example.mode + '.png', context: example.context, response: '처음부터 모르겠어요'});
      async function send(question, kind, value = null) {
        const turnCount = turns.length;
        const requestId = '50000000-0000-4000-8000-00000000000' + (turnCount + 1);
        let calls = 0;
        const result = await studyChat(db, 'student', {id, requestId, turnCount, question, mode: 'think'}, async (_, options) => {
          assert.equal(++calls, 1);
          const input = JSON.parse(options.body);
          assert.equal(input.input[0].content, opening);
          assert.equal(input.input.at(-1).content, question);
          assert.match(input.instructions, /서버가 원문에서 식을 읽고 정확한 분수로 검산/u);
          if (question === example.wrongQuestion) assert.match(input.instructions, /이번 답변에서는 complete를 선택하지 않는다/u);
          const calculation = {kind, root: null, value};
          return modelOutput({...guide, status: kind === 'complete' ? 'complete' : 'guide', calculation, plan: null, reply: '초안의 확인되지 않은 계산'});
        });
        assert.equal(calls, 1);
        return result;
      }
      assert.equal((await send(opening, 'start')).status, 200);
      const candidate = await send(example.wrongQuestion, 'candidate');
      assert.equal(candidate.status, 200);
      assert.match(candidate.body.answer, example.feedback);
      assert.doesNotMatch(candidate.body.answer, example.hidden);
      assert.doesNotMatch(candidate.body.answer, /단계\s*\/|풀이 방향 ·/u);
      const misclassified = await send(example.wrongQuestion, 'complete', example.answer);
      assert.equal(misclassified.status, 200);
      assert.equal(misclassified.body.answer, candidate.body.answer);
      const correct = await send(example.correctQuestion, 'candidate');
      assert.match(correct.body.answer, example.correctFeedback);
      assert.doesNotMatch(correct.body.answer, example.hidden);
      const full = '전체 해설과 정답을 알려 주세요.';
      const rejected = await send(full, 'complete', example.wrong);
      assert.equal(rejected.status, 422);
      assert.equal(rejected.body.answer, undefined);
      assert.equal(turns.length, 4);
      const confirmed = await send(full, 'complete', example.answer);
      assert.match(confirmed.body.answer, example.verified);
      assert.doesNotMatch(confirmed.body.answer, /초안의 확인되지 않은 계산/u);
      assert.equal(turns.length, 5);
    });
  }
});

test('checking a submitted value does not request the solution', () => {
  for (const submission of ['정답은 14인가요?', 'f(5)는 8인가요?', '제 답은 15인데 맞는지 알려줘.', '정답은 알려주지 말고 힌트만 주세요.']) {
    assert.equal(tutorAllowsSolution(submission), false, submission);
  }
  for (const request of ['정답만 알려 주세요.', 'f(5)는 얼마인가요?', '전체 풀이를 보여 주세요.', '해를 알려 주세요.', '풀어 줘.']) {
    assert.equal(tutorAllowsSolution(request, {type: 'cubic-conditions', target: 5}), true, request);
  }
  const premature = tutorResponse(JSON.stringify({...guide, reply: '틀렸어요. 정답은 4/3입니다.'}), null);
  const {answer} = readTutorAnswer(premature.stored);
  assert.match(answer, /원래 조건에 대입해서 다시 확인/u);
  assert.doesNotMatch(answer, /4\/3/u);
});

test('polynomial checking handles exact fractions, radicals, bounds and unsupported expressions', () => {
  const check = (...questions) => checkedStudyProblem(questions.map(content => ({role: 'user', content})));
  assert.equal(check('x/2=3/4', 'x=4').answer, '3/2');
  assert.equal(check('(x-3)²=0').answer, '3');
  assert.equal(check('2(x+1)=2x+2').answer, 'all-real');
  assert.equal(check('x²+1=0').answer, 'none');
  assert.equal(check('x²=2').answer, '0;1/2;8');
  assert.equal(check('정적분 ∫₀² (3x²+2x+1) dx의 값을 구하시오.').answer, '14');
  assert.equal(check('\\int_{2}^{-1}(3x^{2}+2x+1)\\,dx').answer, '-15');
  assert.equal(check('\\int_{0}^{\\frac{1}{2}} t^2\\,dt').answer, '1/24');
  assert.equal(check('1/x=2'), null);
  assert.equal(check('x^3=1'), null);
  assert.equal(check('\\int_0^2 \\sin(x)\\,dx'), null);
  assert.equal(check('((((9999999999)^12)^12)^12)^12+x=1'), null);
});
test('uncertain progress asks a focused question with the plan kept in the saved state', () => {
  const clarified = readTutorAnswer(tutorResponse(JSON.stringify({
    status: 'clarify', plan: null, step: 0, hintLevel: 0, title: '',
    reply: '두 번째 함수의 식이 흐려요. 그 식만 적어 주세요.'
  }), null).stored);
  assert.equal(clarified.state.plan, null);
  assert.doesNotMatch(clarified.answer, /단계|넓이/);

  const diagnosed = readTutorAnswer(tutorResponse(JSON.stringify({
    status: 'diagnose', plan, step: 0, hintLevel: 0, title: '',
    reply: '1/3 단계\n\n**교점 구하기**\n2단계 · 위아래 함수 정하기\n\n어느 식까지 세웠나요?'
  }), clarified.state).stored);
  assert.equal(diagnosed.answer, '어느 식까지 세웠나요?');
  assert.deepEqual(diagnosed.state.plan, plan);

  const archived = diagnosed.answer.replace('어느 식까지 세웠나요?', '1단계 · 교점 구하기\n2단계 · 위아래 함수 정하기\n3단계 · 넓이 계산하기\n\n어느 식까지 세웠나요?');
  const stored = '[심층해석 기록 v1]\n' + JSON.stringify({answer: archived, state: diagnosed.state});
  assert.deepEqual(readTutorAnswer(stored), diagnosed);
});

test('invalid step references are rejected and historical plain-text answers are readable', () => {
  assert.throws(() => tutorResponse(JSON.stringify({...guide, step: 4}), null), /Invalid deep study response/);
  assert.deepEqual(readTutorAnswer('기존 설명입니다.'), {answer: '기존 설명입니다.', state: null});
});

test('terminal sequences and their remnants are removed from new and saved formulas', () => {
  const reply = '구간 \u001B[?m\\(-1\u0000,3\\)[?m을 확인해 보세요.\n\u001B[0m다음 식을 세워 보세요.';
  const result = tutorResponse(JSON.stringify({...guide, reply}), null);
  const {answer} = readTutorAnswer(result.stored);
  assert.ok(answer.endsWith('구간 \\(-1,3\\)을 확인해 보세요.\n다음 식을 세워 보세요.'));
  assert.equal(readTutorAnswer(result.stored.replace('구간 ', '구간 [?m')).answer, answer);
  assert.equal(readTutorAnswer('[?m\\(x\\)\u001B[0m').answer, '\\(x\\)');
});

// Exercise the same request construction, tutor, persistence format and bounded
// history as a saved conversation. Only the external model is replaced.
function conversation(source) {
  const messages = [];
  let state;
  return async (question, kind = 'candidate', value = null, rawReply = '') => {
    const content = messages.length ? question : '[사고 모드 시작]\n' + JSON.stringify({context: source, response: question});
    messages.push({role: 'user', content});
    const history = messages.length <= 17 ? messages : [...messages.slice(0, 2), ...messages.slice(-15)];
    const draft = {...guide, status: kind === 'complete' ? 'complete' : 'guide', reply: rawReply,
      calculation: kind ? {kind, root: null, value} : null};
    const turn = await askTutor(chatInput({mode: 'think', messages: history}), state, () => modelOutput(draft));
    assert.ok(turn, 'expected a student reply to ' + question);
    const result = readTutorAnswer(turn.stored);
    state = result.state;
    messages.push({role: 'assistant', content: result.answer});
    return result;
  };
}

test('a photo correction persists after reopening and after the correction leaves the history window', async () => {
  const send = conversation('방정식 x²-x-6=0의 모든 실근을 구하시오.');
  await send('처음부터 모르겠어요', 'start');
  assert.match((await send('사진을 잘못 읽었어요. 원래 식은 x²-x-12=0이에요.')).answer, /수정한 문제/u);
  for (let i = 0; i < 10; i++) {
    const turn = await send('x=4인가요?', 'complete', '-2,3');
    assert.match(turn.answer, /식을 만족해요/u);
    assert.equal(turn.state.plan.problem, 'x²-x-12=0');
  }
  assert.match((await send('x=3인가요?')).answer, /양변이 다른/u);
  assert.match((await send('원래 식은 사진이 흐려서 다시 확인해야 해요.')).answer, /문제 전체/u);
  assert.match((await send('x=4인가요?')).answer, /문제 전체/u);
  await send('x²=25');
  assert.match((await send('x=5인가요?')).answer, /식을 만족해요/u);
  const integral = conversation('∫_{0}^{2}xdx');
  await integral('처음부터 모르겠어요', 'start');
  assert.match((await integral('상한이 2가 아니라 4예요.')).answer, /수정한 문제/u);
  assert.match((await integral('적분값이 8인가요?')).answer, /^맞아요/u);
});

test('a bare number answers the last checked question, and an explicit subject overrides it', async () => {
  const cubic = conversation(cubicProblem);
  await cubic('처음부터 모르겠어요', 'start');
  assert.match((await cubic('두 근 사이가 얼마나 되나요?', 'distance', '2')).answer, /시작점은 어디/u);
  assert.match((await cubic('1', 'complete', '9')).answer, /맞아요.*작은 근/u);
  assert.match((await cubic('f(5)는 8인가요?')).answer, /함숫값과 달라요/u);

  const integral = conversation('∫_{-1}^{2}(3x²+2x+1)dx');
  assert.equal((await integral('처음부터 모르겠어요', 'start')).state.expected, 'upper');
  assert.match((await integral('13')).answer, /상한에서의 원시함수 값과 달라요/u);
  assert.match((await integral('14')).answer, /맞아요.*하한/u);
  assert.match((await integral('-1')).answer, /맞아요.*빼 보세요/u);
  assert.match((await integral('15')).answer, /^맞아요/u);
  assert.match((await integral('F(2)=13인가요?')).answer, /상한에서의 원시함수 값과 달라요/u);
  const wrong = await integral('적분값이 14인가요?', 'complete', '15');
  assert.match(wrong.answer, /정적분값과 달라요/u);
  assert.doesNotMatch(wrong.answer, /15/u);
  assert.match((await integral('상한이 2인가요?')).answer, /맞아요.*원시함수에 대입/u);
  assert.match((await integral('14')).answer, /맞아요.*하한/u);
});

test('intermediate requests and negative requests never authorize a full solution', async () => {
  const send = conversation('x²-x-6=0');
  await send('처음부터 모르겠어요', 'start');
  for (const question of ['판별식의 값만 알려 주세요.', '정답을 알려주는 건 원하지 않아요.', 'f(1)은 얼마인가요?']) {
    assert.equal(tutorAllowsSolution(question, {type: 'equation'}), false);
    const turn = await send(question, 'complete', '-2,3');
    assert.doesNotMatch(turn.answer, /x=-2|x=3|해는/u);
    if (question.startsWith('판별식')) assert.match(turn.answer, /25/u);
  }
  const full = await send('전체 풀이를 보여 주세요.', 'complete', '-2,3');
  assert.match(full.answer, /x=-2,\\ 3/u);
});

test('unverified submissions never publish or save a model answer in feedback', async () => {
  const send = conversation('y=x²와 y=2x로 둘러싸인 부분의 넓이를 구하시오.');
  for (const question of ['2인가요?', '제 생각엔 둘이에요', '2가 나왔는데 어떻게 확인하나요?', '2라고 생각합니다']) {
    const turn = await send(question, 'complete', null, '아니요. 넓이는 4/3이에요.');
    assert.doesNotMatch(turn.answer, /4\/3|아니요/u);
    assert.match(turn.answer, /적분식을 써 보세요/u);
  }
});

test('repeated hints stay on the current problem and advance in detail', async () => {
  const send = conversation('x²-x-6=0');
  const first = await send('처음부터 모르겠어요', 'start');
  const next = await send('그런가요? 잘 모르겠어요');
  const third = await send('그래도 모르겠어요', 'complete', '-2,3');
  assert.deepEqual([first, next, third].map(t => t.state.hintLevel), [1, 2, 3]);
  assert.ok(next.answer.includes(String.raw`x^{2}-x-6-\left(0\right)=0`));
  assert.equal(third.state.step, first.state.step);
  assert.equal(new Set([first, next, third].map(t => t.answer)).size, 3);
  const stuck = await send('아직도 잘 모르겠어요');
  assert.match(stuck.answer, /판별식.*어느 쪽에서 막혔나요\?/u);
  assert.notEqual(stuck.answer, third.answer);
  assert.equal(stuck.state.step, first.state.step);
  assert.match((await send('25')).answer, /맞아요.*근의 공식/u);
});

test('the cubic conversation accepts alpha as the interval start and moves on', async () => {
  const send = conversation(cubicProblem);
  await send('처음부터 모르겠어요', 'start');
  const distance = await send('두 실근 사이에 거리가 2보다 긴가요?', 'distance', '2');
  const firstHint = await send('어 헷갈리네요', 'equal-values');
  const secondHint = await send('그런가요? 잘모르겠어요', 'equal-values');
  const checkpoint = await send('잘모르겠는데?', 'equal-values');
  assert.deepEqual([firstHint, secondHint, checkpoint].map(turn => turn.state.hintLevel), [2, 3, 3]);
  assert.ok([firstHint, secondHint, checkpoint].every(turn => turn.state.step === distance.state.step));
  assert.equal(new Set([distance, firstHint, secondHint, checkpoint].map(turn => turn.answer)).size, 4);
  assert.doesNotMatch(firstHint.answer, /양쪽 극한이 1과 2/u);

  // Simulate the model choosing the same explanation as in the reported conversation.
  const accepted = await send('알파?', 'equal-values');
  assert.match(accepted.answer, /^맞아요\. 왼쪽 끝은 작은 근/u);
  assert.match(accepted.answer, /\\int_\{1\}\^\{4\} f\\prime\(x\)\\,dx=0/u);
  assert.doesNotMatch(accepted.answer, /양쪽 극한|f\(5\)=9/u);
  assert.equal(accepted.state.step, 3);
  assert.equal(accepted.state.expected, 'root-candidate');

  const expanded = await send('왜똑같은말해', 'equal-values');
  assert.match(expanded.answer, /u\^2-2u/u);
  assert.equal(expanded.state.step, accepted.state.step);
  assert.doesNotMatch(expanded.answer, /양쪽 극한|f\(5\)=9/u);
  assert.match((await send('알파=1인가요?')).answer, /맞아요.*후보예요/u);
});

test('a symbolic answer also advances after an older equality explanation', async () => {
  const send = conversation(cubicProblem);
  await send('처음부터 모르겠어요', 'start');
  const equality = await send('왜 두 함숫값이 같은가요?', 'equal-values');
  assert.equal(equality.state.expected, null);
  const accepted = await send(String.raw`\(\alpha\) 맞나요?`, null);
  assert.equal(accepted.state.expected, 'root-candidate');
  assert.match(accepted.answer, /^맞아요/u);
});

test('integral follow-ups show the antiderivative and then substitute the current bound', async () => {
  const send = conversation('∫_{-1}^{2}(3x²+2x+1)dx');
  await send('처음부터 모르겠어요', 'start');
  const firstHint = await send('그런가요? 잘 모르겠어요');
  assert.ok(firstHint.answer.includes('F(x)=x^{3}+x^{2}+x'));
  const nextHint = await send('아직 잘 모르겠어요');
  assert.ok(nextHint.answer.includes(String.raw`F(2)=\left(2\right)^{3}+\left(2\right)^{2}+\left(2\right)`));
  assert.equal(nextHint.state.step, firstHint.state.step);
  assert.equal(nextHint.state.expected, 'upper');
  assert.match((await send('14')).answer, /맞아요.*하한/u);
});

test('radical submissions are substituted exactly in both original sides', async () => {
  const send = conversation('x²+1=3');
  await send('처음부터 모르겠어요', 'start');
  assert.match((await send('x=√2인가요?')).answer, /식을 만족해요.*다른 해/u);
  assert.doesNotMatch((await send('x=±√2')).answer, /다른 해/u);
  const wrong = await send('x=√3인가요?', 'complete', '0;1/2;8');
  assert.match(wrong.answer, /양변이 다른/u);
  assert.doesNotMatch(wrong.answer, /√2|sqrt/u);
  const other = conversation('x²-x=1');
  assert.match((await other(String.raw`x=\frac{1+\sqrt{5}}{2}인가요?`)).answer, /식을 만족해요/u);
});

test('fraction-style stage titles are hidden in new, saved and legacy replies without removing mathematical fractions', () => {
  const body = '1/3 을 곱해 보세요.\n\\(1/3\\)을 원래 식에 대입해 보세요.';
  for (const header of ['1/3 적분하기', '1/3 · 적분하기', '### **1/3 적분하기**', '1단계 / 3단계 · 적분하기']) {
    const reply = header + '\n' + body;
    const current = tutorResponse(JSON.stringify({...guide, reply}), null);
    assert.equal(readTutorAnswer(current.stored).answer, body);
    const state = readTutorAnswer(current.stored).state;
    assert.equal(readTutorAnswer('[심층해석 기록 v1]\n' + JSON.stringify({answer: reply, state})).answer, body);
    assert.equal(readTutorAnswer(reply).answer, body);
  }
});
