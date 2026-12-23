import { fromNodeHeaders, toNodeHandler } from 'better-auth/node';
import { auth, database, availableProviders, authReady, emailAuthReady } from '../server/auth.mjs';
import { validateProfile, searchSchools, chatInput, askStudyReply, askTutor, tutorFailure } from '../server/services.mjs';
import { readTutorAnswer } from '../server/deep-study.mjs';
import { prepareStudyOpening, recordStudyTime, studyChat, studyOverview, studyThread, updateStudy } from '../server/study.mjs';
import { saveLearningProfile, suggestNicknames } from '../server/study-profile.mjs';
import { validateImage, validatePDF, readMaterial, readKoreanCrop, classifyMaterial, classifyMaterialHeader, classifyTextHeader, classifyTextMaterial, checkOpeningMaterial, findProblem, groupMaterialPages, joinMaterialPages, materialFocus, materialReadFailure, materialSection, readTextSection } from '../server/materials.mjs';
import { uploadPDF } from '../server/material-upload.mjs';
import { usesMathTutor } from '../server/study-subjects.mjs';
import { hasAIConsent, needsAIConsent, privacyState, updatePrivacy } from '../server/privacy.mjs';

const json = (res, status, body) => {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
};

const emailPostRoutes = new Set([
  'sign-up/email', 'sign-in/email', 'send-verification-email', 'request-password-reset', 'reset-password'
]);

async function readBody(req, maxBytes) {
  if (!/^application\/json(?:;|$)/i.test(req.headers['content-type'] || '')) return null;
  if (Number(req.headers['content-length']) > maxBytes) return null;
  if (req.body !== undefined) {
    const raw = typeof req.body === 'string' ? req.body : JSON.stringify(req.body);
    return Buffer.byteLength(raw) <= maxBytes ? JSON.parse(raw) : null;
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += Buffer.byteLength(chunk);
    if (size > maxBytes) return null;
    chunks.push(Buffer.from(chunk));
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

export default async function handler(req, res) {
  const url = new URL(req.url, 'http://localhost');
  // Vercel's explicit rewrite covers nested OAuth callback paths as well.
  const forwardedRoute = url.searchParams.get('__linker_route');
  url.searchParams.delete('__linker_route');
  const route = url.pathname === '/api/gateway' && forwardedRoute
    ? '/api/' + forwardedRoute : url.pathname.replace(/\/$/, '');
  let materialStage = '로그인 확인';
  res.setHeader('Cache-Control', 'no-store');
  try {
    if (route === '/api/status' && req.method === 'GET') {
      return json(res, 200, { providers: availableProviders(), emailAuth: emailAuthReady() });
    }
    if (route.startsWith('/api/auth/')) {
      const suffix = route.slice('/api/auth/'.length);
      const emailRoute = req.method === 'POST' && emailPostRoutes.has(suffix) ||
        req.method === 'GET' && (suffix === 'verify-email' || /^reset-password\/[a-zA-Z0-9]{24}$/.test(suffix));
      const valid = emailRoute || req.method === 'POST' && ['sign-in/social', 'sign-out'].includes(suffix) ||
        req.method === 'GET' && /^callback\/(kakao|naver|google)$/.test(suffix);
      if (!valid) return json(res, 404, { error: '요청을 찾을 수 없습니다.' });
      if (!authReady() || (emailRoute && !emailAuthReady())) {
        return json(res, 503, { error: '로그인 설정 중입니다.' });
      }
      if (req.method === 'POST' && (req.headers.origin !== new URL(process.env.BETTER_AUTH_URL).origin ||
        !/^application\/json(?:;|$)/i.test(req.headers['content-type'] || ''))) {
        return json(res, 403, { error: '앱에서 다시 요청해 주세요.' });
      }
      req.url = route + url.search;
      return await toNodeHandler(auth())(req, res);
    }
    if (!new Set(['/api/profile', '/api/privacy', '/api/chat', '/api/schools', '/api/study', '/api/material', '/api/problem-search']).has(route)) {
      return json(res, 404, { error: '요청을 찾을 수 없습니다.' });
    }
    const get = req.method === 'GET';
    const post = req.method === 'POST';
    if (route === '/api/schools' ? !get : ['/api/chat', '/api/material', '/api/problem-search', '/api/privacy'].includes(route) ? !post : !get && !post) {
      return json(res, 405, { error: '허용되지 않는 요청입니다.' });
    }
    if (!authReady()) return json(res, 503, { error: '로그인 설정 중입니다.' });
    if (post && req.headers.origin !== new URL(process.env.BETTER_AUTH_URL).origin) {
      return json(res, 403, { error: '앱에서 다시 요청해 주세요.' });
    }
    const session = await auth().api.getSession({ headers: fromNodeHeaders(req.headers) });
    if (!session) return json(res, 401, { error: '로그인 후 이용할 수 있습니다.' });
    const userId = session.user.id;
    if (route === '/api/schools') {
      const query = (url.searchParams.get('q') || '').trim();
      if (query.length < 2 || query.length > 50 || !/^[\p{L}\p{N} .()·-]+$/u.test(query)) {
        return json(res, 400, { error: '학교 이름을 2~50자로 입력해 주세요.' });
      }
      const schools = await searchSchools(query, url.searchParams.get('type'));
      return json(res, 200, { schools });
    }
    const db = database();
    const gptConfigured = Boolean(process.env.OPENAI_API_KEY?.trim());
    if (route === '/api/study' && get) {
      if (url.searchParams.has('thread')) {
        const result = await studyThread(db, userId, url.searchParams.get('thread'));
        return json(res, result.status, result.body);
      }
      return json(res, 200, await studyOverview(db, userId));
    }
    if (route === '/api/profile' && get) {
      if (url.searchParams.get('suggest') === '1') return json(res, 200, { names: await suggestNicknames(db, userId) });
      const result = await db.query(`select
        (select data from public.learning_profiles where user_id = $1) as profile,
        (select "providerId" from public.account where "userId" = $1 order by "createdAt" limit 1) as provider`, [userId]);
      const account = result.rows[0];
      return json(res, 200, { ...account, privacy: privacyState(session, account.profile), gptEnabled: gptConfigured && Boolean(account.profile) });
    }
    let body;
    try { body = await readBody(req, route === '/api/material' ? 2850000 : route === '/api/chat' ? 100000 : 16000); } catch { body = null; }
    if (!body) return json(res, 400, { error: '입력 형식이나 길이를 확인해 주세요.' });
    if (route === '/api/privacy') {
      const result = await updatePrivacy(db, session, body);
      if (result.body.deleted) {
        // All sessions are already invalidated. Clearing browser cookies is best effort.
        try {
          const signOut = await auth().api.signOut({ headers: fromNodeHeaders(req.headers), asResponse: true });
          const cookies = signOut.headers.getSetCookie();
          if (cookies.length) res.setHeader('Set-Cookie', cookies);
        } catch { console.warn('Linker cookie cleanup failed'); }
      }
      return json(res, result.status, result.body);
    }
    if (route === '/api/study') {
      if (body.action === 'record-time') {
        if (!Number.isInteger(body.elapsedMs) || body.elapsedMs < 1 || body.elapsedMs > 30000) {
          return json(res, 400, {error: '학습시간 범위를 확인해 주세요.'});
        }
        await recordStudyTime(db, userId, body.elapsedMs);
        return json(res, 200, {stored: true});
      }
      const result = await updateStudy(db, userId, body);
      return json(res, result.status, result.body);
    }
    if (route === '/api/profile') {
      if (body.action === 'save-learning-style-feedback') {
        const feedback = typeof body.feedback === 'string' ? body.feedback.trim() : '';
        if (!feedback || feedback.length > 500) {
          return json(res, 400, {error: '학습 방식 피드백을 1자에서 500자 사이로 입력해 주세요.'});
        }
        const saved = await db.query(`update public.learning_profiles
          set data = jsonb_set(data, '{learningStyleFeedback}', to_jsonb($2::text), true), updated_at = now()
          where user_id = $1 returning data`, [userId, feedback]);
        if (!saved.rowCount) return json(res, 403, {error: '학습 프로필을 먼저 설정해 주세요.'});
        return json(res, 200, {saved: true});
      }
      const profile = validateProfile(body);
      if (!profile) return json(res, 400, { error: '학습 프로필 항목을 확인해 주세요.' });
      if (!await saveLearningProfile(db, userId, profile)) {
        return json(res, 409, { error: '이미 사용 중인 아이디입니다. 다른 아이디를 선택해 주세요.', code: 'NICKNAME_TAKEN' });
      }
      return json(res, 200, { profile, gptEnabled: gptConfigured });
    }
    if (!gptConfigured) return json(res, 503, { error: 'GPT 연결을 준비 중입니다.' });
    materialStage = '학습 프로필 조회';
    const profile = await db.query('select data from public.learning_profiles where user_id = $1', [userId]);
    if (!profile.rowCount) return json(res, 403, { error: '학습 프로필을 먼저 설정해 주세요.' });
    if (needsAIConsent(route, body) && !hasAIConsent(profile.rows[0].data)) {
      return json(res, 403, {code: 'AI_CONSENT_REQUIRED', error: 'AI 전송 동의가 필요합니다. 마이페이지에서 설정해 주세요.'});
    }
    if (route === '/api/material') {
      materialStage = '자료 판독';
      if (body.action === 'join-pages' || body.action === 'group-pages') {
        materialStage = '자료 묶기';
        const pages = body.pages;
        if (!Array.isArray(pages) || pages.length < 2 || pages.length > 50 || pages.some(page =>
          typeof page?.name !== 'string' || page.name.length > 160 || typeof page.text !== 'string' ||
          !page.text.trim() || page.text.length > 3000)) return json(res, 400, {error: '함께 읽을 첨부 내용을 확인해 주세요.'});
        if (body.action === 'group-pages') return json(res, 200, await groupMaterialPages(pages));
        return json(res, 200, await joinMaterialPages(pages.map(({name, text}) => ({name, text})), materialFocus(body.focus)));
      }
      if (body.action === 'check-opening') {
        materialStage = '필요한 자료 확인';
        const text = typeof body.text === 'string' ? body.text.trim() : '';
        const focus = materialFocus(body.focus);
        if (!text || text.length > 4000 || !focus) return json(res, 400, {error: '첫 해설에 사용할 자료를 확인해 주세요.'});
        return json(res, 200, await checkOpeningMaterial(text, focus));
      }
      if (body.action === 'read-korean-crop') {
        const image = validateImage(body);
        if (!image) return json(res, 400, {error: '잘라낸 시험지 사진을 읽을 수 없어요.'});
        return json(res, 200, await readKoreanCrop(image, body.retry === true));
      }
      if (Object.hasOwn(body, 'action')) {
        if (body.action === 'classify-pdf') materialStage = '과목 분류';
        else if (body.action !== 'read-pdf') materialStage = 'PDF 업로드';
        const result = await uploadPDF(body, userId);
        return json(res, result.status, result.body);
      }
      if (body.headerOnly === true || body.classifyOnly === true) materialStage = '과목 분류';
      if (Object.hasOwn(body, 'text')) {
        const text = typeof body.text === 'string' ? body.text.trim() : '';
        if (!text || text.length > 3000) return json(res, 400, {error: '내용이 있는 3000자 이하의 텍스트를 보내 주세요.'});
        if (body.headerOnly === true) return json(res, 200, await classifyTextHeader(text));
        const section = materialSection(body.section);
        const focus = materialFocus(body.focus);
        if (section || focus?.verifyMissing) return json(res, 200, await readTextSection(text, section, fetch, body.classify === true, focus));
        return json(res, 200, await classifyTextMaterial(text));
      }
      const material = validateImage(body) || validatePDF(body);
      if (!material) return json(res, 400, {error: '첨부를 읽을 수 없어요. 사진이나 10MB 이하의 PDF를 다시 선택해 주세요.'});
      if (body.headerOnly === true) return json(res, 200, await classifyMaterialHeader(material));
      if (body.classifyOnly === true) return json(res, 200, await classifyMaterial(material));
      const section = materialSection(body.section);
      return json(res, 200, await readMaterial(material, fetch, {
        classify: body.classify === true, section, inspect: body.inspect === true && !section, focus: materialFocus(body.focus)
      }));
    }
    if (route === '/api/problem-search') {
      const description = typeof body.description === 'string' ? body.description.trim() : '';
      if (!description || description.length > 4000) return json(res, 400, {error: '문제 설명을 4000자 이내로 적어 주세요.'});
      return json(res, 200, await findProblem(description));
    }
    if (body.action === 'prepare-opening' || Object.hasOwn(body, 'id')) {
      const streaming = req.headers.accept?.includes('application/x-ndjson');
      const onDelta = streaming ? delta => {
        if (res.destroyed || res.writableEnded) return;
        if (!res.headersSent) res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
        res.write(JSON.stringify({delta}) + '\n');
      } : undefined;
      let result;
      if (body.action === 'prepare-opening' || body.action === 'prepare-literature') {
        const disconnect = new AbortController();
        res.once('close', () => disconnect.abort());
        const fetchWhileConnected = (url, options) => fetch(url, {
          ...options, signal: AbortSignal.any([disconnect.signal, options.signal])
        });
        result = body.action === 'prepare-opening'
          ? await prepareStudyOpening(userId, body.question, fetchWhileConnected, onDelta, profile.rows[0].data)
          : await studyChat(db, userId, body, fetchWhileConnected);
      } else {
        result = await studyChat(db, userId, body, fetch, onDelta);
      }
      if (res.destroyed) return;
      if (res.headersSent) return res.end(JSON.stringify({result}) + '\n');
      return json(res, result.status, result.body);
    }
    const input = chatInput(body);
    if (!input) return json(res, 400, { error: '대화가 너무 길거나 입력 형식이 맞지 않습니다. 새 질문을 시작해 주세요.' });
    if (usesMathTutor(body.mode, input.input[0].content)) {
      const turn = await askTutor(input, null);
      return json(res, 200, { answer: readTutorAnswer(turn.stored).answer });
    }
    return json(res, 200, { answer: await askStudyReply(input, body.mode) });
  } catch (error) {
    if (route === '/api/chat' && !res.headersSent) {
      const failure = tutorFailure(error);
      if (failure) return json(res, failure.status, {error: failure.error});
    }
    if (route === '/api/material' && error?.code === 'UNCLEAR_SOURCE') {
      return json(res, 422, {error: error.message, code: error.code});
    }
    // Log only a machine-readable code, never connection strings or raw errors.
    const code = typeof error?.code === 'string' && /^[A-Z0-9_]{1,60}$/.test(error.code) ? error.code : '';
    if (route === '/api/material' && !res.headersSent) {
      const failure = materialReadFailure(error, materialStage);
      console.error('Linker API failure', route, failure.body.stage, failure.body.reason, error?.name, code);
      return json(res, failure.status, failure.body);
    }
    console.error('Linker API failure', route.startsWith('/api/auth/') ? 'auth' : route, error?.name, code);
    if (!res.headersSent) return json(res, 503, {
      error: '서비스 연결에 문제가 있습니다. 잠시 뒤 다시 시도해 주세요.',
      ...(route === '/api/chat' && !code.startsWith('OPENAI_') && {code: 'CHAT_INTERRUPTED'})
    });
    if (!res.writableEnded && !res.destroyed) res.end(JSON.stringify({
      result: {status: 503, body: {error: '서비스 연결에 문제가 있습니다. 잠시 뒤 다시 시도해 주세요.'}}
    }) + '\n');
  }
}
