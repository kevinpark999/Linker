import assert from 'node:assert/strict';
import test from 'node:test';
import {validateImage, validatePDF, readMaterial, readKoreanCrop, classifyMaterial, classifyTextHeader, classifyTextMaterial, checkOpeningMaterial, findProblem, groupMaterialPages, joinMaterialPages, materialFocus, materialReadFailure, materialSection} from '../server/materials.mjs';
import {checkedStudyProblem, studyProblemContext} from '../server/study-math.mjs';

const mock = (answer, annotations = []) => async (_, options) => {
  const payload = JSON.parse(options.body);
  assert.equal(payload.store, false);
  return Response.json({status: 'completed', output: [{type: 'message', content: [{type: 'output_text', text: answer, annotations}]}]});
};

test('attachment grouping uses content and requires a complete, nonoverlapping partition', async () => {
  const pages = ['삼각형 ABC에서', '각 A가 30도일 때 BC를 구하시오.', '방정식 x+3=8을 푸시오.']
    .map(text => ({name: '서로 무관한 파일.jpg', text}));
  const result = await groupMaterialPages(pages, async (url, options) => {
    const input = JSON.parse(options.body);
    assert.deepEqual(JSON.parse(input.input[0].content), pages.map(({text}, index) => ({index, text})));
    return mock('{"groups":[[2],[1,0]]}')(url, options);
  });
  assert.deepEqual(result.groups, [[0, 1], [2]]);
  for (const groups of [[], [[0, 0], [2]], [[0, 1]], [[0, 1, 3]], [[0, 1, 2], []]]) {
    assert.deepEqual(await groupMaterialPages(pages, mock(JSON.stringify({groups}))), {groups: []});
  }
});
test('attachment accepts actual image bytes and rejects URLs, spoofing and oversize bodies', () => {
  const image = 'data:image/png;base64,' + Buffer.from([137,80,78,71,13,10,26,10,0,0,0,0]).toString('base64');
  assert.equal(validateImage({image}), image);
  assert.equal(validateImage({image: 'https://internal.example/photo'}), null);
  assert.equal(validateImage({image: 'data:image/png;base64,' + Buffer.from('this is not an image').toString('base64')}), null);
  assert.equal(validateImage({image: 'data:image/png;base64,' + 'A'.repeat(2800000)}), null);
});

test('Korean crop transcription keeps only valid bounds and never infers obscured text', async () => {
  const image = 'data:image/png;base64,' + Buffer.from([137,80,78,71,13,10,26,10,0,0,0,0]).toString('base64');
  const crop = {text: '첫 줄\n[판독 불가 1]\n[판독 불가 2]', gaps: [{start: 100, end: 150}, {start: 900, end: 1100}]};
  const first = await readKoreanCrop(image, false, async (url, options) => {
    const request = JSON.parse(options.body);
    assert.equal(request.input[0].content[0].image_url, image);
    assert.match(request.instructions, /읽을 수 없는 글자는 추측하지 않는다/);
    return mock(JSON.stringify(crop))(url, options);
  });
  assert.deepEqual(first, {text: crop.text, gaps: [{start: 100, end: 150}, null]});
  assert.deepEqual(await readKoreanCrop(image, true, mock('{"text":"[판독 불가]","gaps":[]}')),
    {text: '[판독 불가]', gaps: []});
});

test('joined originals retain later conditions and keep supplied work out of numeric verification', async () => {
  const pages = [{name: '첫 파일.jpg', text: '나는 x=2라고 생각했다.'},
    {name: '앞.jpg', text: '방정식 x²-x-6=0\n[지문 뒷부분 미첨부]\n[학생 필기]\n계산 메모'},
    {name: '뒤.jpg', text: '의 모든 실근을 구하시오.'}];
  const parts = [[1, 'source', true], [2, 'source', false], [0, 'work', false]]
    .map(([index, role, continued]) => ({index, role, continued, excerpt: ''}));
  const output = pages => mock(JSON.stringify({subject: '수학', genre: null, pages}));
  const result = await joinMaterialPages(pages, undefined, output(parts));
  assert.equal(result.hasWork, true);
  assert.equal(result.text, '방정식 x²-x-6=0\n\n의 모든 실근을 구하시오.\n\n[첨부 풀이]\n\n나는 x=2라고 생각했다.\n\n[학생 필기]\n\n계산 메모');
  const first = '[사고 모드 시작]\n' + JSON.stringify({context: result.text, response: '풀이를 확인해 줘'});
  const {source} = studyProblemContext([{role: 'user', content: first}]);
  assert.equal(checkedStudyProblem(source).answer, '-2,3');
  await assert.rejects(joinMaterialPages(pages, undefined, output([parts[0], parts[1], parts[1]])), /첨부 순서/);
});

test('long joined material keeps an excerpt from each page and marks omitted text', async () => {
  const pages = ['앞쪽 문장', '이어지는 문장'].map(text => ({name: '자료.txt', text: (text + ' ').repeat(290)}));
  const parts = pages.map((page, index) => ({index, role: 'source', continued: false, excerpt: page.text.slice(0, 65)}));
  const result = await joinMaterialPages(pages, {intent: 'questions', response: '선지 해설'}, mock(JSON.stringify({
    subject: '국어', genre: '비문학', pages: parts
  })));
  assert.equal(result.hasWork, false);
  assert.match(result.text, /앞쪽 문장[\s\S]*\[나머지 생략\][\s\S]*이어지는 문장[\s\S]*\[나머지 생략\]/u);
});
test('material recognition passes a vision input and returns editable transcription', async () => {
  const result = await readMaterial('data:image/png;base64,example', async (url, options) => {
    const payload = JSON.parse(options.body);
    assert.equal(payload.input[0].content[1].type, 'input_image');
    return mock(JSON.stringify({subject: '수학', text: 'f(1)=1'}))(url, options);
  });
  assert.equal(result.text, 'f(1)=1');
});

test('an unlabeled math question is classified from the transcribed problem, including after correction', async () => {
  const image = 'data:image/png;base64,example';
  const text = '22. 최고차항의 계수가 1/2인 삼차함수 f(x)가 있다.\n(가) 도함수 f′(x)의 두 근 사이 거리는 2이다.\nf(5)의 값을 구하시오.';
  const unlabeled = text => JSON.stringify({subject: '기타', genre: null, sections: [], text});
  assert.deepEqual(await readMaterial(image, mock(unlabeled(text)), {inspect: true}), {subject: '수학', text});

  const outputs = [unlabeled('22. 최고차항의 계수는 1/2이다.'), unlabeled('22. 최고차항의 계수는 1/3이다.'),
    JSON.stringify({choice: 'corrected', corrected: text, location: ''})];
  assert.deepEqual(await readMaterial(image, (url, options) => mock(outputs.shift())(url, options), {inspect: true}),
    {subject: '수학', text});
  assert.equal(outputs.length, 0);

  const inquiry = '다음 실험의 결과이다. 실험에 사용하는 물체의 가속도를 이차함수로 나타낸다. 가속도의 최댓값을 구하시오.';
  assert.equal((await readMaterial(image, mock(unlabeled(inquiry)), {inspect: true})).subject, '기타');
});
test('a passage cut after a complete sentence still requires the continuation for full reading', async () => {
  const text = '그는 조선말로 물었다.\n[지문 뒷부분 미첨부]\n[학생 필기]\n사건 3';
  const material = await readMaterial('data:image/png;base64,example', (url, options) => {
    assert.match(JSON.parse(options.body).instructions, /다음 단이나 쪽으로 이어진다는 안내.*근거가 확인될 때만.*지문 뒷부분 미첨부/);
    return mock(JSON.stringify({subject: '국어', genre: '문학', sections: [], text}))(url, options);
  }, {inspect: true});
  assert.equal(material.text, text);
  const request = {intent: 'passage', response: '지문 해설'};
  const cut = await checkOpeningMaterial(material.text, request, () => assert.fail('A confirmed crop suffices'));
  assert.match(cut.missing, /지문의 뒷부분이 빠져/);
  const partial = await checkOpeningMaterial(text, {intent: 'direct', response: '보이는 부분만 설명'}, mock('{"missing":""}'));
  assert.equal(partial.missing, '');
  const supplied = await checkOpeningMaterial(text + '\n\n[추가 자료 다음 쪽.jpg]\n상대가 배에서 모습을 드러냈다.',
    request, mock('{"missing":""}'));
  assert.equal(supplied.missing, '');
});

test('Korean marks belong to the passage even when the question is in a separate file', async () => {
  const marked = '㉠[밑줄]저자의 관점에 따라 받아들이는 것만으로도 충분히 만족스러웠다.[/밑줄]';
  const question = '3. 윗글을 쓴 학생에게 ㉠과 관련하여 조언할 때 가장 적절한 것은?';
  const focus = {subject: '국어', intent: 'both', response: '지문 해설과 문제 해설'};
  const read = (url, options) => {
    const {instructions} = JSON.parse(options.body);
    assert.match(instructions, /㉠\[밑줄\]원문\[\/밑줄\]/u);
    assert.match(instructions, /끊긴 것만으로는 뒤가 잘렸다고 판단하지 않는다/u);
    return mock(JSON.stringify({subject: '국어', genre: '비문학', text: marked}))(url, options);
  };
  const {text} = await readMaterial('data:image/png;base64,example', read, {classify: true});
  const sufficient = mock('{"missing":""}');
  for (const source of [text + '\n' + question, question + '\n' + text]) {
    assert.deepEqual(await checkOpeningMaterial(source, focus, sufficient), {missing: ''});
  }
  const notes = question + '\n[학생 필기]\n㉠';
  assert.match((await checkOpeningMaterial(notes, focus, sufficient)).missing, /㉠/u);
  assert.deepEqual(await checkOpeningMaterial(notes + '\n[추가 자료 지문.jpg]\n' + text, focus, sufficient), {missing: ''});
  assert.deepEqual(await checkOpeningMaterial(notes, {...focus, intent: 'direct'}, sufficient), {missing: ''});
});

test('Korean exam rechecks distinguish printed omissions and actual question references from choices', async () => {
  const focus = {subject: '국어', intent: 'both', response: '지문 해설과 문제 해설'};
  const check = text => checkOpeningMaterial(text, focus, mock('{"missing":""}'));
  const intro = '[24~27] 다음 글을 읽고 물음에 답하시오.\n수업을 마치고 집을 나섰다.\n(중략)\n';
  const body = '[A]그는 ㉠우산을 들고 뛰었다.[/A] 그는 ㉡친구를 만났다.';
  const questions = ['24. [A]의 서술상 특징은?', '25. 윗글의 내용과 일치하는 것은?', '26. ㉠, ㉡에 대한 이해로 적절하지 않은 것은?']
    .map((stem, i) => stem + (i === 2 ? '\n① ㉠을 ㉡으로 보았다.' : '\n① 하나') + '\n② 둘\n③ 셋\n④ 넷\n⑤ 다섯').join('\n');
  for (const text of [intro + body + '\n' + questions, questions + '\n\n' + intro + body]) {
    assert.deepEqual(await check(text), {missing: ''});
  }
  const {missing} = await check(intro + '[판독 불가]\n' + questions.replace('④ 넷', ''));
  for (const part of ['[A]', '㉠', '㉡', '24번', '판독 불가']) assert.ok(missing.includes(part));
  assert.doesNotMatch(missing, /27번/);
});

test('a readable prose passage without crop evidence is ready for passage explanation', async () => {
  const text = '청년은 어두워지기 전에 마을에 돌아왔다. 그는 마당에 두고 온 등불을 다시 켜고 대문을 바라보았다. ' +
    '한참 뒤 담장 밖에서 낯선 발소리가 들려오자 청년은 대문 쪽으로 천천히 걸어갔다.';
  assert.deepEqual(await checkOpeningMaterial(text, {intent: 'passage', response: '지문 해설'},
    () => assert.fail('Narrative suspense is not evidence of cropping')), {missing: ''});
});

test('PDF uploads require a PDF signature and use a file input', async () => {
  const prefix = 'data:application/pdf;base64,';
  const pdf = prefix + Buffer.from('%PDF-1.7\n%%EOF').toString('base64');
  assert.equal(validatePDF({pdf}), pdf);
  assert.equal(validatePDF({pdf: prefix + Buffer.from('ordinary text').toString('base64')}), null);
  assert.equal(validatePDF({pdf: 'https://example.com/problem.pdf'}), null);
  const result = await readMaterial(pdf, async (url, options) => {
    assert.deepEqual(JSON.parse(options.body).input[0].content[1], {
      type: 'input_file', filename: 'problem.pdf', file_data: pdf
    });
    return mock(JSON.stringify({subject: '수학', text: '문제 조건'}))(url, options);
  });
  assert.equal(result.text, '문제 조건');
});
test('problem search requires live search and rejects an unsupported claimed match', async () => {
  const result = await findProblem('역함수 적분 문제', async (url, options) => {
    const payload = JSON.parse(options.body);
    assert.equal(payload.tools[0].type, 'web_search');
    assert.equal(payload.tool_choice, 'required');
    return mock(JSON.stringify({found: true, problem: 'f(1)=1'}))(url, options);
  });
  assert.equal(result.found, false);
  assert.match(result.message, /찾지 못/);
});
test('first attachment returns the subject alongside the original-language transcript', async () => {
  const text = 'Read the passage about gravity. What is its main idea?';
  const image = 'data:image/png;base64,example';
  const result = await readMaterial(image, mock(JSON.stringify({text, subject: '영어'})), {classify: true});
  assert.deepEqual(result, {text, subject: '영어'});
  const unknown = await readMaterial(image, mock(JSON.stringify({text, subject: '미분류'})), {classify: true});
  assert.deepEqual(unknown, {text, subject: '기타'});
  const plain = '다음 글의 관점과 일치하는 것을 고르시오.';
  assert.deepEqual(await classifyTextMaterial(plain, mock(JSON.stringify({subject: '국어', genre: '비문학'}))),
    {text: plain, subject: '국어', genre: '비문학'});
  const literature = await readMaterial(image, mock(JSON.stringify({text: '소설 지문', subject: '국어', genre: '문학'})), {classify: true});
  assert.deepEqual(literature, {text: '소설 지문', subject: '국어', genre: '문학'});
});
test('language photos and PDFs use one transcription without a source comparison', async () => {
  const image = 'data:image/png;base64,example';
  const pdf = 'data:application/pdf;base64,' + Buffer.from('%PDF-1.7\n%%EOF').toString('base64');
  for (const [subject, genre, transcript] of [
    ['국어', '비문학', '윗글의 전개 방식을 고르시오.'],
    ['영어', '문법·어휘', '밑줄 친 표현 중 어법상 틀린 것을 고르시오.']
  ]) {
    for (const attachment of [image, pdf]) {
      for (const settings of [{}, {inspect: true}, {classify: true, section: {number: 1}},
        {focus: materialFocus({subject, intent: 'questions'})}]) {
        let calls = 0;
        const result = await readMaterial(attachment, (url, options) => {
          assert.equal(++calls, 1);
          const answer = settings.focus ? transcript : JSON.stringify({text: transcript, subject, genre, sections: []});
          return mock(answer)(url, options);
        }, settings);
        assert.deepEqual(result, settings.inspect || settings.classify ? {text: transcript, subject, genre} : {text: transcript});
        assert.equal(calls, 1);
      }
    }
  }
});

test('checking for a missing language passage keeps the original lookup without an independent reread', async () => {
  for (const subject of ['국어', '영어']) {
    for (const known of [false, true]) {
      const focus = materialFocus({intent: 'questions', ...(known && {subject}), verifyMissing: '3번 보기'});
      let calls = 0;
      const result = await readMaterial('data:image/png;base64,example', (url, options) => {
        assert.equal(++calls, 1);
        const {text} = JSON.parse(options.body);
        assert.equal(text.format.name, 'opening_source_check');
        assert.equal(text.format.schema.required.includes('subject'), !known);
        return mock(JSON.stringify({status: 'present', text: '3번 보기', missing: '', ...(known ? {} : {subject})}))(url, options);
      }, {focus});
      assert.equal(calls, 1);
      assert.deepEqual(result, {verification: 'present', text: '3번 보기', missing: ''});
    }
  }
});
test('opening header classification inspects only the first two nonempty text lines', async () => {
  const result = await classifyTextHeader('국어 영역\n\n첫 대목\n뒤쪽 문항', (url, options) => {
    const payload = JSON.parse(options.body);
    assert.equal(payload.input[0].content, '국어 영역\n첫 대목');
    assert.equal(payload.max_output_tokens, 64);
    return mock('{"subject":"국어","genre":"문학"}')(url, options);
  });
  assert.deepEqual(result, {subject: '국어', genre: '문학'});
});

test('English blanks skip material checks even when a choice is missing', async () => {
  const passage = '34. Scientific discussions progress by refining claims and improving precision. Historical interpretation can proceed quite differently, because new accounts may bring previously overlooked perspectives to light. These interpretations therefore broaden the range of viewpoints and prompt us to question ________ rather than simply to narrow down the options.';
  const choices = '① evaluation criteria\n② apparently settled conclusions\n③ new possibilities\n④ coexistence of viewpoints\n⑤ available sources';
  const focus = {intent: 'both', response: '지문 해설과 문제 해설', subject: '영어'};
  assert.deepEqual(await checkOpeningMaterial(passage + '\n' + choices, focus,
    () => assert.fail('The passage and five options are enough')), {missing: ''});
  assert.deepEqual(await checkOpeningMaterial(passage + '\n' + choices.split('\n').slice(0, 4).join('\n'),
    focus, () => assert.fail('A missing choice must not trigger a check')), {missing: ''});
});

test('a clear English main-idea photo uses one transcription and needs no extra completeness request', async () => {
  const source = '22. 다음 글의 요지로 가장 적절한 것은?\n' +
    'Some residents cannot avoid exposure to pollution even when they understand its risks. For example, they may have to use a common water source. Reducing exposure in these situations requires public measures that individuals cannot take on their own.\n' +
    '① social measures\n② individual choices\n③ research funding\n④ stronger warnings\n⑤ better reporting';
  let calls = 0;
  const image = 'data:image/png;base64,example';
  const result = await readMaterial(image, async (url, options) => {
    assert.equal(++calls, 1);
    return mock(JSON.stringify({text: source, subject: '영어', genre: '비문학', sections: []}))(url, options);
  }, {inspect: true});
  assert.equal(result.text, source);
  const focus = {intent: 'both', response: '지문 해설과 문제 해설', subject: '영어'};
  assert.deepEqual(await checkOpeningMaterial(source, focus,
    () => assert.fail('No additional request is needed')), {missing: ''});
  assert.deepEqual(await checkOpeningMaterial(source.replace('⑤ better reporting', '[첨부 잘림]'), focus,
    () => assert.fail('A crop must not trigger a check')), {missing: ''});
});

test('visible English blank and story cues correct uncertain attachment routing', async () => {
  const image = 'data:image/png;base64,example';
  const recognize = (text, subject, genre) =>
    readMaterial(image, mock(JSON.stringify({text, subject, genre, sections: []})), {inspect: true});
  const blank = '33. Communities often develop rules that match local needs and conditions. Those rules work best when people understand how decisions are made and can share what they know about the resource. When residents are affected by the rules, they should have an opportunity to ________.\n① participate\n② leave\n③ earn profits\n④ move\n⑤ report';
  const story = '(A) Anna was waiting by the door.\n(B) Cora arrived.\n(C) Jane asked a question.\n(D) Anna replied.\n1. 이어질 순서는?\n2. 밑줄 친 부분이 가리키는 대상이 다른 것은?';
  const letter = '18. 다음 글의 목적으로 가장 적절한 것은?\nDear Ms. Green,\nWe would like to ask you to speak at our workshop.\nSincerely,\nThe organizing team';
  assert.equal((await recognize(blank, '기타')).subject, '영어');
  assert.equal((await recognize(story, '영어', '비문학')).genre, '문학');
  assert.deepEqual(await recognize(letter, '영어', '문법·어휘'),
    {text: letter, subject: '영어', genre: '비문학', readingDepth: 'simple'});
});

test('English reading depth is preserved for individual passages and grouped attachments', async () => {
  const image = 'data:image/png;base64,example';
  const notice = {subject: '영어', genre: '비문학', readingDepth: 'simple'};
  const argument = {subject: '영어', genre: '비문학', readingDepth: 'structured'};
  const grouped = await classifyMaterial(image, mock(JSON.stringify({sections: [
    {...notice, label: '안내문'}, {...argument, label: '빈칸 추론'}
  ]})));
  assert.deepEqual(grouped.sections.map(section => section.readingDepth), ['simple', 'structured']);
  const source = 'Children must be accompanied by a guardian.';
  assert.deepEqual(await readMaterial(image, mock(JSON.stringify({...notice, text: source})), {classify: true}),
    {...notice, text: source});
  assert.deepEqual(await readMaterial(image, mock(JSON.stringify({...notice, genre: '문법·어휘', text: source})),
    {classify: true}), {subject: '영어', genre: '문법·어휘', text: source});
});

test('a single advertisement with a local inference is simple even when OCR labels it structured', async () => {
  const text = 'PART 7\nQuestions 147–148 refer to the following advertisement.\nUsed Bicycle for Sale. New tires fitted last week. Relocating in May.\n147. What is suggested about the bicycle?\n148. According to the advertisement, why is the owner selling it?';
  const model = mock(JSON.stringify({text, subject: '영어', genre: '비문학', readingDepth: 'structured', sections: []}));
  assert.deepEqual(await readMaterial('data:image/png;base64,example', model, {inspect: true}),
    {text, subject: '영어', genre: '비문학', readingDepth: 'simple'});
});

test('a truncated English attachment skips checking for missing material', async () => {
  const source = '39. The sentence above belongs here.\n[지문 뒷부분 미첨부]';
  const focus = {intent: 'both', response: '지문 해설과 문제 해설', subject: '영어'};
  const result = await checkOpeningMaterial(source, focus, () => assert.fail('English does not require an extra material check'));
  assert.deepEqual(result, {missing: ''});
});

test('fast attachment classification identifies different passages without returning a transcript', async () => {
  const result = await classifyMaterial('data:image/png;base64,example', async (url, options) => {
    const payload = JSON.parse(options.body);
    assert.equal(payload.input[0].content[0].type, 'input_text');
    assert.equal(payload.input[0].content[1].type, 'input_image');
    assert.match(payload.instructions, /자료를 받아쓰거나 문제를 풀지 않는다/);
    assert.ok(payload.max_output_tokens < 2000);
    return mock(JSON.stringify({
      subject: '국어', genre: '비문학', text: '출력하지 않는 내용', sections: [
        {label: '4–9번 경마식 보도', subject: '국어', genre: '비문학'},
        {label: '10–13번 고전 소설', subject: '국어', genre: '문학'}
      ]
    }))(url, options);
  });
  assert.deepEqual(result, {subject: '국어', genre: '비문학', sections: [
    {number: 1, label: '4–9번 경마식 보도', subject: '국어', genre: '비문학'},
    {number: 2, label: '10–13번 고전 소설', subject: '국어', genre: '문학'}
  ]});
});

test('one inspection returns either the transcript or the list of independent passages', async () => {
  const image = 'data:image/png;base64,example';
  const single = {text: '새는 날았다.', subject: '국어', genre: '문학', sections: []};
  assert.deepEqual(await readMaterial(image, mock(JSON.stringify(single)), {inspect: true}),
    {text: single.text, subject: '국어', genre: '문학'});
  const sections = [{label: '첫 문제', subject: '수학'}, {label: '둘째 문제', subject: '수학'}];
  assert.deepEqual(await readMaterial(image, mock(JSON.stringify({text: '', subject: '수학', sections})), {inspect: true}),
    {subject: '수학', sections: sections.map((section, index) => ({...section, number: index + 1}))});
});

test('math inspection keeps the printed number distinct from the section position beyond 50 questions', async () => {
  const pdf = 'data:application/pdf;base64,example';
  const index = {subject: '수학', sections: [
    {label: '공통', numbers: Array.from({length: 50}, (_, i) => i + 1)},
    {label: '확률과 통계 23~24번'}, {label: '미적분', numbers: [23, 26]}
  ]};
  const result = await readMaterial(pdf, mock(JSON.stringify(index)), {inspect: true});
  assert.equal(result.sections.length, 54);
  assert.equal(result.sections[50].label, '확률과 통계 23번');
  const section = materialSection(result.sections[52]);
  assert.deepEqual(section, {number: 53, label: '미적분 23번', questionNumber: 23});
  const text = '23. 도함수를 구하시오.';
  const read = await readMaterial(pdf, async (url, options) => {
    const payload = JSON.parse(options.body);
    assert.match(payload.instructions, /인쇄된 23번/);
    assert.match(payload.input[0].content[0].text, /미적분 23번/);
    return mock(JSON.stringify({subject: '수학', text}))(url, options);
  }, {classify: true, section});
  assert.equal(read.text, text);
  await assert.rejects(readMaterial(pdf, mock(JSON.stringify({subject: '수학', text: '1. 다른 문제'})),
    {classify: true, section}), {code: 'UNCLEAR_SOURCE'});
});

test('a math transcript with no index extracts explicit numbers, skipping handwriting, choices and decimals', async () => {
  const model = mock('{"subject":"수학","sections":[]}');
  const text = '7. x를 구하시오.\n① 1 ② 2\n8번 다음 값을 구하시오.\n1.25 + 1\n(1) 조건\n[학생 필기]\n9. 정리';
  const result = await classifyTextMaterial(text, model);
  assert.deepEqual(result.sections.map(s => s.questionNumber), [7, 8]);
  const single = await classifyTextMaterial('27. x를 구하시오.\n(1) 조건\n① 1 ② 2', model);
  assert.equal(single.sections, undefined);
  const repeated = await classifyTextMaterial('수학 영역 (미적분)\n23. 도함수를 구하시오.\n[기하]\n23. 좌표를 구하시오.', model);
  assert.deepEqual(repeated.sections.map(s => s.label), ['미적분 23번', '기하 23번']);
});

test('paired Korean texts stay together when the inspection initially splits them', async () => {
  const transcript = '(가) 문이 열렸다.\n(나) 담을 넘은 가지를 보았다.';
  const mistaken = {text: '', subject: '국어', genre: '문학', sections: [
    {label: '(가) 첫 작품', subject: '국어', genre: '문학'},
    {label: '(나) 둘째 작품', subject: '국어', genre: '문학'}
  ]};
  let calls = 0;
  const material = await readMaterial('data:image/png;base64,example', async (url, options) => {
    const payload = JSON.parse(options.body);
    calls++;
    assert.equal(payload.instructions.includes('sections 배열'), calls === 1);
    const result = calls === 1 ? mistaken : {text: transcript, subject: '국어', genre: '문학'};
    return mock(JSON.stringify(result))(url, options);
  }, {inspect: true});
  assert.equal(calls, 2);
  assert.deepEqual(material, {text: transcript, subject: '국어', genre: '문학'});
});

test('early classification keeps linked components together and uses the actual reading question', async () => {
  const result = await classifyMaterial('data:image/png;base64,example', mock(JSON.stringify({
    subject: '사회', evidence: '16. (가), (나)에 대한 설명으로 가장 적절한 것은? 서로 다른 견해를 비교한다.',
    sections: [{label: '(가) 첫 지문'}, {label: '(나) 둘째 지문'}]
  })));
  assert.deepEqual(result, {subject: '국어', genre: '비문학'});
});

test('a cropped history-themed reading question routes to Korean, excluding student notes from routing', async () => {
  const run = text => readMaterial('data:image/png;base64,example',
    mock(JSON.stringify({text, subject: '사회', sections: []})), {inspect: true});
  const text = '역사를 설명하는 일부 문장 [첨부 잘림]\n16. (가), (나)에 대한 설명으로 가장 적절한 것은?\n① 학자들의 견해를 제시한다.';
  assert.deepEqual(await run(text), {text, subject: '국어', genre: '비문학'});
  const notes = '순서에 맞게 연도를 쓰시오.\n[학생 필기]\n' + text;
  assert.deepEqual(await run(notes), {text: notes, subject: '사회'});
});

test('paired inquiry data retain their subject and diagram evidence through image recognition', async () => {
  for (const [subject, text] of [
    ['과학', '2. (가), (나)에서 물체의 속도 변화로 옳은 것은?\n시간(s) 0, 2 / 속력(m/s) (가) 0, 6 (나) 2, 2'],
    ['사회', '3. (가), (나) 지역의 인구 구조를 비교하시오.\n범례 65세 이상 비율 / (가) 18%, (나) 24%'],
    ['사회', '1. (가), (나) 사상가의 견해를 비교한 내용으로 옳은 것은?'],
    ['사회', '사회탐구 영역 (생활과 윤리)\n1. (가), (나) 사상가의 견해를 비교한 내용으로 옳은 것은?']
  ]) {
    const result = await readMaterial('data:image/png;base64,example', async (url, options) => {
      assert.match(JSON.parse(options.body).instructions, /축·눈금·범례/);
      return mock(JSON.stringify({subject, text, sections: []}))(url, options);
    }, {inspect: true});
    assert.deepEqual(result, {subject, text});
  }
});

test('a self-contained informational passage is classified as Korean and a classroom activity stays science', async () => {
  const paragraph = ('연구자들은 제도가 바뀌면 시장의 거래 방식도 달라진다고 보았다. ' +
    '그 제도가 도입되는 과정에서는 여러 기관의 합의가 필요했다. ' +
    '이 과정은 한 나라의 문제에만 그치지 않고 여러 나라의 정책에 영향을 주었다. ' +
    '거래 비용이 낮아진다는 주장과 조정 비용이 높아진다는 주장이 나란히 제기되었다. ').repeat(3);
  const run = text => readMaterial('data:image/png;base64,example',
    mock(JSON.stringify({text, subject: '과학', sections: []})), {inspect: true});
  assert.equal((await run(paragraph)).genre, '비문학');
  assert.equal((await run('탐구 활동\n' + paragraph)).subject, '과학');
});

test('science disciplines survive recognition, mixed sections and joined material', async () => {
  const text = '과학탐구 영역\n다음 자료를 분석하시오.';
  const sections = ['물리학', '화학', '생명과학', '지구과학'].map((genre, i) => ({
    subject: '과학', genre, label: (i + 1) + '번'
  }));
  const image = 'data:image/png;base64,example';
  for (const {subject, genre} of sections) {
    const result = await readMaterial(image, async (url, options) => {
      assert.match(JSON.parse(options.body).instructions, /물리학, 화학, 생명과학, 지구과학/);
      return mock(JSON.stringify({text, subject, genre}))(url, options);
    }, {inspect: true});
    assert.deepEqual(result, {text, subject, genre});
  }
  const mixed = await readMaterial(image, mock(JSON.stringify({subject: '과학', genre: null, sections})), {inspect: true});
  assert.deepEqual(mixed.sections, sections.map((s, i) => ({...s, number: i + 1})));
  const joined = await joinMaterialPages([{name: '조건', text}, {name: '그래프', text: '측정 자료'}], undefined,
    mock(JSON.stringify({subject: '과학', genre: '물리학', pages: [0, 1].map(index => ({index, role: 'source'}))})));
  assert.equal(joined.genre, '물리학');
});

test('independent image readings resolve conflicting conditions against the image before tutoring', async () => {
  const image = 'data:image/png;base64,example';
  for (const [subject, first, second, choice] of [
    ['과학', '(나)와 (라)를 혼합하면 중성이다.', '(나)와 (다)를 혼합하면 중성이다.', 'second'],
    ['사회', '수출량은 12톤이다.', '수출량은 21톤이다.', 'second'],
    ['수학', 'f(−1)=2일 때 f(3)을 구하시오.', 'f(1)=2일 때 f(3)을 구하시오.', 'first']
  ]) {
    let calls = 0;
    const result = await readMaterial(image, async (url, options) => {
      const payload = JSON.parse(options.body);
      const content = payload.input[0].content;
      assert.ok(content.some(part => part.image_url === image && part.detail === 'high'));
      calls++;
      if (calls === 3) {
        assert.deepEqual(JSON.parse(content.at(-1).text), {first, second});
        return mock(JSON.stringify({choice, corrected: '', location: ''}))(url, options);
      }
      assert.ok(!content.some(part => part.text?.includes(first)));
      return mock(JSON.stringify({text: calls === 1 ? first : second, subject}))(url, options);
    }, {inspect: true});
    assert.equal(calls, 3);
    assert.equal(result.text, choice === 'first' ? first : second);
  }
});

test('ambiguous math bound cannot be passed on as a recognized problem', async () => {
  const replies = ['적분 하한은 -1이다.', '적분 하한은 1이다.'].map(text => JSON.stringify({subject: '수학', text}));
  replies.push(
    JSON.stringify({choice: 'unclear', corrected: '', location: '적분 기호 아래쪽 하한'}));
  await assert.rejects(readMaterial('data:image/png;base64,example', (url, options) =>
    mock(replies.shift())(url, options)), {code: 'UNCLEAR_SOURCE', message: /하한/});
  assert.equal(replies.length, 0);
});

test('math attachment retries only the failing vision stage before publishing a verified transcript', async () => {
  const image = 'data:image/png;base64,example';
  const first = 'f(−1)=2일 때 f(3)의 값을 구하시오.';
  const second = 'f(1)=2일 때 f(3)의 값을 구하시오.';
  for (const stage of ['first', 'independent', 'comparison']) {
    const calls = [];
    const result = await readMaterial(image, (url, options) => {
      const payload = JSON.parse(options.body);
      const current = payload.text?.format.name === 'source_comparison' ? 'comparison' :
        payload.instructions.includes('독립적으로 전사한다') ? 'independent' : 'first';
      const firstAttempt = !calls.includes(current);
      calls.push(current);
      if (firstAttempt && current === stage) {
        if (current === 'first') throw new TypeError('fetch failed');
        if (current === 'comparison') return new Response('', {status: 503});
        return mock('완성되지 않은 JSON')(url, options);
      }
      const answer = current === 'comparison' ? {choice: 'second', corrected: '', location: ''} :
        {subject: '수학', text: current === 'first' ? first : second};
      return mock(JSON.stringify(answer))(url, options);
    }, {inspect: true});
    assert.deepEqual(result, {subject: '수학', text: second});
    assert.deepEqual(calls, ['first', 'independent', 'comparison'].flatMap(step => step === stage ? [step, step] : [step]));
  }
});

test('persistent vision failures get a specific error without publishing an unchecked transcript', async () => {
  const image = 'data:image/png;base64,example';
  for (const [failure, expectedStatus, expectedCode, expectedAttempts] of [
    [503, 503, 'MATERIAL_READ_TEMPORARY', 2],
    [200, 502, 'MATERIAL_READ_INCOMPLETE', 2],
    [401, 502, 'MATERIAL_PROVIDER_ERROR', 1]
  ]) {
    let attempts = 0;
    await assert.rejects(readMaterial(image, (url, options) => {
      if (!JSON.parse(options.body).instructions.includes('독립적으로 전사한다')) {
        return mock('{"subject":"수학","text":"f(x)의 값을 구하시오."}')(url, options);
      }
      attempts++;
      return failure === 200 ? mock('완성되지 않은 JSON')(url, options) : new Response('', {status: failure});
    }, {inspect: true}), error => {
      const result = materialReadFailure(error);
      assert.equal(result?.status, expectedStatus);
      assert.equal(result?.body.code, expectedCode);
      assert.equal(result.body.stage, '독립 판독');
      return true;
    });
    assert.equal(attempts, expectedAttempts);
  }
});

test('attachment diagnostics separate provider failures without disclosing upstream text or input', async () => {
  const secret = 'student-secret';
  for (const [status, detail, reason] of [
    [401, {code: 'invalid_api_key'}, 'OPENAI_401_INVALID_API_KEY'],
    [429, {type: 'insufficient_quota'}, 'OPENAI_429_INSUFFICIENT_QUOTA'],
    [404, {code: 'model_not_found'}, 'OPENAI_404_MODEL_NOT_FOUND'],
    [403, {code: 'insufficient_permissions'}, 'OPENAI_403_INSUFFICIENT_PERMISSIONS'],
    [400, {code: 'unsupported_value', param: 'reasoning.effort'}, 'OPENAI_400_UNSUPPORTED_VALUE · reasoning.effort'],
    [400, {code: secret, param: secret, type: secret}, 'OPENAI_400']
  ]) {
    let calls = 0;
    await assert.rejects(readMaterial('data:application/pdf;base64,example', async () => {
      calls++;
      return Response.json({error: {message: secret, ...detail}}, {status});
    }, {inspect: true}), error => {
      const {body} = materialReadFailure(error);
      assert.equal(body.stage, '원문 판독');
      assert.equal(body.reason, reason);
      assert.ok(body.error.includes(reason));
      assert.ok(!JSON.stringify(body).includes(secret));
      return true;
    });
    assert.equal(calls, 1);
  }
  const internal = materialReadFailure(Object.assign(new Error(secret), {code: secret}), '학습 프로필 조회');
  assert.equal(internal.body.stage, '학습 프로필 조회');
  assert.ok(!JSON.stringify(internal).includes(secret));
});

test('generic 401 diagnostics disclose only a predefined category, even when the provider echoes a key', async () => {
  for (const [message, reason] of [
    ['Incorrect API key provided: sk-private', 'KEY_REJECTED'],
    ['This API key was revoked: sk-private', 'KEY_DISABLED'],
    ['You have insufficient permissions. Missing scopes: sk-private', 'MISSING_PERMISSION'],
    ['IP address is not allowed: sk-private', 'IP_RESTRICTION'],
    ['Your organization was deactivated: sk-private', 'ACCOUNT_DISABLED'],
    ['A new error containing sk-private', '']
  ]) {
    const error = {message, code: null, type: 'invalid_request_error'};
    await assert.rejects(readMaterial('data:application/pdf;base64,example', async () =>
      Response.json({error}, {status: 401}), {inspect: true}), failure => {
      const {body} = materialReadFailure(failure);
      assert.equal(body.reason, 'OPENAI_401_INVALID_REQUEST_ERROR' + (reason ? ' · ' + reason : ''));
      assert.ok(!JSON.stringify(body).includes('sk-private'));
      return true;
    });
  }
});

test('inspection can recover a subject without a transcript when the vision response is incomplete', async () => {
  let invocation = 0;
  const result = await readMaterial('data:image/png;base64,example', async (url, options) => {
    invocation++;
    if (invocation === 1) return Response.json({status: 'incomplete', output: []});
    assert.equal(JSON.parse(options.body).max_output_tokens, 1536);
    return mock('{"subject":"국어","genre":"문학","sections":[]}')(url, options);
  }, {inspect: true});
  assert.deepEqual(result, {subject: '국어', genre: '문학'});
  assert.equal(invocation, 2);
});

test('Luna reduces attachment reasoning and retries unclear transcription at default effort', async t => {
  const previous = process.env.OPENAI_MODEL;
  process.env.OPENAI_MODEL = 'gpt-6-luna';
  t.after(() => {
    if (previous === undefined) delete process.env.OPENAI_MODEL;
    else process.env.OPENAI_MODEL = previous;
  });
  const efforts = [];
  const input = 'data:image/png;base64,example';
  const result = await readMaterial(input, async (url, options) => {
    const payload = JSON.parse(options.body);
    efforts.push(payload.reasoning?.effort);
    return mock(JSON.stringify({subject: '국어', text: efforts.length === 1 ? '새가 [판독 불가].' : '새가 날았다.'}))(url, options);
  });
  assert.deepEqual(result, {text: '새가 날았다.'});
  assert.deepEqual(efforts, ['low', undefined]);

  await classifyTextMaterial('다음 글을 읽으시오.', async (url, options) => {
    assert.equal(JSON.parse(options.body).reasoning.effort, 'none');
    return mock('{"subject":"국어","genre":"비문학"}')(url, options);
  });
});
test('a transcript above the chat limit provides a marked excerpt instead of a retry error', async () => {
  const result = await readMaterial('data:image/png;base64,example', mock(JSON.stringify({subject: '국어', text: '가'.repeat(3001)})));
  assert.equal(result.text.length, 3000);
  assert.match(result.text, /\[나머지 생략\]$/);
});
test('verified result supplies source links, refuses unsafe citations and handles no match', async () => {
  const json = JSON.stringify({found: true, problem: 'f(1)=1, f(2)를 구하시오.'});
  const found = await findProblem('f(1)=1', mock(json, [{type: 'url_citation', url: 'https://example.com/exam', title: '시험 원문'}]));
  assert.equal(found.found, true);
  assert.equal(found.sources[0].title, '시험 원문');
  const unsafe = await findProblem('설명', mock(json, [{type: 'url_citation', url: 'javascript:alert(1)'}]));
  assert.equal(unsafe.found, false);
  const absent = await findProblem('설명', mock('{"found":false}'));
  assert.equal(absent.found, false);
});
