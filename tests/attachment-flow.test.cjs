const assert = require('node:assert/strict');
const fs = require('node:fs');
const test = require('node:test');
const vm = require('node:vm');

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
  schedule = (callback, delay) => delay === 1000 ? queueMicrotask(callback) : setTimeout(callback, delay)) {
  class Element {
    constructor() { this.children = []; this.dataset = {}; this.value = ''; this.handlers = {}; this.classList = {add() {}, toggle() {}}; }
    append(...nodes) { this.children.push(...nodes); }
    replaceChildren(...nodes) { this.children = nodes; }
    before() {}
    setAttribute() {}
    addEventListener(event, handler) { this.handlers[event] = handler; }
  }
  const nodes = [];
  const document = {hidden: true, addEventListener() {}, removeEventListener() {},
    createElement() { const node = new Element(); nodes.push(node); return node; }};
  const view = {querySelector: () => new Element()};
  let material;
  const window = {
    linkerMaterial(view, post, hooks) { material = hooks; return {reset() {}, lock() {}, enable() {}}; },
    linkerMathText() {}
  };
  const source = fs.readFileSync('output/live-study.js', 'utf8')
    .replace('  window.linkerStudy =', '  window.setupChat = setupChat;\n  window.linkerStudy =');
  vm.runInNewContext(source, {window, document, AbortController, crypto, setTimeout: schedule, clearTimeout,
    requestAnimationFrame: callback => callback()});
  const chat = window.setupChat(view, 'solve', post, () => {}, () => {});
  chat.enable(true);
  return {chat, material, nodes};
}

test('slow classification exposes usable choices within the first-question budget', async () => {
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
  assert.equal(reading.hidden, false);
  const submitted = reading.children[1].handlers.click();
  resolve({text: '첫 장면', subject: '국어', genre: '문학'});
  await submitted;
  assert.equal(sent[0].subject, '국어');
  assert.equal(sent[0].genre, '문학');
  assert.equal(sent[0].response, '자료 해설');
});

test('staging multiple files or adding files one by one asks what to explain', async () => {
  const {chat, material, nodes} = setupAttachmentChat();
  const file = name => ({file: {name}, image: 'image-data',
    classify: async () => ({subject: '국어', genre: '문학', text: '지문'}),
    read: () => assert.fail('Reuse the transcript returned by inspection')});
  const list = nodes.find(node => node.className === 'reading-choices batch-choices');
  const assertList = () => {
    assert.equal(list.hidden, false);
    assert.deepEqual(list.children.map(node => node.textContent),
      ['어떤 자료를 해설할까요?', '1. 첫째.jpg', '2. 둘째.jpg', '모두 순서대로 해설']);
  };
  assert.equal(material.stageBatch([file('첫째.jpg'), file('둘째.jpg')]), true);
  assertList();
  chat.open();
  assert.equal(material.stage(file('첫째.jpg')), true);
  assert.equal(material.stage(file('둘째.jpg')), true);
  assertList();
  await new Promise(resolve => setImmediate(resolve));
  assertList();
  list.children[1].handlers.click();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(list.hidden, true);
  assert.ok(nodes.some(node => node.textContent === '지문 해설'));
});

test('classification and transcription begin together, and the opening needs only the subject', async () => {
  const {chat, material, nodes} = setupAttachmentChat();
  const math = nodes.find(node => node.className === 'reading-choices math-start-choices');
  const reading = nodes.find(node => node.className === 'reading-choices');
  for (const [subject, labels] of [
    ['국어', ['지문 해설', '지문 해설과 문제 해설', '문제 해설만']],
    ['기타', ['자료 해설', '핵심 개념 설명', '문제 해설']]
  ]) {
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

    resolve({subject});
    await new Promise(setImmediate);
    assert.equal(math.hidden, true);
    assert.equal(reading.hidden, false);
    assert.deepEqual(reading.children.slice(1, 4).map(node => node.textContent), labels);
    assert.equal(readingStarted, true);
    finishReading({text: '자료 내용'});
  }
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
