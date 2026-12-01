import assert from 'node:assert/strict';
import test from 'node:test';
import {updateStudy} from '../server/study.mjs';

const a = 'a0000000-0000-4000-8000-000000000001';
const b = 'b0000000-0000-4000-8000-000000000002';

test('bulk mutations reject malformed record IDs before touching the database', async () => {
  const db = {query: () => assert.fail('invalid record selection must not issue SQL')};
  for (const action of ['move-threads', 'delete-threads']) {
    const result = await updateStudy(db, 'student', {action, ids: [a, 'not-an-id'], folderId: null});
    assert.equal(result.status, 400);
  }
});

test('bulk actions send the full selection and require ownership of each record', async () => {
  for (const [action, folderId] of [['delete-threads', undefined], ['move-threads', b], ['move-threads', null]]) {
    const db = {async query(sql, params) {
      assert.match(sql, /where user_id = \$1 and id = any\(\$2::uuid\[\]\)/);
      assert.match(sql, /count\(\*\) from eligible/);
      assert.deepEqual(params, action === 'delete-threads' ? ['student', [a, b]] : ['student', [a, b], folderId]);
      if (action === 'move-threads') assert.match(sql, /study_folders where user_id = \$1/);
      return {rowCount: 0};
    }};
    const result = await updateStudy(db, 'student', {action, ids: [a, b, b.toUpperCase()], folderId});
    assert.equal(result.status, 404);
  }
});
