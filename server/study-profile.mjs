import { createHash } from 'node:crypto';

export async function lockedTransaction(db, key, run) {
  const connection = await db.connect();
  try {
    await connection.query('begin');
    await connection.query('select pg_advisory_xact_lock(hashtextextended($1, 0))', [key]);
    const result = await run(connection);
    await connection.query('commit');
    return result;
  } catch (error) {
    await connection.query('rollback');
    throw error;
  } finally {
    connection.release();
  }
}

const keyFor = name => name.normalize('NFKC').trim().toLowerCase();
const normalizedNickname = `lower(normalize(btrim(data->>'nickname'), NFKC))`;

export async function suggestNicknames(db, userId) {
  const words = ['차분한풀이', '한걸음수학', '수학노트', '문제탐구', '수식산책', '개념연결'];
  const candidates = words.map((word, index) => {
    const suffix = createHash('sha256').update(`${userId}:${index}`).digest('hex').slice(0, 7);
    return word + '-' + suffix;
  });
  const {rows} = await db.query(`select ${normalizedNickname} as name from public.learning_profiles
    where user_id <> $1 and ${normalizedNickname} = any($2::text[])`, [userId, candidates.map(keyFor)]);
  const used = new Set(rows.map(row => row.name));
  return candidates.filter(name => !used.has(keyFor(name))).slice(0, 3);
}

export async function saveLearningProfile(db, userId, profile) {
  const key = keyFor(profile.nickname);
  return lockedTransaction(db, 'linker-nickname:' + key, async connection => {
    const match = await connection.query(`select user_id from public.learning_profiles
      where ${normalizedNickname} = $2 order by (user_id = $1) desc limit 1`, [userId, key]);
    // Older accounts can keep an existing name while updating unrelated preferences.
    if (match.rows.length && match.rows[0].user_id !== userId) return false;
    // Only the dedicated consent endpoint may change this server-owned field.
    const {aiConsent, ...editable} = profile;
    await connection.query(`insert into public.learning_profiles as existing (user_id, data) values ($1, $2)
      on conflict (user_id) do update set data = excluded.data ||
        case when existing.data ? 'aiConsent' then jsonb_build_object('aiConsent', existing.data->'aiConsent')
          else '{}'::jsonb end, updated_at = now()`, [userId, editable]);
    return true;
  });
}
