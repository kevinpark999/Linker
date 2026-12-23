import { lockedTransaction } from './study-profile.mjs';

// Change this whenever the AI disclosure changes. Old grants must not carry forward.
export const consentVersion = '2026-12-23.1';
const recentLoginMs = 10 * 60 * 1000;

export function hasAIConsent(profile) {
  const consent = profile?.aiConsent;
  return consent?.version === consentVersion && consent.granted === true &&
    typeof consent.changedAt === 'string' && Number.isFinite(Date.parse(consent.changedAt));
}

export function privacyState(session, profile) {
  return {sessionId: session.session.id, version: consentVersion, granted: hasAIConsent(profile)};
}

export function needsAIConsent(route, body) {
  if (route === '/api/material') return !['cancel-pdf', 'release-pdf'].includes(body.action);
  return route === '/api/chat' || route === '/api/problem-search';
}

const fail = (status, error, code) => ({status, body: {error, code}});
const stale = () => fail(409, '로그인 상태가 바뀌었습니다. 새로고침해 주세요.', 'STALE_SESSION');

export async function updatePrivacy(db, session, body) {
  // Bind the confirmation to the session that displayed the account, even across multiple tabs.
  if (!session.session.id || body.sessionId !== session.session.id) return stale();
  const userId = session.user.id;
  if (body.action === 'ai-consent') {
    if (body.version !== consentVersion || typeof body.granted !== 'boolean') {
      return fail(400, '동의 안내가 변경되었습니다. 새로고침해 주세요.', 'CONSENT_VERSION');
    }
    const consent = {version: consentVersion, granted: body.granted, changedAt: new Date().toISOString()};
    const result = await db.query(`update public.learning_profiles
      set data = jsonb_set(data, '{aiConsent}', $2::jsonb), updated_at = now()
      where user_id = $1 returning user_id`, [userId, consent]);
    if (!result.rowCount) return fail(403, '학습 프로필을 먼저 설정해 주세요.', 'PROFILE_REQUIRED');
    return {status: 200, body: {granted: consent.granted}};
  }
  if (body.action !== 'delete-account' || body.confirmation !== '회원 탈퇴') {
    return fail(400, '확인 문구를 정확히 입력해 주세요.', 'CONFIRMATION_REQUIRED');
  }
  const age = Date.now() - new Date(session.session.createdAt).getTime();
  if (!Number.isFinite(age) || age < 0 || age > recentLoginMs) {
    return fail(403, '탈퇴하려면 다시 로그인한 후 10분 이내에 진행해 주세요.', 'LOGIN_REQUIRED');
  }
  return lockedTransaction(db, 'linker-delete:' + userId, async connection => {
    const active = await connection.query(`select 1 from public.session
      where id = $1 and "userId" = $2 and "expiresAt" > now() for update`, [session.session.id, userId]);
    if (!active.rowCount) return stale();
    // These two tables have no user foreign key. All remaining account and study rows cascade.
    await connection.query("delete from public.verification where value = $1 and identifier like 'reset-password:%'", [userId]);
    await connection.query("delete from public.gpt_usage where bucket = 'user:' || $1", [userId]);
    const result = await connection.query('delete from public."user" where id = $1 returning id', [userId]);
    if (result.rowCount !== 1) throw new Error('Account could not be removed');
    return {status: 200, body: {deleted: true}};
  });
}
