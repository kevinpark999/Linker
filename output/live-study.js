(() => {
  const seoulDate = new Intl.DateTimeFormat('sv-SE', {timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit'});
  const clock = seconds => [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
    .map(value => String(value).padStart(2, '0')).join(':');
  const dayKey = value => value.toISOString().slice(0, 10);
  const element = (tag, className, content) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (content) node.textContent = content;
    return node;
  };
  const button = (content, className) => {
    const node = element('button', className, content);
    node.type = 'button';
    return node;
  };

  function setupChat(view, mode, post, onSaved, onNew) {
    const composer = view.querySelector('.composer');
    const input = view.querySelector('.message');
    const send = view.querySelector('.send');
    const depth = view.querySelector('.difficulty');
    const note = view.querySelector('.input-note');
    const empty = view.querySelector('.empty');
    const reader = element('div', 'chat-reader');
    const transcript = element('div', 'live-transcript');
    const choices = element('div', 'live-choices');
    const retryAnswer = button('해설 다시 요청');
    retryAnswer.className = 'account-secondary';
    retryAnswer.hidden = true;
    const thinkOpening = '[사고 모드 시작]\n';
    const solveOpening = '[첨부 문제]\n';
    const initialPlaceholder = input.placeholder;
    let id, problem, reading, pending, retry, materialRequest, attachmentURL;
    let turns = 0, revision = 0, enabled = false, preparing = false, writing = false;

    transcript.hidden = choices.hidden = true;
    transcript.setAttribute('role', 'log');
    choices.setAttribute('role', 'group');
    choices.setAttribute('aria-label', '심층해석 시작 선택지');
    empty.before(reader);
    reader.append(empty, transcript, choices, retryAnswer);
    note.setAttribute('role', 'status');
    input.maxLength = 4000;
    send.setAttribute('aria-label', '메시지 보내기');

    const material = window.linkerMaterial(view, post, {
      status: text => { note.textContent = text; },
      stage: stageProblem,
      busy: value => {
        preparing = value;
        send.disabled = !enabled || Boolean(pending) || preparing;
      }
    });
    function update(message) {
      const followup = turns > 0 || writing;
      input.hidden = send.hidden = !followup;
      if (depth) depth.hidden = !followup;
      composer.classList.toggle('attachment-entry', !followup);
      send.disabled = !enabled || Boolean(pending) || preparing;
      material.lock(Boolean(pending) || preparing);
      note.textContent = message ?? (!enabled ? 'GPT 연결을 준비 중입니다.' :
        !problem && !turns ? '카메라, 파일, 갤러리 중 하나로 문제를 가져오세요.' : '');
    }
    function scrollToLatest() { reader.scrollTop = reader.scrollHeight; }
    function message(role, text) {
      const node = element('p', 'live-message ' + role);
      if (text) window.linkerMathText(node, text, {links: true});
      transcript.append(node);
      transcript.hidden = false;
      empty.hidden = true;
      return node;
    }
    function clearProblem() {
      reading?.abort();
      reading = null;
      if (attachmentURL) URL.revokeObjectURL(attachmentURL);
      attachmentURL = null;
      problem = null;
    }
    function stageProblem(item) {
      if (turns || writing) return false;
      if (pending || preparing) return false;
      clearProblem();
      problem = item;
      writing = false;
      transcript.replaceChildren();
      const card = message('user', '');
      card.classList.add('problem-original');
      attachmentURL = URL.createObjectURL(item.file);
      if (item.image) {
        const image = element('img');
        image.src = item.image;
        image.alt = '첨부한 문제 사진';
        card.append(image);
      } else {
        const link = element('a', '', item.file.name);
        link.href = attachmentURL;
        link.download = item.file.name;
        card.append(link);
      }
      choices.hidden = mode !== 'think';
      retryAnswer.hidden = true;
      input.value = '';
      input.placeholder = initialPlaceholder;
      update();
      scrollToLatest();
      if (mode === 'solve') void sendOpening('');
      else choices.querySelector('button')?.focus({preventScroll: true});
      return true;
    }
    function savedQuestion(text) {
      const prefix = [thinkOpening, solveOpening].find(value => text.startsWith(value));
      if (prefix) {
        try {
          const {description, fileName, response} = JSON.parse(text.slice(prefix.length));
          message('user', [description, fileName && '첨부 · ' + fileName, response].filter(Boolean).join('\n\n'));
          return;
        } catch { /* Earlier records can contain ordinary text. */ }
      }
      message('user', text);
    }
    function open(thread) {
      revision++;
      pending = null;
      materialRequest?.abort();
      materialRequest = null;
      clearProblem();
      material.reset();
      retry = null;
      id = thread?.id;
      turns = thread?.turns.length ?? 0;
      writing = false;
      transcript.replaceChildren();
      transcript.hidden = true;
      choices.hidden = retryAnswer.hidden = true;
      empty.hidden = false;
      input.value = '';
      input.placeholder = initialPlaceholder;
      for (const turn of thread?.turns ?? []) {
        savedQuestion(turn.question);
        message('assistant', turn.answer);
      }
      update();
      requestAnimationFrame(scrollToLatest);
    }
    async function sendOpening(response) {
      if (!enabled || !problem || pending || preparing) return;
      const item = problem, current = revision;
      const opening = mode === 'think' ? thinkOpening : solveOpening;
      retryAnswer.hidden = true;
      if (!item.context) {
        preparing = true;
        update('첨부한 문제의 조건과 수식을 읽고 있어요.');
        reading = new AbortController();
        try { item.context = String(await item.read({signal: reading.signal})).trim(); }
        catch (error) {
          if (current !== revision || problem !== item) return;
          preparing = false;
          retryAnswer.hidden = mode !== 'solve';
          update(error.message || '첨부 자료를 읽지 못했어요. 다시 시도해 주세요.');
          return;
        }
        if (current !== revision || problem !== item) return;
        preparing = false;
      }
      if (!item.context) {
        retryAnswer.hidden = mode !== 'solve';
        update('첨부한 자료에서 문제를 읽지 못했어요. 다른 자료를 선택해 주세요.');
        return;
      }
      const question = opening + JSON.stringify({
        fileName: item.file.name.slice(0, 160), context: item.context, response
      });
      if (question.length > 4000) {
        update('문제와 설명을 합쳐 4000자 이내로 보내 주세요.');
        return;
      }
      await sendTurn(question, response);
    }
    async function sendTurn(question, response) {
      id ??= crypto.randomUUID();
      const wasChoice = !choices.hidden;
      const attempt = retry?.question === question ? retry : {id, mode, turnCount: turns, question, requestId: crypto.randomUUID()};
      retry = pending = attempt;
      choices.hidden = true;
      input.value = '';
      const bubble = response ? message('user', response) : null;
      update('응답을 작성하고 있어요.');
      scrollToLatest();
      let error;
      try {
        const turn = await post('/api/chat', attempt);
        onSaved(attempt.id, pending === attempt);
        if (pending !== attempt) return;
        turns = turn.position;
        retry = null;
        writing = false;
        input.placeholder = initialPlaceholder;
        // The original attachment remains visible until another conversation is opened.
        problem = null;
        message('assistant', turn.answer);
        scrollToLatest();
      } catch (failure) {
        if (pending !== attempt) return;
        error = failure.message;
        bubble?.remove();
        choices.hidden = !wasChoice;
        retryAnswer.hidden = !(mode === 'solve' && problem);
        input.value ||= response;
      } finally {
        if (pending === attempt) { pending = null; update(error); }
      }
    }
    async function submit(value) {
      if (!enabled || pending || preparing || (!turns && !writing)) return;
      const content = value.trim();
      if (!content && !material.hasAttachment()) return;
      const current = revision;
      const request = new AbortController();
      materialRequest = request;
      const question = await material.prepare(content, request.signal);
      if (materialRequest === request) materialRequest = null;
      if (!question || current !== revision || pending) return;
      if (problem) await sendOpening(question);
      else await sendTurn(question, question);
    }
    if (mode === 'think') {
      const labels = ['어디서 막혔는지 모르겠어요', '처음부터 모르겠어요', '풀이 확인해주세요', '말로 설명하기'];
      labels.forEach((label, index) => {
        const control = button(label);
        control.addEventListener('click', () => {
          if (pending || preparing || !problem) return;
          if (index < 2) return void sendOpening(label);
          writing = true;
          choices.hidden = true;
          input.placeholder = index === 2 ? '풀이를 적거나 자료를 첨부해 주세요.' : '어디까지 생각했는지 적어 주세요.';
          update();
          input.focus();
        });
        choices.append(control);
      });
    }
    retryAnswer.addEventListener('click', () => sendOpening(''));
    send.addEventListener('click', () => submit(input.value));
    input.addEventListener('keydown', event => {
      if (event.key === 'Enter' && !event.shiftKey && !event.isComposing && !send.disabled) {
        event.preventDefault(); submit(input.value);
      }
    });
    view.querySelector('.new-question').addEventListener('click', () => { open(); onNew(); });
    update();
    return {open, enable(value) { enabled = value; material.enable(value); update(); }};
  }

  function setupProgress(root) {
    const progress = root.querySelector('#view-progress');
    const grid = root.querySelector('#calendar-days');
    const detail = root.querySelector('#calendar-detail');
    const month = root.querySelector('#study-month');
    const weekly = progress.querySelector('.weekly');
    const progressStatus = element('p', 'metric-note');
    const summary = element('div', 'feedback');
    let lastDate = '';
    progress.querySelector('.sample').remove();
    progress.querySelector('.subtitle').textContent = '오늘의 학습과 이번 주 활동';
    progress.querySelector('.section-head').after(progressStatus);
    progressStatus.setAttribute('role', 'status');
    month.setAttribute('aria-label', '월간 학습 달력');
    weekly.setAttribute('aria-label', '이번 주 학습 활동');
    weekly.querySelector('h2').textContent = '이번 주 학습 활동';
    weekly.querySelector('.feedback').replaceWith(summary);
    weekly.querySelector('.next-week').remove();
    progress.querySelector('.metric-time').textContent = '—';
    month.querySelector('.period').textContent = '';

    function render(days) {
      const today = seoulDate.format(new Date());
      lastDate = today;
      const date = new Date(today + 'T00:00:00Z');
      const year = date.getUTCFullYear();
      const monthIndex = date.getUTCMonth();
      const label = `${year}년 ${monthIndex + 1}월`;
      const lastDay = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
      const leading = (new Date(Date.UTC(year, monthIndex, 1)).getUTCDay() + 6) % 7;
      const activity = new Map(days.map(day => [day.date, day]));
      const weekStart = new Date(date);
      weekStart.setUTCDate(date.getUTCDate() - (date.getUTCDay() + 6) % 7);
      const week = days.filter(day => day.date >= dayKey(weekStart) && day.date <= today);
      const cursor = new Date(date);
      if (!activity.has(today)) cursor.setUTCDate(cursor.getUTCDate() - 1);
      let streak = 0;
      while (activity.has(dayKey(cursor))) { streak++; cursor.setUTCDate(cursor.getUTCDate() - 1); }
      root.querySelector('#streak-count').textContent = `${streak}일`;
      root.querySelector('#month-count').textContent = `${days.filter(day => day.date.startsWith(today.slice(0, 7))).length} / ${lastDay}일`;
      progress.querySelector('.metric-time').textContent = clock(activity.get(today)?.seconds ?? 0);
      month.querySelector('.period').textContent = label;
      grid.setAttribute('aria-label', `${label} 날짜별 학습 시간`);
      grid.replaceChildren(...['월', '화', '수', '목', '금', '토', '일'].map(day => element('span', 'calendar-weekday', day)));
      for (let position = 0; position < Math.ceil((leading + lastDay) / 7) * 7; position++) {
        const number = position - leading + 1;
        if (number < 1 || number > lastDay) { grid.append(document.createElement('span')); continue; }
        const key = dayKey(new Date(Date.UTC(year, monthIndex, number)));
        const day = activity.get(key);
        const title = `${monthIndex + 1}월 ${number}일 · ${day ? `학습 시간 ${clock(day.seconds)}` : '학습 기록 없음'}`;
        const dateButton = button(String(number), day ? 'calendar-day learned' : 'calendar-day');
        dateButton.setAttribute('aria-label', `${year}년 ${title}`);
        dateButton.setAttribute('aria-pressed', String(key === today));
        dateButton.dataset.tooltip = title;
        if (key === today) { dateButton.setAttribute('aria-current', 'date'); detail.textContent = title; }
        function show() {
          detail.textContent = title;
          for (const other of grid.querySelectorAll('button')) other.setAttribute('aria-pressed', String(other === dateButton));
        }
        for (const event of ['mouseenter', 'focus', 'click']) dateButton.addEventListener(event, show);
        grid.append(dateButton);
      }
      const totals = week.reduce((sum, day) => ({seconds: sum.seconds + day.seconds,
        think: sum.think + day.think, solve: sum.solve + day.solve}), {seconds: 0, think: 0, solve: 0});
      const total = element('div');
      total.append(element('h3', '', '학습 시간'), element('p', '', `${week.length}일 · ${clock(totals.seconds)}`));
      const chat = element('div');
      chat.append(element('h3', '', '학습 대화'), element('p', '', `심층해석 ${totals.think}회 · 간단해설 ${totals.solve}회`));
      summary.replaceChildren(total, chat);
    }
    return {render, progressStatus, dateChanged: () => lastDate !== seoulDate.format(new Date())};
  }

  window.linkerStudy = function setupStudy(root, {request, post}) {
    const history = root.querySelector('#study-history-list');
    const historyStatus = root.querySelector('#study-history-status');
    const search = root.querySelector('#study-history-search');
    const timerStatus = root.querySelector('#session-state');
    const timerReadout = root.querySelector('.session .digits');
    const progress = setupProgress(root);
    const timeLabel = new Intl.DateTimeFormat('ko-KR', {
      timeZone: 'Asia/Seoul', month: 'short', day: 'numeric', hour: 'numeric', minute: 'numeric'
    });
    let data = {threads: [], days: []};
    let connected = false;
    let loaded = false;
    let dataRevision = 0;
    let openRevision = 0;
    let lastRefresh = 0;
    let renderedActivity = '';
    let visibleSince;
    let visibleMs = 0;
    let editing = null;
    const chats = Object.fromEntries(['think', 'solve'].map(mode => [mode, setupChat(
      root.querySelector('#view-' + mode), mode, post, () => refresh(true), () => { openRevision++; }
    )]));

    function renderProgress() {
      if (!loaded || root.querySelector('#view-progress').hidden) return;
      const signature = JSON.stringify(data.days);
      if (signature === renderedActivity && !progress.dateChanged()) return;
      progress.render(data.days);
      renderedActivity = signature;
    }
    async function refresh(force = false) {
      if (!connected || (!force && Date.now() - lastRefresh < 10000)) return;
      const revision = ++dataRevision;
      lastRefresh = Date.now();
      if (!loaded) progress.progressStatus.textContent = '학습 내역을 불러오고 있어요.';
      try {
        const next = await request('/api/study');
        if (dataRevision !== revision) return;
        data = next;
        loaded = true;
        progress.progressStatus.textContent = '';
        if (!editing) renderHistory();
        renderProgress();
      } catch (error) {
        if (dataRevision !== revision) return;
        progress.progressStatus.textContent = error.message;
        historyStatus.textContent = error.message;
      }
    }
    async function openThread(id) {
      const revision = ++openRevision;
      historyStatus.textContent = '대화를 불러오고 있어요.';
      try {
        const thread = await request('/api/study?' + new URLSearchParams({thread: id}));
        if (revision !== openRevision) return;
        editing = null;
        chats[thread.mode].open(thread);
        root.querySelector('#tab-' + thread.mode).click();
        historyStatus.textContent = '';
      } catch (error) {
        if (revision === openRevision) historyStatus.textContent = error.message;
      }
    }
    function renameForm(record) {
      const form = element('form', 'rename-form');
      form.method = 'post';
      const input = element('input');
      input.value = record.title;
      input.required = true;
      input.maxLength = 120;
      input.setAttribute('aria-label', '대화 제목');
      const save = button('저장');
      save.type = 'submit';
      const cancel = button('취소');
      cancel.addEventListener('click', () => { editing = null; renderHistory(); });
      form.addEventListener('submit', async event => {
        event.preventDefault();
        const name = input.value.trim();
        if (!name || save.disabled) return;
        save.disabled = cancel.disabled = true;
        try {
          data = await post('/api/study', {action: 'rename-thread', id: record.id, name});
          dataRevision++;
          if (editing === record.id) { editing = null; renderHistory(); }
        } catch (error) { historyStatus.textContent = error.message; }
        finally { save.disabled = cancel.disabled = false; }
      });
      form.append(input, save, cancel);
      return form;
    }
    function renderHistory() {
      const query = search.value.trim().normalize('NFKC').toLowerCase();
      const records = data.threads.filter(record => record.title.normalize('NFKC').toLowerCase().includes(query));
      historyStatus.textContent = records.length ? '' : !loaded ? '학습 내역을 불러오고 있어요.' :
        query ? '일치하는 대화가 없습니다.' : '저장된 대화가 없습니다.';
      history.replaceChildren(...records.map(record => {
        const row = element('li', 'study-history-row');
        const open = button('', 'study-history-open');
        const label = record.mode === 'think' ? '심층해석' : '간단해설';
        const date = record.updatedAt ? ' · ' + timeLabel.format(new Date(record.updatedAt)) : '';
        open.append(element('strong', '', record.title), element('small', '', label + date));
        open.addEventListener('click', () => openThread(record.id));
        const rename = button('수정', 'account-secondary');
        rename.setAttribute('aria-label', record.title + ' 제목 수정');
        rename.addEventListener('click', () => { editing = record.id; renderHistory(); history.querySelector('.rename-form input')?.focus(); });
        row.append(open, rename);
        if (editing === record.id) row.append(renameForm(record));
        return row;
      }));
    }
    function resumeTime() {
      if (connected && !document.hidden && visibleSince === undefined) visibleSince = performance.now();
    }
    async function flushTime(pause = false) {
      if (visibleSince === undefined) return;
      const now = performance.now();
      const elapsedMs = Math.min(30000, Math.max(0, Math.round(now - visibleSince)));
      if (pause) visibleSince = undefined;
      else visibleSince = now;
      if (!elapsedMs) return;
      visibleMs += elapsedMs;
      try {
        await post('/api/study', {action: 'record-time', elapsedMs}, {
          keepalive: true, signal: AbortSignal.timeout(4000)
        });
        timerStatus.textContent = '자동 기록 중';
        if (!pause && !root.querySelector('#view-progress').hidden) void refresh(true);
      } catch {
        timerStatus.textContent = '학습시간 연결 확인 필요';
      }
    }
    function renderTimer() {
      const elapsed = visibleSince === undefined ? 0 : Math.min(30000, performance.now() - visibleSince);
      timerReadout.textContent = clock(Math.floor((visibleMs + elapsed) / 1000));
    }
    search.addEventListener('input', () => { editing = null; renderHistory(); });
    for (const node of root.querySelectorAll('[data-open]')) node.addEventListener('click', () => {
      openRevision++;
      if (node.dataset.open === 'progress') {
        renderProgress();
        renderHistory();
        void flushTime().then(() => refresh());
      }
    });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) void flushTime(true);
      else { resumeTime(); void refresh(); }
    });
    window.addEventListener('pagehide', () => void flushTime(true));
    window.addEventListener('focus', resumeTime);
    setInterval(renderTimer, 1000);
    setInterval(() => { if (!document.hidden) void flushTime(); }, 15000);
    setInterval(renderProgress, 60000);
    renderHistory();
    return {
      flush: () => flushTime(),
      connect(gpt) {
        connected = true;
        Object.values(chats).forEach(chat => chat.enable(gpt));
        resumeTime();
        void refresh();
      }
    };
  };
})();
