// Keep the displayed disclosure and server consent version in sync.
window.linkerPrivacy = function linkerPrivacy(send) {
  const version = '2026-12-23.1';
  const changes = typeof BroadcastChannel === 'function' ? new BroadcastChannel('linker-privacy') : null;
  let state;
  let dialog, settings, label, input, accept, cancel, status;
  let active, busy = false;
  const copy = {
    grant: ['AI 전송 및 국외 이전 동의', '동의하고 계속'],
    revoke: ['AI 전송 동의를 철회할까요?', '동의 철회'],
    delete: ['회원 탈퇴 및 개인정보 삭제', '영구 삭제'],
    login: ['다시 로그인해 주세요', '로그아웃']
  };

  function update() {
    const granted = state?.granted && state.version === version;
    label.textContent = granted ? 'OpenAI로 학습 자료를 전송하는 데 동의했습니다.' : 'AI 전송에 동의하지 않은 상태입니다.';
    settings.textContent = granted ? 'AI 전송 동의 철회' : 'AI 전송 동의하기';
  }

  function refreshButtons() {
    accept.disabled = busy || (active?.view === 'delete' && input.value.trim() !== '회원 탈퇴');
    cancel.disabled = input.disabled = busy;
  }

  function show(view) {
    active.view = view;
    dialog.querySelectorAll('[data-view]').forEach(el => { el.hidden = el.dataset.view !== view; });
    dialog.querySelector('h2').textContent = copy[view][0];
    accept.textContent = copy[view][1];
    accept.toggleAttribute('data-destructive', view === 'delete');
    cancel.textContent = view === 'grant' ? '동의 안 함' : '취소';
    input.value = status.textContent = '';
    refreshButtons();
    if (!dialog.open) dialog.showModal();
    dialog.scrollTop = 0;
  }

  function open(view) {
    if (active) return active.view === view ? active.promise : Promise.resolve(false);
    let resolve;
    const promise = new Promise(done => { resolve = done; });
    active = {resolve, promise, view};
    show(view);
    return promise;
  }

  function finish(result) {
    const previous = active;
    active = null;
    dialog.close();
    input.value = '';
    previous.resolve(result);
  }

  async function confirm() {
    if (busy || accept.disabled || !active) return;
    const {view} = active;
    busy = true;
    refreshButtons();
    status.textContent = '';
    try {
      if (view === 'login') {
        await send('/api/auth/sign-out', {});
        location.replace('/');
        return;
      }
      if (!state?.sessionId) throw new Error('페이지를 새로고침한 후 다시 시도해 주세요.');
      const {sessionId} = state;
      if (view === 'delete') {
        const result = await send('/api/privacy', {
          action: 'delete-account', sessionId, confirmation: input.value.trim()
        });
        if (result.deleted) {
          changes?.postMessage('deleted');
          try { sessionStorage.setItem('linker-deleted', 'yes'); } catch { /* Storage may be disabled. */ }
          location.replace('/');
        }
        return;
      }
      const result = await send('/api/privacy', {action: 'ai-consent', sessionId, version, granted: view === 'grant'});
      state.granted = result.granted;
      if (!state.granted) changes?.postMessage('revoked');
      update();
      finish(state.granted);
    } catch (error) {
      if (error.code === 'LOGIN_REQUIRED') show('login');
      else status.textContent = error.message;
    } finally {
      busy = false;
      refreshButtons();
    }
  }

  function mount(root) {
    const fragment = document.getElementById('privacy-template').content.cloneNode(true);
    const card = fragment.querySelector('.privacy-card');
    label = card.querySelector('[data-ai-state]');
    settings = card.querySelector('[data-ai-settings]');
    settings.onclick = () => open(state?.granted ? 'revoke' : 'grant');
    const remove = card.querySelector('[data-delete]');
    remove.onclick = () => open('delete');
    dialog = fragment.querySelector('dialog');
    accept = dialog.querySelector('[data-accept]');
    cancel = dialog.querySelector('[data-cancel]');
    status = dialog.querySelector('[role=status]');
    input = dialog.querySelector('input');
    input.oninput = refreshButtons;
    accept.onclick = confirm;
    cancel.onclick = () => finish(false);
    dialog.oncancel = event => {
      event.preventDefault();
      if (!busy) finish(false);
    };
    root.append(dialog);
    root.querySelector('#view-profile').append(card);
    const links = document.createElement('div');
    links.className = 'privacy-links';
    links.append(card.querySelector('a').cloneNode(true));
    root.querySelector('#account-login .login-center').append(links.cloneNode(true));
    const setupDelete = remove.cloneNode(true);
    setupDelete.classList.add('account-link');
    setupDelete.onclick = remove.onclick;
    links.append(setupDelete);
    root.querySelector('#account-setup .wizard-wrap').append(links);
    if (changes) changes.onmessage = ({data}) => {
      if (data === 'deleted' && state) location.replace('/');
      if (data === 'revoked' && state) {
        state.granted = false;
        update();
      }
    };
  }

  return {
    mount,
    restore(value) {
      state = value;
      if (state && state.version !== version) state.granted = false;
      update();
    },
    reset() { if (state) state.granted = false; update(); },
    async beforeAI() {
      if (state?.granted && state.version === version && !active) return;
      if (!await open('grant')) throw new Error('AI 전송에 동의하지 않아 요청을 보내지 않았습니다.');
    }
  };
};
