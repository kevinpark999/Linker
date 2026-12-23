import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { consentVersion, hasAIConsent, needsAIConsent, privacyState, updatePrivacy } from '../server/privacy.mjs';
import { saveLearningProfile } from '../server/study-profile.mjs';

const session = {user: {id: 'student'}, session: {id: 'current', createdAt: new Date()}};
const remove = {action: 'delete-account', sessionId: 'current', confirmation: '회원 탈퇴'};
const grant = {action: 'ai-consent', sessionId: 'current', granted: true, version: consentVersion};

test('new, expired, invalid and revoked consent do not enable AI', () => {
  const valid = {version: consentVersion, granted: true, changedAt: new Date().toISOString()};
  for (const aiConsent of [undefined, null, {}, {...valid, version: 'old'}, {...valid, granted: false},
    {...valid, granted: 'true'}, {...valid, changedAt: null}]) {
    assert.equal(hasAIConsent({aiConsent}), false);
  }
  assert.equal(privacyState(session, null).granted, false);
  assert.equal(privacyState(session, {aiConsent: valid}).granted, true);
  assert.ok(readFileSync(new URL('../output/privacy.js', import.meta.url), 'utf8').includes("'" + consentVersion + "'"));
});

test('AI requests require consent, including file preparation, but remote cleanup remains available', () => {
  for (const route of ['/api/chat', '/api/material', '/api/problem-search']) {
    for (const action of [undefined, 'prepare-opening', 'start-pdf', 'pdf-part', 'finish-pdf', 'read-pdf', 'classify-pdf']) {
      assert.equal(needsAIConsent(route, {action}), true);
    }
  }
  for (const action of ['release-pdf', 'cancel-pdf']) {
    assert.equal(needsAIConsent('/api/material', {action}), false);
    assert.equal(needsAIConsent('/api/chat', {action}), true);
  }
});

test('only an explicit current decision writes consent for the signed-in user', async () => {
  const calls = [];
  const db = {query: async (sql, values) => { calls.push(values); return {rowCount: 1}; }};
  for (const bad of [{sessionId: 'other'}, {version: 'old'}, {granted: 1}, {granted: null}]) {
    assert.ok((await updatePrivacy(db, session, {...grant, ...bad})).status >= 400);
  }
  assert.equal(calls.length, 0);
  for (const granted of [true, false]) {
    const result = await updatePrivacy(db, session, {...grant, userId: 'other', granted});
    const [id, consent] = calls.at(-1);
    assert.equal(id, 'student');
    assert.equal(hasAIConsent({aiConsent: consent}), granted);
    assert.equal(result.body.granted, granted);
  }
});

test('profile updates cannot overwrite an existing consent decision', async () => {
  const calls = [];
  const connection = {query: async (sql, args) => { calls.push([sql, args]); return {rows: []}; }, release() {}};
  await saveLearningProfile({connect: async () => connection}, 'student', {nickname: 'a', aiConsent: grant});
  const [sql, args] = calls.find(([sql]) => sql.startsWith('insert into'));
  assert.deepEqual(args[1], {nickname: 'a'});
  assert.match(sql, /existing.data->'aiConsent'/);
});

test('deletion requires matching confirmation, same session and a recent sign-in', async () => {
  for (const body of [{...remove, confirmation: ''}, {...remove, sessionId: 'another'}]) {
    assert.ok((await updatePrivacy({}, session, body)).status >= 400);
  }
  const old = {...session, session: {...session.session, createdAt: new Date(Date.now() - 660000)}};
  assert.equal((await updatePrivacy({}, old, remove)).body.code, 'LOGIN_REQUIRED');
});

test('deletion is owner-scoped and rolls back on failure', async () => {
  for (const failure of [false, true]) {
    const calls = [];
    const connection = {
      async query(sql, args) {
        calls.push([sql, args]);
        if (failure && sql.startsWith('delete from public."user"')) throw new Error('failed');
        return {rowCount: 1};
      },
      release() { calls.push(['release']); }
    };
    const request = updatePrivacy({connect: async () => connection}, session, {...remove, userId: 'other'});
    if (failure) await assert.rejects(request, /failed/);
    else assert.equal((await request).body.deleted, true);
    assert.deepEqual(calls.filter(([sql]) => sql.startsWith('delete')).map(([,args]) => args),
      [['student'], ['student'], ['student']]);
    assert.deepEqual(calls.slice(-2).map(([sql]) => sql), [failure ? 'rollback' : 'commit', 'release']);
  }
});
