const assert = require('node:assert/strict');
const fs = require('node:fs');
const test = require('node:test');
const vm = require('node:vm');

test('mobile attachment buttons request their respective native pickers', async () => {
  const source = fs.readFileSync('output/material-input.js', 'utf8');
  const devices = [
    {userAgent: 'Mozilla/5.0 (iPhone)'},
    {userAgent: 'Mozilla/5.0 (Macintosh)', maxTouchPoints: 5},
    {userAgent: 'Mozilla/5.0 (Linux; Android 16)'},
    {userAgent: 'Mozilla/5.0 (Linux; Android 16)', directFilePicker: true},
    {userAgent: 'Mozilla/5.0', userAgentData: {platform: 'Android'}, directFilePicker: true}
  ];
  for (const {directFilePicker, ...device} of devices) {
    const element = () => ({handlers: {}, attributes: {},
      addEventListener(event, handler) { this.handlers[event] = handler; },
      setAttribute(name, value) { this.attributes[name] = value; }});
    const opened = [], inputs = [], statuses = [], staged = [];
    const composer = {append() {}, prepend() {}};
    const controls = ['camera', 'file', 'gallery'].map(pick => ({...element(), dataset: {pick}}));
    const view = {...element(), querySelector: () => composer, querySelectorAll: () => controls,
      closest: () => ({querySelectorAll: () => []})};
    const document = {addEventListener() {}, createElement(tag) {
      const node = {...element(), append() {}, replaceChildren() {}, showModal() {}, click() { opened.push(this); }};
      if (tag === 'input') inputs.push(node);
      return node;
    }};
    const navigator = {...device, mediaDevices: {getUserMedia() { assert.fail('Mobile uses native capture'); }}};
    let pickerResult = 'file';
    const directCalls = [];
    const window = directFilePicker ? {async showOpenFilePicker(options) {
      directCalls.push(options.multiple);
      if (pickerResult !== 'file') throw Object.assign(new Error(), {name: pickerResult});
      return [{getFile: async () => new File(['plain text'], '직접 선택.txt', {type: 'text/plain'})}];
    }} : {};
    vm.runInNewContext(source, {window, document, navigator});
    const material = window.linkerMaterial(view, null, {
      demo: true, status: value => statuses.push(value), busy() {}, stageBatch() {},
      stage: item => { staged.push(item.file.name); return true; }
    });
    const [camera, files, gallery] = inputs;
    for (const control of controls) control.handlers.click();
    await new Promise(setImmediate);
    assert.deepEqual(opened, directFilePicker ? [camera, gallery] : inputs);
    assert.deepEqual([camera.attributes.capture, files.attributes.capture, gallery.attributes.capture],
      ['environment', undefined, undefined]);
    assert.deepEqual(inputs.map(input => input.accept), ['image/*', 'application/octet-stream,application/pdf,text/plain', 'image/*']);
    assert.deepEqual(inputs.map(input => input.multiple), [false, true, true]);
    if (directFilePicker) {
      assert.deepEqual(staged, ['직접 선택.txt']);
      pickerResult = 'AbortError';
      await material.openFiles();
      assert.deepEqual(opened, [camera, gallery]);
      pickerResult = 'SecurityError';
      await material.openFiles();
      assert.deepEqual(directCalls, [true, true, true]);
      staged.length = 0;
    } else await material.openFiles();
    assert.equal(opened.at(-1), files);

    camera.files = [new File(['photo'], 'camera.jpg', {type: 'image/jpeg'})];
    camera.handlers.change();
    await new Promise(setImmediate);
    files.files = [new File(['photo'], 'saved.heic', {type: 'application/octet-stream'})];
    files.handlers.change();
    await new Promise(setImmediate);
    files.files = [new File(['video'], 'clip.mov', {type: 'video/quicktime'})];
    files.handlers.change();
    await new Promise(setImmediate);
    assert.deepEqual(staged, ['camera.jpg', 'saved.heic']);
    assert.deepEqual(statuses, ['PDF·텍스트·이미지 파일을 선택해 주세요.']);
  }
});

test('only a Korean source recheck enlarges small images and falls back above the upload limit', async () => {
  const source = fs.readFileSync('output/material-input.js', 'utf8');
  const controls = [];
  const element = () => ({dataset: {}, setAttribute() {}, append() {}, prepend() {}, replaceChildren() {},
    handlers: {}, addEventListener(name, handler) { this.handlers[name] = handler; }});
  const view = {...element(), querySelector: element, querySelectorAll: () => [], closest: () => view};
  const window = {}, sizes = [], staged = [];
  let blobSize = 2000000;
  const document = {addEventListener() {}, createElement(tag) {
    const node = element();
    if (tag === 'input') controls.push(node);
    if (tag === 'canvas') {
      node.getContext = () => ({drawImage() { sizes.push([node.width, node.height]); }});
      node.toBlob = resolve => resolve({size: blobSize, data: 'enlarged'});
    }
    return node;
  }};
  class FileReader {
    readAsDataURL(blob) { this.result = blob.data; this.onload(); }
  }
  vm.runInNewContext(source, {window, document, navigator: {userAgent: 'Android'}, FileReader,
    createImageBitmap: async file => ({...file, close() {}})});
  window.linkerMaterial(view, (_, request) => request.image, {
    demo: true, status() {}, busy() {}, stageBatch(items) { staged.push(...items); return true; }
  });
  controls[1].files = [[301, 758], [627, 759]].map(([width, height]) =>
    ({name: '시험지.png', type: 'image/png', size: 200000, width, height, data: 'original'}));
  controls[1].handlers.change();
  await new Promise(setImmediate);
  const focus = {subject: '국어', verifyMissing: '판독 불가 구절 확인'};
  for (const item of staged) {
    assert.equal(await item.read({}), 'original');
    assert.equal(await item.read({}, undefined, {...focus, subject: '영어'}), 'original');
    assert.equal(await item.read({}, undefined, focus), 'enlarged');
  }
  assert.deepEqual(sizes, [[602, 1516], [1254, 1518]]);
  blobSize++;
  assert.equal(await staged[0].read({}, undefined, focus), 'original');
});

test('Korean exam photos read original columns in order and retry only failed rows', async () => {
  const window = {};
  const source = fs.readFileSync('output/material-input.js', 'utf8')
    .replace('  window.linkerMaterial =', '  window.koreanExamReading = koreanExamReading;\n  window.linkerMaterial =');
  const draws = [];
  const pixels = new Uint8ClampedArray(240 * 320 * 4).fill(255);
  const paint = (start, end, from, to) => {
    for (let y = from; y < to; y++) for (let x = start; x < end; x++) {
      const i = (y * 240 + x) * 4;
      pixels.fill(45, i, i + 3);
    }
  };
  for (let y = 45; y < 280; y += 10) {
    paint(22, 111, y, y + 2);
    paint(129, 215, y, y + 2);
  }
  paint(120, 121, 43, 286);
  const document = {addEventListener() {}, createElement() {
    let bounds;
    return {getContext: () => ({fillRect() {}, drawImage(_, ...args) { bounds = args.slice(0, 4); },
      getImageData: () => ({data: pixels})}), toBlob(callback) { draws.push(bounds); callback({bounds, size: 200}); }};
  }};
  class FileReader {
    readAsDataURL(blob) { this.result = blob.bounds; this.onload(); }
  }
  let closed = 0;
  vm.runInNewContext(source, {window, document, FileReader,
    createImageBitmap: async () => ({width: 2400, height: 3200, close() { closed++; }})});
  for (const retryText of ['복구된 한 줄', '[판독 불가]']) {
    draws.length = 0;
    const post = async (url, {action, image: [x], retry}) => {
      assert.equal(url, '/api/material');
      assert.equal(action, 'read-korean-crop');
      if (retry) return {text: retryText};
      return !x ? {text: '왼쪽 앞\n[판독 불가 1]\n왼쪽 뒤', gaps: [{start: 125, end: 175}]} :
        {text: '오른쪽 전체', gaps: []};
    };
    const result = await window.koreanExamReading({}, post, {}, false);
    assert.deepEqual(draws, [[0, 0, 1200, 3200], [1200, 0, 1200, 3200], [0, 400, 1200, 160]]);
    assert.equal(result.text, `왼쪽 앞\n${retryText}\n왼쪽 뒤\n\n오른쪽 전체`);
    assert.deepEqual([...result.unclearRegions], retryText === '[판독 불가]' ? ['왼쪽 단 상단'] : []);
  }
  pixels.fill(255);
  for (let y = 45; y < 280; y += 10) paint(22, 215, y, y + 2);
  assert.equal(await window.koreanExamReading({}, () => assert.fail('No split for a single column'), {}, false), null);
  assert.equal(closed, 3);
});

test('multipart PDF uploads overlap and finish in file order', async () => {
  class FileReader {
    async readAsDataURL(blob) {
      this.result = 'data:application/pdf;base64,' + Buffer.from(await blob.arrayBuffer()).toString('base64');
      this.onload();
    }
  }
  const window = {};
  const source = fs.readFileSync('output/material-input.js', 'utf8')
    .replace('  function draw(', '  window.uploadPDF = uploadPDF;\n  function draw(');
  vm.runInNewContext(source, {window, document: {addEventListener() {}}, FileReader});
  const data = Buffer.alloc(8000001);
  data.write('%PDF-1.7');
  for (let index = 1; index <= 4; index++) data[index * 2000000] = index;
  const waiting = new Map();
  const completed = [];
  const result = await window.uploadPDF(new Blob([data]), async (path, request) => {
    assert.equal(path, '/api/material');
    if (request.action === 'start-pdf') return {ticket: 'test-ticket', partId: 'first'};
    if (request.action === 'pdf-part') {
      const index = Buffer.from(request.pdf.split(',')[1], 'base64')[0];
      return new Promise(resolve => {
        waiting.set(index, resolve);
        if (waiting.size === 4) {
          for (const part of [4, 2, 3, 1]) {
            completed.push(part);
            waiting.get(part)({partId: 'part_' + part});
          }
        }
      });
    }
    assert.equal(request.action, 'finish-pdf');
    assert.equal(request.prepareOnly, true);
    assert.deepEqual(Array.from(request.parts), ['first', 'part_1', 'part_2', 'part_3', 'part_4']);
    return {text: '지문'};
  }, {});
  assert.deepEqual(completed, [4, 2, 3, 1]);
  assert.equal(result.text, '지문');
});

function setupAttachmentChat(post = () => assert.fail('Nothing should be submitted before a file is chosen'),
  schedule = (callback, delay) => delay === 1000 ? queueMicrotask(callback) : setTimeout(callback, delay),
  checkOpening = () => ({missing: ''}), mode = 'solve') {
  class Element {
    constructor() { this.children = []; this.dataset = {}; this.value = ''; this.handlers = {}; this.classList = {add() {}, toggle() {}}; }
    append(...nodes) {
      for (const node of nodes) {
        if (typeof node === 'object') {
          const parent = node.parentElement;
          if (parent) parent.children.splice(parent.children.indexOf(node), 1);
          node.parentElement = this;
        }
        this.children.push(node);
      }
    }
    replaceChildren(...nodes) { this.children = nodes; }
    before() {}
    focus() {}
    setAttribute() {}
    addEventListener(event, handler) { this.handlers[event] = handler; }
  }
  const nodes = [];
  const document = {hidden: true, addEventListener() {}, removeEventListener() {},
    createElement(tag) { const node = new Element(); node.tag = tag; nodes.push(node); return node; }};
  const fields = new Map();
  const view = {querySelector: selector => {
    if (!fields.has(selector)) fields.set(selector, new Element());
    return fields.get(selector);
  }};
  let material;
  let pickerOpened = false;
  const window = {
    linkerMaterial(view, post, hooks) {
      material = hooks;
      return {reset() {}, lock() {}, enable() {}, hasAttachment: () => false, prepare: async value => value,
        openFiles() { pickerOpened = true; }};
    },
    linkerMathText(node, text) { node.textContent = (node.textContent || '') + text; }
  };
  const source = fs.readFileSync('output/live-study.js', 'utf8')
    .replace('  window.linkerStudy =', '  window.setupChat = setupChat;\n  window.linkerStudy =');
  vm.runInNewContext(source, {window, document, AbortController, AbortSignal, crypto, setTimeout: schedule, clearTimeout,
    requestAnimationFrame: callback => callback()});
  const route = (path, body, options) => body.action === 'check-opening' ? checkOpening(body) : post(path, body, options);
  const chat = window.setupChat(view, mode, route, () => {}, () => {});
  chat.enable(true);
  return {chat, material, nodes, fields, pickerOpened: () => pickerOpened};
}

test('deep study keeps the regular composer after lessons and restored exercise history', async () => {
  const sent = [];
  const {chat, nodes, fields} = setupAttachmentChat(async (_, request) => {
    sent.push(request);
    return {position: request.turnCount + 1, answer: '추가 설명'};
  }, undefined, undefined, 'think');
  const id = crypto.randomUUID();
  const turns = [{question: 'x²=4', answer: '두 근입니다.'}];
  const noPractice = () => assert.ok(!nodes.some(node => node.className === 'live-choices practice-panel' ||
    node.tag === 'button' && ['혼자 풀어보기', '한 문제 더 풀기'].includes(node.textContent)));
  chat.open({id, turns});
  noPractice();
  chat.open({id, turns: [...turns, {question: '혼자 풀어보기', answer: '예전 문제'}]});
  fields.get('.message').value = '원래 풀이를 설명해 주세요.';
  await fields.get('.send').handlers.click();
  assert.equal(sent.length, 1);
  assert.equal(sent[0].turnCount, 2);
  assert.equal(sent[0].practice, undefined);
  noPractice();
});

test('the restored Korean question card waits for the explanation button and forwards an optional answer', async () => {
  for (const choice of ['', '11번 ②']) {
    const sent = [];
    const {chat, nodes} = setupAttachmentChat(async (_, request) => {
      sent.push(request);
      return {position: 2, answer: '11번 해설', readingComplete: true};
    });
    const questionExercise = '11. 윗글의 내용과 일치하는 것은?\n① 독해\n② 문학';
    const opening = '[첨부 문제]\n' + JSON.stringify({subject: '국어', genre: '비문학', intent: 'both'});
    chat.open({id: crypto.randomUUID(), turns: [{question: opening, answer: '지문 해설', questionExercise}]});
    assert.equal(nodes.find(node => node.className === 'korean-question-source').textContent, questionExercise);
    nodes.find(node => node.className === 'korean-question-answer').value = choice;
    assert.equal(sent.length, 0);
    await nodes.find(node => node.textContent === '해설 보기').handlers.click();
    assert.equal(sent[0].question, choice ? `해설 보기\n내 답 ${choice}` : '해설 보기');
    assert.equal(sent[0].action, 'reveal-korean-questions');
    assert.ok(nodes.some(node => node.textContent === '11번 해설'));
  }
});

test('both modes leave the opening screen on attachment and restore it on New Question', async () => {
  for (const mode of ['think', 'solve']) {
    const {chat, fields, material} = setupAttachmentChat(undefined, undefined, undefined, mode);
    const empty = fields.get('.empty');
    const newQuestion = fields.get('.new-question').handlers.click;
    const page = name => ({file: {name}, image: 'image-data',
      read: async () => ({subject: '수학', text: 'x+1=4'})});
    chat.open();
    assert.equal(empty.hidden, false);
    material.stage(page('수학.jpg'));
    assert.equal(empty.hidden, true);
    newQuestion();
    assert.equal(empty.hidden, false);

    const pending = Promise.withResolvers();
    material.stageBatch([{...page('1.jpg'), read: () => pending.promise}, page('2.jpg')]);
    assert.equal(empty.hidden, true);
    newQuestion();
    pending.resolve({text: '늦게 도착한 판독 결과'});
    await new Promise(setImmediate);
    assert.equal(empty.hidden, false);

    chat.open({id: crypto.randomUUID(), turns: [{question: 'x+1=4', answer: 'x=3'}]});
    assert.equal(empty.hidden, true);
    newQuestion();
    assert.equal(empty.hidden, false);
  }
});

test('an interrupted math turn is resent once using the same request ID', async () => {
  const sent = [];
  const {material, nodes} = setupAttachmentChat(async (path, request) => {
    assert.equal(path, '/api/chat');
    sent.push({...request});
    if (sent.length === 1) throw Object.assign(new Error('interrupted'), {status: 503, code: 'CHAT_INTERRUPTED'});
    return {position: 1, answer: '양변에서 어떤 수를 뺄까요?'};
  }, undefined, undefined, 'think');
  material.stage({file: {name: '수학 문제.jpg'}, image: 'image-data', read: async () => ({text: 'x+1=4'})});
  await new Promise(setImmediate);
  nodes.find(node => node.textContent === '처음부터 모르겠어요').handlers.click();
  await new Promise(setImmediate);
  assert.equal(sent.length, 2);
  assert.ok(sent[0].requestId);
  assert.deepEqual(sent[0], sent[1]);
});

test('deep nonfiction prepares before a choice and saves the prepared answer after review', async () => {
  const requests = [];
  const review = Promise.withResolvers();
  const {material, nodes} = setupAttachmentChat(async (path, request) => {
    requests.push(request);
    if (request.action === 'prepare-opening') return {prepared: {answer: '첫 문단 해설'}};
    return {position: 1, answer: '첫 문단 해설'};
  }, undefined, () => review.promise, 'think');
  material.stage({file: {name: '국어 비문학.jpg'}, image: 'image-data',
    read: async () => ({text: '지문과 문항', subject: '국어', genre: '비문학'})});
  await new Promise(setImmediate);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].action, 'prepare-opening');
  assert.equal(requests[0].id, undefined);
  const choice = nodes.find(node => node.className === 'reading-choices').children[2].handlers.click();
  assert.equal(requests.length, 1);
  review.resolve({missing: ''});
  await choice;
  assert.equal(requests.length, 2);
  assert.equal(JSON.parse(requests[1].question.split('\n')[1]).intent, 'both');
  assert.equal(requests[1].prepared.answer, '첫 문단 해설');
});

test('a missing opening attachment offers both choices before any explanation is sent', async () => {
  for (const addMore of [false, true]) {
    const sent = [];
    const reviews = [];
    const {material, nodes, pickerOpened} = setupAttachmentChat(async (path, request) => {
      sent.push(JSON.parse(request.question.split('\n')[1]));
      return {position: 1, answer: '해설'};
    }, undefined, ({focus, text}) => {
      reviews.push({focus, text});
      return {missing: text.includes('13번 문제') ? '' : '지문만 있어요. 13번 문제와 선택지가 필요해요.'};
    });
    material.stage({file: {name: '국어 지문.jpg'}, image: 'image-data',
      read: async (options, section, focus) => focus?.verifyMissing
        ? {verification: 'absent', missing: '13번 문제와 선택지를 올려 주세요.'} : {text: '지문 본문'}});
    await new Promise(setImmediate);
    await nodes.find(node => node.className === 'reading-choices').children[2].handlers.click();
    const gate = nodes.find(node => node.className === 'reading-choices question-entrance');
    assert.equal(gate.hidden, false);
    assert.match(gate.children[0].textContent, /13번 문제와 선택지/);
    assert.deepEqual(gate.children.slice(1).map(node => node.textContent), ['이대로 진행', '추가 파일 업로드']);
    assert.equal(sent.length, 0);
    assert.equal(reviews[0].focus.intent, 'both');
    if (addMore) {
      gate.children[2].handlers.click();
      assert.equal(pickerOpened(), true);
      assert.equal(material.stage({file: {name: '문제.jpg'}, image: 'image-data', read: async () => ({text: '13번 문제'})}), true);
      await new Promise(setImmediate);
      assert.match(sent[0].context, /지문 본문[\s\S]*13번 문제/);
      assert.equal(reviews.length, 2);
    } else {
      await gate.children[1].handlers.click();
      assert.equal(sent[0].allowPartial, true);
      assert.equal(reviews.length, 1);
    }
    assert.equal(sent.length, 1);
    assert.equal(sent[0].intent, 'both');
    assert.equal(gate.hidden, true);
  }
});

test('material found on the original cancels an incorrect missing-material warning', async () => {
  const sent = [];
  const {material, nodes} = setupAttachmentChat(async (path, request) => {
    sent.push(JSON.parse(request.question.split('\n')[1]));
    return {position: 1, answer: '지문과 문항 해설'};
  }, undefined, () => ({missing: '문항이 필요해요.'}));
  material.stage({file: {name: '국어 시험.jpg'}, image: 'image-data',
    read: async (options, section, focus) => focus?.verifyMissing
      ? {verification: 'present', text: '1. 윗글의 내용과 일치하는 것은?\n① 앞 문단의 설명과 일치한다.'}
      : {text: '누락 없이 찍힌 지문의 인식 내용'}});
  await new Promise(setImmediate);
  await nodes.find(node => node.className === 'reading-choices').children[2].handlers.click();
  assert.equal(nodes.find(node => node.className === 'reading-choices question-entrance').hidden, true);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].checkedOriginal, true);
  assert.match(sent[0].context, /원본에서 다시 확인한 부분[\s\S]*윗글의 내용/);
});

test('Korean continue keeps both the first reading and legible text from an uncertain source recheck', async () => {
  const sent = [];
  let rechecks = 0;
  const {material, nodes} = setupAttachmentChat(async (_, request) => {
    sent.push(JSON.parse(request.question.split('\n')[1]));
    return {position: 1, answer: '읽을 수 있는 부분의 해설'};
  }, undefined, () => ({missing: '가운데 문장 일부를 읽지 못했어요.'}));
  material.stage({file: {name: '국어 지문.jpg'}, image: 'image-data',
    read: async (_, section, focus) => {
      if (!focus?.verifyMissing) return {text: '보이는 앞 문장.\n[판독 불가]\n보이는 뒤 문장.'};
      rechecks++;
      return {verification: 'uncertain', text: '가운데에서 새로 읽은 구절', missing: '가운데 문장 일부가 흐려요.'};
    }});
  await new Promise(setImmediate);
  await nodes.find(node => node.className === 'reading-choices').children[1].handlers.click();
  const gate = nodes.find(node => node.className === 'reading-choices question-entrance');
  assert.equal(gate.hidden, false);
  await gate.children[1].handlers.click();
  assert.equal(gate.hidden, true);
  assert.equal(rechecks, 1);
  assert.equal(sent[0].allowPartial, true);
  assert.match(sent[0].context, /보이는 앞 문장[\s\S]*보이는 뒤 문장[\s\S]*가운데에서 새로 읽은 구절/);
});

test('a question uploaded first recovers a missed passage mark before guided reading', async () => {
  const {checkOpeningMaterial} = await import('../server/materials.mjs');
  const {chatInput} = await import('../server/services.mjs');
  const sent = [], verified = [];
  const question = '3. 윗글을 쓴 학생에게 ㉠과 관련하여 <보기>를 바탕으로 조언할 때,\n그 내용으로 가장 적절한 것은?';
  const passage = '저자의 관점에 따라 받아들이는 것만으로도 충분히 만족스러웠다.';
  const marked = '㉠[밑줄]' + passage + '[/밑줄]';
  const {material, nodes} = setupAttachmentChat(async (path, request) => {
    if (request.action === 'group-pages') return {groups: [[0, 1]]};
    if (request.action === 'join-pages') {
      return {subject: '국어', genre: '비문학', text: request.pages.map(page => page.text).join('\n\n')};
    }
    if (request.action === 'prepare-opening') return {prepared: {answer: '첫 문단 해설'}};
    sent.push(request);
    return {position: 1, answer: '첫 문단 해설'};
  }, undefined, ({text, focus}) => checkOpeningMaterial(text, focus, async () => Response.json({
    status: 'completed', output: [{type: 'message', content: [{type: 'output_text', text: '{"missing":""}'}]}]
  })), 'think');
  const page = (name, text, recovered) => ({file: {name}, image: 'image-data',
    read: async (options, section, focus) => {
      if (!focus?.verifyMissing) return {text};
      verified.push([name, focus.verifyMissing]);
      return recovered ? {verification: 'present', text: recovered} : {verification: 'absent'};
    }});
  material.stageBatch([page('문제.jpg', question), page('지문.jpg', passage, marked)]);
  await new Promise(setImmediate);
  await nodes.find(node => node.className === 'reading-choices').children[2].handlers.click();
  assert.deepEqual(verified.map(([name]) => name), ['문제.jpg', '지문.jpg']);
  assert.ok(verified.every(([, focus]) => focus.includes('㉠')));
  assert.equal(sent.length, 1);
  assert.ok(!sent[0].prepared);
  const opening = JSON.parse(sent[0].question.split('\n')[1]);
  assert.equal(opening.checkedOriginal, true);
  assert.ok(opening.context.endsWith(marked));
  const messages = [{role: 'user', content: sent[0].question}];
  for (const content of ['첫 문단 해설', '둘째 문단 해설', '셋째 문단 해설']) {
    messages.push({role: 'assistant', content}, {role: 'user', content: '계속'});
  }
  const input = chatInput({mode: 'think', messages});
  assert.match(input.instructions, /원본과 추가 첨부를 재확인했다/);
  assert.match(input.instructions, /제공된 부분만으로 답이 확정되는 문항은 재첨부를 요구하지 말고 해설/);
  assert.ok(input.input[0].content.includes(marked));
});

test('independent sections in a single upload get a choice before any explanation', async () => {
  const {material, nodes} = setupAttachmentChat();
  const requested = [];
  material.stage({file: {name: '국어 혼합.jpg'}, image: 'image-data', read: async (options, section) => {
    if (section) { requested.push(section.number); return {text: '선택한 문학 지문'}; }
    return {sections: [{number: 1, label: '독서 지문', subject: '국어'},
      {number: 2, label: '현대소설', subject: '국어', genre: '문학'}]};
  }});
  await new Promise(setImmediate);
  const chooser = nodes.find(node => node.className === 'reading-choices batch-choices');
  assert.equal(chooser.hidden, false);
  assert.match(chooser.children[1].textContent, /독서 지문/);
  assert.match(chooser.children[2].textContent, /현대소설/);
  chooser.children[2].handlers.click();
  await new Promise(setImmediate);
  assert.deepEqual(requested, [2]);
  assert.equal(chooser.hidden, true);
});

test('a full math exam asks for the printed number before the elective or help type', async () => {
  const sent = [], reads = [];
  const {material, nodes} = setupAttachmentChat(async (_, request) => {
    sent.push(JSON.parse(request.question.split('\n')[1]));
    return {position: 1, answer: '조건부터 볼까요?'};
  }, undefined, undefined, 'think');
  const index = Promise.withResolvers();
  const math = nodes.find(node => node.className === 'reading-choices math-start-choices');
  const chooser = nodes.find(node => node.className === 'reading-choices batch-choices');
  material.stage({file: {name: '수능 수학.pdf'}, image: 'preview', read: async (_, section, focus, inspect) => {
    if (inspect) return index.promise;
    reads.push(section);
    return {subject: '수학', text: '23. 미분계수를 구하시오.'};
  }});
  await new Promise(setImmediate);
  assert.equal(math.hidden, true);
  const sections = ['공통 2번', '확률과 통계 23번', '미적분 23번', '기하 23번', '공통 10번'].map((label, i) =>
    ({label, number: i + 1, questionNumber: [2, 23, 23, 23, 10][i], subject: '수학'}));
  index.resolve({subject: '수학', sections});
  await new Promise(setImmediate);
  assert.equal(math.hidden, true);
  assert.equal(chooser.hidden, false);
  assert.match(chooser.children[0].textContent, /몇 번/);
  assert.deepEqual(chooser.children[2].children.map(node => node.textContent), ['2번', '10번', '23번']);
  const [field, go] = chooser.children[1].children;
  field.value = '99';
  go.handlers.click();
  assert.equal(reads.length, 0);
  field.value = '23번';
  field.handlers.keydown({key: 'Enter', preventDefault() {}});
  assert.equal(math.hidden, true);
  assert.deepEqual(chooser.children.slice(1, -1).map(node => node.textContent),
    ['확률과 통계 23번', '미적분 23번', '기하 23번']);
  chooser.children[2].handlers.click();
  await new Promise(setImmediate);
  assert.deepEqual(reads, [sections[2]]);
  assert.equal(chooser.hidden, true);
  assert.equal(math.hidden, false);
  assert.equal(sent.length, 0);
  await math.children[1].handlers.click();
  assert.equal(sent.length, 1);
  assert.match(sent[0].fileName, /미적분 23번/);
  assert.equal(sent[0].context, '23. 미분계수를 구하시오.');
  assert.equal(chooser.children[0].textContent, '다른 문항 선택');
});

test('several math images share one number picker and read only the chosen section', async () => {
  const reads = [];
  const {material, nodes} = setupAttachmentChat();
  material.stageBatch([[29, 30], [6, 7], [8]].map(numbers => ({
    file: {name: numbers[0] + '.jpg'}, image: 'preview',
    read: async (_, section, focus, inspect) => {
      if (inspect && numbers.length === 1) return {subject: '수학', text: '8. 값을 구하시오.'};
      if (inspect) return {sections: numbers.map((n, i) =>
        ({subject: '수학', number: i + 1, questionNumber: n, label: n + '번'}))};
      reads.push([numbers[0], section.questionNumber]);
      return {subject: '수학', text: '7. 값을 구하시오.'};
    }
  })));
  await new Promise(setImmediate);
  const chooser = nodes.find(node => node.className === 'reading-choices batch-choices');
  const grid = chooser.children[2];
  assert.deepEqual(grid.children.map(node => node.textContent), ['6번', '7번', '8번', '29번', '30번']);
  grid.children[1].handlers.click();
  await new Promise(setImmediate);
  assert.deepEqual(reads, [[6, 7]]);
  assert.equal(nodes.find(node => node.className === 'reading-choices math-start-choices').hidden, false);
});

test('a course-only math index still asks for a number and accepts an optional course', async () => {
  const {material, nodes} = setupAttachmentChat();
  const requests = [];
  material.stage({file: {name: '수학.pdf'}, image: 'preview', read: async (_, section) => {
    if (!section) return {sections: ['수학Ⅰ', '수학Ⅱ', '미적분'].map((label, i) =>
      ({subject: '수학', label, number: i + 1}))};
    requests.push([section.label, section.questionNumber]);
    return {subject: '수학', text: '24. 값을 구하시오.'};
  }});
  await new Promise(setImmediate);
  const chooser = nodes.find(node => node.className === 'reading-choices batch-choices');
  assert.equal(chooser.children.length, 2);
  assert.match(chooser.children[0].textContent, /몇 번/);
  const [field, go] = chooser.children[1].children;
  field.value = '미적분 24번';
  go.handlers.click();
  await new Promise(setImmediate);
  assert.deepEqual(requests, [['미적분 24번', 24]]);
});

test('more than 50 separate math photos retain all numbers and reuse the selected transcript', async () => {
  const requests = [];
  const {material, nodes} = setupAttachmentChat();
  material.stageBatch(Array.from({length: 55}, (_, i) => ({
    file: {name: i + '.jpg'}, image: 'preview',
    read: async (_, section, focus, inspect) => {
      requests.push(inspect);
      return {subject: '수학', text: (55 - i) + '. 다음 값을 구하시오.'};
    }
  })));
  await new Promise(setImmediate);
  const chooser = nodes.find(node => node.className === 'reading-choices batch-choices');
  const grid = chooser.children[2];
  assert.equal(grid.children.length, 55);
  assert.equal(grid.children[54].textContent, '55번');
  grid.children[54].handlers.click();
  await new Promise(setImmediate);
  assert.deepEqual(requests, Array(55).fill(true));
  assert.equal(nodes.find(node => node.className === 'reading-choices math-start-choices').hidden, false);
});

test('an unlabelled English grammar attachment is explained without a provisional opening question', async () => {
  const sent = [];
  const {promise, resolve} = Promise.withResolvers();
  const timers = new Map();
  const {material, nodes} = setupAttachmentChat(async (path, request) => {
    sent.push(JSON.parse(request.question.split('\n')[1]));
    return {position: 1, answer: '해설'};
  }, (callback, delay) => {
    timers.set(delay, callback);
  });
  material.stage({file: {name: 'attachment.jpg'}, image: 'image-data',
    classify: () => new Promise(() => {}),
    read: () => promise});
  await new Promise(setImmediate);
  timers.get(650)();
  await new Promise(setImmediate);
  const reading = nodes.find(node => node.className === 'reading-choices');
  assert.equal(reading.hidden, true);
  timers.get(1000)();
  await new Promise(setImmediate);
  assert.equal(reading.hidden, true);
  resolve({text: 'She go to school every day.', subject: '영어', genre: '문법·어휘'});
  await new Promise(setImmediate);
  assert.equal(reading.hidden, true);
  assert.equal(sent[0].subject, '영어');
  assert.equal(sent[0].genre, '문법·어휘');
  assert.equal(sent[0].response, '');
});

test('uncertain relationships show choices only after reading the batch, including files added one by one', async () => {
  const {chat, material, nodes} = setupAttachmentChat(async (path, body) => {
    assert.equal(body.action, 'group-pages');
    assert.equal(body.pages.length, 2);
    return {groups: []};
  });
  const file = name => ({file: {name}, image: 'image-data',
    classification: {subject: '국어', genre: '문학', text: '지문'},
    read: () => assert.fail('Reuse the transcript returned by inspection')});
  const list = nodes.find(node => node.className === 'reading-choices batch-choices');
  const assertList = () => {
    assert.equal(list.hidden, false);
    assert.deepEqual(list.children.map(node => node.textContent),
      ['첨부한 자료를 어떻게 볼까요?', '한 문제로 묶어 보기 (이어지는 페이지·풀이)',
        '1. 첫째.jpg', '2. 둘째.jpg', '각각 순서대로 해설']);
  };
  assert.equal(material.stageBatch([file('첫째.jpg'), file('둘째.jpg')]), true);
  assert.equal(list.hidden, true);
  await new Promise(setImmediate);
  assertList();
  chat.open();
  assert.equal(material.stage(file('첫째.jpg')), true);
  assert.equal(material.stage(file('둘째.jpg')), true);
  assert.equal(list.hidden, true);
  await new Promise(setImmediate);
  assertList();
  list.children[2].handlers.click();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(list.hidden, true);
  assert.ok(nodes.some(node => node.textContent === '지문 해설'));
});

test('joined pages use one opening and retry an unread page before explaining', async () => {
  const sent = [], joined = [], released = [];
  const {material, nodes} = setupAttachmentChat(async (path, request) => {
    if (request.action === 'join-pages') {
      joined.push(request.pages.map(page => page.text).join('|'));
      return {subject: '국어', genre: '비문학', text: request.pages.map(page => page.text).join('\n')};
    }
    sent.push(JSON.parse(request.question.split('\n')[1]));
    return {position: 1, answer: '두 장에 이어진 지문의 해설'};
  });
  let reads = 0;
  const page = (name, read) => ({file: {name}, image: 'image-data', read, release: () => released.push(name)});
  material.stageBatch([page('앞.jpg', async () => ({text: '지문 앞부분'})),
    page('뒤.jpg', async () => {
      if (++reads <= 2) throw new Error('다시 시도해 주세요.');
      return {text: '이어지는 지문과 문항'};
    })]);
  const list = nodes.find(node => node.className === 'reading-choices batch-choices');
  await new Promise(setImmediate);
  assert.equal(list.hidden, false);
  list.children[1].handlers.click();
  await new Promise(setImmediate);
  assert.equal(list.hidden, true);
  assert.deepEqual(sent, []);
  const retry = nodes.find(node => node.textContent === '해설 다시 요청');
  assert.equal(retry.hidden, false);
  retry.handlers.click();
  await new Promise(setImmediate);
  await nodes.find(node => node.className === 'reading-choices').children[2].handlers.click();
  assert.deepEqual(joined, ['지문 앞부분|이어지는 지문과 문항']);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].context, '지문 앞부분\n이어지는 지문과 문항');
  assert.equal(sent[0].intent, 'both');
  assert.deepEqual(released, ['앞.jpg', '뒤.jpg']);
  assert.equal(list.hidden, true);
});

test('separate explanations still send the files to distinct chats in order', async () => {
  const sent = [];
  const {material, nodes} = setupAttachmentChat(async (path, request) => {
    if (request.action === 'group-pages') return {groups: [[0], [1]]};
    sent.push({id: request.id, context: JSON.parse(request.question.split('\n')[1]).context});
    return {position: 1, answer: '해설'};
  });
  material.stageBatch(['첫 지문', '다른 지문'].map(text => ({file: {name: text + '.jpg'}, image: 'image-data',
    classification: {subject: '국어', genre: '비문학', text}})));
  await new Promise(setImmediate);
  const list = nodes.find(node => node.className === 'reading-choices batch-choices');
  assert.deepEqual(list.children.map(node => node.textContent),
    ['어떤 문제부터 볼까요?', '1. 첫 지문.jpg', '2. 다른 지문.jpg', '각각 순서대로 해설']);
  list.children.at(-1).handlers.click();
  await new Promise(setImmediate);
  assert.deepEqual(sent.map(turn => turn.context), ['첫 지문', '다른 지문']);
  assert.notEqual(sent[0].id, sent[1].id);
});

test('asking to check an attached solution starts one math conversation without a second submission', async () => {
  const sent = [];
  const {material, nodes} = setupAttachmentChat(async (path, request) => {
    if (request.action === 'group-pages') {
      assert.equal(request.pages.map(page => page.text).join('|'), 'x+1=4|x=5');
      return {groups: [[0, 1]]};
    }
    if (request.action === 'join-pages') return {subject: '수학', hasWork: true, text: 'x+1=4\n\n[첨부 풀이]\n\nx=5'};
    sent.push(JSON.parse(request.question.split('\n')[1]));
    return {position: 1, answer: '양변에서 같은 수를 뺐는지 확인해 보세요.'};
  });
  const page = (name, text) => ({file: {name}, image: 'image-data', read: async () => ({text})});
  material.stage(page('수학 문제.jpg', 'x+1=4'));
  material.stage(page('내 풀이.jpg', 'x=5'));
  await new Promise(setImmediate);
  assert.equal(nodes.find(node => node.className === 'reading-choices batch-choices').hidden, true);
  nodes.find(node => node.textContent === '풀이 확인해주세요').handlers.click();
  await new Promise(setImmediate);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].response, '풀이 확인해주세요');
  assert.equal(sent[0].subject, '수학');
  assert.match(sent[0].context, /x\+1=4[\s\S]*첨부 풀이[\s\S]*x=5/u);
});

test('a third upload supersedes pending grouping and keeps related pages together without rereading them', async () => {
  const first = Promise.withResolvers();
  const stages = [], readings = [], sent = [];
  const {material, nodes} = setupAttachmentChat(async (path, request) => {
    if (request.action === 'group-pages') {
      stages.push(request.pages.length);
      return request.pages.length === 2 ? first.promise : {groups: [[0, 2], [1]]};
    }
    if (request.action === 'join-pages') return {
      subject: '국어', genre: '비문학', text: request.pages.map(page => page.text).join('\n')
    };
    sent.push(JSON.parse(request.question.split('\n')[1]));
    return {position: 1, answer: '지문 해설'};
  });
  const page = text => ({file: {name: text + '.jpg'}, image: 'image-data', read: async () => {
    readings.push(text);
    return {text};
  }});
  const list = nodes.find(node => node.className === 'reading-choices batch-choices');
  material.stageBatch([page('지문 앞'), page('독립 문항')]);
  await new Promise(setImmediate);
  assert.equal(list.hidden, true);
  material.stage(page('지문 뒤'));
  await new Promise(setImmediate);
  first.resolve({groups: [[0, 1]]});
  await new Promise(setImmediate);
  assert.deepEqual(stages, [2, 3]);
  assert.deepEqual(list.children.map(node => node.textContent),
    ['어떤 문제부터 볼까요?', '1. 지문 앞.jpg · 지문 뒤.jpg', '2. 독립 문항.jpg', '각각 순서대로 해설']);
  list.children[1].handlers.click();
  await new Promise(setImmediate);
  await nodes.find(node => node.className === 'reading-choices').children[1].handlers.click();
  assert.equal(sent.length, 1);
  assert.equal(sent[0].context, '지문 앞\n지문 뒤');
  assert.deepEqual(readings, ['지문 앞', '독립 문항', '지문 뒤']);
});

test('leaving while attachments are being grouped discards the result and releases pending uploads', async () => {
  const pending = Promise.withResolvers();
  const released = [];
  let signal;
  const {chat, material, nodes} = setupAttachmentChat(async (path, request, options) => {
    assert.equal(request.action, 'group-pages');
    signal = options.signal;
    return pending.promise;
  });
  material.stageBatch(['첫째', '둘째'].map(name => ({file: {name}, read: async () => ({text: name}),
    release: () => released.push(name)})));
  await new Promise(setImmediate);
  chat.open();
  assert.equal(signal.aborted, true);
  pending.resolve({groups: [[0, 1]]});
  await new Promise(setImmediate);
  assert.deepEqual(released, ['첫째', '둘째']);
  assert.equal(nodes.find(node => node.className === 'reading-choices batch-choices').hidden, true);
});

test('Korean classification and transcription begin together, and the opening needs only the subject', async () => {
  const {chat, material, nodes} = setupAttachmentChat();
  const math = nodes.find(node => node.className === 'reading-choices math-start-choices');
  const reading = nodes.find(node => node.className === 'reading-choices');
  chat.open();
  const {promise, resolve} = Promise.withResolvers();
  const {promise: recognition, resolve: finishReading} = Promise.withResolvers();
  let readingStarted = false;
  assert.equal(material.stage({file: {name: 'scan.jpg'}, image: 'image-data',
    classify: () => promise,
    read: () => {
      assert.equal(reading.hidden, true);
      readingStarted = true;
      return recognition;
    }}), true);
  await new Promise(setImmediate);
  assert.equal(math.hidden, true);
  assert.equal(reading.hidden, true);
  assert.equal(readingStarted, true);

  resolve({subject: '국어'});
  await new Promise(setImmediate);
  assert.equal(math.hidden, true);
  assert.equal(reading.hidden, false);
  assert.deepEqual(reading.children.slice(1, 4).map(node => node.textContent), ['지문 해설', '지문 해설과 문제 해설', '문제 해설만']);
  assert.equal(readingStarted, true);
  finishReading({text: '자료 내용'});
});

test('a Korean column recheck does not hold the opening question and asks for the failed region', async () => {
  const {material, nodes} = setupAttachmentChat(() => assert.fail('Do not submit unreadable text'));
  const reading = nodes.find(node => node.className === 'reading-choices');
  const gate = nodes.find(node => node.className === 'reading-choices question-entrance');
  const columns = Promise.withResolvers();
  let calls = 0;
  material.stage({file: {name: '국어 시험지.jpg'}, image: 'image-data',
    classify: async () => ({subject: '국어', genre: '비문학'}),
    read: async () => ({subject: '국어', genre: '비문학', text: '전체 사진 인식문'}),
    readKoreanColumns: () => { calls++; return columns.promise; }});
  await new Promise(setImmediate);
  assert.equal(reading.hidden, false);
  assert.equal(calls, 1);
  const selected = reading.children[1].handlers.click();
  await new Promise(setImmediate);
  assert.equal(gate.hidden, true);
  columns.resolve({text: '인식한 앞부분\n[판독 불가]', unclearRegions: ['오른쪽 단 중간']});
  await selected;
  assert.equal(gate.hidden, false);
  assert.match(gate.children[0].textContent, /오른쪽 단 중간.*그 부분만 가까이 찍어/);
  assert.equal(calls, 1);
});

test('a math photo with an inconclusive header shows math choices once the problem is recognized', async () => {
  const {material, nodes} = setupAttachmentChat();
  const math = nodes.find(node => node.className === 'reading-choices math-start-choices');
  const generic = nodes.find(node => node.className === 'reading-choices');
  const {promise, resolve} = Promise.withResolvers();
  material.stage({file: {name: '22.png'}, image: 'image-data',
    classify: async () => ({subject: '기타'}), read: () => promise});
  await new Promise(setImmediate);
  assert.equal(math.hidden, true);
  assert.equal(generic.hidden, true);
  resolve({subject: '수학', text: '도함수를 이용해 f(5)의 값을 구하시오.'});
  await new Promise(setImmediate);
  assert.equal(generic.hidden, true);
  assert.equal(math.hidden, false);
  assert.deepEqual(math.children.slice(1, -1).map(node => node.textContent), ['처음부터 모르겠어요', '풀이 확인해주세요']);
  assert.equal(math.children.at(-1).children[0].textContent, '직접 입력');
});

test('math and Korean share the inline direct request field and submit only on plain Enter', async () => {
  const sent = [];
  const {chat, material, nodes} = setupAttachmentChat(async (_, request) => {
    sent.push(JSON.parse(request.question.split('\n')[1]));
    return {position: 1, answer: '설명'};
  }, undefined, undefined, 'think');
  const direct = nodes.find(node => node.className === 'reading-direct');
  const field = direct.children[1];
  for (const subject of ['수학', '국어', '수학']) {
    chat.open();
    material.stage({file: {name: subject + '.jpg'}, image: 'image-data',
      classify: async () => ({subject}), read: async () => ({subject, text: '문제 원문'})});
    await new Promise(setImmediate);
    assert.equal(direct.parentElement.hidden, false);
    assert.equal(direct.parentElement.children.at(-1), direct);
    assert.equal(field.value, '');
    field.value = '  이 조건은 왜 필요한가요?  ';
    const count = sent.length;
    for (const options of [{shiftKey: true}, {isComposing: true}]) {
      field.handlers.keydown({key: 'Enter', ...options, preventDefault: () => assert.fail('Unexpected submission')});
    }
    field.handlers.keydown({key: 'Enter', preventDefault() {}});
    await new Promise(setImmediate);
    assert.equal(sent.length, count + 1);
    assert.equal(sent.at(-1).subject, subject);
    assert.equal(sent.at(-1).intent, 'direct');
    assert.equal(sent.at(-1).response, '이 조건은 왜 필요한가요?');
  }
});

test('an unreadable attachment shows the diagnostic before choices and can retry the same upload', async () => {
  const {material, nodes, fields} = setupAttachmentChat();
  let attempts = 0;
  const diagnostic = '원문 판독 중 서버의 AI 인증에 실패했어요. (OPENAI_401_INVALID_API_KEY)';
  material.stage({file: {name: '22.png'}, image: 'image-data',
    classify: async () => ({subject: '기타'}),
    read: async () => {
      if (!attempts++) throw new Error(diagnostic);
      return {text: 'x+1=2', subject: '수학'};
    }});
  await new Promise(setImmediate);
  assert.equal(nodes.find(node => node.className === 'reading-choices').hidden, true);
  const retry = nodes.find(node => node.textContent === '해설 다시 요청');
  assert.equal(retry.hidden, false);
  assert.equal(fields.get('.input-note').textContent, diagnostic);
  await retry.handlers.click();
  assert.equal(attempts, 2);
  assert.equal(retry.hidden, true);
  assert.equal(nodes.find(node => node.className === 'reading-choices math-start-choices').hidden, false);
});

test('a long math request stays editable in the math group and can be moved to solution review', async () => {
  const {material, nodes, fields} = setupAttachmentChat();
  material.stage({file: {name: '수학.jpg'}, image: 'image-data', read: async () => ({text: 'x+1=2'})});
  await new Promise(setImmediate);
  const math = nodes.find(node => node.className === 'reading-choices math-start-choices');
  const direct = math.children.at(-1).children[1];
  direct.value = '가'.repeat(4000);
  direct.handlers.keydown({key: 'Enter', preventDefault() {}});
  await new Promise(setImmediate);
  assert.equal(math.hidden, false);
  assert.equal(nodes.find(node => node.className === 'reading-choices').hidden, true);
  assert.equal(direct.value.length, 4000);
  direct.value = '양변에서 1을 빼서 x=1';
  nodes.find(node => node.textContent === '풀이 확인해주세요').handlers.click();
  assert.equal(math.hidden, true);
  assert.equal(fields.get('.message').value, '양변에서 1을 빼서 x=1');
});

test('retry after typing a direct math request resends the same question', async () => {
  const sent = [];
  const {material, nodes} = setupAttachmentChat(async (_, request) => {
    sent.push(request);
    if (sent.length === 1) throw new Error('일시 오류');
    return {position: 1, answer: '해설'};
  });
  material.stage({file: {name: '수학.jpg'}, image: 'image-data', read: async () => ({text: 'x+1=2'})});
  await new Promise(setImmediate);
  const direct = nodes.find(node => node.className === 'reading-direct').children[1];
  direct.value = '양변에서 1을 빼나요?';
  direct.handlers.keydown({key: 'Enter', preventDefault() {}});
  await new Promise(setImmediate);
  const retry = nodes.find(node => node.textContent === '해설 다시 요청');
  assert.equal(retry.hidden, false);
  await retry.handlers.click();
  assert.equal(sent.length, 2);
  assert.equal(sent[1].requestId, sent[0].requestId);
  assert.match(sent[1].question, /양변에서 1을 빼나요/);
  assert.equal(retry.hidden, true);
});

test('an incomplete transcript is focused on the request when the selected part was omitted', async () => {
  const reads = [];
  const sent = [];
  const {material, nodes} = setupAttachmentChat(async (path, request) => {
    sent.push(JSON.parse(request.question.split('\n')[1]));
    return {position: 1, answer: '해설'};
  });
  material.stage({file: {name: 'scan.jpg'}, image: 'image-data',
    classify: async () => ({subject: '국어', genre: '문학'}),
    read: async (options, section, focus) => {
      reads.push(focus?.intent);
      return {text: focus ? '발문과 선지 및 지문 근거' : '지문의 처음 [나머지 생략]'};
    }});
  await new Promise(setImmediate);
  const reading = nodes.find(node => node.className === 'reading-choices');
  await reading.children[3].handlers.click();
  assert.deepEqual(reads, [undefined, 'questions']);
  assert.equal(sent[0].context, '발문과 선지 및 지문 근거');
});

test('inquiry uploads offer three distinct tasks and recover diagram data for the selected task', async () => {
  for (const [subject, labels, name, genre] of [
    ['과학', ['과학 개념 설명', '실험·그래프 해석', '과학 문제 해설'], '천문학.jpg'],
    ['과학', ['물리학 개념 설명', '물리 상황·그래프 해석', '물리학 문제 해설'], 'scan.jpg', '물리학'],
    ['과학', ['화학 개념 설명', '실험·입자 모형 해석', '화학 문제 해설'], 'scan.jpg', '화학'],
    ['과학', ['생명과학 개념 설명', '생명 현상·자료 해석', '생명과학 문제 해설'], 'scan.jpg', '생명과학'],
    ['과학', ['지구과학 개념 설명', '지구·천체 관측 자료 해석', '지구과학 문제 해설'], 'scan.jpg', '지구과학'],
    ['사회', ['사회 개념·배경 설명', '자료·사례 해석', '사회 문제 해설'], 'scan.jpg']
  ]) {
    const sent = [], focuses = [];
    const {material, nodes} = setupAttachmentChat(async (_, request) => {
      sent.push(JSON.parse(request.question.split('\n')[1]));
      return {position: 1, answer: '해설'};
    });
    material.stage({file: {name}, image: 'image-data', classify: async () => ({subject, genre: '물리학'}),
      read: async (_, section, focus) => {
        if (focus) focuses.push({...focus});
        return {subject, genre, text: focus ? '자료 A는 10, 자료 B는 20' : '다음 자료를 보세요. [그림]'};
      }});
    await new Promise(setImmediate);
    const buttons = nodes.find(node => node.className === 'reading-choices').children.slice(1, 4);
    assert.deepEqual(buttons.map(node => node.textContent), labels);
    assert.deepEqual(buttons.map(node => node.dataset.intent), ['concept', 'evidence', 'questions']);
    await buttons[1].handlers.click();
    assert.deepEqual(focuses, [{subject, ...(genre && {genre}), intent: 'evidence', response: labels[1]}]);
    assert.equal(sent[0].intent, 'evidence');
    assert.equal(sent[0].subject, subject);
    if (subject === '과학') assert.equal(sent[0].genre, genre);
    assert.equal(sent[0].context, '자료 A는 10, 자료 B는 20');
  }
});

test('an opening selected during transcription is sent once with the recognized subject', async () => {
  const sent = [];
  const {material, nodes} = setupAttachmentChat(async (path, request) => {
    sent.push({path, request});
    return {position: 1, answer: '문학 해설'};
  });
  const {promise, resolve} = Promise.withResolvers();
  assert.equal(material.stage({file: {name: 'scan.jpg'}, image: 'image-data',
    classify: async () => ({subject: '국어', genre: '문학'}),
    read: () => promise}), true);
  const reading = nodes.find(node => node.className === 'reading-choices');
  await new Promise(setImmediate);
  assert.equal(reading.hidden, false);
  const submit = reading.children[3].handlers.click();
  await new Promise(setImmediate);
  assert.equal(sent.length, 0);
  resolve({text: '자료 내용'});
  await submit;
  assert.equal(sent.length, 1);
  assert.equal(sent[0].path, '/api/chat');
  const {subject, genre, context, response} = JSON.parse(sent[0].request.question.split('\n')[1]);
  assert.deepEqual({subject, genre, context, response},
    {subject: '국어', genre: '문학', context: '자료 내용', response: '문제 해설만'});
});

test('each literature passage is displayed with a divider before its commentary', async () => {
  const {material, nodes} = setupAttachmentChat(async () => ({position: 1, answer:
    '① 첫 대목의 원문. 이어지는 말.\n\n---\n\n첫 해설.\n\n② 다음 대목의 원문. 이어지는 행동.\n---\n둘째 해설.'}));
  material.stage({file: {name: '문학.jpg'}, image: 'image-data',
    classify: async () => ({subject: '국어', genre: '문학'}),
    read: async () => ({text: '자료 내용'})});
  await new Promise(setImmediate);
  const reading = nodes.find(node => node.className === 'reading-choices');
  await reading.children[1].handlers.click();
  const answer = nodes.find(node => node.className === 'live-message assistant');
  assert.deepEqual(answer.children.map(node => node.className), [
    'answer-paragraph', 'answer-divider', 'answer-paragraph',
    'answer-paragraph', 'answer-divider', 'answer-paragraph'
  ]);
});

test('an unreadable condition blocks the first chat turn and can be replaced with a clear photo', async () => {
  const sent = [];
  const {material, nodes} = setupAttachmentChat(async (_, request) => {
    sent.push(request);
    return {position: 1, answer: '해설'};
  });
  const subject = {subject: '과학', genre: '화학'};
  const image = {file: {name: '화학.jpg'}, image: 'image-data', classify: async () => subject};
  material.stage({...image, read: async () => {throw Object.assign(new Error('중화 조건을 확인해 주세요.'), {code: 'UNCLEAR_SOURCE'});}});
  await new Promise(setImmediate);
  const reading = nodes.find(node => node.className === 'reading-choices');
  await reading.children[3].handlers.click();
  assert.equal(sent.length, 0);
  assert.equal(material.stage({...image, read: async () => ({...subject, text: '(나)와 (다)가 중성'})}), true);
  await new Promise(setImmediate);
  await reading.children[3].handlers.click();
  assert.equal(sent.length, 1);
  assert.equal(JSON.parse(sent[0].question.split('\n')[1]).context, '(나)와 (다)가 중성');
});

test('English reading answers separate original and explanation without labels', async () => {
  const requests = [];
  const passage = '[핵심]All children[/핵심] must [어구]be accompanied[/어구] by a [핵심어구]guardian[/핵심어구].';
  const commentary = '**보호자 동반이 참가 조건이다.**';
  // This saved reply uses legacy section markers and already contains a divider.
  const answer = '### 지문 해설\n\n[영어 원문]\n' + passage + '\n[/영어 원문]\n\n---\n\n[한국어 해설]\n' + commentary + '\n[/한국어 해설]';
  const {material, nodes} = setupAttachmentChat(async (_path, request) => {
    requests.push(request);
    return {position: 1, answer};
  });
  material.stage({file: {name: '영어.jpg'}, image: 'image-data',
    classify: async () => ({subject: '영어', genre: '비문학'}),
    read: async () => ({text: 'All children must be accompanied by a guardian.',
      subject: '영어', genre: '비문학', readingDepth: 'simple'})});
  await new Promise(setImmediate);
  const choices = nodes.find(node => node.className === 'reading-choices');
  assert.equal(choices.hidden, true);
  assert.equal(requests.length, 1);
  assert.equal(JSON.parse(requests[0].question.split('\n')[1]).intent, 'all');
  assert.equal(JSON.parse(requests[0].question.split('\n')[1]).readingDepth, 'simple');
  const transcript = nodes.find(node => node.className === 'live-message assistant');
  assert.equal(transcript.children.length, 3);
  const [original, divider, explanation] = transcript.children;
  assert.equal(divider.tag, 'hr');
  assert.doesNotMatch(transcript.children.map(node => node.textContent).join('\n'), /영어 원문|한국어 해설/);
  assert.deepEqual(original.children.map(node => [node.tag, node.className, node.textContent]), [
    ['mark', 'answer-key-text', 'All children'], ['u', 'answer-difficult-text', 'be accompanied'],
    ['mark', 'answer-key-text answer-difficult-text', 'guardian']
  ]);
  assert.equal(explanation.children[0].tag, 'strong');
  assert.equal(explanation.children[0].textContent, '보호자 동반이 참가 조건이다.');
});

test('English reading retries a temporary gateway error with the same study turn', async () => {
  const requests = [];
  const {material, nodes} = setupAttachmentChat(async (_path, request) => {
    requests.push(request);
    if (requests.length === 1) throw Object.assign(new Error('Temporary gateway error'), {status: 503});
    return {position: 1, answer: '해설을 불러왔어요.'};
  });
  material.stage({file: {name: '영어.jpg'}, image: 'image-data',
    classify: async () => ({subject: '영어', genre: '비문학', readingDepth: 'simple'}),
    read: async () => ({text: 'Please return books by Friday.', subject: '영어', genre: '비문학'})});
  await new Promise(setImmediate);
  assert.equal(nodes.find(node => node.className === 'reading-choices').hidden, true);
  assert.equal(requests.length, 2);
  assert.equal(requests[0], requests[1]);
  assert.equal(nodes.filter(node => node.className === 'live-message assistant').length, 1);
});

test('both English modes explain partial attachments immediately and leave the composer available', async () => {
  for (const mode of ['think', 'solve']) {
    const requests = [];
    const {material, nodes, fields} = setupAttachmentChat(async (path, request) => {
      assert.equal(path, '/api/chat');
      requests.push(request);
      return {position: requests.length, answer: '확인할 수 있는 문장을 해설한다.', readingComplete: true};
    }, undefined, () => assert.fail('English must skip the attachment sufficiency check'), mode);
    const source = {subject: '영어', genre: '비문학', text: 'The first reason is clear.\n[지문 뒷부분 미첨부]'};
    material.stage({file: {name: '영어.jpg'}, image: 'image-data',
      classify: async () => source, read: async () => source});
    await new Promise(setImmediate);
    assert.equal(requests.length, 1);
    const question = JSON.parse(requests[0].question.split('\n')[1]);
    assert.equal(question.context, source.text);
    assert.equal(question.response, '');
    assert.equal(question.intent, 'all');
    assert.equal(nodes.find(node => node.className === 'reading-choices').hidden, true);
    assert.equal(nodes.find(node => node.className === 'reading-choices batch-choices').hidden, true);
    assert.equal(nodes.some(node => node.className === 'reading-choices lesson-actions'), false);
    const input = fields.get('.message');
    assert.equal(input.hidden, false);
    const followUp = '첫 문장은 무슨 뜻이에요?';
    input.value = followUp;
    input.handlers.keydown({key: 'Enter', preventDefault() {}});
    await new Promise(setImmediate);
    assert.equal(requests.length, 2);
    assert.equal(requests[1].question, followUp);
  }
});

test('independent English passages show only the material chooser before an explanation', async () => {
  const texts = ['The first passage.', 'The second passage.'];
  for (const {mode, groups, genre} of [
    {mode: 'think', groups: null, genre: '문학'},
    {mode: 'solve', groups: [[0], [1]], genre: '비문학'},
    {mode: 'think', groups: [], genre: '문법·어휘'}
  ]) {
    const classification = {subject: '영어', genre};
    const requests = [];
    const {material, nodes} = setupAttachmentChat(async (_, request) => {
      if (request.action === 'group-pages') return {groups};
      assert.equal(nodes.find(node => node.className === 'reading-choices batch-choices').hidden, true);
      requests.push(JSON.parse(request.question.split('\n')[1]));
      return {position: 1, answer: '해설', readingComplete: true};
    }, undefined, () => assert.fail('English starts directly after choosing a source'), mode);
    if (groups) {
      material.stageBatch(texts.map((text, index) => ({file: {name: `scan-${index}.jpg`}, image: 'image-data',
        classify: async () => classification, read: async () => ({...classification, text})})));
    } else {
      const sections = texts.map((_, index) => ({...classification, index, label: `${index + 1}번 지문`}));
      material.stage({file: {name: 'scan.jpg'}, image: 'image-data',
        classify: async () => ({...classification, sections}),
        read: async (_, section) => section ? {...classification, text: texts[section.index]} : {...classification, sections}});
    }
    await new Promise(setImmediate);
    const chooser = nodes.find(node => node.className === 'reading-choices batch-choices');
    const readingChoices = nodes.find(node => node.className === 'reading-choices');
    assert.equal(chooser.hidden, false);
    assert.equal(requests.length, 0);
    assert.equal(readingChoices.hidden, true);

    if (groups?.length === 0) {
      chooser.children.at(-1).handlers.click();
      await new Promise(setImmediate);
      assert.deepEqual(requests.map(request => request.context), texts);
    } else {
      chooser.children.at(-2).handlers.click();
      await new Promise(setImmediate);
      assert.deepEqual(requests.map(request => request.context), [texts[1]]);
      assert.equal(readingChoices.hidden, true);
      chooser.children.at(-3).handlers.click();
      await new Promise(setImmediate);
      assert.deepEqual(requests.map(request => request.context), [texts[1], texts[0]]);
    }
    assert.ok(requests.every(request => request.intent === 'all' && request.response === ''));
    assert.equal(readingChoices.hidden, true);
    assert.equal(chooser.hidden, true);
  }
});

test('the material chooser in a mixed batch lists English and Korean together', async () => {
  const requests = [];
  const {material, nodes} = setupAttachmentChat(async (_, request) => {
    if (request.action === 'group-pages') return {groups: [[0], [1]]};
    requests.push(JSON.parse(request.question.split('\n')[1]));
    return {position: 1, answer: '해설', readingComplete: true};
  });
  material.stageBatch([['국어', '다른 자료'], ['영어', 'The English passage.']].map(([subject, text], index) => ({
    file: {name: `scan-${index}.jpg`}, image: 'image-data',
    classify: async () => ({subject, genre: '비문학'}), read: async () => ({subject, genre: '비문학', text})
  })));
  await new Promise(setImmediate);
  assert.equal(requests.length, 0);
  const chooser = nodes.find(node => node.className === 'reading-choices batch-choices');
  assert.equal(chooser.hidden, false);
  assert.deepEqual(chooser.children.map(node => node.textContent), ['어떤 문제부터 볼까요?', '1. scan-0.jpg', '2. scan-1.jpg', '각각 순서대로 해설']);
  chooser.children[2].handlers.click();
  await new Promise(setImmediate);
  assert.deepEqual(requests.map(({subject, intent}) => [subject, intent]), [['영어', 'all']]);
});

test('a correct literature choice waits for the existing preparation and reuses the same request', async () => {
  const calls = [];
  let resolvePreparation;
  const preparation = new Promise(resolve => { resolvePreparation = resolve; });
  const {chat, nodes} = setupAttachmentChat(async (_, body) => {
    calls.push(body);
    if (body.action === 'prepare-literature') return preparation;
    if (body.waitForLiterature) return {awaitingLiterature: true};
    return {position: 2, answer: '다음 대목 해설', literatureComplete: true};
  }, undefined, undefined, 'think');
  chat.open({id: crypto.randomUUID(), turns: [{
    question: '[사고 모드 시작]\n' + JSON.stringify({subject: '국어', genre: '문학'}),
    answer: '첫 대목 해설', readingCheck: {question: '어디로 갔나요?', choices: ['밖', '집', '정원']},
    readingCheckId: 'current-check'
  }]});
  assert.equal(calls[0].action, 'prepare-literature');
  assert.equal(calls[0].turnCount, 1);
  nodes.find(node => node.textContent === '1번. 밖').handlers.click();
  await new Promise(setImmediate);
  assert.equal(calls[1].waitForLiterature, true);
  assert.equal(calls.length, 2);
  resolvePreparation({literatureContinuation: 'prepared-next-turn'});
  await new Promise(setImmediate);
  assert.equal(calls[2].literatureContinuation, 'prepared-next-turn');
  assert.equal(calls[2].requestId, calls[1].requestId);
  assert.equal(calls[2].turnCount, 1);
  assert.ok(nodes.some(node => node.textContent === '다음 대목 해설'));
});

test('genotype tables render headers, empty cells and formatted cell content between paragraphs', async () => {
  const {material, nodes} = setupAttachmentChat(async () => ({position: 1, answer:
    '유전자형 비교\n| 구성원 | 유전자형 | 발현 |\n|---|:---:|---|\n| **Ⅰ** | \\(Hh\\) | |\n다음 조건'}));
  material.stage({file: {name: '생명과학.jpg'}, image: 'image-data', classify: async () => ({subject: '과학', genre: '생명과학'}),
    read: async () => ({text: '가계도', subject: '과학', genre: '생명과학'})});
  await new Promise(setImmediate);
  await nodes.find(node => node.className === 'reading-choices').children[1].handlers.click();
  const answer = nodes.find(node => node.className === 'live-message assistant');
  assert.deepEqual(answer.children.map(node => node.className), ['answer-paragraph', 'answer-table', 'answer-paragraph']);
  const [table] = answer.children[1].children;
  assert.equal(table.tag, 'table');
  const [head, body] = table.children;
  assert.deepEqual(head.children[0].children.map(cell => [cell.tag, cell.textContent]),
    [['th', '구성원'], ['th', '유전자형'], ['th', '발현']]);
  const [person, gene, trait] = body.children[0].children;
  assert.equal(person.children[0].tag, 'strong');
  assert.equal(gene.textContent, '\\(Hh\\)');
  assert.equal(trait.textContent, '');
});
