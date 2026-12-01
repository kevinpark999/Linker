import assert from 'node:assert/strict';
import test from 'node:test';
import { saveLearningProfile, suggestNicknames } from '../server/study-profile.mjs';

test('recommended handles skip handles already taken by another profile', async () => {
  const names = await suggestNicknames({ query: async () => ({rows: []}) }, 'learner-a');
  const available = await suggestNicknames({
    async query(sql, [userId, candidates]) {
      assert.equal(userId, 'learner-a');
      assert.ok(candidates.includes(names[0]));
      return {rows: [{name: names[0]}]};
    }
  }, 'learner-a');
  assert.equal(available.length, 3);
  assert.ok(!available.includes(names[0]));
});

test('profile writes normalize handles and lock the handle before checking duplicates', async () => {
  const calls = [];
  const db = { connect: async () => ({
    async query(sql, params) {
      calls.push([sql, params]);
      return /^select user_id/.test(sql) ? {rows: [{user_id: 'other'}]} : {rows: []};
    },
    release() { calls.push(['release']); }
  }) };
  assert.equal(await saveLearningProfile(db, 'learner-a', {nickname: 'Ａlice'}), false);
  assert.match(calls[1][0], /pg_advisory_xact_lock/);
  assert.deepEqual(calls[1][1], ['linker-nickname:alice']);
  assert.deepEqual(calls[2][1], ['learner-a', 'alice']);
  assert.ok(!calls.some(([sql]) => /^insert/.test(sql)));
  assert.equal(calls.at(-1)[0], 'release');
});
