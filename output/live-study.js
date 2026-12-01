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
    let lastRefresh = 0;
    let refreshInFlight = false;
    let renderedActivity = '';
    const folderOpen = new Map();
    let editing;
    let timerError;
    root.querySelector('.sidebar-heading small').remove();
    const historySearch = element('input', 'history-search');
    historySearch.type = 'search';
    historySearch.placeholder = '기록 검색';
    historySearch.setAttribute('aria-label', '학습 기록 검색');
    root.querySelector('.sidebar-heading').after(historySearch);
    historySearch.addEventListener('input', () => { editing = null; renderHistory(); });
    timerStatus.setAttribute('role', 'status');
    const chats = Object.fromEntries(['think', 'solve'].map(mode => [mode, setupChat(
      root.querySelector('#view-' + mode), mode, post, () => refresh(), () => { openRevision++; renderHistory(); }
    )]));

    function currentMode() {
      return root.querySelector('#tab-solve').getAttribute('aria-selected') === 'true' ? 'solve' : 'think';
    }
    function selectedId() {
      return chats[currentMode()].getId();
    }
    function startInFolder(folder) {
      openRevision++;
      editing = null;
      const mode = currentMode();
      chats[mode].open(undefined, folder);
      root.querySelector('#tab-' + mode).click();
      root.dispatchEvent(new Event('linker:history-open'));
      root.querySelector('#view-' + mode + ' .message').focus();
    }
    function apply(next) {
      data = next;
      loaded = true;
      lastRefresh = Date.now();
      renderHistory();
      renderProgress();
      progress.progressStatus.textContent = '';
      renderTimer();
    }
    function renderProgress() {
      if (!loaded || root.querySelector('#view-progress').hidden) return;
      const signature = JSON.stringify(data.days);
      if (signature === renderedActivity && !progress.dateChanged()) return;
      progress.render(data.days);
      renderedActivity = signature;
    }
    async function refresh(force = true) {
      if (!connected || actionPending) return;
      if (!force && (refreshInFlight || Date.now() - lastRefresh < 30000)) return;
      const revision = ++refreshRevision;
      refreshInFlight = true;
      if (!loaded) progress.progressStatus.textContent = '학습 기록을 불러오고 있어요.';
      try {
        const next = await request('/api/study');
        if (refreshRevision === revision) apply(next);
      } catch (error) {
        if (refreshRevision !== revision) return;
        progress.progressStatus.textContent = error.message;
        sidebarStatus.textContent = error.message;
      } finally {
        if (refreshRevision === revision) refreshInFlight = false;
      }
    }
    async function update(body) {
      if (actionPending) return false;
      actionPending = true;
      refreshRevision++;
      refreshInFlight = false;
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
      const renameButton = button('수정', 'rename-button history-rename');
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
      const scroll = history.scrollTop;
      for (const item of history.querySelectorAll('details:not([data-filtered])')) {
        folderOpen.set(item.dataset.folder, item.open);
      }
      history.replaceChildren();
      const current = data.threads.find(thread => thread.id === selected);
      const folders = [...data.folders, {id: null, name: '최근'}];
      const query = historySearch.value.trim().normalize('NFKC').toLocaleLowerCase('ko-KR');
      const grouped = new Map();
      for (const thread of data.threads) {
        if (!grouped.has(thread.folderId)) grouped.set(thread.folderId, []);
        grouped.get(thread.folderId).push(thread);
      }
      for (const folder of folders) {
        const entries = grouped.get(folder.id) ?? [];
        const matches = value => value.normalize('NFKC').toLocaleLowerCase('ko-KR').includes(query);
        const folderMatches = matches(folder.name);
        const records = folderMatches ? entries : entries.filter(thread => matches(thread.title));
        if (!folderMatches && !records.length) continue;
        const group = element('div', folder.id ? 'folder-group has-actions' : 'folder-group');
        const details = element('details', 'folder');
        details.dataset.folder = folder.id ?? '';
        if (query) details.dataset.filtered = '';
        details.open = Boolean(query) || (folderOpen.get(details.dataset.folder) ?? true);
        const title = element('summary');
        const folderLabel = element('span', 'folder-name', folder.name);
        folderLabel.title = folder.name;
        title.append(folderLabel, element('span', 'folder-count', String(records.length)));
        details.append(title);
        group.append(details);
        if (folder.id) {
          const actions = element('div', 'folder-actions');
          const create = button('새 대화', 'folder-new-chat');
          create.setAttribute('aria-label', folder.name + ' 폴더에서 새 대화');
          create.addEventListener('click', () => startInFolder(folder));
          actions.append(create, rename('folder', folder.id, folder.name));
          group.prepend(actions);
        }
        if (editing?.id === folder.id) { details.open = true; details.append(editor()); }
        for (const record of records) {
          const row = element('div', 'history-row');
          const link = button('', 'history-item');
          link.title = record.title;
          link.setAttribute('aria-current', String(selected === record.id));
          link.append(element('span', '', record.title), element('small', '', record.mode === 'think' ? '사고 모드' : '풀이 모드'));
          link.addEventListener('click', () => openThread(record.id));
          row.append(link, rename('thread', record.id, record.title));
          details.append(row);
          if (editing?.id === record.id) { details.open = true; details.append(editor()); }
        }
        if (!records.length) details.append(element('p', 'folder-empty', loaded ? '기록 없음' : '불러오는 중'));
        history.append(group);
      }
      if (query && !history.childElementCount) history.append(element('p', 'folder-empty', '일치하는 기록이 없습니다.'));
      history.scrollTop = scroll;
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
      if (node.dataset.open === 'progress') { renderProgress(); refresh(false); }
    });
    root.querySelector('#sidebar-toggle').addEventListener('click', () => refresh(false));
    window.addEventListener('focus', () => { renderProgress(); refresh(false); });
    setInterval(() => {
      if (data.timer) renderTimer();
    }, 1000);
    setInterval(renderProgress, 60000);
    renderTimer();
    renderHistory();
    return {connect(gpt) { connected = true; Object.values(chats).forEach(chat => chat.enable(gpt)); refresh(); }};
  };
})();
