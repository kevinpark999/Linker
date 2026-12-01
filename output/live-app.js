(() => {
  async function request(url, options) {
    let response;
    let data;
    try {
      response = await fetch(url, { ...options, credentials: 'same-origin', cache: 'no-store' });
      data = await response.json();
    } catch (error) {
      if (error.name === 'AbortError') throw error;
      throw new Error('연결 상태를 확인하고 다시 시도해 주세요.');
    }
    if (!response.ok) {
      const error = new Error(data.error || '요청을 처리하지 못했습니다.');
      error.status = response.status;
      throw error;
    }
    return data;
  }

  const post = (url, body, options) => request(url, {
    ...options, method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)
  });
  let gptEnabled = false;
  let refreshGPT = () => {};
  window.linkerClient = {request, post, setGPT(enabled) { gptEnabled = enabled; refreshGPT(); }};

  document.addEventListener('DOMContentLoaded', () => {
    if (!document.body.hasAttribute('data-live-app')) return;
    const root = document.querySelector('#study-screens');
    const statusUpdates = [];
    refreshGPT = () => statusUpdates.forEach(update => update());
    for (const mode of ['think', 'solve']) {
      const view = root.querySelector('#view-' + mode);
      const chat = view.querySelector('.chat-content');
      const empty = chat.querySelector('.empty');
      const input = chat.querySelector('.message');
      const send = chat.querySelector('.send');
      const note = chat.querySelector('.input-note');
      const transcript = document.createElement('div');
      transcript.className = 'live-transcript';
      transcript.setAttribute('role', 'log');
      transcript.hidden = true;
      empty.after(transcript);
      const choices = document.createElement('div');
      choices.className = 'live-choices';
      choices.hidden = true;
      transcript.after(choices);
      note.setAttribute('role', 'status');
      input.maxLength = 4000;
      send.setAttribute('aria-label', '메시지 보내기');
      chat.querySelectorAll('.attach').forEach(button => {
        button.disabled = true;
        button.title = '첨부 연결 준비 중';
      });
      let messages = [];
      let pending;
      let awaitingChoice = false;
      const defaultNote = '문제를 글로 입력하세요. 첨부 연결은 준비 중입니다.';
      function update() {
        send.disabled = !gptEnabled || Boolean(pending);
        note.textContent = gptEnabled ? defaultNote : '이 계정에는 GPT 이용이 아직 열려 있지 않습니다.';
      }
      statusUpdates.push(update);
      update();
      function addMessage(role, content) {
        const message = document.createElement('p');
        message.className = 'live-message ' + role;
        message.textContent = content;
        transcript.append(message);
        transcript.hidden = false;
        empty.hidden = true;
        return message;
      }
      async function sendMessage(content) {
        if (!gptEnabled || pending || !content.trim()) return;
        content = content.trim();
        const beforeChoice = awaitingChoice;
        const first = messages.length === 0;
        choices.hidden = true;
        const controller = new AbortController();
        pending = controller;
        send.disabled = true;
        input.value = '';
        note.textContent = '응답을 작성하고 있어요.';
        const bubble = addMessage('user', content);
        const previous = messages.slice();
        let context = [...messages, {role: 'user', content}];
        while (context.length > 17 || context.reduce((sum, item) => sum + item.content.length, 0) > 24000) {
          context.splice(2, 2);
        }
        try {
          const {answer} = await post('/api/chat', {mode, messages: context}, {signal: controller.signal});
          if (pending !== controller) return;
          messages = [...context, {role: 'assistant', content: answer}];
          addMessage('assistant', answer);
          awaitingChoice = mode === 'think' && first;
          choices.hidden = !awaitingChoice;
          note.textContent = defaultNote;
        } catch (error) {
          if (pending !== controller) return;
          messages = previous;
          bubble.remove();
          if (first) { transcript.hidden = true; empty.hidden = false; }
          choices.hidden = !beforeChoice;
          if (!input.value) input.value = content;
          note.textContent = error.message;
        } finally {
          if (pending === controller) { pending = null; send.disabled = !gptEnabled; }
        }
      }
      if (mode === 'think') {
        const labels = ['어디서 막혔는지 모르겠어요', '처음부터 모르겠어요', '풀이 확인해주세요', '말로 설명하기'];
        labels.forEach((label, index) => {
          const button = document.createElement('button');
          button.type = 'button';
          button.textContent = label;
          button.addEventListener('click', () => {
            if (index < 2) sendMessage(label);
            else {
              awaitingChoice = false;
              choices.hidden = true;
              input.placeholder = index === 2 ? '작성한 풀이를 글로 입력하세요.' : '어떤 생각을 했는지 글로 적어 주세요.';
              input.focus();
            }
          });
          choices.append(button);
        });
      }
      const initialPlaceholder = input.placeholder;
      send.addEventListener('click', () => sendMessage(input.value));
      input.addEventListener('keydown', event => {
        if (event.key === 'Enter' && !event.shiftKey && !event.isComposing && !send.disabled) {
          event.preventDefault(); sendMessage(input.value);
        }
      });
      root.querySelector(mode === 'think' ? '#new-study' : '#new-study-solve').addEventListener('click', () => {
        pending?.abort();
        pending = null;
        messages = [];
        awaitingChoice = false;
        transcript.replaceChildren();
        transcript.hidden = true;
        choices.hidden = true;
        empty.hidden = false;
        input.value = '';
        input.placeholder = initialPlaceholder;
        update();
      });
    }
    root.querySelector('#history-folders').addEventListener('click', () => {
      // Sample history opens in the existing empty-state panel.
      requestAnimationFrame(() => root.querySelectorAll('.chat-content').forEach(chat => {
        const empty = chat.querySelector('.empty');
        if (empty.querySelector('.history-preview')) {
          empty.hidden = false;
          chat.querySelector('.live-transcript').hidden = true;
          chat.querySelector('.live-choices').hidden = true;
        }
      }));
    });
  });
})();
