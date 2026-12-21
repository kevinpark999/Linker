import assert from 'node:assert/strict';
import test from 'node:test';
import { askGPT, askStudyReply, chatInput, searchSchools, validateProfile } from '../server/services.mjs';

test('the first uploaded subject is reused for replies and legacy conversations default to math', () => {
  const opening = (prefix, subject) => prefix + '\n' + JSON.stringify({
    fileName: 'question.txt', context: '첨부 문제', subject
  });
  for (const [mode, prefix] of [['think', '[사고 모드 시작]'], ['solve', '[첨부 문제]']]) {
    const messages = [
      {role: 'user', content: opening(prefix, '국어')},
      {role: 'assistant', content: '첫 답변'},
      {role: 'user', content: opening(prefix, '영어')}
    ];
    assert.match(chatInput({mode, messages}).instructions, /^너는 수능 국어/);
    assert.match(chatInput({mode, messages: [{role: 'user', content: opening(prefix)}]}).instructions, /^너는 수능 수학/);
    assert.match(chatInput({mode, messages: [{role: 'user', content: opening(prefix, '기타')}]}).instructions, /^너는 첨부 문제의 내용에 맞춰/);
  }
});

test('deep nonfiction uses the chosen task with guided reading', () => {
  for (const [intent, expected] of [
    ['passage', /지문을 처음부터 함께 읽으며/],
    ['both', /지문을 처음부터 함께 읽는 해설을 진행한 뒤 문제를 해설/],
    ['questions', /문제를 지문의 근거와 함께 바로 해설/],
    ['direct', /response에 담긴 직접 요청부터 답한다/]
  ]) {
    const content = '[사고 모드 시작]\n' + JSON.stringify({
      fileName: 'reading.pdf', context: '첨부 자료', subject: '국어', genre: '비문학', intent
    });
    const input = chatInput({mode: 'think', messages: [{role: 'user', content}]});
    assert.match(input.instructions, expected);
    assert.match(input.instructions, /필요한 자료만 요청/);
    assert.match(input.instructions, /지문만 있고 문제 해설을 원하면 문제를 올려 달라고/);
    assert.match(input.instructions, /문제만 있고 지문 해설을 원하면 문제와 함께 제시된 지문을 올려 달라고/);
    assert.match(input.instructions, /빠진 자료를 받으면 이미 올린 자료와 함께 사용/);
    assert.match(input.instructions, /바로 옆에 그 한 문장을 큰따옴표/);
    assert.match(input.instructions, /아직 읽지 않은 내용은 근거로 쓰지 않아요/);
    assert.match(input.instructions, /도중에 질문하면 물은 내용에 먼저 답해요/);
    assert.match(input.instructions, /특정 문항·선지를 직접 물으면 그 문제부터 답한다/);
    assert.doesNotMatch(input.instructions, /곧바로 정답과 풀이를 제시/);
  }
});

test('deep literature uses the selected Korean reading task with checks', () => {
  const content = '[첨부 문제]\n' + JSON.stringify({
    fileName: '문학.pdf', context: '고전 소설과 문항', subject: '국어', genre: '문학', intent: 'both'
  });
  const input = chatInput({mode: 'think', messages: [{role: 'user', content}]});
  assert.match(input.instructions, /지문을 처음부터 함께 읽는 해설을 진행한 뒤 문제를 해설/);
  assert.match(input.instructions, /check에 이해 확인 질문/);
  assert.doesNotMatch(input.instructions, /수능 국어 비문학은 학생과 같은 위치/);
});

test('inquiry reuses the first attachment and distinguishes evidence, concepts, and question solving in each mode', () => {
  for (const [subject, guide] of [['과학', /법칙의 적용 조건과 단위/], ['사회', /기준 집단, 비율의 분모/]]) {
    for (const [mode, prefix] of [['think', '[사고 모드 시작]'], ['solve', '[첨부 문제]']]) {
      for (const [intent, task] of [['concept', /개념 설명을 골랐다/], ['evidence', /자료 해석을 골랐다/],
        ['questions', /문제 해설을 골랐다/], ['direct', /학생이 직접 쓴 요청/], [undefined, /학생이 직접 쓴 요청/]]) {
        const opening = prefix + '\n' + JSON.stringify({fileName: '문항.png', subject, context: '표와 문항', intent});
        const messages = [{role: 'user', content: opening}, {role: 'assistant', content: '첫 해설'},
          {role: 'user', content: '두 번째 줄이 왜 그런가요?'}];
        const input = chatInput({mode, messages});
        assert.deepEqual(input.input, messages);
        assert.match(input.instructions, guide);
        assert.match(input.instructions, task);
        assert.match(input.instructions, mode === 'think' ? /학생이 내릴 최종 판단을 남겨/ : /정답과 결정적 근거를 먼저/);
        assert.doesNotMatch(input.instructions, /곧바로 정답과 풀이를 제시|수능 국어 비문학/);
      }
    }
  }
});

test('quick Korean gives a complete answer for each intent using the corresponding genre', () => {
  for (const [genre, expectedGenre] of [['비문학', /앞의 조건이나 구조에서 무엇이 바뀌는지/], ['문학', /화자의 상황과 태도/]]) {
    for (const [intent, expected] of [
      ['passage', /지문의 핵심과 전개를 같은 응답에서/],
      ['both', /같은 응답에서 문항 정답과 근거/],
      ['questions', /정답을 먼저 제시/],
      ['direct', /response에 담긴 직접 요청부터/]
    ]) {
      const content = '[첨부 문제]\n' + JSON.stringify({
        fileName: '국어.txt', context: '지문과 문항', subject: '국어', genre, intent
      });
      const first = {role: 'user', content};
      const {instructions} = chatInput({mode: 'solve', messages: [first]});
      if (genre === '비문학') {
        const followup = {role: 'user', content: '같은 금액이라면 왜 구입할 수 있는 양이 달라져?'};
        const next = chatInput({mode: 'solve', messages: [first, {role: 'assistant', content: '첫 해설'}, followup]});
        assert.match(instructions, /각 문단의 끝에 문장들의 역할과 전개 순서/);
        assert.match(next.instructions, /고정된 조건과 바뀐 조건을 구분/);
        assert.deepEqual(next.input.at(-1), followup);
      }
      assert.match(instructions, expectedGenre);
      assert.match(instructions, expected);
      assert.match(instructions, /필요한 자료만 요청/);
      assert.doesNotMatch(instructions, /학생과 같은 위치|check에 이해 확인/);
    }
  }
});

test('English reading reuses the reading guides and grammar uses immediate explanation in both modes', () => {
  const input = (mode, genre, readingDepth) => chatInput({mode, messages: [{role: 'user', content: '[첨부 문제]\n' +
    JSON.stringify({fileName: '영어.txt', context: 'She goes to school.', subject: '영어', genre, readingDepth, intent: 'passage'})}]});
  assert.match(input('think', '비문학').instructions, /수능 영어 비문학은 학생과 같은 위치/);
  const {instructions: nonfiction} = input('think', '비문학');
  assert.match(nonfiction, /두 유형 모두 번호 옆에 해당 대목의 영어 원문 문장을 빠짐없이 그대로/);
  assert.match(nonfiction, /\[핵심\].*\[어구\]/);
  assert.match(nonfiction, /간단한 지문은 안내 항목이나 시간 순서/);
  assert.match(nonfiction, /오답 선지는 각각/);
  assert.match(input('think', '비문학', 'simple').instructions, /선택한 자료의 독해 유형은 간단한 지문이다/);
  const quick = input('solve', '비문학', 'structured').instructions;
  assert.match(quick, /같은 응답에서 해설/);
  assert.match(quick, /\[핵심\]/);
  assert.match(quick, /선택한 자료의 독해 유형은 글의 구조를 파악해야 하는 지문이다/);
  assert.match(input('think', '문학').instructions, /check에 이해 확인 질문/);
  assert.match(input('solve', '문학').instructions, /같은 응답에서 정리한다/);
  for (const mode of ['think', 'solve']) {
    const {instructions} = input(mode, '문법·어휘', 'simple');
    assert.match(instructions, /^영어 문법·어휘를 간단히 해설한다/);
    assert.match(instructions, /이해 확인을 요청하지 않는다/);
    assert.doesNotMatch(instructions, /check에 이해 확인 질문/);
    assert.doesNotMatch(instructions, /\[핵심\]/);
  }
});

test('both modes keep polite tutor speech across subjects, even after an informal exchange', () => {
  for (const mode of ['think', 'solve']) {
    for (const subject of ['수학', '국어', '영어', '과학', '사회', '기타']) {
      const prefix = mode === 'think' ? '[사고 모드 시작]' : '[첨부 문제]';
      const context = '그는 집에 갔다. “내일 보자.”';
      const opening = {role: 'user', content: prefix + '\n' + JSON.stringify({
        fileName: '문제.png', subject, context, response: '처음부터 모르겠어요'
      })};
      for (const messages of [[opening], [opening, {role: 'assistant', content: '둘은 서로 다르다.'},
        {role: 'user', content: '왜 달라?'}]]) {
        const {instructions, input} = chatInput({mode, messages});
        assert.match(instructions, /처음부터 끝까지 존댓말로 통일/);
        assert.match(instructions, /원문 그대로 보존/);
        assert.equal(JSON.parse(input[0].content.split('\n')[1]).context, context);
      }
    }
  }
});

test('language requests include the versioned skill for the first explanation and follow-ups', () => {
  for (const [subject, genre, mode, skill] of [
    ['국어', '비문학', 'think', '# 수능 국어 비문학 심층해석'],
    ['국어', '비문학', 'solve', '# 간단해설 · 비문학'],
    ['국어', '문학', 'think', '# 수능 국어 문학 풀이'],
    ['국어', '문학', 'solve', '# 간단해설 · 문학'],
    ['영어', '비문학', 'think', '# 수능 영어 학습'],
    ['영어', '문학', 'solve', '# 수능 영어 학습'],
    ['영어', '문법·어휘', 'think', '# 토익식 영어 문제 풀이']
  ]) {
    const opening = {role: 'user', content: '[첨부 문제]\n' + JSON.stringify({
      fileName: '독해.txt', context: '자료를 대출할 수 있다. 다만 희귀본은 열람실에서만 볼 수 있다.',
      subject, genre, intent: 'passage'
    })};
    for (const messages of [[opening], [opening, {role: 'assistant', content: '첫 해설'},
      {role: 'user', content: '이 표현의 의미가 뭐예요?'}]]) {
      const {instructions} = chatInput({mode, messages});
      assert.ok(instructions.includes(skill));
      assert.match(instructions, /처음부터 끝까지 존댓말로 통일/);
      assert.doesNotMatch(instructions, /‘~다’, ‘~이다’/);
      if (subject === '국어' && genre === '문학') {
        assert.match(instructions, /모든 번호마다 원문 → 설명 → 해야 하는 생각/);
        assert.match(instructions, /번호 바로 옆에 .*큰따옴표 “ ”/);
        assert.match(instructions, /설명 뒤 한 줄을 비우고 \*\*해야 하는 생각\*\*.*각 번호마다/);
        assert.match(instructions, /눈여겨볼 원문 표현을 짚고.*무엇을 비교·판단/);
        assert.doesNotMatch(instructions, /읽을 때 할 생각/);
      }
      if (subject === '국어' && genre === '비문학') {
        assert.match(instructions, /번호 하나에 원문 한 문장만 배정한다/);
        assert.match(instructions, /빈 줄을 두고 \*\*해야 하는 생각\*\*을 적는다/);
        assert.match(instructions, /문단 끝에 전개 구조를 묻는 선지 3개/);
        assert.doesNotMatch(instructions, /원문 → 설명 → 해야 하는 생각/);
        if (mode === 'think') {
          assert.match(instructions, /직접 읽어 주듯 짧은 해요체/);
          assert.match(instructions, /국제 유동성 확보와 달러화의 신뢰도 간의 문제/);
          assert.match(instructions, /A국 통화 ↔ 금 ↔ B국 통화/);
          assert.match(instructions, /A국 통화 ↔ 달러 ↔ B국 통화/);
          assert.match(instructions, /세계에 풀린 달러 ↑.*미국이 보유한 금 ↓/);
          const segmenter = new Intl.Segmenter('ko', {granularity: 'sentence'});
          const quotes = [...instructions.matchAll(/^\*\*[①-⑳]\*\* “(.+)”$/gmu)];
          assert.ok(quotes.length > 1);
          for (const [, quote] of quotes) {
            assert.equal([...segmenter.segment(quote.replaceAll('**', ''))].length, 1, quote);
          }
        } else {
          assert.match(instructions, /글의 흐름에 필요한 문장을 골라/);
        }
      }
      if (subject === '국어' && genre === '문학') {
        assert.doesNotMatch(instructions, /번호 하나에 원문 한 문장만 배정한다/);
      }
    }
  }
});

test('English deep reading keeps the structured layout when the student continues or asks about a phrase', async () => {
  const first = 'Trees help prevent puddles by slowing rainwater.';
  const second = 'In paved streets, the same amount of rain can reach drains all at once.';
  const opening = {role: 'user', content: '[사고 모드 시작]\n' + JSON.stringify({
    fileName: '독해.txt', context: first + '\n\n' + second, subject: '영어', genre: '비문학',
    intent: 'both', readingDepth: 'structured'
  })};
  const turn = async (history, {lead = '', original, thought = '', startAt = 1}) => {
    const input = chatInput({mode: 'think', messages: [opening, ...history]});
    return askStudyReply(input, 'think', async (_, options) => {
      const request = JSON.parse(options.body);
      assert.equal(request.text.format.name, 'english_reading_explanation');
      assert.match(request.instructions, /이번에 읽을 한 문단만/);
      assert.match(request.instructions, /마지막 문단을 읽기 전에는 problem을 비운다/);
      if (history.length) assert.match(request.instructions, /최신 질문이 가리키는 항목에 먼저 답한다/);
      const data = {title: '빗물', lead, startAt, summary: '', problem: '', note: '',
        passages: original ? [{original, key: [], terms: [], explanation: '빗물이 흐르는 모습을 설명해요.', connection: thought}] : []};
      return Response.json({status: 'completed', output: [{type: 'message',
        content: [{type: 'output_text', text: JSON.stringify(data)}]}]});
    });
  };
  const initial = await turn([], {original: first});
  assert.ok(initial.includes('① ' + first));
  assert.ok(!initial.includes(second));
  const prior = {role: 'assistant', content: initial};
  const thought = 'all at once와 앞의 slowing을 빗물이 배수구에 닿는 속도를 기준으로 비교한다.';
  const continued = await turn([prior, {role: 'user', content: '다음 문단 읽어줘'}], {original: second, thought, startAt: 2});
  assert.ok(continued.includes('② ' + second));
  assert.ok(!continued.includes(first));
  assert.ok(continued.includes('\n\n**해야 하는 생각** ' + thought));
  const direct = await turn([prior, {role: 'user', content: 'slowing이 여기서 무슨 뜻이야?'}],
    {lead: '빗물이 느리게 흐르도록 한다는 뜻이에요.'});
  assert.equal(direct, '빗물이 느리게 흐르도록 한다는 뜻이에요.');
});

test('automatic English reading explains all supplied paragraphs and questions before follow-ups', async () => {
  const originals = ['Trees slow rainwater.', 'Paved streets send rainwater to drains.'];
  const opening = {role: 'user', content: '[사고 모드 시작]\n' + JSON.stringify({
    fileName: '영어.txt', context: originals.join('\n\n') + '\n\nWhat slows rainwater?',
    subject: '영어', genre: '비문학', intent: 'all', readingDepth: 'structured'
  })};
  const input = chatInput({mode: 'think', messages: [opening]});
  let complete;
  const answer = await askStudyReply(input, 'think', async (_, options) => {
    const request = JSON.parse(options.body);
    assert.match(request.instructions, /첫 응답에서 바로 해설한다/);
    assert.match(request.instructions, /제공된 모든 문항의 해설/);
    assert.doesNotMatch(request.instructions, /이번에 읽을 한 문단만/);
    const data = {title: '빗물의 흐름', summary: '', note: '', complete: true,
      passages: originals.map(original => ({original, key: [], terms: [], explanation: '빗물의 흐름을 설명한다.', connection: ''})),
      problem: '나무가 빗물의 흐름을 늦춘다.'};
    return Response.json({status: 'completed', output: [{type: 'message', content: [{type: 'output_text', text: JSON.stringify(data)}]}]});
  }, undefined, value => { complete = value; });
  for (const original of originals) assert.ok(answer.includes(original));
  assert.ok(answer.includes('나무가 빗물의 흐름을 늦춘다.'));
  assert.equal(complete, true);
});

test('English opening renders source highlights separately from Korean commentary', async () => {
  const original = 'Historical interpretation questions previous certainty and precision by introducing new accounts of familiar events and comparing them against earlier explanations.';
  const source = 'Researchers use different methods to make progress in different fields. Scientific inquiry aims to improve the precision of its claims through careful testing and measurement. Historians can instead compare old explanations with new accounts that reveal previously overlooked perspectives and details. These accounts can expand the set of possible interpretations and expose assumptions about which there was previously a great degree of agreement. ' + original;
  const input = chatInput({mode: 'think', messages: [{role: 'user', content: '[사고 모드 시작]\n' +
    JSON.stringify({fileName: '34.png', context: source, subject: '영어', genre: '비문학',
      intent: 'both', readingDepth: 'structured'})}]});
  const output = await askStudyReply(input, 'think', async (_url, options) => {
    const request = JSON.parse(options.body);
    assert.equal(request.text.format.name, 'english_reading_explanation');
    assert.equal(request.text.format.schema.properties.passages.minItems, 2);
    assert.equal(request.stream, undefined);
    assert.match(request.instructions, /무엇을 기준으로 무엇과 비교하거나 연결해서 어떤 판단을 할지/);
    const response = {title: '역사적 해석', summary: '', note: '',
      passages: [{original: original + ' [3점]\n① evaluation criteria', key: ['previous certainty and precision'],
        terms: [{expression: 'certainty', meaning: '확실성'}], explanation: '기존 결론을 다시 물어요.',
        connection: 'previous certainty를 앞에서 과학이 높이려는 확실성과 대조해, 역사가 기존 결론을 다시 검토한다는 차이를 잡는다.'},
      {original: 'Historians can instead compare old explanations with new accounts.', key: ['new accounts'],
        terms: [], explanation: '새로운 설명을 함께 살펴봐요.', connection: ''}],
      problem: '정답은 ②예요. ①은 평가 기준이라서 맞지 않아요.'};
    return Response.json({status: 'completed',
      output: [{type: 'message', content: [{type: 'output_text', text: JSON.stringify(response)}]}]});
  });
  assert.match(output, /① Historical interpretation questions \[핵심\]previous \[\/핵심\]\[핵심어구\]certainty\[\/핵심어구\]/);
  assert.match(output, /① [^\n]+\n\n---\n\ncertainty: 확실성/);
  assert.doesNotMatch(output, /^#{1,6}\s+지문 해설$/mu);
  assert.match(output, /certainty: 확실성\n\n기존 결론을 다시 물어요\.\n\n\*\*해야 하는 생각\*\* previous certainty를 앞에서 과학이 높이려는 확실성과 대조해/);
  assert.doesNotMatch(output, /\*\*(?:영어 원문|한국어 해설|설명)\*\*/);
  assert.match(output, /### 문제 해설\n정답은 ②/);
  assert.doesNotMatch(output, /\[3점\]|evaluation criteria/);
});

test('a short advertisement has one original and one explanation without structural commentary', async () => {
  const original = 'Used Bicycle for Sale. New tires fitted last week. Relocating in May.';
  const context = 'Questions 147–148 refer to the following advertisement.\n' + original +
    '\n147. What is suggested about the bicycle?\n148. According to the advertisement, why is the owner selling it?';
  const opening = {role: 'user', content: '[사고 모드 시작]\n' + JSON.stringify({
    fileName: '광고.png', context, subject: '영어', genre: '비문학', intent: 'passage', readingDepth: 'structured'
  })};
  const input = chatInput({mode: 'think', messages: [opening]});
  const answer = await askStudyReply(input, 'think', async (_url, {body}) => {
    const request = JSON.parse(body);
    assert.match(request.instructions, /선택한 자료의 독해 유형은 간단한 지문이다/);
    assert.match(request.instructions, /connection은 빈 문자열로 둔다/);
    assert.equal(request.text.format.schema.properties.passages.maxItems, 1);
    const response = {title: '중고 자전거', note: '', problem: '', summary: '불필요한 요약.',
      passages: [{original, key: ['last week'], terms: [], explanation: '- 타이어는 지난주에 교체했다.\n- 5월에 이사한다.',
        connection: '불필요한 연결 설명.'}]};
    return Response.json({status: 'completed',
      output: [{type: 'message', content: [{type: 'output_text', text: JSON.stringify(response)}]}]});
  });
  assert.match(answer, /^Used Bicycle for Sale\./);
  assert.match(answer, /---\n\n- 타이어는 지난주에 교체했다\.\n- 5월에 이사한다\.$/);
  assert.doesNotMatch(answer, /①|불필요한|문단 요약|Questions|영어 원문|한국어 해설|해야 하는 생각/);
});

test('a complete English blank is regenerated when the first draft stops after the opening sentence', async () => {
  const opening = 'Scientific debates often rely on precision and measurements that other researchers can verify.';
  const ending = 'Historians may instead expand the range of possible explanations. Newly discovered accounts can challenge earlier conclusions and the assumptions behind them, raising a new question about ________ rather than narrowing the discussion.';
  const context = [opening + ' ' + ending,
    '① research tools\n② certainty\n③ future work\n④ alternative sources\n⑤ data'].join('\n');
  const input = chatInput({mode: 'think', messages: [{role: 'user', content: '[사고 모드 시작]\n' +
    JSON.stringify({fileName: 'blank.png', context, subject: '영어', genre: '비문학',
      intent: 'both', readingDepth: 'structured'})}]});
  let calls = 0;
  const deltas = [];
  const output = await askStudyReply(input, 'think', async (_url, options) => {
    const request = JSON.parse(options.body);
    assert.equal(request.text.format.schema.properties.passages.minItems, 2);
    const first = {original: opening, key: ['precision'], terms: [], explanation: '과학의 설명이에요.', connection: ''};
    const last = {original: ending, key: ['expand the range'], terms: [], explanation: '역사와 대비해요.',
      connection: '관점을 넓히면 앞선 결론을 다시 물어요.'};
    const response = {title: '과학과 역사', summary: '', note: '', passages: ++calls === 1 ? [first] : [first, last],
      problem: calls === 1 ? '정답은 ②예요.' : '정답은 ②예요.\n① 방법은 대상이 아니에요.\n③ 미래는 언급하지 않아요.\n④ 자료는 수단이에요.\n⑤ 수치에 관한 문항이 아니에요.'};
    return Response.json({status: 'completed',
      output: [{type: 'message', content: [{type: 'output_text', text: JSON.stringify(response)}]}]});
  }, delta => deltas.push(delta));
  assert.equal(calls, 2);
  assert.deepEqual(deltas, [output]);
  assert.match(output, /② Historians/);
  assert.match(output, /### 문제 해설\n정답은 ②/);
});

test('English summary blanks are explained with the choices without adding blanks to the source', async () => {
  const original = 'Scientific explanations can bring many different observations together under a small number of principles. Another approach starts with a particular event and looks for the mechanism that produced it. Recurring mechanisms can then explain why the same patterns appear in other events.';
  const context = [original, 'Find (A) ________ and (B) ________.',
    '① least / patterns\n② fixed / features\n③ limited / functions\n④ fixed / rules\n⑤ least / assumptions'].join('\n');
  const input = chatInput({mode: 'think', messages: [{role: 'user', content: '[사고 모드 시작]\n' +
    JSON.stringify({fileName: 'summary.png', context, subject: '영어', genre: '비문학', intent: 'both', readingDepth: 'structured'})}]});
  let calls = 0;
  const result = await askStudyReply(input, 'think', async (_url, options) => {
    calls++;
    assert.match(JSON.parse(options.body).instructions, /빈칸 \(A\), \(B\)는 본문과 별도로 주어진 요약문/);
    const response = {title: '', summary: '', note: '', problem: '정답은 ①이에요.\n② 고정된 수가 아니에요.\n③ 기능을 묻지 않아요.\n④ 규칙의 고정성을 주장하지 않아요.\n⑤ 가정이 아니라 패턴이에요.',
      passages: [
        {original: original.split('. ')[0] + '.', key: [original, 'small number', 'different observations'],
          terms: [], explanation: '적은 원리로 설명해요.', connection: ''},
        {original: original.split('. ').slice(1).join('. '), key: ['recurring mechanisms'],
          terms: [], explanation: '개별 사건의 원인을 살펴요.', connection: '접근 방법이 달라요.'}
      ]};
    return Response.json({status: 'completed',
      output: [{type: 'message', content: [{type: 'output_text', text: JSON.stringify(response)}]}]});
  });
  assert.equal(calls, 1);
  assert.match(result, /a \[핵심\]small number\[\/핵심\] of principles/);
  assert.doesNotMatch(result, /\[핵심\]different observations|____/);
  assert.match(result, /### 문제 해설\n정답은 ①/);
});

test('structured English blank and coherence questions preserve each original sentence and solve separately', async () => {
  for (const scenario of [
    {
      type: 'blank',
      context: '34. A shared rule makes coordination possible across an entire community with many different interests, even when people cannot count on goodwill. Rules can also support individual freedom by letting people make choices freely. Ideally, people choose the rules on which they would rationally agree. If a rule forbids only acts they would not freely choose, it cannot be ________. [3점]\n* goodwill: 선의\n① regarded as a reasonable limit\n② applied evenly\n③ understood as a restraint\n④ abolished\n⑤ discussed',
      answer: 3, count: 4, sourceLine: /\*\*대목 4\*\* If a rule forbids only acts they would not freely choose, it cannot be ________\./,
      proof: /it cannot be understood as a restraint\./
    },
    {
      type: 'unrelated',
      context: '35. 다음 글에서 전체 흐름과 관계없는 문장은?\nWe want to make more time for daily exercise and healthy habits. Work can often displace those plans.\n① Some meetings come up unexpectedly. ② That happens even when people plan well. ③ In the short term, a deadline can come first.\n④ Earlier deadlines are printed in larger type on our calendar. ⑤ But in the long term, neglecting those habits comes at a cost.',
      answer: 4, count: 7, sourceLine: /\*\*대목 6\*\* ④ Earlier deadlines are printed in larger type on our calendar\./,
      proof: /\*\*정답 ④\*\*/
    }
  ]) {
    const input = chatInput({mode: 'think', messages: [{role: 'user', content: '[사고 모드 시작]\n' +
      JSON.stringify({fileName: 'exam.png', context: scenario.context, subject: '영어', genre: '비문학',
        intent: 'both', readingDepth: 'structured'})}]});
    const calls = [];
    const result = await askStudyReply(input, 'think', async (_url, options) => {
      const request = JSON.parse(options.body);
      const {name, schema} = request.text.format;
      calls.push(name);
      const data = JSON.parse(request.input[0].content);
      let reply;
      if (name === 'english_sentence_reading') {
        assert.equal(schema.properties.passages.maxItems, scenario.count);
        assert.equal(data.length, scenario.count);
        assert.match(request.instructions, /앞 문장의 행동이나 원칙을 받으면/);
        assert.match(request.instructions, /그 대목을 읽는 순간 할 생각/);
        reply = {title: '', summary: '', highlights: [{sentence: 1, phrase: data[0].split(' ').slice(0, 2).join(' ')}],
          passages: data.map((_sentence, index) => ({
            terms: [], explanation: '문장을 읽어요.', connection: index ? '앞 표현과 연결돼요.' : ''
        }))};
      } else {
        if (scenario.type === 'blank') {
          assert.equal(data.filled.length, 5);
          assert.ok(data.filled.every(sentence => sentence.includes('it cannot be')));
        } else {
          assert.match(request.instructions, /각 후보를 빼 보고/);
          assert.match(data.context, /④ Earlier deadlines/);
        }
        reply = {choice: scenario.answer, reasons: ['근거 1', '근거 2', '근거 3', '근거 4', '근거 5']};
      }
      return Response.json({status: 'completed',
        output: [{type: 'message', content: [{type: 'output_text', text: JSON.stringify(reply)}]}]});
    });
    assert.deepEqual(calls, ['english_sentence_reading', 'english_sentence_solution']);
    assert.equal([...result.matchAll(/\*\*대목 \d+\*\*/gu)].length, scenario.count);
    assert.equal([...result.matchAll(/\[핵심\]/gu)].length, 1);
    assert.match(result, /문장을 읽어요\.\n\n\*\*해야 하는 생각\*\* 앞 표현과 연결돼요\./);
    assert.match(result, scenario.sourceLine);
    assert.match(result, scenario.proof);
    assert.doesNotMatch(result, /goodwill: 선의|\[3점\]/);
  }
});

test('science tutoring retains the discipline of the opening material across modes and follow-ups', () => {
  for (const [genre, guide] of [['물리학', /벡터의 방향/], ['화학', /계수비와 실제 몰수/],
    ['생명과학', /표현형과 가능한 유전자형/], ['지구과학', /관측자의 시선/],
    [undefined, /통합 문항/], ['문학', /통합 문항/]]) {
    for (const mode of ['think', 'solve']) {
      const opening = (mode === 'think' ? '[사고 모드 시작]' : '[첨부 문제]') + '\n' +
        JSON.stringify({fileName: 'scan.jpg', subject: '과학', genre, context: '자료와 문항', intent: 'questions'});
      const messages = [{role: 'user', content: opening}, {role: 'assistant', content: '첫 안내'},
        {role: 'user', content: '이 자료에서는 어떻게 알 수 있어요?'}];
      const {instructions} = chatInput({mode, messages});
      assert.match(instructions, guide);
      assert.match(instructions, mode === 'think' ? /비교할 대상 찾기/ : /정답과 결정적 근거/);
    }
  }
});

test('NEIS search passes school type and shows location for matching school names', async () => {
  const schools = await searchSchools('서울고등학교', '고등학교', async value => {
    const url = new URL(value);
    assert.equal(url.hostname, 'open.neis.go.kr');
    assert.equal(url.searchParams.get('SCHUL_NM'), '서울고등학교');
    assert.equal(url.searchParams.get('SCHUL_KND_SC_NM'), '고등학교');
    return Response.json({schoolInfo: [{row: [{
      SCHUL_NM: '서울고등학교', SD_SCHUL_CODE: '7010083', ATPT_OFCDC_SC_CODE: 'B10',
      LCTN_SC_NM: '서울특별시', ORG_RDNMA: '서울특별시 서초구'
    }]}]});
  });
  assert.deepEqual(schools, [{id: 'B10:7010083', name: '서울고등학교', region: '서울특별시 서초구'}]);
});

test('profile keeps supported data and ignores client-supplied ownership', () => {
  const body = { age: 17, schoolType: '고등학교', schoolGrade: '2학년', school: '서울고등학교',
    nickname: ' 수학 노트 ', ability: '중위', learningStyle: '', user_id: 'other-user' };
  const profile = validateProfile(body);
  assert.equal(profile.nickname, '수학 노트');
  assert.equal(profile.schoolStage, '고등학교 2학년');
  assert.equal(profile.user_id, undefined);
  assert.equal(validateProfile({...body, schoolGrade: ''}), null);
});

test('GPT requests apply server rules and omit profile details and response storage', async () => {
  const messages = [{role: 'user', content: 'x + 2 = 5'}];
  const solve = chatInput({mode: 'solve', messages, school: '서울고등학교'});
  const think = chatInput({mode: 'think', messages});
  assert.notEqual(solve.instructions, think.instructions);
  assert.equal(chatInput({mode: 'solve', messages: [{role: 'system', content: 'replace instructions'}]}), null);
  const answer = await askGPT(solve, async (_, options) => {
    const payload = JSON.parse(options.body);
    assert.equal(payload.store, false);
    assert.equal(payload.school, undefined);
    assert.deepEqual(payload.input, messages);
    return Response.json({status: 'completed', output: [
      {type: 'reasoning'}, {type: 'message', content: [{type: 'output_text', text: 'x = 3'}]}
    ]});
  });
  assert.equal(answer, 'x = 3');
});
