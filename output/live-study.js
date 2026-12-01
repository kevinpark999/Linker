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
    const input = view.querySelector('.message');
    const send = view.querySelector('.send');
    const note = view.querySelector('.input-note');
    const empty = view.querySelector('.empty');
    const reader = element('div', 'chat-reader');
    const transcript = element('div', 'live-transcript');
    const choices = element('div', 'live-choices');
    const defaultNote = '문제를 설명하면 찾아드려요. 사진을 첨부하거나 문제를 직접 입력할 수도 있어요.';
    const initialPlaceholder = input.placeholder;
    let id;
    let folderId = null;
    let folderName = '';
    let turns = 0;
    let pending;
    let retry;
    let enabled = false;
    let preparing = false;
    let revision = 0;
    let problem;
    let attachmentURL;
    let reading;
    let materialRequest;
    const openingPrefix = '[사고 모드 시작]\n';

    transcript.hidden = true;
    choices.hidden = true;
    transcript.setAttribute('role', 'log');
    empty.before(reader);
    reader.append(empty, transcript, choices);
    note.setAttribute('role', 'status');
    input.maxLength = 4000;
    send.setAttribute('aria-label', '메시지 보내기');
    const material = window.linkerMaterial(view, post, {
      status: text => { note.textContent = text; },
      confirm: text => { input.value = text; submit(text); },
      stage: mode === 'think' ? stageProblem : undefined,
      busy: value => { preparing = value; send.disabled = !enabled || Boolean(pending) || preparing; },
      results: reader
    });
    function update(message) {
      material.setNewProblem(!problem && !turns);
      send.disabled = !enabled || Boolean(pending) || preparing;
      const hint = problem ? '선택지를 누르거나 지금 상태를 직접 적어 주세요.' :
        enabled ? (turns ? '' : defaultNote) : 'GPT 연결을 준비 중입니다.';
      note.textContent = message ?? (folderName && !turns ? folderName + ' 폴더 · ' + hint : hint);
    }
    function scrollToLatest() {
      reader.scrollTop = reader.scrollHeight;
    }
    function message(role, text) {
      const node = element('p', 'live-message ' + role);
      window.linkerMathText(node, text, {links: true});
      transcript.append(node);
      transcript.hidden = false;
      empty.hidden = true;
      return node;
    }
    function stageProblem(item) {
      if (problem || turns) return;
      problem = item;
      const card = message('user', item.description || '');
      card.classList.add('problem-original');
      if (item.file) {
        attachmentURL = URL.createObjectURL(item.file);
        if (item.image) {
          const image = element('img');
          image.src = attachmentURL;
          image.alt = item.file.name || '첨부한 문제 사진';
          card.append(image);
        } else {
          const link = element('a', '', item.file.name);
          link.href = attachmentURL;
          link.download = item.file.name;
          card.append(link);
        }
      }
      choices.hidden = false;
      input.value = '';
      input.placeholder = '어디까지 풀었는지 또는 궁금한 점을 적어 주세요.';
      if (item.read) {
        reading = new AbortController();
        item.reading = item.read({signal: reading.signal}).then(text => ({text}), error => ({error}));
      }
      update();
      scrollToLatest();
    }
    function savedQuestion(text) {
      if (mode === 'think' && text.startsWith(openingPrefix)) {
        try {
          const {description, fileName, response} = JSON.parse(text.slice(openingPrefix.length));
          message('user', [description, fileName && '첨부 · ' + fileName, response].filter(Boolean).join('\n\n'));
          return;
        } catch { /* Older messages are ordinary text. */ }
      }
      message('user', text);
    }
    function open(thread, folder) {
      revision++;
      // A submitted turn can finish in the background when switching records.
      pending = null;
      materialRequest?.abort();
      materialRequest = null;
      reading?.abort();
      reading = null;
      if (attachmentURL) URL.revokeObjectURL(attachmentURL);
      attachmentURL = null;
      problem = null;
      material.reset();
      retry = null;
      id = thread?.id;
      folderId = folder?.id ?? null;
      folderName = folder?.name ?? '';
      turns = thread?.turns.length ?? 0;
      transcript.replaceChildren();
      transcript.hidden = true;
      empty.hidden = false;
      input.value = '';
      input.placeholder = initialPlaceholder;
      for (const turn of thread?.turns ?? []) {
        savedQuestion(turn.question);
        message('assistant', turn.answer);
      }
      choices.hidden = mode !== 'think' || turns !== 1 || thread.turns[0].question.startsWith(openingPrefix);
      update();
      requestAnimationFrame(scrollToLatest);
    }
    async function submit(value) {
      let question = value.trim();
      if (!enabled || pending || preparing || (!question && !material.hasImage())) return;
      const currentRevision = revision;
      const request = new AbortController();
      materialRequest = request;
      question = await material.prepare(question, turns === 0 && !problem, request.signal);
      if (materialRequest === request) materialRequest = null;
      if (question === null || currentRevision !== revision || pending) return;
      if (mode === 'think' && !turns && !problem) {
        stageProblem({description: question});
        return;
      }
      const response = question;
      if (problem) {
        const item = problem;
        if (item.read) {
          preparing = true;
          update('첨부한 문제의 조건과 수식을 읽고 있어요.');
          reading ??= new AbortController();
          const result = await (item.reading ??= item.read({signal: reading.signal}).then(text => ({text}), error => ({error})));
          if (currentRevision !== revision) return;
          preparing = false;
          if (result.error) {
            item.reading = null;
            input.value ||= response;
            update('첨부한 문제를 읽지 못했어요. 다시 보내 주세요.');
            return;
          }
          item.context = result.text;
        }
        question = openingPrefix + JSON.stringify({
          description: item.description, fileName: item.file?.name, context: item.context, response
        });
        if (question.length > 4000) {
          update('문제와 답변이 너무 깁니다. 입력을 줄여 주세요.');
          return;
        }
      }
      id ??= crypto.randomUUID();
      const wasChoice = !choices.hidden;
      const attempt = retry?.question === question ? retry : {id, mode, folderId, turnCount: turns, question, requestId: crypto.randomUUID()};
      retry = pending = attempt;
      choices.hidden = true;
      input.value = '';
      const bubble = message('user', response);
      update('응답을 작성하고 있어요.');
      scrollToLatest();
      let error;
      try {
        const turn = await post('/api/chat', attempt);
        onSaved(attempt.id, pending === attempt);
        if (pending !== attempt) return;
        turns = turn.position;
        retry = null;
        problem = null;
        input.placeholder = initialPlaceholder;
        const following = reader.scrollHeight - reader.scrollTop - reader.clientHeight < 50;
        message('assistant', turn.answer);
        choices.hidden = true;
        if (following) scrollToLatest();
      } catch (failure) {
        if (pending !== attempt) return;
        error = failure.message;
        bubble.remove();
        if (!turns && !problem) { transcript.hidden = true; empty.hidden = false; }
        choices.hidden = !wasChoice;
        input.value ||= response;
      } finally {
        if (pending === attempt) { pending = null; update(error); }
      }
    }
    if (mode === 'think') {
      const labels = ['어디서 막혔는지 모르겠어요', '처음부터 모르겠어요', '풀이 확인해주세요', '말로 설명하기'];
      labels.forEach((label, index) => {
        const control = button(label);
        control.addEventListener('click', () => {
          if (index < 2) return void submit(label);
          choices.hidden = true;
          input.placeholder = index === 2 ? '작성한 풀이를 글로 적거나 사진·파일을 첨부하세요.' : '어떤 생각을 했는지 글로 적어 주세요.';
          input.focus();
        });
        choices.append(control);
      });
    }
    send.addEventListener('click', () => submit(input.value));
    input.addEventListener('keydown', event => {
      if (event.key === 'Enter' && !event.shiftKey && !event.isComposing && !send.disabled) {
        event.preventDefault(); submit(input.value);
      }
    });
    view.querySelector('.new-question').addEventListener('click', () => { open(); onNew(); });
    update();
    return {open, enable(value) { enabled = value; material.enable(value); update(); }, getId() { return id; }};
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
      if (node.dataset.open === 'history') { renderHistory(); void refresh(true); }
      if (node.dataset.open === 'progress') { renderProgress(); void flushTime().then(() => refresh()); }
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
