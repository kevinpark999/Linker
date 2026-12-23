import assert from 'node:assert/strict';
import test from 'node:test';
import { confirmedSolutionTurn, readTutorAnswer, tutorResponse } from '../server/deep-study.mjs';
import { checkedStudyProblem } from '../server/study-math.mjs';
import { verifiedRootSelection, verifySubmittedValues } from '../server/study-guidance.mjs';
import { prepareStudyOpening, studyChat, studyThread } from '../server/study.mjs';
import { askStudyReply, askTutor, chatInput, tutorFailure } from '../server/services.mjs';
import { readLiteratureTurn, storeLiteratureTurn } from '../server/literature-study.mjs';
import { TutorMathFormatError, normalizeTutorMath } from '../server/tutor-math-format.mjs';
import browserMath from '../output/math-text.js';
import katex from 'katex';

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

function studyDatabase(id, turns, mode = 'think', profile = null) {
  return {async query(sql, params) {
    if (sql.startsWith('insert into public.study_threads')) return {rows: []};
    if (sql.includes('select t.mode, t.turn_count, profile.data')) return {rows: [{
      mode, turn_count: turns.length, firstQuestion: turns[0]?.question, profile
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

test('saved language-learning preferences are added to later language responses only', async () => {
  for (const [subject, expected] of [['영어', true], ['수학', false]]) {
    const id = crypto.randomUUID();
    const question = '[첨부 문제]\n' + JSON.stringify({fileName: '자료.jpg', subject, context: '문제'});
    const db = studyDatabase(id, [], 'solve', {learningStyle: '차분하게 설명', learningStyleFeedback: '예문을 먼저 보여 주세요.'});
    const result = await studyChat(db, 'student', {
      id, requestId: crypto.randomUUID(), mode: 'solve', question, turnCount: 0
    }, async (_, options) => {
      const instructions = JSON.parse(options.body).instructions;
      assert.equal(instructions.includes('예문을 먼저 보여 주세요.'), expected);
      assert.equal(instructions.includes('차분하게 설명'), expected);
      if (subject === '영어') {
        return modelOutput({title: '자료 해설', lead: '해설', startAt: 1, passages: [], summary: '', problem: '', note: ''});
      }
      return Response.json({status: 'completed', output: [{type: 'message',
        content: [{type: 'output_text', text: '해설\n[학습 제목] 자료 해설'}]}]});
    });
    assert.equal(result.status, 200);
  }
});

function modelOutput(result) {
  return Response.json({status: 'completed', output: [{type: 'message',
    content: [{type: 'output_text', text: JSON.stringify(result)}]}]});
}

test('legacy exercises stay readable without disclosing grading data or changing the tutor context', async () => {
  const id = crypto.randomUUID();
  const turns = [];
  const db = studyDatabase(id, turns);
  const opening = '[사고 모드 시작]\n' + JSON.stringify({subject: '수학', fileName: '수학.jpg',
    context: plan.problem, response: '교점을 구했어요.'});
  const lesson = tutorResponse(JSON.stringify(guide), null, {source: plan.problem, latest: opening});
  turns.push({question: opening, answer: lesson.stored, position: 1});
  const request = (practice, question) => ({mode: 'think', id, requestId: crypto.randomUUID(), turnCount: turns.length, practice, question});
  turns.push({position: 2, question: '힌트 받기', answer: '[이해 확인 v1]\n' +
    JSON.stringify({reply: '어느 쪽이 더 크죠?', criteria: '비공개 기준'})});
  turns.push({position: 3, question: '예전 답', answer: '[이해 확인 v1]\n{비공개 기준'});
  const opened = await studyThread(db, 'student', id);
  assert.equal(opened.body.turns.length, 3);
  assert.deepEqual(opened.body.turns[1], {question: '힌트 받기', answer: '어느 쪽이 더 크죠?'});
  assert.doesNotMatch(JSON.stringify(opened.body), /비공개 기준|이해 확인 v1|practice/u);
  for (const action of ['start', 'hint', 'answer']) {
    const result = await studyChat(db, 'student', request(action, '예전 요청'), () => assert.fail('Unexpected AI call'));
    assert.equal(result.status, 400);
    assert.equal(turns.length, 3);
  }
  const resumed = await studyChat(db, 'student', request(undefined, '원래 문제에서 다음은요?'), async (_, options) => {
    const payload = JSON.parse(options.body);
    assert.doesNotMatch(options.body, /비공개 기준|이해 확인 v1|힌트 받기|어느 쪽이 더 크죠/u);
    if (payload.text.format.name === 'study_turn_meaning') return modelOutput({ambiguous: false, text: '다음 단계'});
    if (payload.text.format.name === 'study_reply_review') return modelOutput({allowed: true, relation: 'aligned', progress: 'ok'});
    assert.equal(payload.text.format.name, 'deep_study_turn');
    assert.match(payload.input.at(-2).content, /"step":2/u);
    return modelOutput({...guide, plan: null, calculation: null});
  });
  assert.equal(resumed.status, 200);
  assert.equal(resumed.body.position, 4);
});

test('science opening reserves the answer and an exhausted hint retries without duplicating streamed text', async () => {
  const id = '10000000-0000-4000-8000-000000000099';
  const db = studyDatabase(id, []);
  const request = (turnCount, question) => ({
    id, turnCount, question, mode: 'think', requestId: crypto.randomUUID()
  });
  const opening = '[사고 모드 시작]\n' + JSON.stringify({
    fileName: '별.jpg', subject: '과학', genre: '지구과학', intent: 'questions', context: '별의 광도와 반지름'
  });
  const first = await studyChat(db, 'student', request(0, opening), async (_, options) => {
    assert.equal(JSON.parse(options.body).text.format.name, 'science_opening');
    return modelOutput({topic: '광도 비교', clue: '정답은 ①입니다.', question: '어떻게 구할까요?'});
  });
  assert.equal(first.status, 200);
  assert.doesNotMatch(first.body.answer, /정답|①/u);
  let calls = 0;
  const deltas = [];
  const next = await studyChat(db, 'student', request(1, '정답은 말하지 말고 힌트만 주세요.'), async (_, options) => {
    const payload = JSON.parse(options.body);
    if (payload.text?.format.name === 'inquiry_solution_intent') return modelOutput({solve: false, corrections: []});
    assert.match(payload.instructions, /최종 정답, 선택지 번호나 전체 해설을 공개하지 않는다/);
    if (++calls === 1) {
      assert.equal(payload.stream, true);
      return new Response('data: {"type":"response.output_text.delta","delta":"중간"}\n' +
        'data: {"type":"response.incomplete","response":{"incomplete_details":{"reason":"max_output_tokens"}}}\n',
        {headers: {'Content-Type': 'text/event-stream'}});
    }
    assert.equal(payload.stream, undefined);
    assert.ok(payload.max_output_tokens > 16000);
    return Response.json({status: 'completed', output: [{type: 'message', content: [{type: 'output_text', text: '완성된 해설'}]}]});
  }, delta => deltas.push(delta));
  assert.deepEqual(deltas, ['중간']);
  assert.equal(next.body.answer, '완성된 해설');
  assert.equal(calls, 2);
});

test('inquiry solutions start fresh on disagreement and only publish reviewed results', async () => {
  const id = '10000000-0000-4000-8000-000000000098';
  const source = '원문\n| 구분 | 값 |\n| (가) | 3 |';
  for (const [genre, mode, reason] of [
    ['물리학', 'think', 'choice'], ['화학', 'think', 'review'], ['생명과학', 'solve', 'limit'],
    ['지구과학', 'think', 'unresolved'], ['사회', 'solve', 'review'], ['사회', 'think', 'missing']
  ]) {
    const subject = genre === '사회' ? '사회' : '과학';
    const opening = (mode === 'think' ? '[사고 모드 시작]\n' : '[첨부 문제]\n') + JSON.stringify({
      fileName: '시험.png', genre, subject, intent: 'questions',
      context: source + '\n[학생 필기]\n추측 ⑤\n[첨부 풀이]\n답안 ④\n[추가 자료 표]\n두 번째 표'
    });
    const turns = mode === 'think' ? [{question: opening, answer: '첫 번째 힌트'}] : [];
    const db = studyDatabase(id, turns, mode);
    const request = {id, mode, turnCount: turns.length, requestId: crypto.randomUUID(),
      question: mode === 'think' ? '원문에서 (가)는 4입니다. ⑤ 같은데 최종 정답과 해설을 보여주세요.' : opening};
    const calls = [0, 0], deltas = [];
    let comparisons = 0;
    const result = await studyChat(db, 'student', request, async (_, {body}) => {
      assert.equal(turns.length, request.turnCount);
      const payload = JSON.parse(body);
      assert.equal(payload.stream, undefined);
      const name = payload.text.format.name;
      if (name === 'inquiry_solution_intent') {
        assert.equal(mode, 'think');
        return modelOutput({solve: true, answerOnly: false, corrections: ['(가)는 4입니다.', '없는 조건']});
      }
      const data = JSON.parse(payload.input[0].content);
      assert.equal(data.source, source + '\n\n[추가 자료 표]\n두 번째 표');
      if (name === 'inquiry_solution_comparison') {
        comparisons++;
        assert.equal(data.first.finalAnswer, data.second.finalAnswer);
        return modelOutput({consistent: reason !== 'review' || comparisons > 1});
      }
      const index = ['inquiry_solution', 'inquiry_independent_solution'].indexOf(name);
      assert.notEqual(index, -1);
      if (name === 'inquiry_solution') assert.match(payload.instructions, /처음부터 끝까지 존댓말로 통일/);
      const round = calls[index]++;
      assert.equal(payload.input.length, 1);
      assert.deepEqual(data, {source: data.source, ...(mode === 'think' && {corrections: ['(가)는 4입니다.']})});
      assert.equal(payload.instructions.includes('원문을 처음부터 다시'), round === 1);
      if (reason === 'limit' && !index && !round) {
        return Response.json({status: 'incomplete', incomplete_details: {reason: 'max_output_tokens'}});
      }
      if (reason === 'missing') return modelOutput({explanation: '표의 단위가 무엇인가요?', finalAnswer: null});
      const mismatch = reason === 'unresolved' || (!round && reason === 'choice');
      return modelOutput({explanation: round ? '검토된 풀이' : '폐기할 풀이', finalAnswer: mismatch && index ? '①' : '②'});
    }, delta => deltas.push(delta));
    assert.equal(result.status, 200);
    assert.deepEqual(deltas, []);
    assert.deepEqual(calls, reason === 'missing' ? [1, 1] : [2, 2]);
    assert.equal(comparisons, reason === 'unresolved' ? 0 : reason === 'review' ? 2 : 1);
    assert.equal(turns.at(-1).answer, result.body.answer);
    if (reason === 'unresolved') {
      assert.match(result.body.answer, /정답을 확정할 수 없/);
      assert.doesNotMatch(result.body.answer, /①|②|폐기할|검토된/);
    } else if (reason === 'missing') assert.equal(result.body.answer, '표의 단위가 무엇인가요?');
    else assert.equal(result.body.answer, '**정답** ②\n\n검토된 풀이');
    assert.deepEqual(await studyChat(db, 'student', request, () => assert.fail('replayed request')), result);
  }
});

test('inquiry quantities with the same units must agree before review, and converted units need review', async () => {
  const source = '1초 동안 3 m를 이동했다. 평균 속력은?';
  const opening = '[사고 모드 시작]\n' + JSON.stringify({fileName: '속력.jpg', subject: '과학', genre: '물리학',
    context: source, intent: 'direct', response: '최종 답만 알려 주세요.'});
  const input = chatInput({mode: 'think', messages: [{role: 'user', content: opening}]});
  let independent = 0, reviews = 0;
  const answer = await askStudyReply(input, 'think', async (_, {body}) => {
    const payload = JSON.parse(body);
    const name = payload.text.format.name;
    if (name === 'inquiry_solution_intent') return modelOutput({solve: true, corrections: [], answerOnly: true});
    if (name === 'inquiry_solution_comparison') {
      reviews++;
      assert.equal(JSON.parse(payload.input[0].content).second.finalAnswer, '300 cm/s');
      return modelOutput({consistent: true});
    }
    assert.deepEqual(JSON.parse(payload.input[0].content), {source});
    if (name === 'inquiry_independent_solution') {
      return modelOutput({explanation: '단위 환산', finalAnswer: ++independent === 1 ? '\\(4\\,\\mathrm{m/s}\\)' : '300 cm/s'});
    }
    assert.equal(name, 'inquiry_solution');
    return modelOutput({explanation: '거리와 시간', finalAnswer: '3 m/s'});
  });
  assert.equal(independent, 2);
  assert.equal(reviews, 1);
  assert.equal(answer, '**정답** 3 m/s');
});

function inquiryDialogue(subject, context, prior, question) {
  const opening = '[사고 모드 시작]\n' + JSON.stringify({
    fileName: '자료.txt', subject, context, intent: 'questions', response: '문제 해설'
  });
  const messages = [{role: 'user', content: opening}, {role: 'assistant', content: prior}, {role: 'user', content: question}];
  return chatInput({mode: 'think', messages});
}

test('inquiry checks student answers without seeding either solver or exposing drafts', async () => {
  for (const [subject, context, text, answer, finalAnswer, verdict, feedback] of [
    ['사회', '옳은 것만 고르시오. ③ ㄱ, ㄴ ⑤ ㄱ, ㄴ, ㄷ', '140/300이라 ㄷ은 틀려서 ③이네. 정답 맞아?', '③', '③',
      'correct', 'ㄱ과 ㄴ만 옳아요.'],
    ['사회', '옳은 것을 고르시오.', '3번', '3번', '③', 'correct', '두 진술 모두 옳아요.'],
    ['사회', '가입률에 대한 옳은 설명은?', '단순 평균이 50%니까 ⑤ 아냐?', '⑤', '③',
      'incorrect', '두 지역의 인구가 달라서 가입자 수와 인구를 각각 합쳐야 해요.'],
    ['과학', '평균 속도는?', '+100 cm/s도 맞아?', '+100 cm/s', '+1 m/s', 'correct', '단위를 바꿔도 같은 속도예요.'],
    ['과학', '평균 속도는?', '-1 m/s', '-1 m/s', '+1 m/s', 'incorrect', '동쪽이 양의 방향이에요.']
  ]) {
    const input = inquiryDialogue(subject, context, '최종 답은 무엇인가요?', text);
    const calls = [];
    const result = await askStudyReply(input, 'think', async (_, {body}) => {
      const payload = JSON.parse(body);
      const name = payload.text.format.name;
      const data = JSON.parse(payload.input[0].content);
      assert.equal(payload.stream, undefined);
      if (name === 'inquiry_solution_intent') {
        assert.equal(data.student.at(-1), text);
        return modelOutput({solve: false, submittedAnswer: answer, corrections: [], answerOnly: false});
      }
      if (name === 'inquiry_solution_comparison') {
        assert.deepEqual(data.submission, {answer, text});
        return modelOutput({consistent: true, verdict, feedback});
      }
      calls.push(name);
      assert.deepEqual(data, {source: context});
      return modelOutput({finalAnswer, explanation: '비공개 풀이'});
    }, () => assert.fail('unreviewed stream'));
    assert.deepEqual(calls, ['inquiry_solution', 'inquiry_independent_solution']);
    assert.equal(result, verdict === 'correct'
      ? '맞아요. **정답** ' + finalAnswer + '\n\n' + feedback
      : '제시한 답은 맞지 않아요. ' + feedback);
  }
});

test('inquiry rejects false confirmation and never publishes a conflicting verdict', async () => {
  const input = inquiryDialogue('사회', '옳은 것은?', '답을 골라 보세요.', '⑤ 맞죠?');
  let reviews = 0;
  const result = await askStudyReply(input, 'think', async (_, {body}) => {
    const {text, instructions} = JSON.parse(body);
    const name = text.format.name;
    if (name === 'inquiry_solution_intent') return modelOutput({solve: false, submittedAnswer: '⑤'});
    if (name === 'inquiry_solution_comparison') {
      assert.match(instructions, /처음부터 끝까지 존댓말로 통일/);
      reviews++;
      return modelOutput({consistent: true, verdict: 'correct', feedback: '잘못된 확인'});
    }
    return modelOutput({finalAnswer: '③', explanation: '비공개 풀이'});
  });
  assert.equal(reviews, 2);
  assert.match(result, /정답을 확정할 수 없/);
  assert.doesNotMatch(result, /잘못된 확인|③|⑤/);
});

test('inquiry withholds leaked choices and strips unusable feedback without reopening a solved question', async () => {
  for (const [answer, feedback] of [['⑤', '정답은 ③입니다.'], ['③', '두 풀이가 일치합니다.'], ['③', '\u0005(140/300)'], ['③', '다음은요?']]) {
    const input = inquiryDialogue('사회', '옳은 것은?', '답을 골라 보세요.', answer);
    let reviews = 0;
    const reply = await askStudyReply(input, 'think', async (_, {body}) => {
      const name = JSON.parse(body).text.format.name;
      if (name === 'inquiry_solution_intent') return modelOutput({solve: false, submittedAnswer: answer});
      if (name === 'inquiry_solution_comparison') {
        return modelOutput({consistent: true, verdict: answer === '③' ? 'correct' : 'incorrect',
          feedback: ++reviews === 1 ? feedback : '두 집단의 인구가 달라요.'});
      }
      return modelOutput({finalAnswer: '③', explanation: '비공개 풀이'});
    });
    assert.equal(reply, answer === '③' ? '맞아요. **정답** ③\n\n풀이가 끝났어요.' : '제시한 답은 맞지 않아요. 두 집단의 인구가 달라요.');
  }
});

test('inquiry keeps intermediate steps private and answers follow-ups after confirmation', async () => {
  for (const [prior, question, submittedAnswer, completed] of [
    ['갑의 비율은?', '40%', null, false],
    ['ㄷ이 맞나요?', '정답은 말하지 말고 힌트만 줘', '③', false],
    ['맞아요. **정답** ③\n\nㄱ, ㄴ만 옳아요.', '왜 단순 평균하면 안 돼?', null, true],
    ['**정답** ③\n\n설명', '더 구할 게 있어?', null, true]
  ]) {
    const input = inquiryDialogue('사회', '옳은 것은?', prior, question);
    const reply = await askStudyReply(input, 'think', async (_, {body}) => {
      const payload = JSON.parse(body);
      if (payload.text?.format.name === 'inquiry_solution_intent') return modelOutput({solve: false, submittedAnswer});
      assert.equal(payload.text?.format, undefined);
      assert.equal(payload.instructions.includes('이미 검증한 정답'), completed);
      assert.equal(payload.instructions.includes('최종 정답, 선택지 번호나 전체 해설을 공개하지 않는다'), !completed);
      return Response.json({status: 'completed', output: [{type: 'message', content: [{type: 'output_text', text: '현재 질문 설명'}]}]});
    });
    assert.equal(reply, '현재 질문 설명');
  }
});

test('a prepared nonfiction opening can be saved for either reading choice with its original context', async t => {
  const previousSecret = process.env.BETTER_AUTH_SECRET;
  process.env.BETTER_AUTH_SECRET = 'test-secret-used-only-to-sign-the-test-opening';
  t.after(() => {
    if (previousSecret === undefined) delete process.env.BETTER_AUTH_SECRET;
    else process.env.BETTER_AUTH_SECRET = previousSecret;
  });
  const context = '도시의 나무는 잎 아래에 그늘을 만들어 햇빛이 지면에 직접 닿는 양을 줄인다. 또 뿌리로 흡수한 물을 수증기로 내보내는 동안 주변의 열이 흡수되어 온도가 내려간다.';
  const question = (intent, text = context) => '[사고 모드 시작]\n' + JSON.stringify({
    fileName: '국어.pdf', context: text, subject: '국어', genre: '비문학', intent,
    response: intent === 'both' ? '지문 해설과 문제 해설' : '지문 해설'
  });
  const answer = '첫 문단의 지문 해설이에요.';
  const profile = {learningStyle: '짧은 문장으로 설명해 주세요.',
    learningStyleFeedback: '문단의 중심 문장을 먼저 짚어 주세요.'};
  const {body: {prepared}} = await prepareStudyOpening('student', question('passage'), async (_, options) => {
    const {instructions} = JSON.parse(options.body);
    assert.match(instructions, /첫 문단의 원문과 해설에 집중/);
    assert.match(instructions, /어떤 조건과 과정이 결과를 만드는지/);
    assert.match(instructions, /별도 설명이나 뜻풀이는 붙이지 않는다/);
    assert.ok(instructions.includes(profile.learningStyle));
    assert.ok(instructions.includes(profile.learningStyleFeedback));
    return modelOutput({reply: answer, title: '도시의 나무', complete: true});
  }, undefined, profile);
  const blockedModel = () => assert.fail('The prepared passage should not trigger another model call.');
  const id = '10000000-0000-4000-8000-000000000061';
  const turns = [];
  const db = studyDatabase(id, turns, 'think', profile);
  const request = {id, mode: 'think', turnCount: 0, question: question('both'), prepared,
    requestId: '20000000-0000-4000-8000-000000000061'};
  for (const [student, input] of [['other', request],
    ['student', {...request, question: question('both', context + ' 새 단서다.')}],
    ['student', {...request, prepared: {...prepared, answer: '다른 내용'}}]]) {
    const rejected = await studyChat(db, student, input, blockedModel);
    assert.equal(rejected.body.code, 'OPENING_EXPIRED');
  }
  assert.equal(turns.length, 0);
  const updated = studyDatabase(id, [], 'think', {...profile, learningStyleFeedback: '예시를 들어 주세요.'});
  assert.equal((await studyChat(updated, 'student', request, blockedModel)).body.code, 'OPENING_EXPIRED');
  const regenerated = await studyChat(updated, 'student', {...request, prepared: undefined}, async (_, {body}) => {
    const {instructions, text} = JSON.parse(body);
    if (text.format.name === 'korean_source_questions') return modelOutput({questions: []});
    assert.ok(instructions.includes('예시를 들어 주세요.'));
    assert.ok(!instructions.includes(profile.learningStyleFeedback));
    return modelOutput({reply: answer, title: '도시의 나무', complete: true});
  });
  assert.equal(regenerated.status, 200);
  const saved = await studyChat(db, 'student', request, async (_, {body}) => {
    assert.equal(JSON.parse(body).text.format.name, 'korean_source_questions');
    return modelOutput({questions: []});
  });
  assert.ok(saved.body.answer.startsWith(answer));
  assert.match(saved.body.answer, /문항이 보이지 않아요/);
  assert.equal(saved.body.readingComplete, false);
  assert.equal(turns[0].question, question('both'));
  assert.equal(turns[0].title, '도시의 나무');
  const passageOnly = await studyChat(studyDatabase(id, [], 'think', profile), 'student',
    {...request, question: question('passage')}, blockedModel);
  assert.equal(passageOnly.body.answer, answer);
  assert.equal(passageOnly.body.readingComplete, true);
  const cut = await prepareStudyOpening('student', question('passage', context + '\n[지문 뒷부분 미첨부]'), blockedModel);
  assert.equal(cut.body.prepared, null);

  const check = {question: '이 문단은 어떤 방식으로 전개되나요?',
    choices: ['냉각 효과가 생기는 두 가지 원리를 제시한다.', '두 원리의 한계를 비교한다.', '대안을 제시하고 반박한다.'],
    correct: 1, feedback: '그늘과 증산이라는 두 원리를 차례로 설명해요.', hint: '두 번째 문장의 첫 단어를 다시 보세요.'};
  const quizOpening = await prepareStudyOpening('student', question('passage'), async () =>
    modelOutput({reply: answer, title: '도시의 나무', complete: false, check}), undefined, profile);
  assert.ok(quizOpening.body.prepared.checkToken);
  assert.doesNotMatch(JSON.stringify(quizOpening.body), /두 원리를 차례로/);
  const quizDB = studyDatabase(id, [], 'think', profile);
  const first = await studyChat(quizDB, 'student', {...request, question: question('passage'),
    prepared: quizOpening.body.prepared}, blockedModel);
  assert.deepEqual(first.body.readingCheck, {question: check.question, choices: check.choices});
  assert.equal(first.body.readingComplete, false);
  assert.doesNotMatch(JSON.stringify((await studyThread(quizDB, 'student', id)).body), /두 원리를 차례로/);
  const {prepared: _prepared, ...followup} = request;
  const wrong = await studyChat(quizDB, 'student', {...followup, turnCount: 1, question: '2번',
    requestId: '20000000-0000-4000-8000-000000000062'}, blockedModel);
  assert.equal(wrong.body.answer, check.hint);
  assert.equal(wrong.body.readingCheckId, first.body.readingCheckId);
  const correct = await studyChat(quizDB, 'student', {...followup, turnCount: 2, question: '1번',
    requestId: '20000000-0000-4000-8000-000000000063'}, async (_, {body}) => {
    assert.match(JSON.parse(body).instructions, /앱이 정답 근거를 붙이므로/);
    return modelOutput({reply: '지문 읽기를 마쳤어요.', title: '', complete: true, check: null});
  });
  assert.match(correct.body.answer, /두 원리를 차례로/);
  assert.equal(correct.body.readingComplete, true);
  assert.equal(correct.body.readingCheck, undefined);
});

test('Korean nonfiction displays reply text before completion and keeps structured metadata private', async () => {
  const id = crypto.randomUUID();
  const db = studyDatabase(id, []);
  const request = {id, requestId: crypto.randomUUID(), mode: 'think', turnCount: 0,
    question: '[사고 모드 시작]\n' + JSON.stringify({
      fileName: '비문학.txt', context: '첫 문단이에요.', subject: '국어', genre: '비문학', intent: 'passage'
    })};
  const chunks = ['{"re', 'ply":"첫 \\u', 'bb38단\\n', '두 번째 \\"예시\\"입니다."',
    ',"title":"제목","complete":false}'];
  const text = '첫 문단\n두 번째 "예시"입니다.';
  const completed = {status: 'completed', output: [{type: 'message',
    content: [{type: 'output_text', text: chunks.join('')}]}]};
  let reader, output = '';
  const visible = Promise.withResolvers();
  const event = value => new TextEncoder().encode('data: ' + JSON.stringify(value) + '\n\n');
  const pending = studyChat(db, 'student', request, async (_, {body}) => {
    assert.equal(JSON.parse(body).stream, true);
    const stream = new ReadableStream({start(controller) {
      reader = controller;
      for (const delta of chunks) controller.enqueue(event({type: 'response.output_text.delta', delta}));
    }});
    return new Response(stream, {headers: {'Content-Type': 'text/event-stream'}});
  }, delta => {
    output += delta;
    visible.resolve();
  });
  await Promise.race([visible.promise, pending]);
  assert.ok(output.startsWith('첫 문단'));
  reader.enqueue(event({type: 'response.completed', response: completed}));
  reader.close();
  const result = await pending;
  assert.equal(output, text + '\n');
  assert.equal(result.body.answer, text);
  assert.equal(result.body.readingComplete, false);
});

test('nonfiction deep study keeps its reading task and presents questions without solving', async () => {
  const id = '10000000-0000-4000-8000-000000000011';
  const turns = [];
  const db = studyDatabase(id, turns);
  const examQuestion = '11. 윗글의 내용과 일치하는 것은?\n① 샘물이다.\n② 빗물이다.';
  const opening = '[사고 모드 시작]\n' + JSON.stringify({
    fileName: '국어.pdf', context: '비문학 지문\n\n' + examQuestion, subject: '국어', genre: '비문학', intent: 'both'
  });
  const first = {id, mode: 'think', turnCount: 0, question: opening, requestId: '20000000-0000-4000-8000-000000000011'};
  const followup = {...first, turnCount: 1, question: '문제 선지', requestId: '20000000-0000-4000-8000-000000000012'};
  const reply = '보내 주신 문제를 지문과 함께 살펴볼게요.';
  for (const [request, answer] of [[first, '문제도 올려 주세요.'], [followup, reply]]) {
    const result = await studyChat(db, 'student', request, async (_, {body}) => {
      const payload = JSON.parse(body);
      if (payload.text.format.name === 'korean_source_questions') return modelOutput({questions: [examQuestion, '다른 문항']});
      assert.match(payload.instructions, /학생이 원문 문제를 먼저 풀고 해설을 요청/);
      assert.match(payload.instructions, /도중에 질문하면 물은 내용에 먼저 답해요/);
      assert.match(payload.instructions, /확인한 쪽과 남은 쪽을 짚어요/);
      assert.match(payload.instructions, /고정된 조건과 바뀐 조건을 구분/);
      assert.equal(payload.input[0].content, opening);
      assert.equal(payload.input.at(-1).content, request.question);
      assert.equal(payload.text.format.name, 'korean_nonfiction_reading_turn');
      assert.match(payload.instructions, /위 비문학 스킬의 예시와 같은 배치로 이번 자료의 해설만/);
      return modelOutput({reply: answer, title: '비문학 지문', complete: request === followup});
    });
    assert.equal(result.status, 200);
    assert.equal(result.body.readingComplete, false);
    assert.equal(result.body.questionExercise, request === followup ? examQuestion : undefined);
  }
  assert.equal((await studyThread(db, 'student', id)).body.turns[1].answer, reply);
});

test('Korean reading-and-questions waits for the last check and reveals solutions only on request', async () => {
  const question = '11. 윗글의 내용과 일치하는 것은?\n① 먼저 집을 떠났다.\n② 집에 돌아왔다.';
  for (const mode of ['think', 'solve']) for (const genre of ['문학', '비문학']) {
    const id = crypto.randomUUID();
    const db = studyDatabase(id, [], mode);
    const opening = '[첨부 문제]\n' + JSON.stringify({fileName: '국어.txt', subject: '국어', genre, intent: 'both', context: `민재는 집을 떠났다.\n\n${question}`});
    const request = (turnCount, question, action) => ({id, mode, turnCount, question, requestId: crypto.randomUUID(), action});
    const check = {question: '어떤 일이 있었나요?', choices: ['떠났다', '남았다', '숨었다'], correct: 1,
      feedback: '떠나는 장면이다.', hint: '첫 문장을 보세요.'};
    let extractions = 0;
    const mock = async (_, {body}) => {
      const {instructions, text, input} = JSON.parse(body);
      if (text?.format.name === 'korean_source_questions') {
        extractions++;
        return modelOutput({questions: [question]});
      }
      if (instructions.includes('학생이 해설 보기를 눌렀다')) {
        assert.ok(instructions.includes(question));
        assert.equal(input.at(-1).content, '해설 보기\n내 답 11번 ②');
        return Response.json({status: 'completed', output: [{type: 'message',
          content: [{type: 'output_text', text: '11번 정답은 ①이다.'}]}]});
      }
      assert.match(instructions, /정답, 힌트, 풀이를 공개하지 않는다/);
      const isCheck = mode === 'think' && input.length === 1;
      return modelOutput({reply: '지문을 읽었어요.', title: '국어 읽기', complete: !isCheck,
        summary: '', check: isCheck ? check : null});
    };
    let turn = (await studyChat(db, 'student', request(0, opening), mock)).body;
    if (mode === 'think') {
      assert.ok(turn.readingCheck);
      assert.equal(extractions, 0);
      turn = (await studyChat(db, 'student', request(1, '1번'), mock)).body;
    }
    assert.equal(turn.questionExercise, question);
    assert.equal(turn.readingComplete, false);
    assert.doesNotMatch(turn.answer, /11번 정답/);
    const restored = await studyThread(db, 'student', id);
    assert.equal(restored.body.turns.at(-1).questionExercise, question);
    const reveal = request(turn.position, '해설 보기\n내 답 11번 ②', 'reveal-korean-questions');
    const solved = (await studyChat(db, 'student', reveal, mock)).body;
    assert.equal(solved.answer, '11번 정답은 ①이다.');
    assert.equal(solved.readingComplete, true);
    assert.equal(solved.questionExercise, undefined);
    assert.equal(extractions, 1);
    assert.equal((await studyChat(db, 'student', reveal, () => assert.fail('Retry must reuse the saved answer'))).body.answer, solved.answer);
  }
});

test('Korean continue with partial material finishes what is readable without asking for missing questions', async () => {
  for (const mode of ['think', 'solve']) for (const genre of ['문학', '비문학']) {
    const id = crypto.randomUUID();
    const db = studyDatabase(id, [], mode);
    const opening = '[첨부 문제]\n' + JSON.stringify({fileName: '국어 사진.jpg', subject: '국어', genre, intent: 'both',
      allowPartial: true, context: '보이는 첫 문장이다.\n[판독 불가]\n그 뒤의 문장도 보인다.'});
    const result = await studyChat(db, 'student', {id, mode, turnCount: 0, question: opening, requestId: crypto.randomUUID()},
      async (_, {body}) => {
        const {instructions, text} = JSON.parse(body);
        if (text.format.name === 'korean_source_questions') return modelOutput({questions: []});
        assert.match(instructions, /중간이 비어 있어도 그 뒤의 읽을 수 있는 부분/);
        assert.match(instructions, /complete=true로 표시하고 추가 자료를 기다리지 않는다/);
        return modelOutput({reply: '읽을 수 있는 앞뒤 문장을 함께 설명했어요.', check: null, title: '', complete: true});
      });
    assert.match(result.body.answer, /읽을 수 있는 앞뒤 문장/);
    assert.doesNotMatch(result.body.answer, /올려|입력해/);
    assert.equal(result.body.literatureComplete ?? result.body.readingComplete, true);
    assert.equal(result.body.questionExercise, undefined);
  }
});

test('guided literature retries a quote that skips a readable opening before a printed omission', async () => {
  const id = '10000000-0000-4000-8000-000000000071';
  const first = '김달재 씨는 퇴근하기 무섭게 집으로 달려갔다.';
  const later = '그는 반대편을 향해 달려갔다.';
  const context = '[24~27] 다음 글을 읽고 물음에 답하시오.\n[A]' + first + '[/A]\n(중략)\n' + later;
  const question = '[사고 모드 시작]\n' + JSON.stringify({
    fileName: '문학.png', context, subject: '국어', genre: '문학', intent: 'both'
  });
  let calls = 0;
  const result = await studyChat(studyDatabase(id, []), 'student', {
    id, mode: 'think', turnCount: 0, question, requestId: '20000000-0000-4000-8000-000000000071'
  }, async (_, options) => {
    const quote = ++calls === 1 ? later : first;
    if (calls === 2) assert.match(JSON.parse(options.body).instructions, /중략 뒤로 건너뛰지 않는다/);
    return modelOutput({reply: '① “' + quote + '”\n\n---\n\n인물의 움직임을 살핀다.',
      title: '인물의 행동', summary: '', complete: false, check: null});
  });
  assert.equal(calls, 2);
  assert.ok(result.body.answer.includes(first));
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
    assert.match(payload.instructions, /현대소설·고전소설·수필에서 번호 하나는.*원문 대목 전체/);
    assert.match(payload.instructions, /첫 답변.*작품 전체의 흐름/);
    assert.match(payload.instructions, /원문과 해설 사이에 빈 줄로 둘러싼 단독 줄 ---/);
    assert.match(payload.instructions, /번호 하나당 보통 2~3문장/);
    assert.match(payload.instructions, /고전소설에서 같은 인물이.*두 호칭을 직접 연결/);
    assert.match(payload.instructions, /시와 고전시가는 화자가 지금 무엇을 하는지/);
    assert.match(payload.instructions, /소설은 장면의 사건·인물의 행동·관계에서/);
    assert.match(payload.instructions, /짧은 원문 표현을 그대로 인용/);
    assert.match(payload.instructions, /설명 뒤 한 줄을 비우고 \*\*해야 하는 생각\*\*.*각 번호마다/);
    return modelOutput({reply: '첫 문단 해설', summary: '창문 너머로 바다가 보여요.', title: '창문 너머의 바다', complete: false, check});
  });
  const publicCheck = {question: check.question, choices: check.choices};
  assert.deepEqual(first.body.readingCheck, publicCheck);
  assert.match(first.body.answer, /\*\*정리\.\*\* 창문 너머로 바다가 보여요\.$/);

  const wrong = await studyChat(db, 'student', request(1, '1번'), () => assert.fail('Wrong choices reuse the stored hint.'));
  assert.equal(wrong.body.answer, check.hint);
  assert.deepEqual(wrong.body.readingCheck, publicCheck);

  let attempts = 0;
  const next = await studyChat(db, 'student', request(2, '2번'), async (_, options) => {
    const payload = JSON.parse(options.body);
    assert.match(payload.instructions, /정답을 선택했다.*그 다음 대목 원문과 해설부터/);
    assert.match(payload.instructions, /새 원문 표현을 짚고 앞서 남긴 질문과 연결한다/);
    assert.equal(payload.input[0].content, opening);
    const quote = ++attempts === 1 ? '아이 는 밖으로 나갔다.' : '그는 밖으로 나갔다.';
    return modelOutput({reply: '정답이에요. 같은 근거를 반복합니다.\n\n② ' + quote + '\n\n---\n\n다음 문단 해설\n\n**정리** 인물이 밖으로 나갔다.',
      summary: '인물이 밖으로 나갔다.', title: '', complete: false,
      check: {question: '그는 어디로 갔나요?', choices: ['집', '밖', '바다'], correct: 2, feedback: '밖으로 나갔어요.', hint: '나갔다는 말 앞을 보세요.'}});
  });
  assert.equal(attempts, 2);
  assert.equal(next.body.answer, '맞아요. ' + check.feedback + '\n\n② 그는 밖으로 나갔다.\n\n---\n\n다음 문단 해설\n\n**정리** 인물이 밖으로 나갔다.');
  assert.equal(next.body.readingCheck.question, '그는 어디로 갔나요?');
  assert.deepEqual(next.body.readingCheck.choices, ['집', '바다', '밖']);
  assert.equal(readLiteratureTurn(turns[2].answer).check.correct, 3);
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
    assert.match(payload.instructions, /간단해설 · 문학/);
    assert.match(payload.instructions, /시와 고전시가의 지문 해설은 화자가 처한 상황과 하는 행동을 먼저 밝힌다/);
    assert.match(payload.instructions, /그 근거를 인용해 앞 질문과 연결한다/);
    return Response.json({status: 'completed', output: [{type: 'message',
      content: [{type: 'output_text', text: '창문 너머로 보이는 풍경을 묘사한 장면이에요.'}]}]});
  });
  assert.deepEqual(result.body, {position: 2, question: request.question, answer: '창문 너머로 보이는 풍경을 묘사한 장면이에요.'});
});

test('a prepared literature continuation stays private and is reused after a wrong choice', async t => {
  const previousSecret = process.env.BETTER_AUTH_SECRET;
  process.env.BETTER_AUTH_SECRET = 'test-key-for-private-literature-continuations';
  t.after(() => {
    if (previousSecret === undefined) delete process.env.BETTER_AUTH_SECRET;
    else process.env.BETTER_AUTH_SECRET = previousSecret;
  });
  const id = crypto.randomUUID();
  const opening = '[사고 모드 시작]\n' + JSON.stringify({
    fileName: '문학.txt', context: '창문 너머로 바다가 보였다.\n\n그는 밖으로 나갔다.',
    subject: '국어', genre: '문학', intent: 'passage'
  });
  const check = {question: '무엇이 보였나요?', choices: ['숲', '바다', '길'], correct: 2,
    feedback: '창문 너머로 바다가 보인다.', hint: '창문 너머에 무엇이 보이는지 다시 읽어 보세요.'};
  const checkId = crypto.randomUUID();
  const turns = [{position: 1, question: opening, title: '창문 너머',
    answer: storeLiteratureTurn({reply: '창문 너머를 살핀다.', title: '', complete: false, check, checkId})}];
  const db = studyDatabase(id, turns);
  const choice = question => ({id, mode: 'think', turnCount: turns.length, question, requestId: crypto.randomUUID()});
  const noModel = () => assert.fail('The current check or prepared continuation should be reused.');

  const prepared = await studyChat(db, 'student', {id, mode: 'think', turnCount: 1, action: 'prepare-literature'},
    async (_, {body}) => {
      const request = JSON.parse(body);
      assert.equal(request.input.at(-1).content, '2번');
      assert.match(request.instructions, /정답을 선택했다.*그 다음 대목 원문과 해설부터/);
      return modelOutput({reply: '② 그는 밖으로 나갔다.\n\n---\n\n인물이 밖으로 나간다.',
        title: '', summary: '', complete: true, check: null});
    });
  assert.equal(prepared.status, 200);
  assert.match(prepared.body.literatureContinuation, /^[\w-]+$/u);
  assert.doesNotMatch(JSON.stringify(prepared.body), /밖으로 나갔다/);
  assert.equal(turns.length, 1);

  const early = choice('2번');
  assert.deepEqual(await studyChat(db, 'student',
    {...early, waitForLiterature: true}, noModel), {status: 202, body: {awaitingLiterature: true}});
  assert.equal(turns.length, 1);
  const wrong = await studyChat(db, 'student',
    {...choice('1번'), waitForLiterature: true, ...prepared.body}, noModel);
  assert.equal(wrong.body.answer, check.hint);
  assert.equal(wrong.body.readingCheckId, checkId);
  const next = await studyChat(db, 'student', {...choice('2번'), ...prepared.body}, noModel);
  assert.equal(next.status, 200);
  assert.match(next.body.answer, /창문 너머로 바다가 보인다\.[\s\S]+그는 밖으로 나갔다\./u);
  assert.equal(next.body.literatureComplete, true);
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

test('a direct area problem keeps one goal and revises a superficial prompt before displaying it', async () => {
  const source = '7. 두 곡선 y=x²+3, y=−x²/5+3과 직선 x=2로 둘러싸인 부분의 넓이는? [3점]';
  const content = '[사고 모드 시작]\n' + JSON.stringify({subject: '수학', fileName: '7.png',
    context: source, response: '처음부터 모르겠어요'});
  const steps = [{cue: '두 함수 모두 같은 x에서 높이를 준다', decision: '세로로 잘라 넓이를 생각한다',
    reason: '두 높이의 차로 조각의 길이를 바로 알 수 있다', check: '세로 길이와 정적분을 연결할 수 있음'}];
  const weak = '위 함수에서 아래 함수를 빼고 적분해요. 0부터 2까지 어떤 식을 적분할까요?';
  const focused = '**처음 문제를 보고 해야 하는 생각**\n\n넓이를 구할 때는 어느 방향으로 잘라야 조각의 길이를 바로 알 수 있을지 생각해 보세요. ' +
    '여기서는 x를 하나 정하면 두 높이가 동시에 나와요. 그래서 세로로 자르면 두 높이의 차가 조각의 길이예요. 이 길이를 적분한다는 생각으로 직접 풀어 보세요.';
  const calls = [];
  const turn = await askTutor(chatInput({mode: 'think', messages: [{role: 'user', content}]}), null, async (_, {body}) => {
    const {text, instructions, input} = JSON.parse(body);
    const name = text.format.name;
    calls.push(name);
    if (name === 'deep_study_turn') {
      assert.match(instructions, /한 원리로 식을 세우고 그대로 계산하면 한 단계/);
      assert.deepEqual(text.format.schema.properties.plan.anyOf[0].properties.steps.items.required,
        ['cue', 'decision', 'reason', 'check']);
      assert.doesNotMatch(instructions, /물음표로 끝|구체적인 질문 하나로 끝/);
      assert.doesNotMatch(instructions, /적분식 세우기와 계산을 다른 단계/);
      return modelOutput({...guide, plan: {...plan, problem: source, steps, alternative: null},
        step: 1, reply: weak, calculation: null, problemUpdate: null});
    }
    const review = JSON.parse(input[0].content);
    assert.equal(review.problem, source);
    assert.deepEqual(review.guidance.steps, steps);
    if (name === 'study_progress_rewrite') {
      assert.match(instructions, /처음부터 끝까지 존댓말로 통일/);
      assert.match(instructions, /계산 빈칸이나 형식적인 질문을 걷어/);
      assert.equal(review.draft, weak);
      return modelOutput({reply: '**① 넓이 구하기**\n\n' + focused, step: 1, hintLevel: 1});
    }
    assert.equal(name, 'study_reply_review');
    assert.match(instructions, /질문 없이 끝나도 ok/);
    assert.ok(text.format.schema.properties.progress.enum.includes('mechanical'));
    return modelOutput({allowed: true, relation: 'aligned', progress: review.draft === weak ? 'mechanical' : 'ok'});
  });
  assert.deepEqual(calls, ['deep_study_turn', 'study_reply_review', 'study_progress_rewrite', 'study_reply_review']);
  const saved = readTutorAnswer(turn.stored);
  assert.equal(saved.answer, focused);
  assert.deepEqual(saved.state.plan.steps, steps);
});

test('an area problem that changes sign keeps the decision about splitting the interval', async () => {
  const source = '구간 [−1,1]에서 두 그래프 y=x와 y=−x 사이의 넓이를 구하시오.';
  const steps = [
    {cue: '두 직선이 교차함', decision: '두 높이의 차의 부호를 살핀다', reason: '길이는 음수가 될 수 없다', check: '부호가 달라지는 곳을 파악함'},
    {cue: '좌우가 대칭', decision: '절반의 넓이를 두 배로 계산', reason: '좌우의 길이가 같음', check: '대칭의 근거를 설명함'}
  ];
  const reply = '두 직선이 교차하면 높이의 차는 부호가 바뀌지만, 넓이는 양쪽 모두 더해야 해요. 한 번에 두 식의 차를 적분하면 어떤 문제가 생길까요?';
  const send = conversation(source);
  const first = await send('처음부터 모르겠어요', {plan: {...plan, problem: source, steps, alternative: null}, step: 1, reply},
    ({instructions}) => assert.match(instructions, /경계가 바뀌거나 대칭성/));
  assert.equal(first.answer, reply);
  assert.deepEqual(first.state.plan.steps, steps);
  const explanation = '맞아요. 원점에서 같은 거리만큼 떨어진 두 위치의 세로 길이가 같으니 오른쪽 넓이만 구해서 두 배로 해도 돼요.';
  const second = await send('양쪽이 대칭이니까 오른쪽만 구해도 되지 않나요?', {step: 2, reply: explanation},
    payload => {
      assert.ok(payload.input.some(message => message.content.includes(steps[1].reason)));
      assert.match(payload.instructions, /다른 타당한 방법도 받아들인다/);
    });
  assert.equal(second.answer, explanation);
  assert.equal(second.state.step, 2);
});

test('a non-calculus idea can stand on its own and later hints build on it without demanding a number', async () => {
  const source = '서로 다른 주사위 두 개를 던질 때 적어도 한 개가 6일 확률을 구하시오.';
  const insight = {cue: '적어도 한 개', decision: '반대 사건을 먼저 생각하기',
    reason: '어느 쪽에도 6이 없는 경우는 한 조건으로 표현된다', check: '반대 사건이 정확히 모든 실패를 포함함'};
  const strategy = {problem: source, method: '여사건', reason: insight.reason, alternative: null, steps: [insight]};
  const send = conversation(source);
  const first = await send('처음부터 모르겠어요', {step: 1, plan: strategy,
    reply: '‘적어도 한 개’라는 표현을 보면 반대로 실패하는 경우가 더 간단한지 살펴보세요. 여기서는 두 주사위가 모두 6을 피하는 경우만 제외하면 돼요.'});
  assert.equal(first.state.status, 'guide');
  assert.doesNotMatch(first.answer, /[?？]|cue|decision|11\/36/);
  const hint = await send('그냥 한 개씩 더하면 왜 안 돼요?', {step: 1, hintLevel: 2,
    reply: '첫째가 6인 경우와 둘째가 6인 경우를 더하면 두 주사위가 모두 6인 경우를 두 번 세게 돼요. 이 중복을 한 번 빼 주면 그 방법도 쓸 수 있어요.'},
    ({input}) => assert.ok(input.some(message => message.content.includes(insight.decision))));
  assert.equal(hint.state.hintLevel, 2);
  assert.deepEqual(hint.state.plan, strategy);
  assert.match(hint.answer, /두 번/);
  assert.doesNotMatch(hint.answer, /처음 문제를 보고|[?？]/);
});

test('photo questions retain the selected steps across replies, history, and request retries', async () => {
  const id = '10000000-0000-4000-8000-000000000001';
  const turns = [];
  const db = studyDatabase(id, turns);
  const opening = '[사고 모드 시작]\n' + JSON.stringify({
    fileName: '적분.png',
    context: 'y=x²와 y=2x로 둘러싸인 부분의 넓이를 구하여라.',
    response: '교점의 x좌표는 0과 2예요. 교점 사이에서 뭘 적분하나요?'
  });
  const request = (turnCount, question) => ({id, mode: 'think', turnCount, question,
    requestId: '20000000-0000-4000-8000-00000000000' + (turnCount + 1)});
  const model = (result, check) => async (_, options) => {
    const payload = JSON.parse(options.body);
    assert.equal(payload.text.format.type, 'json_schema');
    assert.equal(payload.text.format.strict, true);
    assert.equal(payload.store, false);
    if (payload.text.format.name === 'study_turn_meaning') return modelOutput({ambiguous: false, text: '직전 안내에 대한 질문'});
    if (payload.text.format.name === 'study_reply_review') return modelOutput({allowed: true});
    check(payload);
    return modelOutput({...result, calculation: null});
  };

  const openingReply = '**① 교점 구하기 — 완료**\n\n두 그래프가 만나는 곳에서 적분 구간 \\([0,2]\\)를 정했어요.\n\n' +
    '**② 위아래 함수 정하기**\n\n세로 길이를 쓰려면 어느 그래프가 위인지 알아야 해요. 구간 안의 \\(x=1\\)에서 어느 함숫값이 더 클까요?';
  const first = await studyChat(db, 'student', request(0, opening), model({...guide, reply: openingReply}, payload => {
    assert.deepEqual(payload.input, [{role: 'user', content: opening}]);
    assert.match(payload.instructions, /처음부터 모르겠다고 하면.*목표와 접근법/);
    assert.match(payload.instructions, /steps에는 풀이에서 필요한 판단/);
    assert.match(payload.instructions, /짧은 수, 기호, 중간 식/);
    assert.match(payload.instructions, /유효한 다른 풀이가 있으면 alternative/);
    assert.match(payload.instructions, /주어진 식에서 바로 읽을 수 있을지/);
    assert.match(payload.instructions, /실제로 확인된 이전 단계/);
    assert.match(payload.instructions, /단계 번호나 내부 항목 이름을 나열하지 않는다/);
  }));
  assert.equal(first.status, 200);
  assert.equal(first.body.answer, openingReply);
  assert.deepEqual(readTutorAnswer(turns[0].answer).state.plan, plan);
  assert.equal(turns[0].title, guide.title);

  const moreHelp = '그런가요? 잘 모르겠어요.';
  const second = await studyChat(db, 'student', request(1, moreHelp),
    model({...guide, plan: null, hintLevel: 2, reply: '포물선에 x=1을 대입하면 x²=1이에요. 직선에 x=1을 대입하면 얼마일까요?', title: ''}, payload => {
      assert.equal(payload.input[1].content, first.body.answer);
      assert.match(payload.input.at(-2).content, /"problem":"y=x²와 y=2x/);
      assert.match(payload.input.at(-2).content, /"step":2,"hintLevel":1/);
      assert.equal(payload.input.at(-1).content, moreHelp);
      assert.match(payload.instructions, /직전 힌트보다 구체적인 식이나 예시/);
    }));
  assert.match(second.body.answer, /x²=1/);
  assert.doesNotMatch(second.body.answer, /단계|풀이 방향/);
  assert.equal(readTutorAnswer(turns[1].answer).state.hintLevel, 2);
  assert.equal(readTutorAnswer(turns[1].answer).state.step, 2);

  const nextQuestion = '그 사이에서는 직선이 위네요. 그럼 적분식은 어떻게 쓰나요?';
  const nextReply = '**② 위아래 함수 정하기 — 완료**\n\n직선이 위에 있으니 세로 길이는 \\(2x-x^2\\)예요.\n\n' +
    '**③ 넓이 계산하기**\n\n이 세로 길이를 두 교점 사이에서 더하면 넓이가 돼요. 어떤 정적분으로 쓸 수 있을까요?';
  const confirmed = await studyChat(db, 'student', request(2, nextQuestion),
    model({...guide, plan: null, step: 3, reply: nextReply, title: ''}, payload => {
      assert.match(payload.input.at(-2).content, /"step":2,"hintLevel":2/);
      assert.equal(payload.input.at(-1).content, nextQuestion);
      assert.match(payload.instructions, /직접 물어본 개념, 식, 계산/);
    }));
  assert.equal(confirmed.body.answer, nextReply);
  assert.equal(readTutorAnswer(turns[2].answer).state.hintLevel, 1);
  assert.equal(readTutorAnswer(turns[2].answer).state.step, 3);

  // Older records can prefix the student-facing reply with a generated method overview.
  const archived = [
    '풀이 방향 · ' + plan.method, plan.reason,
    '다른 풀이 · ' + plan.alternative.method,
    'x를 y에 대한 식으로 풀어 가로 띠의 왼쪽과 오른쪽 경계를 정해요. ' + plan.alternative.tradeoff,
    '', openingReply
  ].join('\n');
  turns[0].answer = turns[0].answer.replace(JSON.stringify(openingReply), JSON.stringify(archived));
  const saved = await studyThread(db, 'student', id);
  assert.equal(saved.body.turns[0].answer, openingReply);
  assert.equal(saved.body.turns[2].answer, confirmed.body.answer);
  const firstRetry = await studyChat(db, 'student', request(0, opening), () => assert.fail('retry must reuse the stored answer'));
  assert.deepEqual(firstRetry, first);
  const retry = await studyChat(db, 'student', request(1, moreHelp), () => assert.fail('retry must reuse the stored answer'));
  assert.deepEqual(retry, second);
});

const cubicProblem = String.raw`22. 최고차항의 계수가 \(\frac{1}{2}\)인 삼차함수 \(f(x)\)와 실수 \(t\)에 대하여 방정식 \(f'(x)=0\)이 닫힌구간 \([t,t+2]\)에서 갖는 실근의 개수를 \(g(t)\)라 할 때, 함수 \(g(t)\)는 다음 조건을 만족시킨다.
(가) 모든 실수 \(a\)에 대하여 \(\lim_{t\to a^+}g(t)+\lim_{t\to a^-}g(t)\le2\)이다.
(나) \(g(f(1))=g(f(4))=2,\quad g(f(0))=1\)
\(f(5)\)의 값을 구하시오. [4점]`;


test('candidate counts and the selected root are verified separately before moving to the final integral', async () => {
  const prompt = String.raw`④ 상수항 결정 후 조건으로 후보 가리기
\(\alpha=1\)일 때와 \(\alpha=2\)일 때 중 어느 쪽이 \(g(f(0))=1\)을 만족하나요? 각 구간에 근이 몇 개 들어갈까요?`;
  const answer = 'α=1이면 1개, α=2이면 0개라서 α=1이에요.';
  const problem = checkedStudyProblem(cubicProblem);
  assert.ok(verifiedRootSelection(problem, prompt, answer));
  for (const wrong of [answer.replace('0개', '1개'), answer.replace('α=2', 'α=1'),
    answer.replace('1이에요', '2이에요'), answer.replace('α=1이면', 'β=1이면'), answer + ' 정답은요?']) {
    assert.equal(verifiedRootSelection(problem, prompt, wrong), false);
  }
  assert.equal(verifiedRootSelection(problem, '방정식의 근은 몇 개인가요?', answer), false);
  const send = conversation(cubicProblem);
  const stages = ['근의 뜻', '간격 정하기', '후보 찾기', '후보 가리기'].map(title => ({...plan.steps[0], title}));
  const initial = await send('후보를 어떻게 가리죠?', {plan: {...plan, problem: cubicProblem, steps: stages}, step: 4, reply: prompt});
  const next = await send(answer, {}, () => assert.fail('No model verdict needed'));
  assert.equal(initial.state.plan.steps.length, 4);
  assert.equal(next.state.plan.steps.length, 5);
  assert.equal(next.state.step, 5);
  assert.match(next.answer, /출발값에 그동안의 변화량/);
  assert.match(next.state.plan.steps[4].reason, /적분상수/);
  assert.ok(next.answer.includes('도함수를 적분하면 두 함숫값의 차'));
  assert.doesNotMatch(next.answer, /한 줄|보여 줄래요|④|⑤|=9|얼마일까요/);
});

test('a derivative hint that switches notation is revised using the original function', async () => {
  const corrected = String.raw`\(f\)를 미분하면 \(f'\)이므로 \(\int_1^5 f'(x)\,dx=f(5)-f(1)\)이에요. \(f(1)=1\)을 넣으면 어떤 식이 될까요?`;
  const send = conversation(cubicProblem, () => ({step: 3, hintLevel: 2, reply: corrected}));
  const draft = String.raw`\(F(5)-F(1)\)을 계산해 볼까요?`;
  const result = await send('식으로 쓰기 복잡해요', {step: 3, reply: draft},
    payload => assert.match(payload.instructions, /f\(x\)=F\(x\)\+C/));
  assert.equal(result.answer, corrected);
  assert.equal(result.state.step, 3);
});

test('the primitive difference is one intermediate quantity and the verified final value ends the lesson', async () => {
  const send = conversation(cubicProblem);
  await send('F가 아니라 f 아닌가?', {step: 3, reply:
    '원시함수는 적분상수만큼 차이가 나요. f(5)-f(1)=F(5)-F(1)이에요. 앞서 구한 식을 써서 F(5)-F(1)을 계산해 볼까요?'});
  const unexpected = () => assert.fail('The question identifies the quantity already');
  const wrong = await send('103', {}, unexpected);
  assert.match(wrong.answer, /맞지 않아요/);
  const hint = await send('7', {}, unexpected);
  assert.ok(hint.answer.includes('f(5)=10+C'));
  assert.ok(hint.answer.includes('f(1)=2+C'));
  const difference = await send('8', {}, unexpected);
  assert.equal(difference.state.status, 'guide');
  assert.ok(difference.answer.includes('f(5)-f(1)=8'));
  assert.doesNotMatch(difference.answer, /어느|=9/);
  const retry = await send('8', {}, unexpected);
  assert.equal(retry.state.askedValue, 'final');
  assert.doesNotMatch(retry.answer, /정답|=9/);
  const final = await send('9', {}, unexpected);
  assert.equal(final.state.status, 'complete');
  assert.equal(final.state.hintLevel, 0);
  assert.match(final.answer, /정답.*f\(5\)=9/);
  assert.doesNotMatch(final.answer, /[?？]/);
});

test('change hints start fresh after root selection and concept questions keep the lesson complete', async () => {
  const send = conversation(cubicProblem);
  await send('여기서 막혀요', {step: 3, hintLevel: 3, reply: '이제 어떤 값을 구할까요?'});
  const wrong = await send('f(5)-f(1)=103? f′의 원시함수 F를 쓰면 F(5)-F(1)과 같아?', {
    calculation: {kind: 'check', target: 'function-change', values: ['103']}
  });
  assert.ok(wrong.answer.includes('f(x)=F(x)+C'));
  assert.ok(wrong.answer.includes('f(5)-f(1)=F(5)-F(1)'));
  const hint = await send('7');
  assert.notEqual(hint.answer, wrong.answer);
  assert.ok(hint.answer.includes('f(5)=10+C'));
  assert.ok((await send('6')).answer.includes('(10+C)-(2+C)'));
  await send('8');
  const final = await send('9');
  const reply = '두 함수의 도함수가 같으므로 적분상수만큼 차이가 날 수 있어요.';
  for (const status of ['complete', 'guide', 'aside']) {
    const explanation = await send('F와 f가 같은 함수야?', {status, reply},
      payload => assert.match(payload.instructions, /이미 풀이를 마쳤다/), review => review.completed);
    assert.deepEqual(explanation.state, final.state);
    assert.equal(explanation.answer, reply);
  }
});

test('an earlier number is recovered when the student clarifies equivalent function differences', async () => {
  for (const notation of ['F5-F1', 'f5-f1']) {
    const send = conversation(cubicProblem);
    await send('다음은요?', {step: 3, reply: 'f(x)=F(x)+C이고 적분상수가 사라져 f(5)-f(1)=F(5)-F(1)이에요. 계산했나요?'});
    await send('8', {status: 'disambiguate', reply: '8은 f(5)-f(1)과 F(5)-F(1) 중 어느 값인가요?'});
    const change = await send(notation, {}, () => assert.fail('No repeated clarification'));
    assert.ok(change.answer.includes('f(5)-f(1)=8'));
    assert.equal(change.state.askedValue, 'final');
  }
});

test('a checked final answer completes the problem only when the review confirms the target', async () => {
  const send = conversation(cubicProblem);
  const original = await send('어떻게 푸나요?', {reply: '적분한 값은 얼마일까요?'});
  const draft = {calculation: {kind: 'check', target: 'final', values: ['9']}};
  const ambiguous = await send('9', draft, undefined, () => ({allowed: true, relation: 'wrong_target'}));
  assert.deepEqual(ambiguous.state, original.state);
  assert.doesNotMatch(ambiguous.answer, /정답|=9/);
  for (const question of ['F(5)-F(1)=8 f(5)=9', '9가 정답아니야? 뭘구하라는거야']) {
    const final = await send(question, draft);
    assert.equal(final.state.status, 'complete');
    assert.equal(final.state.step, plan.steps.length);
    assert.match(final.answer, /정답.*f\(5\)=9/);
    assert.doesNotMatch(final.answer, /[?？]/);
  }
});

test('a verified answer advances even if the model asks for the same work again', async () => {
  const next = '이제 위끝을 원시함수에 대입하면 얼마일까요?';
  const send = conversation('정적분 ∫₀² (3x²+2x+1) dx의 값을 구하시오.', ({verification}) => {
    assert.equal(verification.outcome, 'correct');
    return {step: 2, hintLevel: 1, reply: next};
  });
  await send('도와주세요', {step: 1, reply: '적분 구간의 위끝은 얼마일까요?'});
  const result = await send('2', {calculation: {kind: 'check', target: 'upper-bound', values: ['2']}},
    undefined, undefined, () => ({step: 1, hintLevel: 2, reply: '그 값을 구할 때 쓴 식을 한 줄만 보여 줄래요?'}));
  assert.equal(result.answer, next);
  assert.equal(result.state.step, 2);
});

test('stage titles follow saved step numbers and are omitted for same-step hints', async () => {
  const send = conversation('정적분 ∫₀² (3x²+2x+1) dx의 값을 구하시오.');
  await send('도와주세요', {step: 1, reply: '**① 적분 구간 찾기**\n\n위끝은 얼마일까요?'});
  const next = await send('2', {calculation: {kind: 'check', target: 'upper-bound', values: ['2']}},
    undefined, undefined, () => ({step: 2, hintLevel: 1, reply: '**① 원시함수 구하기**\n\n무엇을 미분하면 이 식이 될까요?'}));
  assert.match(next.answer, /^\*\*② 원시함수 구하기/);
  const hint = await send('힌트', {step: 2, reply: '② 원시함수 구하기. 차수를 하나 올리면 몇 차일까요?'});
  assert.equal(hint.answer, '차수를 하나 올리면 몇 차일까요?');
  const options = '① 양수\n② 음수\n어느 쪽일까요?';
  assert.equal((await send('부호는요?', {step: 2, reply: options})).answer, options);
});

test('transient model failures and invalid stages retry privately and store only one reviewed turn', async () => {
  for (const failure of ['network', 'upstream', 'timeout', 'invalidStep', 'review']) {
    const turns = [];
    const id = crypto.randomUUID();
    const db = studyDatabase(id, turns);
    let drafts = 0, reviews = 0;
    const request = {id, mode: 'think', requestId: crypto.randomUUID(), question: 'x+2=5를 풀고 싶어요', turnCount: 0};
    const result = await studyChat(db, 'student', request, async (_, {body}) => {
      const name = JSON.parse(body).text.format.name;
      assert.equal(turns.length, 0);
      if (name === 'study_reply_review') {
        if (++reviews === 1 && failure === 'review') return new Response('', {status: 502});
        return modelOutput({relation: 'aligned', allowed: true, progress: 'ok'});
      }
      assert.equal(name, 'deep_study_turn');
      if (++drafts === 1) {
        if (failure === 'network') throw new TypeError('fetch failed');
        if (failure === 'upstream') return new Response('', {status: 503});
        if (failure === 'timeout') throw new DOMException('timeout', 'TimeoutError');
        if (failure === 'invalidStep') return modelOutput({...guide, step: 5});
      }
      return modelOutput(guide);
    });
    assert.equal(result.status, 200);
    assert.equal(drafts, failure === 'review' ? 1 : 2);
    assert.equal(reviews, failure === 'review' ? 2 : 1);
    assert.equal(turns.length, 1);
    await studyChat(db, 'student', request, () => assert.fail('Duplicate request must reuse the saved turn'));
    assert.equal(turns.length, 1);
  }
});

test('persistent tutor failures have a bounded retry and do not save a fabricated question', async () => {
  for (const [status, expectedCalls] of [[503, 2], [401, 1], [400, 1], [200, 2]]) {
    const turns = [];
    const id = crypto.randomUUID();
    let calls = 0;
    const run = studyChat(studyDatabase(id, turns), 'student',
      {id, mode: 'think', requestId: crypto.randomUUID(), question: '처음부터 모르겠어요', turnCount: 0}, async () => {
        calls++;
        return status === 200 ? modelOutput({...guide, step: 10}) : new Response('', {status});
      });
    await assert.rejects(run, error => {
      const failure = tutorFailure(error);
      if (status === 200) assert.equal(failure.status, 502);
      if (status === 503) assert.match(failure.error, /응답이 지연/);
      return true;
    });
    assert.equal(calls, expectedCalls);
    assert.equal(turns.length, 0);
  }
});

test('photo area problems verify intersections and integrate the positive difference in either order', () => {
  for (const source of ['1. 곡선 y = x²과 직선 y = 2x + 3으로 둘러싸인 부분의 넓이를 구하시오.',
    '직선 y=2x+3과 포물선 y=x^{2}으로 둘러싸인 부분의 넓이를 구하여라.']) {
    const problem = checkedStudyProblem(source);
    assert.equal(problem.answer, '32/3');
    assert.equal(verifySubmittedValues(problem, 'x=-1, 3', {target: 'equation-root', values: ['-1', '3']}).outcome, 'correct');
    assert.equal(verifySubmittedValues(problem, '넓이 -32/3', {target: 'final', values: ['-32/3']}).outcome, 'incorrect');
    const draft = JSON.stringify({...guide, status: 'complete', calculation: {kind: 'solution'}, reply: '오답'});
    assert.equal(tutorResponse(draft, null, {source}, false), null);
    const {solution} = tutorResponse(draft, null, {source}, true);
    const {answer, state} = readTutorAnswer(confirmedSolutionTurn(solution).stored);
    assert.equal(state.status, 'complete');
    assert.ok(answer.includes('\\int_{-1}^{3}'));
    assert.ok(answer.includes('\\frac{32}{3}'));
    assert.doesNotMatch(answer, /오답/);
  }
  assert.equal(checkedStudyProblem('y=x²과 y=0으로 둘러싸인 부분의 넓이를 구하시오.'), null);
  assert.equal(checkedStudyProblem('y=x²과 y=2x, x=1로 둘러싸인 부분의 넓이를 구하시오.'), null);
});

test('only approved requests outside the exact solver use a fresh solution from the corrected source', async () => {
  const source = '반지름이 3인 원의 넓이를 구하시오.';
  const previous = {...guide, plan: {...plan, problem: source}, problemSource: true, revised: 1};
  for (const mode of ['denied', 'complete', 'clarify']) {
    const latest = mode === 'denied' ? '정답 말고 힌트만 주세요.' : '정답과 풀이를 알려 주세요.';
    const input = chatInput({mode: 'think', messages: [
      {role: 'user', content: '이전 문제'}, {role: 'assistant', content: '예전 힌트'},
      {role: 'user', content: source}, {role: 'assistant', content: '반지름을 확인해 보세요.'},
      {role: 'user', content: latest}
    ]});
    let drafts = 0, solutions = 0;
    const turn = await askTutor(input, previous, async (_, {body}) => {
      const request = JSON.parse(body);
      switch (request.text.format.name) {
        case 'study_turn_meaning': return modelOutput({ambiguous: false, text: latest});
        case 'deep_study_turn':
          if (!drafts++) return Response.json({status: 'completed', output: [{type: 'message',
            content: [{type: 'output_text', text: '[검산 요청]\n{}'}]}]});
          return modelOutput({...guide, plan: null, status: 'complete', calculation: {kind: 'solution'}, reply: '오답'});
        case 'study_solution_approval': return modelOutput({allowed: mode !== 'denied'});
        case 'study_solution_comparison': return modelOutput({consistent: true});
        case 'study_independent_solution':
        case 'study_general_solution':
          if (request.text.format.name === 'study_general_solution') solutions++;
          assert.deepEqual(request.input.map(message => JSON.parse(message.content)), [{source}]);
          if (mode === 'clarify') return modelOutput({explanation: '반지름이 얼마인가요?', finalAnswer: null});
          return modelOutput({explanation: '반지름의 제곱에 원주율을 곱해요.',
            finalAnswer: solutions === 1 ? '\\(\\badCommand\\)' : '\\(9\\pi\\)'});
        default: assert.fail(request.text.format.name);
      }
    });
    const {answer, state} = readTutorAnswer(turn.stored);
    assert.doesNotMatch(answer, /오답/);
    assert.equal(solutions, mode === 'denied' ? 0 : mode === 'clarify' ? 1 : 2);
    assert.equal(state.status, mode === 'denied' ? 'guide' : mode);
    if (mode === 'complete') assert.ok(answer.includes('9\\pi'));
    if (mode === 'clarify') assert.equal(state.problemSource, source);
  }
});

test('disagreement discards both solutions and starts over from the original before saving', async () => {
  const area = '곡선 y=x²과 직선 y=2x+3으로 둘러싸인 부분의 넓이를 구하시오.';
  const counting = '5명 중 회장과 부회장을 겸임 없이 한 명씩 뽑는 경우의 수를 구하시오.';
  for (const [source, rounds, decisions, expected] of [
    [counting, [['17', '20'], ['20', '20']], [true], '20'],
    [counting, [['20', '20'], ['20', '20']], [false, true], '20'],
    [counting, [['17', '20'], ['20', '17']], [], null],
    [counting, [['20', '20'], ['20', '20']], [false, false], null],
    [area, [['17', '17'], ['64/6', '\\(\\frac{32}{3}\\)']], [true], '\\frac{32}{3}']
  ]) {
    const id = '10000000-0000-4000-8000-000000000072';
    const turns = [];
    const question = '[사고 모드 시작]\n' + JSON.stringify({context: source, response: '17 같은데 정답과 풀이를 알려줘'});
    const calls = [0, 0];
    let reviews = 0;
    const result = await studyChat(studyDatabase(id, turns), 'student', {id, question, mode: 'think',
      turnCount: 0, requestId: '20000000-0000-4000-8000-000000000072'}, async (_, {body}) => {
      assert.equal(turns.length, 0);
      const request = JSON.parse(body);
      const schema = request.text.format.name;
      if (schema === 'deep_study_turn') return modelOutput({...guide, status: 'complete', calculation: {kind: 'solution'}});
      if (schema === 'study_solution_approval') return modelOutput({allowed: true, answerOnly: false});
      if (schema === 'study_solution_comparison') {
        const data = JSON.parse(request.input[0].content);
        assert.equal(data.source, source);
        assert.equal(data.first.finalAnswer, rounds[calls[0] - 1][0]);
        assert.equal(data.second.finalAnswer, rounds[calls[1] - 1][1]);
        return modelOutput({consistent: decisions[reviews++]});
      }
      const index = ['study_general_solution', 'study_independent_solution'].indexOf(schema);
      assert.notEqual(index, -1);
      const attempt = calls[index]++;
      assert.deepEqual(request.input, [{role: 'user', content: JSON.stringify({source})}]);
      assert.equal(request.instructions.includes('원문을 처음부터 다시'), attempt === 1);
      return modelOutput({explanation: attempt ? '새 계산' : '폐기할 계산', finalAnswer: rounds[attempt][index]});
    });
    assert.equal(result.status, 200);
    assert.deepEqual(calls, [2, 2]);
    assert.equal(reviews, decisions.length);
    assert.equal(turns.length, 1);
    const {answer, state} = readTutorAnswer(turns[0].answer);
    assert.doesNotMatch(answer, /폐기할 계산|17/);
    if (expected) {
      assert.equal(state.status, 'complete');
      assert.ok(answer.includes(expected));
    } else {
      assert.equal(state.status, 'clarify');
      assert.equal(state.problemSource, source);
      assert.match(answer, /정답을 확정할 수 없/);
      assert.doesNotMatch(answer, /20|새 계산/);
    }
  }
});

test('only an independently approved solution is returned and saved', async () => {
  const id = '10000000-0000-4000-8000-000000000002';
  const turns = [];
  const db = studyDatabase(id, turns);
  const opening = '[사고 모드 시작]\n' + JSON.stringify({fileName: '22.png', context: cubicProblem, response: '처음부터 모르겠어요'});
  async function send(question, draft, allowed, reviewAllowed) {
    const turnCount = turns.length;
    const requestId = '30000000-0000-4000-8000-00000000000' + (turnCount + 1);
    const calls = [];
    const result = await studyChat(db, 'student', {id, mode: 'think', turnCount, question, requestId}, async (_, options) => {
      const payload = JSON.parse(options.body);
      const schema = payload.text.format.name;
      calls.push(schema);
      assert.equal(turns.length, turnCount);
      if (schema === 'study_turn_meaning') return modelOutput({ambiguous: false, text: '직전 풀이에 대한 요청'});
      if (schema === 'study_solution_approval') {
        assert.equal(payload.input.at(-1).content, question);
        assert.match(payload.instructions, /힌트 요청, 공개를 원하지 않는 표현/);
        return modelOutput({allowed});
      }
      if (schema === 'study_general_solution' || schema === 'study_independent_solution') {
        assert.deepEqual(JSON.parse(payload.input[0].content), {source: cubicProblem.replaceAll('\n', ' ')});
        return modelOutput({explanation: '조건을 대입한 결과', finalAnswer: '9'});
      }
      if (schema === 'study_solution_comparison') {
        assert.match(JSON.parse(payload.input[0].content).exactReply, /f\(5\)=9/u);
        return modelOutput({consistent: true});
      }
      if (schema === 'study_reply_review') return modelOutput({allowed: reviewAllowed, relation: 'aligned'});
      if (schema === 'study_checked_followup') {
        return modelOutput({step: guide.step, hintLevel: 2, reply: '그 값은 조건에 맞지 않아요. 실제로는 f(5)=9예요.'});
      }
      assert.equal(payload.input[0].content, opening);
      assert.equal(payload.input.at(-1).content, question);
      return modelOutput({...guide, problemUpdate: null, calculation: null, ...draft});
    });
    const expectedCalls = turnCount ? ['study_turn_meaning', 'deep_study_turn'] : ['deep_study_turn'];
    if (draft.calculation?.kind === 'solution') expectedCalls.push('study_solution_approval');
    if (allowed && draft.calculation?.kind === 'solution') {
      expectedCalls.push('study_general_solution', 'study_independent_solution', 'study_solution_comparison');
    }
    if (draft.calculation?.kind === 'check') expectedCalls.push('study_checked_followup');
    if (reviewAllowed !== undefined) expectedCalls.push('study_reply_review');
    assert.deepEqual(calls, expectedCalls);
    return result;
  }
  assert.equal((await send(opening, {}, undefined, true)).status, 200);
  const refused = await send('정답은 말하지 말고 방향을 알려 주세요', {
    status: 'complete', step: 3, hintLevel: 0, calculation: {kind: 'solution'}, reply: 'f(5)=9'
  }, false);
  assert.equal(refused.status, 200);
  assert.match(refused.body.answer, /어떤 부분에서 막혔는지/u);
  assert.doesNotMatch(turns[1].answer, /f\(5\)=9/u);
  const leaked = await send('왜 그런가요', {reply: '정답은 9예요.'});
  assert.equal(leaked.status, 200);
  assert.match(leaked.body.answer, /어떤 부분에서 막혔는지/u);
  assert.doesNotMatch(turns[2].answer, /정답은 9예요/u);
  const equationLeak = '적분값이 1이라는 뜻이었다면 실제로는 8이에요. 따라서 \\(f(5)=1+8=9\\)예요.';
  const reviewed = await send('뭘못해', {step: 3, reply: equationLeak}, undefined, false);
  assert.equal(reviewed.status, 200);
  assert.match(reviewed.body.answer, /어떤 부분에서 막혔는지/u);
  assert.equal(readTutorAnswer(turns[3].answer).state.step, guide.step);
  assert.doesNotMatch(turns[3].answer, /f\(5\)=1\+8=9/u);
  const verdict = await send('f(5)는 8인가요?', {
    calculation: {kind: 'check', target: 'final', values: ['8']}, reply: 'f(5)=9'
  }, undefined, false);
  assert.match(verdict.body.answer, /조건을 만족하지 않아요/u);
  assert.doesNotMatch(verdict.body.answer, /9/u);
  const confirmed = await send('전체 해설을 공개해 주세요', {
    status: 'complete', step: 3, hintLevel: 0, calculation: {kind: 'solution'}, reply: 'f(5)=8'
  }, true);
  assert.equal(confirmed.status, 200);
  assert.match(confirmed.body.answer, /f\(5\)=9/u);
  assert.doesNotMatch(confirmed.body.answer, /f\(5\)=8/u);
  assert.equal((await studyThread(db, 'student', id)).body.turns[5].answer, confirmed.body.answer);
});

test('the checker evaluates the target from the supplied original conditions', () => {
  const problem = content => checkedStudyProblem(content);
  const checked = problem(cubicProblem);
  assert.deepEqual(checked.candidates.map(({root, singleCount}) => [root, singleCount]), [['1', 1], ['2', 0]]);
  assert.equal(checked.solution.value, '9');
  assert.equal(problem(cubicProblem.replace('f(5)', 'f(6)')).solution.value, '26');
  const scaled = cubicProblem.replace('{1}{2}', '{1}{8}').replace('[t,t+2]', '[t,t+4]')
    .replace('g(f(4))', 'g(f(8))').replace('g(f(1))', 'g(f(2))').replace('f(5)', 'f(10)');
  assert.deepEqual([problem(scaled).solution.root, problem(scaled).solution.value], ['2', '18']);
  for (const [source, outcome] of [[cubicProblem, 'correct'], [scaled, 'incorrect']]) {
    assert.equal(verifySubmittedValues(problem(source), '2', {target: 'distance-limit', values: ['2']}).outcome, outcome);
  }
  assert.equal(problem(cubicProblem.replace('\\le2', '\\le1')), null);
  assert.equal(tutorResponse(JSON.stringify({...guide, status: 'complete', reply: '정답은 4/3입니다.'}), null), null);
});

test('polynomial checking handles exact fractions, radicals, bounds and unsupported expressions', () => {
  const check = checkedStudyProblem;
  assert.equal(check('x/2=3/4').answer, '3/2');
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
    reply: '어느 식까지 세웠나요?'
  }), clarified.state).stored);
  assert.equal(diagnosed.answer, '어느 식까지 세웠나요?');
  assert.deepEqual(diagnosed.state.plan, plan);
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

test('escaped brackets preserve candidates, decimals and interval boundaries through storage and rendering', () => {
  const reply = '작은 근 후보가 \x1b[1], \x1b[2]로 나왔어요. \x9b1.5]와 구간 \x1b[t,t+2]를 비교해 볼까요?';
  const turn = tutorResponse(JSON.stringify({...guide, reply}), null);
  const {answer} = readTutorAnswer(turn.stored);
  assert.equal(readTutorAnswer(reply).answer, answer);
  assert.equal(turn.review.reply, answer);
  const expressions = [...browserMath.mathParts(answer)].filter(part => part.formula);
  assert.deepEqual(expressions.map(part => part.formula), ['1', '2', '1.5', '[t,t+2]']);
  for (const part of expressions) assert.match(katex.renderToString(part.formula, browserMath.mathOptions(false)), /<math\b/u);
  assert.equal(normalizeTutorMath('\x1b[31m1.5\x1b[0m'), '1.5');
  for (const broken of ['앞에서 정한 를 대입하면', '구간 ,t+2]의 길이', '구간 \x1b[t,t+2']) {
    assert.throws(() => normalizeTutorMath(broken), TutorMathFormatError);
  }
});

test('a missing candidate list is rewritten with the checked values before review and storage', async () => {
  const question = '[사고 모드 시작]\n' + JSON.stringify({context: cubicProblem, response: '1, 2'});
  const input = chatInput({mode: 'think', messages: [{role: 'user', content: question}]});
  const repaired = String.raw`작은 근 후보는 \(\alpha=1\)과 \(\alpha=2\)예요. 첫 후보에서 \(f(0)\)은 얼마일까요?`;
  const calls = [];
  const turn = await askTutor(input, null, async (_, {body}) => {
    const payload = JSON.parse(body);
    const name = payload.text.format.name;
    calls.push(name);
    if (name === 'deep_study_turn') return modelOutput({...guide, plan: {...plan, problem: cubicProblem},
      calculation: {kind: 'check', target: 'root-candidate', values: ['1', '2']}});
    if (name === 'study_checked_followup') {
      return modelOutput({step: 3, hintLevel: 1, reply: '작은 근 후보가 , 로 나왔으니 어느 쪽일까요?'});
    }
    if (name === 'study_math_rewrite') {
      const {verification} = JSON.parse(payload.input.at(-1).content);
      assert.deepEqual(verification.results.map(item => item.literal), ['1', '2']);
      return modelOutput({reply: repaired});
    }
    assert.equal(JSON.parse(payload.input[0].content).draft, repaired);
    return modelOutput({allowed: true, relation: 'aligned', progress: 'ok'});
  });
  assert.deepEqual(calls, ['deep_study_turn', 'study_checked_followup', 'study_math_rewrite', 'study_reply_review']);
  assert.equal(readTutorAnswer(turn.stored).answer, repaired);
});

test('recovered delimiters reach the browser as renderable math, including historical replies', () => {
  const formula = '\\alpha<\\beta';
  const expected = '\\(' + formula + '\\)';
  for (const source of [
    expected, '$' + formula + '$', '[math]' + formula + '[/math]',
    '\x1b[math]' + formula + '\x1b[/math]', '\x9bmath]' + formula + '\x9b/math]',
    'ath]' + formula + 'ath]', '`' + formula + '`'
  ]) {
    const reply = '두 근 ' + source + '를 보세요.';
    const turn = tutorResponse(JSON.stringify({...guide, reply}), null);
    const saved = JSON.parse(turn.stored.slice(turn.stored.indexOf('\n') + 1)).answer;
    assert.equal(saved, '두 근 ' + expected + '를 보세요.');
    assert.equal(turn.review.reply, saved);
    assert.equal(readTutorAnswer(reply).answer, saved);
    const formulas = [...browserMath.mathParts(saved)].filter(part => part.formula);
    assert.deepEqual(formulas.map(part => part.formula), [formula]);
    assert.match(katex.renderToString(formula, browserMath.mathOptions(false)), /<math\b/u);
  }
  const block = '```math\n\\frac{1}{2}\n```';
  assert.equal(normalizeTutorMath(block), '\\[\\frac{1}{2}\\]');
  const reported = '두 근을 ath]\\alpha<\\betaath]라 하면 ath]\\beta-2ath]에서 좌우 극한의 합은 ath]1+2=3ath]이에요.';
  assert.equal(normalizeTutorMath(reported), '두 근을 \\(\\alpha<\\beta\\)라 하면 \\(\\beta-2\\)에서 좌우 극한의 합은 \\(1+2=3\\)이에요.');
  assert.equal(normalizeTutorMath('`g(t)`의 구간 `[t,t+2]`'), '\\(g(t)\\)의 구간 \\([t,t+2]\\)');
  assert.equal(normalizeTutorMath('가격은 $20 입니다.'), '가격은 $20 입니다.');
  for (const malformed of ['ath]\\alpha', '[math]x', '\\(\\frac{1}\\)', '\\(\\unknownCommand{x}\\)',
    '이 값은 \\alpha예요.', '\\(\beta\\)', '\\(\frac{1}{2}\\)', '$x', '$2x', '\\[a\n\n+b\\]']) {
    assert.throws(() => normalizeTutorMath(malformed), TutorMathFormatError, JSON.stringify(malformed));
  }
});

test('unrenderable tutoring replies are rewritten once and reviewed before any database write', async () => {
  const id = '10000000-0000-4000-8000-000000000073';
  const question = '[사고 모드 시작]\n' + JSON.stringify({context: 'x+2=5', response: '처음부터 모르겠어요'});
  const request = {id, question, mode: 'think', turnCount: 0, requestId: '20000000-0000-4000-8000-000000000073'};
  for (const [rewrite, allowed] of [['양쪽에서 $2$를 빼면 어떻게 될까요?', true], ['\\(x=3\\)이에요.', false],
    ['아직도 \\(\\brokenCommand\\)예요.', false]]) {
    const turns = [], calls = [];
    const db = studyDatabase(id, turns);
    const run = studyChat(db, 'student', request, async (_, {body}) => {
      const payload = JSON.parse(body);
      const name = payload.text.format.name;
      calls.push(name);
      assert.equal(turns.length, 0);
      if (name === 'deep_study_turn') return modelOutput({...guide, reply: '양변에 \\(\\frac{1}\\)을 써요.'});
      if (name === 'study_math_rewrite') {
        assert.equal(payload.input[0].content, question);
        return modelOutput({reply: rewrite});
      }
      assert.equal(name, 'study_reply_review');
      assert.equal(JSON.parse(payload.input[0].content).draft, normalizeTutorMath(rewrite));
      return modelOutput({allowed, relation: 'aligned'});
    });
    if (rewrite.includes('brokenCommand')) {
      await assert.rejects(run, TutorMathFormatError);
      assert.deepEqual(calls, ['deep_study_turn', 'study_math_rewrite']);
      assert.equal(turns.length, 0);
    } else {
      const result = await run;
      assert.deepEqual(calls, ['deep_study_turn', 'study_math_rewrite', 'study_reply_review']);
      assert.equal(turns.length, 1);
      if (allowed) assert.equal(result.body.answer, normalizeTutorMath(rewrite));
      else assert.doesNotMatch(turns[0].answer, /x=3/u);
      assert.doesNotMatch(turns[0].answer, /frac/u);
    }
  }
});

test('a rewrite after a numeric check keeps the verified outcome and uses the same disclosure review', async () => {
  const question = '[사고 모드 시작]\n' + JSON.stringify({context: 'x+2=5', response: 'x는 4인가요?'});
  const calls = [];
  const heading = '**② 후보를 원래 식에 대입하기**\n\n';
  const repaired = heading + '대입한 왼쪽 값 \\(4+2\\)와 오른쪽을 비교해 볼까요?';
  const turn = await askTutor(chatInput({mode: 'think', messages: [{role: 'user', content: question}]}), null,
    async (_, {body}) => {
      const payload = JSON.parse(body);
      const name = payload.text.format.name;
      calls.push(name);
      if (name === 'deep_study_turn') return modelOutput({...guide, calculation: {kind: 'check', target: 'equation-root', values: ['4']}});
      if (name === 'study_checked_followup') {
        assert.match(payload.instructions, /실제로 확인된 이전 단계/);
        return modelOutput({reply: heading + '대입하면 \\(\\badFormula\\)예요.', step: 2, hintLevel: 2, clarifyTarget: false});
      }
      if (name === 'study_math_rewrite') {
        const {draft, verification} = JSON.parse(payload.input.at(-1).content);
        assert.ok(draft.startsWith(heading));
        assert.equal(verification.outcome, 'incorrect');
        assert.match(payload.instructions, /단계 제목과 순서/);
        return modelOutput({reply: repaired});
      }
      assert.equal(name, 'study_reply_review');
      assert.equal(JSON.parse(payload.input[0].content).draft, repaired);
      assert.equal(JSON.parse(payload.input[0].content).verification.outcome, 'incorrect');
      return modelOutput({allowed: true, relation: 'aligned'});
    });
  assert.deepEqual(calls, ['deep_study_turn', 'study_checked_followup', 'study_math_rewrite', 'study_reply_review']);
  assert.equal(readTutorAnswer(turn.stored).answer, repaired);
});

function conversation(source, rewrite = () => assert.fail('Unexpected hint rewrite')) {
  const messages = [];
  let state;
  return async (question, draft = {}, checkRequest = () => {}, review = () => true, followup, meaning) => {
    const content = messages.length ? question : '[사고 모드 시작]\n' + JSON.stringify({context: source, response: question});
    messages.push({role: 'user', content});
    const history = messages.length <= 17 ? messages : [...messages.slice(0, 2), ...messages.slice(-15)];
    const turn = await askTutor(chatInput({mode: 'think', messages: history}), state, async (_, {body}) => {
      const payload = JSON.parse(body);
      if (payload.text.format.name === 'study_turn_meaning') {
        return modelOutput(meaning?.(JSON.parse(payload.input[0].content)) ?? {ambiguous: false, text: '직전 질문에 대한 답'});
      }
      if (payload.text.format.name === 'study_progress_rewrite') {
        return modelOutput(rewrite(JSON.parse(payload.input[0].content)));
      }
      if (payload.text.format.name === 'study_reply_review') {
        const decision = review(JSON.parse(payload.input[0].content));
        return modelOutput(typeof decision === 'boolean' ? {allowed: decision, relation: 'aligned'} : decision);
      }
      if (payload.text.format.name === 'study_checked_followup') {
        return modelOutput(followup(JSON.parse(payload.input.at(-1).content), payload.input));
      }
      assert.equal(payload.text.format.name, 'deep_study_turn');
      checkRequest(payload);
      return modelOutput({...guide, plan: state ? null : {...plan, problem: source},
        calculation: null, problemUpdate: null, ...draft});
    });
    assert.ok(turn, 'expected a student reply to ' + question);
    const result = readTutorAnswer(turn.stored);
    state = result.state;
    messages.push({role: 'assistant', content: result.answer});
    return result;
  };
}

test('model-identified corrections replace the source even after the original correction leaves history', async () => {
  const original = '방정식 x²-x-6=0의 모든 실근을 구하시오.';
  const corrected = 'x²-x-12=0';
  const send = conversation(original);
  await send('처음부터 모르겠어요');
  await send('사진을 잘못 읽었어요. 원래 식은 x²-x-12=0이에요.', {
    problemUpdate: {source: corrected}, plan: {...plan, problem: corrected},
    reply: '수정한 식의 한 근은 무엇일까요?'
  });
  for (let i = 0; i < 10; i++) {
    const turn = await send('x가 4인 것 같아요', {
      calculation: {kind: 'check', target: 'equation-root', values: ['4']}
    }, payload => {
      assert.equal(payload.input[0].content, '현재 문제 원문\n' + corrected);
      assert.equal(payload.input.some(message => message.content.includes(original)), false);
    }, () => true, ({verification, problem}) => {
      assert.equal(problem, corrected);
      assert.equal(verification.outcome, 'correct');
      return {reply: '한 근을 찾았어요. 두 근의 합으로 다른 근을 찾아볼까요?', step: 2, hintLevel: 1};
    });
    assert.match(turn.answer, /두 근의 합/u);
    assert.equal(turn.state.plan.problem, corrected);
  }
  const wrong = await send('x가 3인 것 같아요', {calculation: {kind: 'check', target: 'equation-root', values: ['3']}},
    () => {}, () => true, ({verification}) => {
      assert.equal(verification.outcome, 'incorrect');
      return {reply: '수정한 식의 좌변에 대입하면 0이 될까요?', step: 2, hintLevel: 2};
    });
  assert.match(wrong.answer, /수정한 식의 좌변/u);
});

test('symbolic answers and clarification go to the model with the prior question in context', async () => {
  const send = conversation(cubicProblem);
  const prior = '두 근을 담는 구간의 왼쪽 끝은 어디일까요?';
  await send('처음부터 모르겠어요', {reply: prior});
  const guideReply = '작은 근을 뜻하는 기호예요. 그다음 두 함숫값의 차를 어떻게 나타낼 수 있을까요?';
  for (const student of ['알파?', '알파', '작은 쪽 근이요', '실근이 a, a+2라고 했잖아요', '뭔 소리죠?']) {
    const turn = await send(student, {step: 3, reply: guideReply}, payload => {
      assert.equal(payload.input.at(-1).content, student);
      assert.ok(payload.input.some(message => message.role === 'assistant' && message.content === prior));
    });
    assert.equal(turn.answer, guideReply);
    assert.equal(turn.state.step, 3);
  }
});

test('ambiguous inputs and small talk leave the saved math step and hint in place', async () => {
  const send = conversation(cubicProblem);
  const initial = await send('처음부터 모르겠어요', {
    step: 2, hintLevel: 2, reply: '길이 2인 구간을 조금 옮겼을 때 구간 안에 몇 근이 있을까요?'
  });
  const asides = [
    ['줴줴이야~', '어떤 뜻인지 한 번만 더 말해 줄래요?'],
    ['티원~', '무슨 뜻으로 한 말인지 알려 줄래요?'],
    ['예 엄 줴줴이야', '아직 무슨 뜻인지 모르겠어요. 조금만 더 풀어서 말해 줄래요?'],
    ['배가고프구나저녁이먹고시다', '저녁 맛있게 먹어요!'],
    ['ㅓㄷㄹ재ㅓㅎ', '무슨 말인지 못 알아봤어요. 다시 적어 줄래요?'],
    ['수학하기싫어', '그럴 때도 있죠. 지금은 쉬어도 괜찮아요.']
  ];
  for (const [question, reply] of asides) {
    const turn = await send(question, {status: 'aside', step: 0, hintLevel: 0, reply}, payload => {
      assert.equal(payload.input.at(-1).content, question);
      assert.ok(payload.text.format.schema.properties.status.enum.includes('aside'));
      assert.match(payload.input.at(-2).content, /"step":2,"hintLevel":2/u);
    });
    assert.equal(turn.answer, reply);
    assert.deepEqual(turn.state, initial.state);
  }
  const resumed = await send('아까 풀이 이어서 하자', {
    step: 2, hintLevel: 3, reply: '아까 옮기던 구간의 왼쪽 끝은 어디일까요?'
  }, payload => {
    assert.match(payload.input.at(-2).content, /"step":2,"hintLevel":2/u);
    assert.ok(payload.input.some(message => message.content === initial.answer));
  });
  assert.equal(resumed.state.step, initial.state.step);
  assert.equal(resumed.state.hintLevel, 3);
});

test('an intermediate bound cannot end a lesson, with or without a numeric check', async () => {
  for (const checked of [false, true]) {
    const stalled = '두 근이 함께 들어가려면 간격은 2 이하입니다.';
    const next = '**② 구간의 왼쪽 끝 찾기**\n\n두 근의 간격은 2 이상이고 2 이하이므로 2예요. 왼쪽 끝은 어느 근일까요?';
    const send = conversation(cubicProblem, ({draft, student, guidance, verification}) => {
      assert.equal(draft, stalled);
      assert.equal(student, '2');
      assert.equal(guidance.step, 1);
      assert.equal(verification?.outcome, checked ? 'correct' : undefined);
      return {reply: next, step: 2, hintLevel: 1};
    });
    const old = '**① 도함수의 두 근 간격 찾기 — 지금 할 일**\n\n간격은 2 이상이에요. 두 근을 함께 담으려면 간격은 얼마 이하여야 할까요?';
    const first = await send('처음부터 모르겠어요', {step: 1, reply: old});
    assert.equal(first.answer, old.replace(' — 지금 할 일', ''));
    assert.equal(readTutorAnswer(old).answer, first.answer);
    const reviewed = [];
    const result = await send('2', {reply: stalled, step: 1,
      calculation: checked ? {kind: 'check', target: 'distance-limit', values: ['2']} : null},
    undefined, ({draft}) => {
      reviewed.push(draft);
      return {allowed: true, relation: 'aligned', progress: draft === stalled ? 'missing_link' : 'ok'};
    },
    () => ({reply: stalled, step: 1, hintLevel: 2}), () => assert.fail('A single bound is unambiguous'));
    assert.deepEqual(reviewed, [stalled, next]);
    assert.equal(result.answer, next);
    assert.equal(result.state.step, 2);
  }
});

test('a clarified symbol is checked against its role before endorsing the student answer', async () => {
  const corrected = '왼쪽 끝이 p를 지나면 p가 빠지고 q가 남아요. 이때 구간 안의 근은 몇 개일까요?';
  const send = conversation(cubicProblem, ({interpretation}) => {
    assert.match(interpretation, /남는근 = p/);
    return {reply: corrected, step: 1, hintLevel: 2};
  });
  await send('처음부터 모르겠어요', {step: 1, reply: '왼쪽 끝이 p를 지나면 어떤 근이 남을까요?'});
  await send('p?', {status: 'disambiguate', reply: 'p가 빠지는 근을 뜻하나요, 남는 근을 뜻하나요?'});
  await send('근', {status: 'disambiguate', reply: '빠지는 근을 뜻하나요, 남는 근을 뜻하나요?'});
  const result = await send('남는근', {step: 1, reply: '맞아요. q가 남아요. 근은 몇 개일까요?'},
    undefined, ({draft}) => {
      assert.doesNotMatch(draft, /맞아요/);
      return {relation: 'correction', allowed: true, progress: draft === corrected ? 'ok' : 'revise'};
    }, undefined, () => assert.fail('The student already clarified the symbol'));
  assert.equal(result.answer, corrected);
  assert.equal(result.state.step, 1);
});

test('a corrected misconception can be rechecked without asking the student to clarify again', async () => {
  const corrected = '남는 근을 p라고 했는데, p는 왼쪽 끝보다 작아져 빠져요. 그러면 어느 근이 남을까요?';
  const send = conversation(cubicProblem, () => ({reply: corrected, step: 1, hintLevel: 2}));
  await send('처음부터 모르겠어요', {step: 1, reply: '어떤 근이 남을까요?'});
  const result = await send('p', {step: 1, reply: 'q가 남아요. 몇 개가 남나요?'}, undefined,
    ({draft}) => ({allowed: true, relation: draft !== corrected ? 'wrong_target' : 'correction', progress: 'ok'}));
  assert.equal(result.answer, corrected);
  const stop = '여기까지 확인한 내용은 맞아요.';
  const done = await send('여기까지만 확인해 주세요', {step: 1, reply: stop}, undefined,
    () => ({allowed: true, relation: 'aligned', progress: 'finished'}));
  assert.equal(done.answer, stop);
});

test('a failed hint repair cannot reveal answers, advance the saved step or retry forever', async () => {
  for (const reply of ['그래서 간격은 2입니다.', '함숫값은 9예요. 확인할까요?']) {
    let repairs = 0;
    const send = conversation(cubicProblem, () => {
      repairs++;
      return {reply, step: 3, hintLevel: 1};
    });
    const first = await send('처음부터 모르겠어요', {step: 1, reply: '두 근의 간격은 얼마일까요?'});
    const result = await send('2', {step: 1, reply: '두 근의 간격은 2입니다.'}, undefined,
      ({draft}) => ({allowed: !draft.includes('9'), relation: 'aligned', progress: 'missing_link'}));
    assert.equal(repairs, 1);
    assert.deepEqual(result.state, first.state);
    assert.doesNotMatch(result.answer, /9|간격은 2/);
  }
});

test('the reported interval conversation stays in model-led guidance', async () => {
  const send = conversation(cubicProblem);
  const exchanges = [
    ['처음부터 모르겠어요', '길이 2인 구간에 두 근이 들어가려면 두 근 사이 거리는 어떻게 되나요?'],
    ['g(t)가 2라면 구간 길이가 2 이하여야 하고, (가)때문에 구간 길이가 2보다 짧으면 안돼요',
      '구간 길이는 2로 고정이고 2 이하인 건 두 근 사이의 거리예요. 두 근이 3과 4라면 거리는 얼마일까요?'],
    ['뭔소리죠?', '두 근이 3과 4면 거리는 1이에요. 길이 2인 구간에 두 근이 모두 들어갈 수 있을까요?'],
    ['그러면 구간 길이가 2니 실근이 a, a+2가 되네요',
      '두 근의 간격을 2로 확인했으니 작은 근을 a라고 두면 큰 근은 a+2예요. 두 근을 담는 구간의 왼쪽 끝은 어디일까요?'],
    ['실근이 a, a+2라고 구했잖아', '그 두 근을 길이 2인 구간에 다 담으려면 왼쪽 끝은 a여야 해요. 조건 (나)에서 어떤 두 함숫값이 같아질까요?']
  ];
  for (const [question, reply] of exchanges) {
    const turn = await send(question, {reply});
    assert.equal(turn.answer, reply);
  }
});

test('the same short number can be a tutoring reply or a requested numeric check', async () => {
  const send = conversation('정적분 ∫₀² (3x²+2x+1) dx의 값을 구하시오.');
  await send('처음부터 모르겠어요', {reply: '먼저 상한을 읽어 볼까요?'});
  const guidance = '그 상한을 원시함수에 넣으면 어떻게 될까요?';
  assert.equal((await send('2', {reply: guidance})).answer, guidance);
  const checked = await send('2', {calculation: {kind: 'check', target: 'upper-bound', values: ['2']}},
    () => {}, () => true, ({verification, step}, history) => {
      assert.equal(history.at(-2).content, '2');
      assert.equal(verification.target, 'upper-bound');
      assert.equal(verification.outcome, 'correct');
      return {reply: '네. 그 상한을 원시함수에 넣으면 얼마일까요?', step: step + 1, hintLevel: 1};
    });
  assert.match(checked.answer, /상한을 원시함수에/u);
  assert.equal(checked.state.step, 3);
  const wrong = await send('2', {calculation: {kind: 'check', target: 'final', values: ['2']}},
    () => {}, () => true, ({verification, step}) => {
      assert.equal(verification.outcome, 'incorrect');
      return {reply: '그 값은 적분의 끝점이에요. 두 끝점에서의 원시함수 값의 차를 써 볼까요?', step, hintLevel: 2};
    });
  assert.match(wrong.answer, /원시함수 값의 차/u);
  assert.equal(wrong.state.step, 3);
  assert.doesNotMatch(wrong.answer, /14/u);
});

test('numeric checks use only literal submitted numbers and supported targets', () => {
  const equation = checkedStudyProblem('x²-x-6=0');
  const check = (problem, utterance, target, values) => verifySubmittedValues(problem, utterance, {target, values});
  assert.deepEqual(check(equation, 'x=-2 또는 x=4가 해인가요?', 'equation-root', ['-2', '4']), {
    target: 'equation-root', outcome: 'partial', results: [{literal: '-2', matches: [true]}, {literal: '4', matches: [false]}]
  });
  assert.equal(check(equation, 'x는 -2.', 'equation-root', ['-2']).outcome, 'correct');
  assert.equal(check(equation, 'x=-2입니다', 'equation-root', ['2']), null);
  assert.equal(check(equation, 'x=13입니다', 'equation-root', ['3']), null);
  assert.equal(check(equation, 'x=3/2입니다', 'equation-root', ['3']), null);
  assert.equal(check(equation, 'x=3입니다', 'final', ['3']), null);
  assert.equal(check(equation, 'x=3입니다', 'constructor', ['3']), null);
  assert.equal(check(checkedStudyProblem('x²=2'), 'x=±√2', 'equation-root', ['±√2']).outcome, 'correct');
  assert.equal(check(checkedStudyProblem('x/2=3/4'), 'x=\\(\\frac{3}{2}\\)', 'equation-root', ['\\frac{3}{2}']).outcome, 'correct');
  const integral = checkedStudyProblem('정적분 ∫₀² (3x²+2x+1) dx의 값을 구하시오.');
  assert.equal(check(integral, '상한 대입 결과 14', 'upper', ['14']).outcome, 'correct');
  assert.equal(check(equation, '판별식 25', 'discriminant', ['25']).outcome, 'correct');
});

test('a bare number can require clarification or confirm a named root without losing the saved lesson', async () => {
  const send = conversation(cubicProblem);
  const original = await send('두 근을 u와 u+2로 뒀어요.', {
    step: 2, hintLevel: 2, reply: '작은 근의 후보를 골랐군요. 이제 적분을 계산할 차례예요. 준비됐나요?'
  });
  const question = '작은 근을 말한 건가요, 방금 계산한 적분값을 말한 건가요?';
  const ambiguous = await send('1이요', {}, () => assert.fail('No calculation or solution draft for an ambiguous reply'),
    () => true, undefined, ({student, tutor}) => {
      assert.equal(student, '1이요');
      assert.equal(tutor, original.answer);
      return {ambiguous: true, text: question};
    });
  assert.equal(ambiguous.answer, question);
  assert.deepEqual(ambiguous.state, original.state);
  const next = '맞아요. 이제 그 작은 근을 이용해 도함수를 두 일차식의 곱으로 쓰면 어떤 식이 될까요?';
  const confirmed = await send('작은 근 u가 1이요', {
    step: 3, calculation: {kind: 'check', target: 'root', values: ['1']}, reply: '아직 판정하기 전의 초안'
  }, () => {}, review => review.verification?.outcome === 'correct' && review.draft === next,
  ({verification, step, problem}, history) => {
    assert.deepEqual(verification, {target: 'root', outcome: 'correct', results: [{literal: '1', matches: [true]}]});
    assert.equal(step, 2);
    assert.equal(problem, cubicProblem.replace(/\s+/gu, ' '));
    assert.ok(history.some(message => message.content === question));
    return {reply: next, step: 3, hintLevel: 1};
  });
  assert.equal(confirmed.answer, next);
  assert.equal(confirmed.state.step, 3);
  assert.doesNotMatch(confirmed.answer, /9|초안/u);
});

test('an arithmetic verdict on the wrong quantity never becomes a student-facing correction', async () => {
  const send = conversation(cubicProblem);
  const original = await send('어떻게 이어가죠?', {reply: '작은 근으로 1을 골랐군요. 이제 함숫값에 더할 적분을 계산할 차례예요. 준비됐나요?'});
  const draft = {calculation: {kind: 'check', target: 'final', values: ['1']}};
  const question = '작은 근을 말한 건가요, 아니면 적분값인가요?';
  const clarified = await send('1이요', draft, () => {}, review => review.unverifiedValue,
    () => ({clarifyTarget: true, reply: question, step: 3, hintLevel: 1}));
  assert.equal(clarified.answer, question);
  assert.deepEqual(clarified.state, original.state);
  const blocked = await send('1이요', draft, () => {}, () => ({allowed: true, relation: 'wrong_target'}),
    () => ({clarifyTarget: false, reply: '그 적분값은 틀렸어요.', step: 2, hintLevel: 2}));
  assert.match(blocked.answer, /어느 부분을 가리키는지/u);
  assert.deepEqual(blocked.state, original.state);
});

test('mixed roots keep the current step when a continuation contradicts verification or is unavailable', async () => {
  const send = conversation('방정식 x²-x-6=0의 모든 실근을 구하시오.');
  const original = await send('어디부터 시작하죠?', {reply: '어떤 값을 해로 찾았나요?'});
  const check = {step: 3, calculation: {kind: 'check', target: 'equation-root', values: ['4', '-2']}};
  const followup = '4를 원래 식에 넣었을 때 좌변이 0이 되는지 다시 볼까요?';
  const result = await send('4와 -2요', check, () => {}, review => review.verification.outcome === 'partial',
    ({verification}) => {
      assert.deepEqual(verification.results, [{literal: '4', matches: [false]}, {literal: '-2', matches: [true]}]);
      return {reply: followup, step: 2, hintLevel: 2};
    });
  assert.equal(result.answer, followup);
  assert.equal(result.state.step, original.state.step);
  const wrongDraft = '둘 다 조건을 만족해요.';
  const blocked = await send('4와 -2요', check, () => {}, review => review.draft !== wrongDraft,
    () => ({reply: wrongDraft, step: 2, hintLevel: 3}));
  assert.match(blocked.answer, /일부/u);
  assert.deepEqual(blocked.state, result.state);
  const failed = await send('4와 -2요', check, () => {}, () => assert.fail('No generated reply to review'),
    () => { throw new Error('upstream timeout'); });
  assert.match(failed.answer, /그 값을 구할 때 쓴 식/u);
  assert.deepEqual(failed.state, blocked.state);
});

test('unsupported checks hide model verdicts while ordinary teaching continues', async () => {
  const send = conversation('0부터 π까지 sin(x)의 그래프와 넓이를 설명하시오.');
  await send('처음부터 모르겠어요', {reply: 'x=π/2인 점부터 찍어 볼까요?'});
  const guideReply = '그래프의 가운데에서 높이를 나타내는 값이에요. 이제 넓이를 어떤 식으로 쓸까요?';
  assert.equal((await send('1?', {reply: guideReply})).answer, guideReply);
  const result = await send('제 답은 2예요', {
    calculation: {kind: 'check', target: 'final', values: ['2']},
    reply: '맞아요. 정답은 2예요.'
  });
  assert.match(result.answer, /그 값을 구할 때 쓴 식/u);
  assert.doesNotMatch(result.answer, /맞아요|정답은/u);
});

test('an unavailable numeric check asks which quantity the student meant without advancing the lesson', async () => {
  const send = conversation(cubicProblem);
  const initial = await send('잘모르겠어요', {step: 3, hintLevel: 2,
    reply: '작은 근은 1이에요. 이제 적분값을 구해 처음 함숫값에 더할 차례예요. 준비됐나요?'});
  const question = '1은 적분값을 말한 건가요, 아니면 구하려는 함숫값을 말한 건가요?';
  let reviewed;
  const result = await send('1이요', {
    step: 1, calculation: {kind: 'check', target: 'upper', values: ['1']}, reply: question
  }, () => {}, payload => { reviewed = payload; return true; });
  assert.equal(result.answer, question);
  assert.deepEqual(result.state, initial.state);
  assert.equal(reviewed.student, '1이요');
  assert.equal(reviewed.draft, question);
  assert.equal(reviewed.unverifiedValue, true);
});

test('verification notices in old records or new drafts are shown as tutoring questions', async () => {
  const legacy = '제시한 값을 원래 조건으로 자동 검산하지 못했어요.';
  const send = conversation(cubicProblem);
  const initial = await send('처음부터 모르겠어요');
  const stored = '[심층해석 기록 v1]\n' + JSON.stringify({answer: legacy, state: initial.state});
  const reopened = readTutorAnswer(stored);
  assert.match(reopened.answer, /어떤 값을 구한 건가요/u);
  assert.deepEqual(reopened.state, initial.state);

  const draft = '이 문제는 자동 검산을 지원하지 않아요.';
  let reviewed;
  const turn = await send('1이요', {
    calculation: {kind: 'check', target: 'upper', values: ['1']}, reply: draft
  }, () => {}, payload => { reviewed = payload.draft; return false; });
  assert.equal(reviewed, draft);
  assert.match(turn.answer, /그 값을 구할 때 쓴 식/u);
  assert.deepEqual(turn.state, initial.state);
});

test('fraction-style stage titles and mathematical fractions survive new, saved and legacy replies', () => {
  const body = '1/3 을 곱해 보세요.\n\\(1/3\\)을 원래 식에 대입해 보세요.';
  for (const header of ['1/3 적분하기', '1/3 · 적분하기', '### **1/3 적분하기**', '1단계 / 3단계 · 적분하기']) {
    const reply = header + '\n' + body;
    const current = tutorResponse(JSON.stringify({...guide, reply}), null);
    assert.equal(readTutorAnswer(current.stored).answer, reply);
    const state = readTutorAnswer(current.stored).state;
    assert.equal(readTutorAnswer('[심층해석 기록 v1]\n' + JSON.stringify({answer: reply, state})).answer, reply);
    assert.equal(readTutorAnswer(reply).answer, reply);
  }
});
