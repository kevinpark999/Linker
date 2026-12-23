(() => {
  async function readChatStream(response, onDelta) {
    const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
    let buffered = '';
    try {
      while (true) {
        const {done, value} = await reader.read();
        if (done) throw new Error('응답이 완료되기 전에 연결이 끊겼어요.');
        buffered += value;
        const lines = buffered.split('\n');
        buffered = lines.pop();
        for (const line of lines.filter(Boolean)) {
          const event = JSON.parse(line);
          if (typeof event.delta === 'string') onDelta(event.delta);
          if (event.result) return {status: event.result.status, data: event.result.body};
        }
      }
    } finally {
      await reader.cancel().catch(() => {});
      reader.releaseLock();
    }
  }

  async function request(url, options) {
    const {onDelta, ...fetchOptions} = options ?? {};
    let response;
    let data;
    let status;
    try {
      response = await fetch(url, { ...fetchOptions, credentials: 'same-origin', cache: 'no-store' });
      if (onDelta && response.headers.get('content-type')?.includes('application/x-ndjson')) {
        ({status, data} = await readChatStream(response, onDelta));
      } else {
        status = response.status;
        data = await response.json();
      }
    } catch (error) {
      if (error.name === 'AbortError') throw error;
      throw new Error('연결 상태를 확인하고 다시 시도해 주세요.');
    }
    if (status < 200 || status >= 300) {
      const error = new Error(data.error || '요청을 처리하지 못했습니다.');
      error.status = status;
      error.code = data.code;
      throw error;
    }
    return data;
  }

  const send = (url, body, options) => request(url, {
    ...options, method: 'POST', headers: {'Content-Type': 'application/json',
      ...(options?.onDelta && {Accept: 'application/x-ndjson'})}, body: JSON.stringify(body)
  });
  const privacy = window.linkerPrivacy(send);
  const post = async (url, body, options) => {
    if (['/api/chat', '/api/material', '/api/problem-search'].includes(url) &&
        !(url === '/api/material' && ['cancel-pdf', 'release-pdf'].includes(body.action))) {
      await privacy.beforeAI();
      options?.signal?.throwIfAborted();
    }
    try { return await send(url, body, options); }
    catch (error) {
      if (error.code === 'AI_CONSENT_REQUIRED') privacy.reset();
      throw error;
    }
  };
  let gptEnabled = false;
  let refreshGPT = () => {};
  function setupEmailForm(login, enabled, params, status) {
    const emailArea = login.querySelector('#email-account');
    const form = emailArea.querySelector('form');
    const email = form.elements.email;
    const password = form.elements.password;
    const submit = form.querySelector('button[type=submit]');
    const modes = {
      'sign-in': ['로그인', '/api/auth/sign-in/email'],
      'sign-up': ['회원가입', '/api/auth/sign-up/email'],
      verify: ['확인 메일 보내기', '/api/auth/send-verification-email'],
      recovery: ['재설정 메일 보내기', '/api/auth/request-password-reset'],
      reset: ['새 비밀번호 저장', '/api/auth/reset-password']
    };
    let mode;
    let resetToken = params.get('account') === 'reset' ? params.get('token') : null;
    const toggles = [...emailArea.querySelectorAll('[data-email-mode]')];
    function show(next) {
      mode = next;
      form.hidden = false;
      password.value = '';
      email.closest('label').hidden = next === 'reset';
      email.disabled = next === 'reset';
      password.disabled = next === 'verify' || next === 'recovery';
      password.closest('label').hidden = password.disabled;
      password.autocomplete = next === 'sign-in' ? 'current-password' : 'new-password';
      password.minLength = next === 'sign-in' ? 1 : 12;
      submit.textContent = modes[next][0];
      toggles.forEach(button => { button.hidden = button.dataset.emailMode === next; });
    }
    emailArea.hidden = false;
    if (!enabled) {
      emailArea.querySelector('summary').after('이메일 가입을 준비하고 있습니다.');
      toggles.forEach(button => { button.hidden = true; });
      return;
    }
    toggles.forEach(button => button.addEventListener('click', () => {
      resetToken = null;
      status.textContent = '';
      show(button.dataset.emailMode);
      email.focus();
    }));
    show(resetToken ? 'reset' : 'sign-in');
    if (params.has('account')) emailArea.open = true;
    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (submit.disabled) return;
      const submittedMode = mode;
      const body = mode === 'reset' ? { token: resetToken, newPassword: password.value } : { email: email.value.trim() };
      if (mode === 'sign-up') Object.assign(body, { name: 'Linker 회원', password: password.value, callbackURL: '/?account=verified' });
      if (mode === 'sign-in') Object.assign(body, {password: password.value, rememberMe: true});
      if (mode === 'verify') body.callbackURL = '/?account=verified';
      if (mode === 'recovery') body.redirectTo = '/?account=reset';
      submit.disabled = true;
      toggles.forEach(button => { button.disabled = true; });
      status.textContent = '요청을 처리하고 있어요.';
      try {
        await post(modes[submittedMode][1], body);
        if (submittedMode === 'sign-in') { location.replace('/'); return; }
        if (submittedMode === 'reset') {
          resetToken = null;
          status.textContent = '비밀번호를 바꿨습니다. 새 비밀번호로 로그인해 주세요.';
        } else if (submittedMode === 'recovery') {
          status.textContent = '확인된 이메일 계정이 있다면 재설정 링크를 보냈습니다.';
        } else {
          status.textContent = '받은편지함에서 가입 확인 링크를 확인해 주세요. 기존 계정은 기존 로그인 방식을 이용해 주세요.';
        }
        show('sign-in');
      } catch (error) {
        if (error.code === 'EMAIL_NOT_VERIFIED') {
          status.textContent = '이메일 주소를 먼저 확인해 주세요. 확인 메일을 다시 보낼 수 있습니다.';
          show('verify');
        } else if (error.status === 429) {
          status.textContent = '요청이 많습니다. 잠시 뒤 다시 시도해 주세요.';
        } else {
          status.textContent = submittedMode === 'sign-in' ? '이메일과 비밀번호를 확인해 주세요.' :
            submittedMode === 'reset' ? '링크가 만료됐거나 이미 사용됐습니다. 재설정 메일을 다시 요청해 주세요.' :
            '요청을 처리하지 못했습니다. 입력 내용을 확인하고 다시 시도해 주세요.';
        }
      } finally {
        password.value = '';
        submit.disabled = false;
        toggles.forEach(button => { button.disabled = false; });
      }
    });
  }
  window.linkerClient = {
    request, post, setupEmailForm, privacy,
    flushStudy: () => flushStudy(),
    setGPT(enabled) { gptEnabled = enabled; studyConnected = true; refreshGPT(); }
  };
  let studyConnected = false;
  let flushStudy = () => Promise.resolve();
  document.addEventListener('DOMContentLoaded', () => {
    if (!document.body.hasAttribute('data-live-app')) return;
    const root = document.querySelector('#study-screens');
    const study = window.linkerStudy(root, {request, post});
    refreshGPT = () => study.connect(gptEnabled);
    flushStudy = study.flush;
    if (studyConnected) refreshGPT();
  });
})();
