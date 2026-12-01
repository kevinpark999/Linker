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
    const transcript = element('div', 'live-transcript');
    const choices = element('div', 'live-choices');
    const defaultNote = '문제를 설명하면 찾아드려요. 사진을 첨부하거나 문제를 직접 입력할 수도 있어요.';
    const initialPlaceholder = input.placeholder;
    let id;
    let turns = 0;
    let pending;
    let retry;
    let enabled = false;
    let preparing = false;
    let revision = 0;

    transcript.hidden = true;
    choices.hidden = true;
    transcript.setAttribute('role', 'log');
    empty.after(transcript, choices);
    note.setAttribute('role', 'status');
    input.maxLength = 4000;
    send.setAttribute('aria-label', '메시지 보내기');
    const material = window.linkerMaterial(view, post, {
      status: text => { note.textContent = text; },
      confirm: text => { input.value = text; submit(text); },
      busy: value => { preparing = value; send.disabled = !enabled || Boolean(pending) || preparing; }
    });
    function update(message) {
      send.disabled = !enabled || Boolean(pending) || preparing;
      note.textContent = message ?? (enabled ? defaultNote : 'GPT 연결을 준비 중입니다.');
    }
    function message(role, text) {
      const node = element('p', 'live-message ' + role);
      let cursor = 0;
      for (const match of text.matchAll(/https:\/\/[^\s<>()[\]]+/g)) {
        node.append(document.createTextNode(text.slice(cursor, match.index)));
        const link = element('a', '', match[0]);
        link.href = match[0]; link.target = '_blank'; link.rel = 'noopener noreferrer';
        link.style.color = 'inherit'; link.style.textDecoration = 'underline';
        node.append(link); cursor = match.index + match[0].length;
      }
      node.append(document.createTextNode(text.slice(cursor)));
      transcript.append(node);
      transcript.hidden = false;
      empty.hidden = true;
      return node;
    }
    function open(thread) {
      revision++;
      // A submitted turn can finish in the background when switching records.
      pending = null;
      material.reset();
      retry = null;
      id = thread?.id;
      turns = thread?.turns.length ?? 0;
      transcript.replaceChildren();
      transcript.hidden = true;
      empty.hidden = false;
      input.value = '';
      input.placeholder = initialPlaceholder;
      for (const turn of thread?.turns ?? []) {
        message('user', turn.question);
        message('assistant', turn.answer);
      }
      choices.hidden = mode !== 'think' || turns !== 1;
      update();
    }
    async function submit(value) {
      let question = value.trim();
      if (!enabled || pending || preparing || (!question && !material.hasImage())) return;
      const currentRevision = revision;
      question = await material.prepare(question, turns === 0);
      if (question === null || currentRevision !== revision || pending) return;
      id ??= crypto.randomUUID();
      const wasChoice = !choices.hidden;
      const attempt = retry?.question === question ? retry : {id, mode, turnCount: turns, question, requestId: crypto.randomUUID()};
      retry = pending = attempt;
      choices.hidden = true;
      input.value = '';
      const bubble = message('user', question);
      update('응답을 작성하고 있어요.');
      let error;
      try {
        const turn = await post('/api/chat', attempt);
        onSaved(attempt.id, pending === attempt);
        if (pending !== attempt) return;
        turns = turn.position;
        retry = null;
        message('assistant', turn.answer);
        choices.hidden = mode !== 'think' || turns !== 1;
      } catch (failure) {
        if (pending !== attempt) return;
        error = failure.message;
        bubble.remove();
        if (!turns) { transcript.hidden = true; empty.hidden = false; }
        choices.hidden = !wasChoice;
        input.value ||= question;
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
          input.placeholder = index === 2 ? '작성한 풀이를 글로 입력하세요.' : '어떤 생각을 했는지 글로 적어 주세요.';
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
    const tier = progress.querySelector('.tier-value');
    let lastDate = '';
    progress.querySelector('.sample').remove();
    progress.querySelector('#score-details').remove();
    progress.querySelector('#score-detail-toggle').remove();
    tier.textContent = '산정 기준 미정';
    tier.nextElementSibling.textContent = '학습 티어와 학교 비교 기준이 정해지면 표시됩니다.';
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
      chat.append(element('h3', '', '학습 대화'), element('p', '', `사고 모드 ${totals.think}회 · 풀이 모드 ${totals.solve}회`));
      summary.replaceChildren(total, chat);
    }
    return {render, progressStatus, dateChanged: () => lastDate !== seoulDate.format(new Date())};
  }

  window.linkerStudy = function setupStudy(root, {request, post}) {
    const history = root.querySelector('#history-folders');
    const sidebarStatus = root.querySelector('#sidebar-status');
    const classification = root.querySelector('#history-classification');
    const folderForm = root.querySelector('#folder-form');
    const folderName = root.querySelector('#folder-name');
    const addFolder = root.querySelector('#add-folder');
    const timerButton = root.querySelector('#timer-toggle');
    const timerStatus = root.querySelector('#session-state');
    const timerReadout = root.querySelector('.session .digits');
    const progress = setupProgress(root);
    let data = {folders: [], threads: [], days: [], timer: null};
    let connected = false;
    let loaded = false;
    let actionPending = false;
    let refreshRevision = 0;
    let openRevision = 0;
    let editing;
    let timerError;
    root.querySelector('.sidebar-heading small').remove();
    timerStatus.setAttribute('role', 'status');
    const chats = Object.fromEntries(['think', 'solve'].map(mode => [mode, setupChat(
      root.querySelector('#view-' + mode), mode, post, () => refresh(), () => { openRevision++; renderHistory(); }
    )]));

    function selectedId() {
      const mode = root.querySelector('#tab-solve').getAttribute('aria-selected') === 'true' ? 'solve' : 'think';
      return chats[mode].getId();
    }
    function apply(next) {
      data = next;
      loaded = true;
      renderHistory();
      progress.render(data.days);
      progress.progressStatus.textContent = '';
      renderTimer();
    }
    async function refresh() {
      if (!connected || actionPending) return;
      const revision = ++refreshRevision;
      if (!loaded) progress.progressStatus.textContent = '학습 기록을 불러오고 있어요.';
      try {
        const next = await request('/api/study');
        if (refreshRevision === revision) apply(next);
      } catch (error) {
        if (refreshRevision !== revision) return;
        progress.progressStatus.textContent = error.message;
        sidebarStatus.textContent = error.message;
      }
    }
    async function update(body) {
      if (actionPending) return false;
      actionPending = true;
      refreshRevision++;
      sidebarStatus.textContent = '';
      renderTimer();
      try {
        apply(await post('/api/study', body));
        return true;
      } catch (error) {
        sidebarStatus.textContent = error.message;
        if (body.action.endsWith('-timer')) timerError = error.message;
        return false;
      } finally { actionPending = false; renderTimer(); }
    }
    async function openThread(id) {
      const revision = ++openRevision;
      sidebarStatus.textContent = '대화를 불러오고 있어요.';
      try {
        const thread = await request('/api/study?' + new URLSearchParams({thread: id}));
        if (revision !== openRevision) return;
        editing = null;
        chats[thread.mode].open(thread);
        root.querySelector('#tab-' + thread.mode).click();
        root.dispatchEvent(new Event('linker:history-open'));
        sidebarStatus.textContent = '';
      } catch (error) { if (revision === openRevision) sidebarStatus.textContent = error.message; }
    }
    function rename(type, id, name) {
      const renameButton = button('수정', 'rename-button');
      renameButton.setAttribute('aria-label', `${name} 이름 수정`);
      renameButton.addEventListener('click', event => {
        event.preventDefault(); event.stopPropagation();
        editing = {type, id, name};
        renderHistory();
        const input = history.querySelector('.rename-form input');
        input?.focus(); input?.select();
      });
      return renameButton;
    }
    function editor() {
      const {type, id, name} = editing;
      const form = element('form', 'rename-form');
      form.method = 'post';
      const input = element('input');
      input.value = name;
      input.required = true;
      input.maxLength = type === 'folder' ? 24 : 120;
      input.setAttribute('aria-label', '새 이름');
      const save = button('저장');
      save.type = 'submit';
      const cancel = button('취소');
      cancel.addEventListener('click', () => { editing = null; renderHistory(); });
      form.addEventListener('submit', async event => {
        event.preventDefault();
        const value = input.value.trim();
        if (!value) { sidebarStatus.textContent = '이름을 입력해 주세요.'; return; }
        if (await update({action: 'rename-' + type, id, name: value})) { editing = null; renderHistory(); }
      });
      form.append(input, save, cancel);
      return form;
    }
    function renderHistory() {
      const selected = selectedId();
      const openFolders = new Map([...history.querySelectorAll('details')].map(item => [item.dataset.folder, item.open]));
      history.replaceChildren();
      const current = data.threads.find(thread => thread.id === selected);
      const folders = [...data.folders, {id: null, name: '미분류'}];
      for (const folder of folders) {
        const records = data.threads.filter(thread => thread.folderId === folder.id);
        const details = element('details', 'folder');
        details.dataset.folder = folder.id ?? '';
        details.open = openFolders.get(details.dataset.folder) ?? true;
        const title = element('summary');
        title.append(element('span', '', folder.name), element('span', 'folder-count', String(records.length)));
        if (folder.id) title.append(rename('folder', folder.id, folder.name));
        details.append(title);
        if (editing?.id === folder.id) { details.open = true; details.append(editor()); }
        for (const record of records) {
          const row = element('div', 'history-row');
          const link = button('', 'history-item');
          link.setAttribute('aria-current', String(selected === record.id));
          link.append(element('span', '', record.title), element('small', '', record.mode === 'think' ? '사고 모드' : '풀이 모드'));
          link.addEventListener('click', () => openThread(record.id));
          row.append(link, rename('thread', record.id, record.title));
          details.append(row);
          if (editing?.id === record.id) { details.open = true; details.append(editor()); }
        }
        if (!records.length) details.append(element('p', 'folder-empty', loaded ? '기록 없음' : '불러오는 중'));
        history.append(details);
      }
      classification.replaceChildren();
      classification.disabled = !current;
      if (!current) classification.append(new Option('기록을 선택하세요'));
      else for (const folder of folders) classification.append(new Option(folder.name, folder.id ?? '', false, current.folderId === folder.id));
      addFolder.disabled = !loaded;
    }
    function toggleFolder(show) {
      folderForm.hidden = !show;
      addFolder.setAttribute('aria-expanded', String(show));
      if (show) folderName.focus();
      else { folderForm.reset(); addFolder.focus(); }
    }
    function renderTimer() {
      const timer = data.timer;
      timerButton.disabled = !loaded || actionPending;
      timerButton.setAttribute('aria-pressed', String(Boolean(timer)));
      timerButton.querySelector('span').textContent = timer ? '학습 종료' : '학습 시작';
      timerStatus.textContent = timerError ?? (timer ? '측정 중' : '학습 시간');
      timerReadout.textContent = timer ? clock(Math.max(0, Math.floor((Date.now() - Date.parse(timer.startedAt)) / 1000))) : '00:00:00';
    }
    classification.addEventListener('change', async () => {
      await update({action: 'move-thread', id: selectedId(), folderId: classification.value || null});
      renderHistory();
    });
    addFolder.addEventListener('click', () => toggleFolder(folderForm.hidden));
    root.querySelector('#cancel-folder').addEventListener('click', () => toggleFolder(false));
    folderForm.addEventListener('submit', async event => {
      event.preventDefault();
      if (await update({action: 'create-folder', name: folderName.value})) toggleFolder(false);
    });
    timerButton.addEventListener('click', () => {
      timerError = null;
      const active = data.timer;
      update({action: active ? 'stop-timer' : 'start-timer', id: active?.id ?? crypto.randomUUID()});
    });
    for (const node of root.querySelectorAll('[data-open]')) node.addEventListener('click', () => {
      openRevision++;
      renderHistory();
      if (node.dataset.open === 'progress') refresh();
    });
    root.querySelector('#sidebar-toggle').addEventListener('click', refresh);
    window.addEventListener('focus', refresh);
    setInterval(() => {
      if (data.timer) renderTimer();
      if (loaded && progress.dateChanged()) progress.render(data.days);
    }, 1000);
    renderTimer();
    renderHistory();
    return {connect(gpt) { connected = true; Object.values(chats).forEach(chat => chat.enable(gpt)); refresh(); }};
  };
})();
