import assert from 'node:assert/strict';
import test from 'node:test';
import { uploadPDF } from '../server/material-upload.mjs';

test('a 10MB PDF with multiple passages is inspected once and reused for selected readings', async t => {
  const previousSecret = process.env.BETTER_AUTH_SECRET;
  process.env.BETTER_AUTH_SECRET = 'test-key-for-material-upload-routing';
  t.after(() => {
    if (previousSecret === undefined) delete process.env.BETTER_AUTH_SECRET;
    else process.env.BETTER_AUTH_SECRET = previousSecret;
  });

  const part = Buffer.alloc(2000000);
  part.write('%PDF-1.7');
  const pdf = 'data:application/pdf;base64,' + part.toString('base64');
  let partCount = 0;
  let deleted = false;
  const fetcher = async (url, {body, method}) => {
    const {pathname} = new URL(url);
    if (pathname === '/v1/uploads') {
      const request = JSON.parse(body);
      assert.equal(request.bytes, 10000000);
      assert.equal(request.expires_after.seconds, 3600);
      return Response.json({id: 'upload_test'});
    }
    if (pathname === '/v1/uploads/upload_test/parts') {
      assert.equal(body.get('data').size, 2000000);
      return Response.json({id: 'part_' + ++partCount, upload_id: 'upload_test'});
    }
    if (pathname === '/v1/uploads/upload_test/complete') {
      assert.deepEqual(JSON.parse(body).part_ids, ['part_1', 'part_2', 'part_3', 'part_4', 'part_5']);
      return Response.json({file: {id: 'file-test'}});
    }
    if (pathname === '/v1/responses') {
      const input = JSON.parse(body);
      assert.deepEqual(input.input[0].content.at(-1), {type: 'input_file', file_id: 'file-test'});
      const answer = input.instructions.includes('text는 빈 문자열') ? JSON.stringify({
        text: '',
        subject: '국어', genre: '비문학', sections: [
          {label: '첫 지문', subject: '국어', genre: '비문학'},
          {label: '둘째 지문', subject: '국어', genre: '문학'}
        ]
      }) : '지문';
      return Response.json({status: 'completed', output: [{
        type: 'message', content: [{type: 'output_text', text: answer}]
      }]});
    }
    assert.equal(pathname, '/v1/files/file-test');
    assert.equal(method, 'DELETE');
    deleted = true;
    return Response.json({deleted: true});
  };
  const blocked = () => assert.fail('invalid upload must not reach OpenAI');
  assert.equal((await uploadPDF({action: 'start-pdf', size: 10000001, pdf}, 'student', blocked)).status, 400);
  const start = await uploadPDF({action: 'start-pdf', size: 10000000, pdf}, 'student', fetcher);
  const {ticket, partId} = start.body;
  assert.equal(start.status, 200);
  assert.equal((await uploadPDF({action: 'pdf-part', ticket, pdf}, 'other-student', blocked)).status, 400);
  const parts = [partId];
  for (let index = 1; index < 5; index++) {
    const next = await uploadPDF({action: 'pdf-part', ticket, pdf}, 'student', fetcher);
    assert.equal(next.status, 200);
    parts.push(next.body.partId);
  }
  const complete = await uploadPDF({action: 'finish-pdf', ticket, parts, inspect: true}, 'student', fetcher);
  const {recognitionTicket, ...classification} = complete.body;
  assert.equal(complete.status, 200);
  assert.deepEqual(classification, {subject: '국어', genre: '비문학', sections: [
    {number: 1, label: '첫 지문', subject: '국어', genre: '비문학'},
    {number: 2, label: '둘째 지문', subject: '국어', genre: '문학'}
  ]});
  assert.equal(deleted, false);
  const read = {action: 'read-pdf', ticket: recognitionTicket, section: {number: 1, label: '첫 지문'}};
  assert.equal((await uploadPDF(read, 'other-student', blocked)).status, 400);
  assert.deepEqual(await uploadPDF(read, 'student', fetcher), {status: 200, body: {text: '지문'}});
  assert.deepEqual(await uploadPDF({...read, section: {number: 2}}, 'student', fetcher),
    {status: 200, body: {text: '지문'}});
  assert.equal(deleted, false);
  assert.equal((await uploadPDF({action: 'release-pdf', ticket: recognitionTicket}, 'student', fetcher)).status, 200);
  assert.equal(deleted, true);
});
