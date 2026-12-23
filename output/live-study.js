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

  function subjectHint(item) {
    const label = item.file.name + '\n' + (item.sample ?? '').split(/\r?\n/u).filter(line => line.trim()).slice(0, 2).join('\n');
    if (/영어|\bEnglish\b|^(?:Grammar|Vocabulary)\b/imu.test(label)) {
      const genre = /비문학|독해|\bReading\b/iu.test(label) ? '비문학' :
        /문학|\bLiterature\b/iu.test(label) ? '문학' :
          /문법|어법|어휘|단어|\b(?:Grammar|Vocabulary)\b/iu.test(label) ? '문법·어휘' : undefined;
      return {subject: '영어', ...(genre && {genre})};
    }
    if (/비문학|국어\s*독서/.test(label)) return {subject: '국어', genre: '비문학'};
    if (/(?:^|[^가-힣])문학|(?:국어|고전|현대)\s*문학|고전\s*소설|현대\s*(?:시|소설)/.test(label)) return {subject: '국어', genre: '문학'};
    const subject = ['국어', '영어', '수학', '과학', '사회'].find(name =>
      new RegExp('(?:^|[^가-힣])' + name + '(?:[^가-힣]|영역|문제|지문|해설|$)').test(label));
    return subject ? {subject} : {subject: '기타'};
  }
  const firstQuestionBudget = 650;
  const openingQuestionDelay = 1000;
  const readingSubject = subject => subject === '국어' || subject === '영어';
  const needsOpeningClassification = material => material?.subject === '기타' || material?.subject === '과학' || material?.subject === '영어';

  const startPresets = {
    국어: [['지문 해설', 'passage'], ['지문 해설과 문제 해설', 'both'], ['문제 해설만', 'questions']],
    과학: [['과학 개념 설명', 'concept'], ['실험·그래프 해석', 'evidence'], ['과학 문제 해설', 'questions']],
    사회: [['사회 개념·배경 설명', 'concept'], ['자료·사례 해석', 'evidence'], ['사회 문제 해설', 'questions']],
    기타: [['자료 해설', 'direct'], ['핵심 개념 설명', 'direct'], ['문제 해설', 'direct']]
  };
  const scienceEvidenceLabels = {
    물리학: '물리 상황·그래프 해석', 화학: '실험·입자 모형 해석',
    생명과학: '생명 현상·자료 해석', 지구과학: '지구·천체 관측 자료 해석'
  };

  function setupChat(view, mode, post, onSaved, onNew) {
    const composer = view.querySelector('.composer');
    const input = view.querySelector('.message');
    const send = view.querySelector('.send');
    const note = view.querySelector('.input-note');
    const empty = view.querySelector('.empty');
    const reader = element('div', 'chat-reader');
    const transcript = element('div', 'live-transcript');
    const choices = element('div', 'reading-choices math-start-choices');
    const readingChoices = element('div', 'reading-choices');
    const batchChoices = element('div', 'reading-choices batch-choices');
    const missingChoices = element('div', 'reading-choices question-entrance');
    const missingNote = element('p', 'reading-question');
    const continueWithMaterial = button('이대로 진행');
    const addFiles = button('추가 파일 업로드');
    missingChoices.append(missingNote, continueWithMaterial, addFiles);
    missingChoices.setAttribute('role', 'group');
    missingChoices.setAttribute('aria-label', '부족한 자료 확인');
    missingChoices.hidden = true;
    const readingQuestion = element('p', 'reading-question', '어떤 도움을 원하세요?');
    const readingPresets = [];
    const directLabel = element('label', 'reading-direct');
    const directInput = element('textarea');
    const retryAnswer = button('해설 다시 요청');
    retryAnswer.className = 'account-secondary';
    retryAnswer.hidden = true;
    const thinkOpening = '[사고 모드 시작]\n';
    const solveOpening = '[첨부 문제]\n';
    const initialPlaceholder = input.placeholder;
    const attachmentURLs = new Set();
    const uploads = new Set();
    let id, problem, reading, pending, retry, materialRequest, batch, checkButtons = [];
    let literaturePreparation;
    let currentSubject = '', currentGenre = '', finished = false, completionActions = null;
    let turns = 0, revision = 0, enabled = false, preparing = false, writing = false;

    transcript.hidden = choices.hidden = readingChoices.hidden = batchChoices.hidden = true;
    for (const group of [choices, readingChoices, batchChoices]) group.classList.add('question-entrance');
    transcript.setAttribute('role', 'log');
    choices.setAttribute('role', 'group');
    choices.setAttribute('aria-label', '어떤 도움을 원하세요?');
    readingChoices.setAttribute('role', 'group');
    readingChoices.setAttribute('aria-label', readingQuestion.textContent);
    batchChoices.setAttribute('role', 'group');
    batchChoices.setAttribute('aria-label', '어떤 자료를 해설할까요?');
    readingChoices.append(readingQuestion);
    for (let index = 0; index < 3; index++) {
      const control = button('');
      control.addEventListener('click', () => sendOpening(control.textContent, control.dataset.intent));
      readingPresets.push(control);
      readingChoices.append(control);
    }
    directInput.rows = 2;
    directInput.maxLength = 4000;
    directInput.placeholder = '원하는 도움을 적고 Enter를 누르세요.';
    directInput.addEventListener('keydown', event => {
      if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return;
      event.preventDefault();
      const request = directInput.value.trim();
      if (request) void sendOpening(request, 'direct');
    });
    directLabel.append(element('span', '', '직접 입력'), directInput);
    empty.before(reader);
    reader.append(empty, transcript, batchChoices, choices, readingChoices, missingChoices, retryAnswer);
    note.setAttribute('role', 'status');
    input.maxLength = 4000;
    send.setAttribute('aria-label', '메시지 보내기');

    const material = window.linkerMaterial(view, post, {
      status: text => { note.textContent = text; },
      stage: stageAttachment,
      stageBatch,
      busy: value => {
        preparing = value;
        send.disabled = !enabled || Boolean(pending) || preparing;
        updateCheck();
        if (!value && batch?.autoStart) {
          const current = batch;
          Promise.resolve().then(() => {
            if (batch === current && current.autoStart && !preparing) startBatchItem(current.autoStart);
          });
        }
      }
    });
    continueWithMaterial.addEventListener('click', () => {
      const request = problem?.request;
      if (!request?.missing) return;
      request.allowPartial = true;
      return sendOpening(request.response, request.intent);
    });
    addFiles.addEventListener('click', () => material.openFiles());
    function updateCheck() {
      for (const control of checkButtons) control.disabled = !enabled || Boolean(pending) || preparing;
    }
    function clearCheck() {
      for (const control of checkButtons) control.disabled = true;
      checkButtons = [];
    }
    function stopLiteraturePreparation() {
      literaturePreparation?.controller.abort();
      literaturePreparation = null;
    }
    function prepareLiterature(turn) {
      if (literaturePreparation?.checkId === turn.readingCheckId || !turn.readingCheckId) return;
      stopLiteraturePreparation();
      const controller = new AbortController();
      const next = {checkId: turn.readingCheckId, controller, pending: true, token: null};
      literaturePreparation = next;
      next.result = post('/api/chat', {action: 'prepare-literature', id, mode, turnCount: turns}, {signal: controller.signal})
        .then(value => value.literatureContinuation ?? null)
        .catch(() => null)
        .then(token => {
          next.token = token;
          next.pending = false;
          return token;
        });
    }
    function removeCompletionActions() {
      if (!completionActions) return;
      if (typeof completionActions.remove === 'function') completionActions.remove();
      else if (Array.isArray(reader.children)) {
        reader.children = reader.children.filter(child => child !== completionActions);
      }
      completionActions = null;
    }
    function update(message) {
      const followup = turns > 0 || writing;
      input.hidden = send.hidden = !followup || finished;
      composer.classList.toggle('attachment-entry', !followup);
      send.disabled = !enabled || Boolean(pending) || preparing;
      updateCheck();
      material.lock(Boolean(pending) || preparing);
      note.textContent = message ?? (!enabled ? 'GPT 연결을 준비 중입니다.' :
        !problem && !batch && !turns ? '카메라, 파일, 갤러리 중 하나로 문제를 가져오세요.' : '');
    }
    function scrollToLatest() { reader.scrollTop = reader.scrollHeight; }
    function answerInline(node, text) {
      const markup = /\*\*([^*\n]+)\*\*|\[(핵심(?:어구)?|어구)\]([^\n]+?)\[\/\2\]/gu;
      let start = 0;
      for (const match of text.matchAll(markup)) {
        window.linkerMathText(node, text.slice(start, match.index), {links: true});
        const target = match[1] !== undefined ? element('strong') :
          match[2] === '어구' ? element('u', 'answer-difficult-text') :
            element('mark', match[2] === '핵심어구' ? 'answer-key-text answer-difficult-text' : 'answer-key-text');
        window.linkerMathText(target, match[1] ?? match[3], {links: true});
        node.append(target);
        start = match.index + match[0].length;
      }
      window.linkerMathText(node, text.slice(start), {links: true});
    }
    function tableCells(line) {
      const row = line.trim();
      const cells = [];
      let start = 0;
      let value = '';
      let separated = false;
      // A pipe inside a delimited formula (e.g. absolute value) belongs to its cell.
      for (const token of row.matchAll(/\\\(.*?\\\)|\\\[.*?\\\]|\$\$.*?\$\$|\$[^$]*?\$|\\\||\|/gu)) {
        value += row.slice(start, token.index);
        if (token[0] === '|') {
          if (token.index) cells.push(value.trim());
          separated = true;
          value = '';
        } else {
          value += token[0] === '\\|' ? '|' : token[0];
        }
        start = token.index + token[0].length;
      }
      if (!separated) return [];
      value += row.slice(start);
      if (value) cells.push(value.trim());
      return cells;
    }
    function answerContent(node, content) {
      const lines = content.split('\n');
      let prose = [];
      function flush() {
        if (!prose.length) return;
        const paragraph = element('div', 'answer-paragraph');
        answerInline(paragraph, prose.join('\n'));
        node.append(paragraph);
        prose = [];
      }
      for (let i = 0; i < lines.length; i++) {
        const header = tableCells(lines[i]);
        const divider = tableCells(lines[i + 1] ?? '');
        if (!header.length || divider.length !== header.length || !divider.every(cell => /^:?-{3,}:?$/u.test(cell))) {
          prose.push(lines[i]);
          continue;
        }
        flush();
        const wrapper = element('div', 'answer-table');
        const table = element('table'), head = element('thead'), body = element('tbody');
        function appendRow(section, cells, tag) {
          const row = element('tr');
          for (const value of cells) {
            const cell = element(tag);
            if (tag === 'th') cell.setAttribute('scope', 'col');
            value.split(/<br\s*\/?\s*>/iu).forEach((line, index) => {
              if (index) cell.append(element('br'));
              answerInline(cell, line);
            });
            row.append(cell);
          }
          section.append(row);
        }
        appendRow(head, header, 'th');
        i++;
        while (i + 1 < lines.length) {
          const cells = tableCells(lines[i + 1]);
          if (cells.length !== header.length) break;
          appendRow(body, cells, 'td');
          i++;
        }
        table.append(head, body);
        wrapper.append(table);
        node.append(wrapper);
      }
      flush();
    }
    function renderAnswer(node, text) {
      node.replaceChildren();
      if (currentSubject === '영어') text = text.replace(/^#{1,6}[ \t]+지문 해설[ \t]*\r?$/gmu, '');
      // Older replies used titles or paired markers around the same two parts.
      const readingLabels = /^(?:### (영어 원문|한국어 해설)|\[(\/?)(영어 원문|한국어 해설)\])[ \t]*\r?$/gmu;
      const blocks = text.replace(readingLabels, (_, heading, closing, marker) =>
        !closing && (heading ?? marker) === '한국어 해설' ? '---' : '')
        .replace(/(?:^|\n)[ \t]*---(?:[ \t]*\r?\n[ \t]*---)*[ \t]*(?=\n|$)/gu, '\n\n---\n\n').trim();
      let divider = false;
      for (const block of blocks.split(/\n[ \t]*\n+/u)) {
        if (block === '---') {
          if (!divider) node.append(element('hr', 'answer-divider'));
          divider = true;
          continue;
        }
        divider = false;
        const heading = block.match(/^(?:#{1,6})\s+([^\n]+)(?:\n|$)/u);
        if (heading) {
          const title = element('h3', 'answer-heading');
          window.linkerMathText(title, heading[1], {links: true});
          node.append(title);
        }
        const content = heading ? block.slice(heading[0].length) : block;
        if (content) answerContent(node, content);
      }
    }
    function message(role, text) {
      const node = element(role === 'assistant' ? 'div' : 'p', 'live-message ' + role);
      if (text && role === 'assistant') renderAnswer(node, text);
      else if (text) window.linkerMathText(node, text, {links: true});
      transcript.append(node);
      transcript.hidden = false;
      empty.hidden = true;
      return node;
    }
    function assistantTurn(turn, active = true, draft) {
      clearCheck();
      removeCompletionActions();
      if (active && !turn.readingCheck) stopLiteraturePreparation();
      if (draft) {
        draft.removeAttribute('aria-hidden');
        renderAnswer(draft, turn.answer);
      } else message('assistant', turn.answer);
      if (turn.questionExercise) {
        const group = element('div', 'reading-choices korean-question-exercise');
        group.setAttribute('role', 'group');
        group.setAttribute('aria-label', '문제 풀기');
        group.append(element('p', 'reading-question', '먼저 스스로 풀어 보세요.'));
        const questions = element('div', 'korean-question-source');
        window.linkerMathText(questions, turn.questionExercise);
        group.append(questions);
        if (active) {
          const answer = element('input', 'korean-question-answer');
          answer.type = 'text';
          answer.maxLength = 1000;
          answer.setAttribute('aria-label', '내 답');
          answer.placeholder = '내 답을 적어 보세요';
          const reveal = button('해설 보기');
          checkButtons.push(answer, reveal);
          reveal.addEventListener('click', () => {
            if (reveal.disabled || !checkButtons.includes(reveal)) return;
            const choice = answer.value.trim();
            const request = choice ? `해설 보기\n내 답 ${choice}` : '해설 보기';
            return sendTurn(request, request, null, 'reveal-korean-questions');
          });
          group.append(answer, reveal);
        }
        transcript.append(group);
        updateCheck();
        return;
      }
      if (turn.readingCheck) {
      const {question, choices: options} = turn.readingCheck;
      const group = element('div', 'reading-choices literature-check');
      group.setAttribute('role', 'group');
      group.setAttribute('aria-label', question);
      group.append(element('p', 'reading-question', question));
      options.forEach((option, index) => {
        const answer = (index + 1) + '번';
        const control = button(answer + '. ' + option);
        control.disabled = true;
        if (active) {
          checkButtons.push(control);
          control.addEventListener('click', () => {
            if (!control.disabled && checkButtons.includes(control)) void sendTurn(answer, answer);
          });
        }
        group.append(control);
      });
      transcript.append(group);
      updateCheck();
      if (active && enabled && mode === 'think' && currentGenre === '문학') prepareLiterature(turn);
      return;
      }
      const readingComplete = turn.literatureComplete ?? turn.readingComplete ?? (currentGenre !== '문학');
      if (active && currentSubject === '국어' && readingComplete) {
        completionActions = element('div', 'reading-choices lesson-actions');
        completionActions.setAttribute('role', 'group');
        completionActions.setAttribute('aria-label', '해설 후 선택');
        const finish = button('학습 완료하기');
        const ask = button('추가 질문하기');
        const personalize = button('학습 형식 조정하기');
        completionActions.append(finish, ask, personalize);
        finish.addEventListener('click', () => {
          finished = true;
          completionActions.replaceChildren(element('p', 'reading-question', '학습을 마무리했어요. 새 학습은 새 질문에서 시작할 수 있어요.'));
          update('학습을 마무리했어요.');
          scrollToLatest();
        });
        ask.addEventListener('click', () => {
          finished = false;
          removeCompletionActions();
          input.hidden = send.hidden = false;
          input.placeholder = '추가로 궁금한 점을 적어 주세요.';
          input.focus();
          scrollToLatest();
        });
        personalize.addEventListener('click', () => showLearningStyleFeedback(completionActions));
        reader.append(completionActions);
      }
    }
    function showLearningStyleFeedback(container) {
      container.replaceChildren(element('p', 'reading-question', '다음 국어·영어 학습에서 어떤 방식으로 설명하면 좋을지 알려 주세요.'));
      const field = element('textarea', 'lesson-feedback-input');
      field.maxLength = 500;
      field.rows = 3;
      field.placeholder = '예: 먼저 핵심을 짧게 정리하고, 어려운 표현은 예문과 함께 설명해 주세요.';
      const save = button('저장하고 다음 학습에 반영');
      const status = element('p', 'lesson-feedback-status');
      status.setAttribute('role', 'status');
      container.append(field, save, status);
      field.focus();
      save.addEventListener('click', async () => {
        const feedback = field.value.trim();
        if (!feedback) { status.textContent = '원하는 학습 방식을 입력해 주세요.'; field.focus(); return; }
        save.disabled = true;
        status.textContent = '저장하고 있어요.';
        try {
          await post('/api/profile', {action: 'save-learning-style-feedback', feedback});
          container.replaceChildren(element('p', 'reading-question', '피드백을 저장했어요. 다음 국어·영어 학습부터 반영할게요.'));
        } catch (error) {
          status.textContent = error.message || '저장하지 못했어요. 다시 시도해 주세요.';
          save.disabled = false;
        }
      });
    }
    function clearProblem() {
      reading?.abort();
      reading = null;
      problem = null;
    }
    function clearAttachments() {
      for (const url of attachmentURLs) URL.revokeObjectURL(url);
      attachmentURLs.clear();
      for (const item of uploads) {
        uploads.delete(item);
        item.release?.();
      }
    }
    function batchItemLabel(item) {
      return item.section ? item.file.name + ' · ' + item.section.label : item.file.name;
    }
    function openingQuestion(item, context, {response, intent, allowPartial, checkedOriginal}) {
      const {subject, genre, readingDepth} = item.classification;
      return (mode === 'think' ? thinkOpening : solveOpening) + JSON.stringify({
        fileName: batchItemLabel(item).slice(0, 160), context, subject, genre, readingDepth, response, intent,
        selection: item.selection, ...(allowPartial && {allowPartial}), ...(checkedOriginal && {checkedOriginal})
      });
    }
    function printedNumber(item) {
      if (item.classification?.subject !== '수학') return;
      return item.section?.questionNumber ||
        Number(item.section?.label?.match(/(\d{1,3})\s*번/u)?.[1] ??
          (item.batchText ?? item.classification.text)?.match(/^[ \t]*(\d{1,3})(?:번|[.．](?!\d))/mu)?.[1]);
    }
    function showNumbers(remaining) {
      const byNumber = new Map();
      for (const item of remaining) {
        const number = printedNumber(item);
        if (!number) continue;
        if (!byNumber.has(number)) byNumber.set(number, []);
        byNumber.get(number).push(item);
      }
      const select = number => {
        const matches = byNumber.get(number);
        if (!matches) {
          update('첨부에서 해당 번호를 찾지 못했어요. 표시된 번호를 확인해 주세요.');
          return;
        }
        if (matches.length === 1) return startBatchItem(matches[0]);
        const heading = number + '번이 여러 개예요. 어떤 문제인가요?';
        batchChoices.setAttribute('aria-label', heading);
        batchChoices.replaceChildren(element('p', 'reading-question', heading));
        const oneFile = matches.every(item => item.file === matches[0].file);
        const labels = matches.map(item => oneFile && item.section ? item.section.label : batchItemLabel(item));
        for (const [index, item] of matches.entries()) {
          const label = labels[index];
          const option = button(labels.indexOf(label) === labels.lastIndexOf(label) ? label : label + ' · ' + (index + 1) + '번째');
          option.addEventListener('click', () => startBatchItem(item));
          batchChoices.append(option);
        }
        const back = button('번호 다시 선택');
        back.addEventListener('click', () => showBatchChoices());
        batchChoices.append(back);
        update('');
        scrollToLatest();
      };
      const row = element('div', 'exam-number-entry');
      const field = element('input');
      field.inputMode = 'numeric';
      field.placeholder = '문항 번호 입력';
      field.setAttribute('aria-label', '문항 번호');
      const submitNumber = () => {
        const value = field.value.trim().replace(/\s*번$/u, '');
        if (byNumber.size) return select(/^\d{1,3}$/u.test(value) ? Number(value) : 0);
        const match = value.match(/^([가-힣ⅠⅡI ]{0,20}?)(\d{1,3})$/u);
        if (!match || !Number(match[2])) return update('시험지에 있는 문항 번호를 입력해 주세요.');
        const source = remaining[0].source;
        const [item] = sectionItems(source, [{number: 1, subject: '수학', label: value + '번', questionNumber: Number(match[2])}]);
        batch.items.push(item);
        startBatchItem(item);
      };
      const go = button('선택');
      go.addEventListener('click', submitNumber);
      field.addEventListener('keydown', event => {
        if (event.key === 'Enter' && !event.isComposing) { event.preventDefault(); submitNumber(); }
      });
      row.append(field, go);
      const grid = element('div', 'exam-numbers');
      for (const n of [...byNumber.keys()].sort((a, b) => a - b)) {
        const control = button(n + '번');
        control.addEventListener('click', () => select(n));
        grid.append(control);
      }
      if (byNumber.size) batchChoices.append(row, grid);
      else {
        field.inputMode = 'text';
        field.placeholder = '예) 12 또는 미적분 23';
        batchChoices.append(row);
      }
    }
    function showBatchChoices(scroll = true) {
      if (!batch) return;
      const remaining = batch.items.filter(item => !batch.done.has(item));
      const multipleFiles = new Set(remaining.map(item => item.file)).size > 1;
      // A partial index can list only course headings. Let the student locate the question by number.
      const coursesOnly = !multipleFiles && remaining.length > 0 && remaining.every(item =>
        item.section?.subject === '수학' && /^(?:수학[ⅠⅡI12]*|공통|확률과통계|확통|미적분?|기하)(?:영역|문항|문제)?$/u.test(item.section.label.replace(/\s/g, '')));
      const numbered = coursesOnly || remaining.some(printedNumber);
      if (!scroll && numbered) {
        const other = button('다른 문항 선택');
        other.addEventListener('click', () => showBatchChoices());
        batchChoices.replaceChildren(other);
        batchChoices.hidden = false;
        return;
      }
      const heading = numbered ? '몇 번 문제를 풀어 볼까요?' : batch.resolved ? '어떤 문제부터 볼까요?' : multipleFiles ? '첨부한 자료를 어떻게 볼까요?' : '어떤 자료를 해설할까요?';
      batchChoices.setAttribute('aria-label', heading);
      batchChoices.replaceChildren(element('p', 'reading-question', heading));
      if (numbered) showNumbers(remaining);
      if (multipleFiles && !batch.resolved) {
        const together = button('한 문제로 묶어 보기 (이어지는 페이지·풀이)');
        together.addEventListener('click', () => {
          if (pending || preparing || !batch || batch.current) return;
          if (remaining.length > 50) { update('한 번에 묶을 자료는 50개까지 선택해 주세요.'); return; }
          const joined = joinedAttachment(remaining.flatMap(item => item.members ?? [item]));
          batch.items = [...batch.items.filter(item => batch.done.has(item)), joined];
          startBatchItem(joined);
        });
        batchChoices.append(together);
      }
      batch.items.forEach((item, index) => {
        if (numbered && (coursesOnly || printedNumber(item))) return;
        const control = button((index + 1) + '. ' + batchItemLabel(item));
        control.disabled = batch.done.has(item);
        control.addEventListener('click', () => startBatchItem(item));
        batchChoices.append(control);
      });
      const all = button(multipleFiles ? '각각 순서대로 해설' : '모두 순서대로 해설');
      all.addEventListener('click', () => {
        if (pending || preparing || !batch) return;
        const next = batch.items.find(item => !batch.done.has(item));
        if (!next) return;
        batch.all = true;
        startBatchItem(next);
      });
      if (!coursesOnly) batchChoices.append(all);
      batchChoices.hidden = !batch.items.some(item => !batch.done.has(item));
      empty.hidden = !batchChoices.hidden || !transcript.hidden;
      if (scroll) scrollToLatest();
    }
    async function batchPage(member, options, focus, inspect = false) {
      if (inspect && member.sections) return {sections: member.sections};
      let text = member.batchText ?? member.classification?.text;
      if (focus && (text?.includes('[나머지 생략]') ||
          ['과학', '사회'].includes(focus.subject) && text?.includes('[그림]'))) {
        text = (await member.read(options, member.section, focus)).text;
      } else if (!text) {
        if (!member.pageRead || member.pageRead.signal.aborted) {
          const load = Promise.resolve().then(() => member.read(options, member.section, undefined, inspect && !member.section)).then(page => {
            if (!options.signal.aborted) {
              if (page.sections?.length > 1) member.sections = page.sections;
              if (page.text?.trim()) {
                member.batchText = page.text;
                if (page.subject && page.subject !== '기타') member.classification = page;
              }
            }
            return page.text;
          });
          member.pageRead = {signal: options.signal, load};
        }
        const read = member.pageRead;
        try { text = await read.load; }
        finally { if (member.pageRead === read) delete member.pageRead; }
      }
      if (inspect && member.sections) return {sections: member.sections};
      if (!text?.trim()) throw new Error(batchItemLabel(member) + ' 내용을 읽지 못했어요. 다시 시도해 주세요.');
      return {name: batchItemLabel(member).slice(0, 160), text};
    }
    function joinedAttachment(members) {
      const started = members.find(member => member.selection || member.draft);
      return {
        members, file: {name: members.map(batchItemLabel).join(' · ')}, selection: started?.selection, draft: started?.draft,
        async read(options, section, focus) {
          const pages = await Promise.all(members.map(member => batchPage(member, options, focus)));
          return post('/api/material', {action: 'join-pages', pages, focus}, options);
        },
        async readKoreanColumns(options, trySingleColumn) {
          const crops = await Promise.all(members.map(member => member.readKoreanColumns?.(options, trySingleColumn)));
          if (!crops.some(crop => crop?.text)) return null;
          const pages = await Promise.all(members.map((member, index) => crops[index]?.text
            ? {name: batchItemLabel(member).slice(0, 160), text: crops[index].text}
            : batchPage(member, options)));
          const joined = await post('/api/material', {action: 'join-pages', pages}, options);
          return {text: joined.text, unclearRegions: crops.flatMap((crop, index) =>
            (crop?.unclearRegions ?? []).map(region => `${pages[index].name} ${region}`))};
        },
        release() {
          for (const member of members) {
            const source = member.source ?? member;
            if (uploads.delete(source)) source.release?.();
          }
        }
      };
    }
    async function assessBatch(current) {
      const remaining = current.items.filter(item => !current.done.has(item)).flatMap(item => item.members ?? [item]);
      const done = current.items.filter(item => current.done.has(item));
      current.items = [...done, ...remaining];
      current.resolved = false;
      current.autoStart = null;
      const snapshot = current.items;
      const active = () => batch === current && current.items === snapshot && !current.current;
      current.scan ??= new AbortController();
      const {signal} = current.scan;
      batchChoices.hidden = true;
      empty.hidden = true;
      update('첨부에서 문항 번호와 이어지는 페이지를 확인하고 있어요.');
      for (const item of remaining) uploads.add(item.source ?? item);
      if (new Set(remaining.map(item => item.file)).size > 1) {
        const pages = [];
        for (let start = 0; start < remaining.length; start += 6) {
          if (remaining.length > 6) update('문항 번호를 확인하고 있어요. (' + start + '/' + remaining.length + ')');
          const group = remaining.slice(start, start + 6);
          pages.push(...await Promise.all(group.map(item => item.section ? null :
            batchPage(item, {signal}, undefined, true).catch(() => null))));
          if (!active()) return;
        }
        if (remaining.some(item => item.sections || item.section)) {
          current.items = [...done, ...remaining.flatMap(item => item.sections ? sectionItems(item, item.sections) : [item])];
          current.resolved = true;
        } else if (remaining.every(printedNumber) && new Set(remaining.map(printedNumber)).size === remaining.length) {
          current.resolved = true;
        } else if (pages.length <= 50 && pages.every(Boolean)) {
          try {
            const {groups} = await post('/api/material', {action: 'group-pages', pages}, {signal});
            if (!active()) return;
            if (groups?.length) {
              const items = groups.map(indices => indices.length === 1 ? remaining[indices[0]]
                : joinedAttachment(indices.map(index => remaining[index])));
              current.items = [...done, ...items];
              current.resolved = true;
              if (items.length === 1) {
                if (preparing) current.autoStart = items[0];
                else startBatchItem(items[0]);
                return;
              }
            }
          } catch {
            if (!active()) return;
          }
        }
      }
      update('');
      showBatchChoices();
    }
    function stageBatch(items) {
      if (pending || preparing) return false;
      if (problem?.request?.missing) return addOpeningFiles(problem, items);
      if (batch && !batch.current) {
        batch.items.push(...items);
        void assessBatch(batch);
        return true;
      }
      if (problem?.members && !turns) {
        const remaining = batch?.items.filter(item => !batch.done.has(item)) ?? [problem];
        items = [...remaining.flatMap(item => item.members ?? [item]), ...items];
        uploads.delete(problem);
      } else if (problem && !turns) {
        const source = problem.source ?? problem;
        const {file, image, sample, classify, read, readKoreanColumns, release, classification} = source;
        const queued = {file, image, sample, classify, read, readKoreanColumns, release, selection: problem.selection,
          draft: input.value.trim() || directInput.value.trim(),
          classification: classification?.text ? classification : undefined};
        const remaining = batch?.items.filter(item => !batch.done.has(item)) ?? [source];
        const position = remaining.findIndex(item => (item.source ?? item) === source);
        items = [...remaining.filter(item => (item.source ?? item) !== source), ...items];
        items.splice(position, 0, queued);
      }
      open();
      onNew();
      batch = {items, done: new Set(), current: null, all: false};
      void assessBatch(batch);
      return true;
    }
    function stageAttachment(item) {
      if (problem?.replaceUnclear && !batch) {
        writing = false;
        return stageProblem(item);
      }
      if ((problem && !turns && !writing) || (batch && !batch.current)) return stageBatch([item]);
      return stageProblem(item);
    }
    function addOpeningFiles(item, items) {
      preparing = true;
      missingChoices.hidden = true;
      update('추가 자료를 읽고 있어요.');
      const {signal} = reading;
      for (const extra of items) {
        uploads.add(extra);
        showAttachmentCard(extra, true);
      }
      scrollToLatest();
      void Promise.allSettled(items.map(async extra => ({
        name: extra.file.name.slice(0, 80), ...(await extra.read({signal}))
      }))).then(results => {
        if (problem !== item || signal.aborted) return;
        preparing = false;
        const recognized = results.filter(result => result.status === 'fulfilled' && result.value.text)
          .map(({value}) => `[추가 자료 ${value.name}]\n${value.text}`);
        item.request.sources = [...(item.request.sources ?? []), ...items];
        item.request.checkedContext = null;
        item.request.supplements = [...(item.request.supplements ?? []), ...recognized];
        void sendOpening(item.request.response, item.request.intent);
      });
      return true;
    }
    function startBatchItem(item) {
      if (pending || preparing || !batch || batch.done.has(item)) return;
      id = retry = null;
      turns = 0;
      finished = false;
      removeCompletionActions();
      clearCheck();
      writing = false;
      batch.current = item;
      batch.autoStart = null;
      if (item.source && batch.deferred?.source === item.source) {
        item.request = batch.deferred.request;
        item.draft = batch.deferred.draft;
        item.selection = batch.deferred.selection;
        batch.deferred = null;
      }
      batchChoices.hidden = true;
      stageProblem(item, true);
    }
    function showAttachmentCard(item, keepHistory) {
      if (item.members) {
        for (const member of item.members) showAttachmentCard(member, true);
        return;
      }
      const card = message('user', '');
      card.classList.add('problem-original');
      if (keepHistory) card.append(element('span', 'batch-file-name', batchItemLabel(item)));
      if (item.image && !item.source) {
        const image = element('img');
        if (item.image === true) {
          const attachmentURL = URL.createObjectURL(item.file);
          attachmentURLs.add(attachmentURL);
          image.src = attachmentURL;
        } else image.src = item.image;
        image.alt = '첨부한 문제 사진';
        card.append(image);
      } else if (!item.source) {
        const attachmentURL = URL.createObjectURL(item.file);
        attachmentURLs.add(attachmentURL);
        const link = element('a', '', item.file.name);
        link.href = attachmentURL;
        link.download = item.file.name;
        card.append(link);
      }
    }
    function stageProblem(item, keepHistory = false) {
      if (turns || writing || pending || preparing) return false;
      clearProblem();
      if (!keepHistory) {
        clearAttachments();
        batch = null;
        batchChoices.hidden = true;
        transcript.replaceChildren();
      }
      problem = item;
      uploads.add(item.source ?? item);
      writing = false;
      showAttachmentCard(item, keepHistory);
      choices.hidden = readingChoices.hidden = missingChoices.hidden = retryAnswer.hidden = true;
      directInput.value = item.draft ?? '';
      input.value = '';
      input.placeholder = initialPlaceholder;
      void showOpening(item);
      scrollToLatest();
      return true;
    }
    function savedQuestion(text) {
      const prefix = [thinkOpening, solveOpening].find(value => text.startsWith(value));
      if (prefix) {
        try {
          const {description, fileName, context, selection, response} = JSON.parse(text.slice(prefix.length));
          const material = [description, fileName && '첨부 · ' + fileName,
            prefix === thinkOpening && context].filter(Boolean).join('\n\n');
          if (material) message('user', material);
          if (selection) message('user', selection);
          if (response) message('user', response);
          return;
        } catch { /* Earlier records can contain ordinary text. */ }
      }
      message('user', text);
    }
    function open(thread) {
      revision++;
      pending = null;
      stopLiteraturePreparation();
      materialRequest?.abort();
      materialRequest = null;
      clearProblem();
      batch?.scan?.abort();
      clearAttachments();
      batch = null;
      material.reset();
      retry = null;
      id = thread?.id;
      turns = thread?.turns.length ?? 0;
      finished = false;
      removeCompletionActions();
      currentSubject = currentGenre = '';
      const firstQuestion = thread?.turns[0]?.question ?? '';
      const materialPrefix = ['[사고 모드 시작]\n', '[첨부 문제]\n'].find(prefix => firstQuestion.startsWith(prefix));
      if (materialPrefix) {
        try { ({subject: currentSubject = '', genre: currentGenre = ''} = JSON.parse(firstQuestion.slice(materialPrefix.length))); } catch { /* Older records may not have material metadata. */ }
      }
      writing = false;
      clearCheck();
      transcript.replaceChildren();
      transcript.hidden = true;
      choices.hidden = readingChoices.hidden = batchChoices.hidden = missingChoices.hidden = retryAnswer.hidden = true;
      directInput.value = '';
      empty.hidden = false;
      input.value = '';
      input.placeholder = initialPlaceholder;
      (thread?.turns ?? []).forEach((turn, index) => {
        savedQuestion(turn.question);
        assistantTurn(turn, index === turns - 1);
      });
      update();
      requestAnimationFrame(scrollToLatest);
    }
    function readOpening(item) {
      if (item.classification?.text) return Promise.resolve({text: item.classification.text});
      if (!item.recognition) {
        const {signal} = reading;
        item.recognition = Promise.resolve().then(() => item.read({signal}, item.section, undefined, !item.section))
          .catch(error => ({error}));
      }
      return item.recognition;
    }
    function startKoreanColumns(item, signal) {
      const source = item.source ?? item;
      if (!source.readKoreanColumns) return null;
      source.columnReading ??= source.readKoreanColumns({signal}).catch(() => null);
      return source.columnReading;
    }
    async function koreanOpening(item, original, signal) {
      if (item.classification.subject !== '국어') return original;
      const source = item.source ?? item;
      if (!source.readKoreanColumns) return original;
      let cropped = await startKoreanColumns(item, signal);
      if (!cropped && !item.section && (!original.text || original.text.includes('[판독 불가]')) && !signal.aborted) {
        source.singleColumnReading ??= source.readKoreanColumns({signal}, true).catch(() => null);
        cropped = await source.singleColumnReading;
      }
      if (!cropped?.text || signal.aborted) return original;
      if (!cropped.text.replaceAll('[판독 불가]', '').trim()) return original.text?.trim() ? original :
        {...original, error: undefined, ...cropped};
      if (cropped.text.length > (item.section ? 3000 : 3700)) return original;
      if (!item.section) return {...original, error: undefined, ...cropped};
      // The full page still supplies section IDs. Apply the selected ID to the clearer transcript.
      try {
        const selected = await post('/api/material', {text: cropped.text, section: item.section}, {signal});
        return selected.text ? {...original, error: undefined, ...selected,
          unclearRegions: selected.text.includes('[판독 불가]') ? cropped.unclearRegions : []} : original;
      } catch { return original; }
    }
    function showOpeningReadError(item, error) {
      item.replaceUnclear = error?.code === 'UNCLEAR_SOURCE';
      item.recognition = null;
      retryAnswer.hidden = false;
      update(error?.message || '첨부한 자료에서 문제를 읽지 못했어요. 다른 자료를 선택해 주세요.');
      scrollToLatest();
    }
    function prepareFirstPassage(item, context, signal) {
      if (mode !== 'think' || batch || item.request && !['passage', 'both'].includes(item.request.intent) ||
          !context || context.includes('[판독 불가]') || item.classification?.subject !== '국어' ||
          item.classification.genre !== '비문학') return;
      const question = openingQuestion(item, context, {intent: 'passage', response: '지문 해설'});
      if (question.length > 4000) return;
      const abort = new AbortController();
      const preparation = {context, abort, text: '', onDelta: null};
      item.preparation = preparation;
      preparation.result = post('/api/chat', {action: 'prepare-opening', question}, {
        signal: AbortSignal.any([signal, abort.signal, AbortSignal.timeout(25000)]),
        onDelta(delta) {
          if (preparation.onDelta) preparation.onDelta(delta);
          else preparation.text += delta;
        }
      }).then(result => result.prepared).catch(() => null);
    }
    async function finishOpening(item, request, result) {
      if (result.error?.code === 'UNCLEAR_SOURCE') return result;
      const intent = request?.intent;
      const subject = item.classification.subject;
      const inquiry = subject === '과학' || subject === '사회';
      const needsFocus = !result.text || (inquiry || intent === 'questions' || intent === 'direct') &&
        /\[나머지 생략\]/u.test(result.text) || inquiry && result.text?.includes('[그림]');
      if (problem !== item || !(inquiry || readingSubject(subject)) || !intent || !needsFocus) return result;
      try {
        const focused = await item.read({signal: reading.signal}, item.section, {
          intent, response: request.response, subject,
          ...(subject === '과학' && item.classification.genre && {genre: item.classification.genre})
        });
        if (!focused?.text) return result;
        const continuation = '[지문 뒷부분 미첨부]';
        if (result.text?.includes(continuation) && !focused.text.includes(continuation)) {
          focused.text = continuation + '\n' + focused.text;
        }
        return focused;
      } catch (error) { return error.code === 'UNCLEAR_SOURCE' && !result.text ? {error} : result; }
    }
    async function verifyMissingMaterial(item, request, recognized, missing, signal) {
      update('이미 올린 자료에서 빠진 부분을 다시 확인하고 있어요.');
      const focus = {intent: request.intent, response: request.response, verifyMissing: missing, recognized};
      const retaking = request.unclearRegions?.length && /판독 불가|판독하기/u.test(missing);
      const sources = retaking ? (request.sources ?? []) : [...(item.members ?? [item]), ...(request.sources ?? [])];
      const results = await Promise.allSettled(sources
        .map(source => source.read({signal}, source.section, {
          ...focus, subject: source.classification?.subject ?? item.classification.subject
        })));
      const verified = results.map(result => result.status === 'fulfilled' ? result.value : null);
      const absent = verified.every(value => value?.verification === 'absent');
      const found = verified.filter(value => value?.verification === 'present' && value.text)
        .map(value => value.text);
      const korean = item.classification.subject === '국어';
      const partial = korean ? verified.filter(value => value?.verification === 'uncertain' && value.text)
        .map(value => value.text) : [];
      const unclear = results.find(result => result.status === 'rejected' && result.reason?.code === 'UNCLEAR_SOURCE');
      if (unclear && !found.length && !korean) throw unclear.reason;
      const needsRetake = retaking && !found.length;
      return {missing: needsRetake ? `${request.unclearRegions.join(', ')} 글씨를 읽기 어려워요. 그 부분만 가까이 찍어 올려 주세요.` :
        absent || korean && !found.length ? verified.find(value => value?.missing)?.missing || unclear?.reason.message || missing : '',
        checkedOriginal: korean ? Boolean(found.length) : !absent && !needsRetake,
        found: [...new Set([...found, ...partial])].join('\n\n')};
    }
    function showInitialQuestion({subject, genre}) {
      if (subject === '영어') {
        void sendOpening('', 'all');
        return;
      }
      choices.hidden = subject !== '수학';
      readingChoices.hidden = !choices.hidden;
      const group = choices.hidden ? readingChoices : choices;
      if (directLabel.parentElement !== group) group.append(directLabel);
      const presets = subject === '과학' && Object.hasOwn(scienceEvidenceLabels, genre)
        ? [[genre + ' 개념 설명', 'concept'], [scienceEvidenceLabels[genre], 'evidence'], [genre + ' 문제 해설', 'questions']]
        : startPresets[subject] ?? startPresets.기타;
      readingPresets.forEach((control, index) => {
        [control.textContent, control.dataset.intent] = presets[index];
      });
      update();
      scrollToLatest();
    }
    function sectionItems(item, sections) {
      return sections.map(section => ({
        file: item.file, image: item.image, source: item, section,
        read: item.read, classification: {subject: section.subject, genre: section.genre, readingDepth: section.readingDepth}
      }));
    }
    function splitOpening(item, sections) {
      const grouped = sectionItems(item, sections);
      const deferred = {
        source: item, request: item.request?.response ? item.request : undefined, selection: item.selection,
        draft: directInput.value || input.value
      };
      preparing = writing = false;
      choices.hidden = readingChoices.hidden = missingChoices.hidden = retryAnswer.hidden = true;
      if (batch?.current === item) {
        batch.items.splice(batch.items.indexOf(item), 1, ...grouped);
        if (batch.all) { startBatchItem(grouped[0]); return; }
        batch.current = null;
      } else {
        batch = {items: grouped, done: new Set(), current: null, all: false};
      }
      batch.deferred = deferred;
      problem = null;
      update('');
      showBatchChoices();
    }
    function inspectOpening(item) {
      item.hint ??= subjectHint(item);
      if (item.inspection) return item.inspection;
      const {signal} = reading;
      item.inspection = Promise.resolve().then(async () => {
        if (problem !== item) return false;
        let found = item.classification;
        if (!found) {
          try { found = await item.classify({signal}); }
          catch { found = item.hint; }
        }
        if (problem !== item || !enabled) return false;
        if (item.classification && item.classification !== item.hint) return true;
        if (!found?.subject || found.subject === '기타') item.classification = item.hint;
        else if (found.subject === item.hint.subject) item.classification = {...item.hint, ...found};
        else item.classification = found;
        if (!item.section && item.classification.sections?.length > 1) {
          splitOpening(item, item.classification.sections);
          return false;
        }
        if (!preparing && !writing && !item.request && !directInput.value.trim() &&
            (!choices.hidden || !readingChoices.hidden)) showInitialQuestion(item.classification);
        return true;
      });
      return item.inspection;
    }
    async function showOpening(item) {
      retryAnswer.hidden = true;
      reading ??= new AbortController();
      const {signal} = reading;
      if (item.members && !item.classification) {
        update('첨부한 자료를 한 문제로 함께 읽고 있어요.');
        const joined = await readOpening(item);
        if (problem !== item || !enabled) return;
        if (!joined.text) {
          item.recognition = null;
          retryAnswer.hidden = false;
          update(joined.error?.message || '첨부한 자료를 함께 읽지 못했어요.');
          return;
        }
        item.classification = {subject: joined.subject, genre: joined.genre, readingDepth: joined.readingDepth};
        item.attachedWork = joined.hasWork;
      }
      if (!item.classification) update('과목을 확인하고 있어요.');
      item.hint ??= subjectHint(item);
      let deadline;
      const inspection = item.classification && !needsOpeningClassification(item.classification) || !needsOpeningClassification(item.hint)
        ? Promise.resolve(Boolean(item.classification ??= item.hint))
        : Promise.race([inspectOpening(item), new Promise(resolve => {
          deadline = setTimeout(() => { item.classification ??= item.hint; resolve(true); }, firstQuestionBudget);
        })]).finally(() => clearTimeout(deadline));
      const recognition = readOpening(item);
      void inspection.then(() => {
        if (problem === item && !signal.aborted && item.classification?.subject === '국어') startKoreanColumns(item, signal);
      });
      void recognition.then(async result => {
        if (problem !== item || !enabled) return;
        if (!item.section && result.sections?.length > 1) {
          splitOpening(item, result.sections);
          return;
        }
        if (result.subject && (result.subject !== '기타' || !item.classification)) {
          const prior = item.classification;
          item.classification = result.subject === prior?.subject
            ? {...prior, subject: result.subject, genre: result.subject === '과학' ? result.genre : result.genre ?? prior.genre,
              readingDepth: result.readingDepth ?? prior.readingDepth}
            : {subject: result.subject, genre: result.genre, readingDepth: result.readingDepth};
          if (!preparing && !writing && !item.request && !directInput.value.trim() &&
              (prior?.subject !== result.subject || prior?.genre !== item.classification.genre ||
                prior?.readingDepth !== item.classification.readingDepth) &&
              (!choices.hidden || !readingChoices.hidden)) showInitialQuestion(item.classification);
        }
        const transcript = item.classification?.subject === '국어' ? await koreanOpening(item, result, signal) : result;
        if (problem === item && !signal.aborted) prepareFirstPassage(item, transcript.text, signal);
      });
      if (!await inspection || problem !== item) return;
      const pdf = /\.pdf$/iu.test(item.file.name) || item.file.type === 'application/pdf';
      const waitForNumbers = !item.section && !item.members && (item.classification?.subject === '수학' || pdf);
      if (waitForNumbers) {
        update('시험지에서 문항 번호를 확인하고 있어요.');
        const result = await recognition;
        if (problem !== item || !enabled) return;
        if (!result.text && (result.error || ['기타', '수학'].includes(item.classification.subject))) {
          showOpeningReadError(item, result.error);
          return;
        }
      }
      if (preparing || writing) return;
      if (item.classification.subject === '영어' ||
          item.classification.subject === '기타' && batch?.all && batch.current === item) {
        await recognition;
        if (problem !== item || !enabled || preparing || writing) return;
        if (item.classification.subject === '영어') {
          await sendOpening('', 'all');
          return;
        }
      }
      if (item.selection && !item.request) {
        if (item.selection === '풀이 확인해주세요' && item.attachedWork && !item.draft) {
          await sendOpening(item.selection);
          return;
        }
        showMathReview(item.draft);
        return;
      }
      if (item.request) {
        await sendOpening(item.request.response, item.request.intent);
      } else if (batch?.all && batch.current === item) {
        const reading = readingSubject(item.classification.subject);
        const request = reading
          ? '이 자료에 있는 지문이나 문제를 순서대로 해설해 주세요.'
          : mode === 'think' ? '처음부터 모르겠어요' : '';
        await sendOpening(request, reading ? 'direct' : undefined);
      } else {
        if (!item.section && !waitForNumbers) await new Promise(resolve => setTimeout(resolve, openingQuestionDelay));
        let result;
        if (item.classification.subject === '영어') {
          result = await recognition;
        } else if (needsOpeningClassification(item.classification)) {
          await Promise.race([item.inspection ?? recognition, recognition]);
        }
        // The header can finish after the initial deadline, while the full index is still pending.
        if (needsOpeningClassification(item.classification) || (!item.section && item.classification.subject === '수학')) {
          result = await recognition;
        }
        if (problem !== item || !enabled || preparing || writing) return;
        if (result && !result.text && ['수학', '기타'].includes(item.classification.subject)) {
          showOpeningReadError(item, result.error);
          return;
        }
        showInitialQuestion(item.classification);
      }
    }
    async function sendOpening(response, intent) {
      if (!enabled || !problem || pending || preparing) return;
      const item = problem, current = revision;
      currentSubject = item.classification?.subject ?? currentSubject;
      currentGenre = item.classification?.genre ?? currentGenre;
      if (item.request?.response !== response || item.request?.intent !== intent) {
        item.request?.bubble?.remove();
        item.request = {response, intent, bubble: response ? message('user', response) : null};
      }
      const request = item.request;
      if (intent !== 'passage' && intent !== 'both') {
        item.preparation?.abort.abort();
        item.preparation = null;
      }
      choices.hidden = readingChoices.hidden = missingChoices.hidden = true;
      retryAnswer.hidden = true;
      preparing = true;
      update('첨부 자료를 분석하고 있어요.');
      scrollToLatest();
      const original = await readOpening(item);
      if (current !== revision || problem !== item) return;
      const result = request.text ? {text: request.text, unclearRegions: request.unclearRegions} :
        await koreanOpening(item, original, reading.signal);
      const {text, error, unclearRegions} = request.text ? result : await finishOpening(item, request, result);
      if (current !== revision || problem !== item) return;
      if (!text) {
        preparing = false;
        showOpeningReadError(item, error);
        return;
      }
      request.text = text;
      request.unclearRegions = unclearRegions;
      const {subject} = item.classification;
      let context = [text, ...(request.supplements ?? [])].join('\n\n');
      const encodeQuestion = source => openingQuestion(item, source, request);
      if (request.allowPartial && subject === '국어' && encodeQuestion(context).length > 4000) {
        const omission = '\n[나머지 생략]';
        let end = context.length;
        while (encodeQuestion(context.slice(0, end) + omission).length > 4000 && end > 0) {
          end -= encodeQuestion(context.slice(0, end) + omission).length - 4000;
        }
        const visible = context.slice(0, Math.max(0, end));
        context = (visible.match(/^[\s\S]*\S(?=\s+\S*$)/u)?.[0] ?? visible).trimEnd() + omission;
      }
      const question = encodeQuestion(context);
      if (question.length > 4000 && request.supplements?.length) {
        request.supplements = request.checkedSupplements ?? [];
        preparing = false;
        missingChoices.hidden = false;
        update('추가한 자료가 길어요. 필요한 지문이나 문항 부분만 잘라 올려 주세요.');
        return;
      }
      if (question.length > 4000) {
        preparing = false;
        if (!writing && intent === 'direct') {
          showInitialQuestion(item.classification);
          directInput.focus();
        }
        update('문제와 설명을 합쳐 4000자 이내로 보내 주세요.');
        return;
      }
      if (!turns && subject === '국어' && intent && !request.allowPartial) {
        try {
          if (unclearRegions?.length && !request.supplements?.length) {
            request.missing = `${unclearRegions.join(', ')} 글씨를 읽기 어려워요. 그 부분만 가까이 찍어 올려 주세요.`;
            preparing = false;
            missingNote.textContent = request.missing;
            missingChoices.hidden = false;
            update('');
            scrollToLatest();
            return;
          }
          if (request.checkedContext !== context) {
            update('선택한 해설에 필요한 자료를 확인하고 있어요.');
            const checked = await post('/api/material', {action: 'check-opening', text: context,
              focus: {intent, response, subject}}, {signal: reading.signal});
            if (current !== revision || problem !== item) return;
            const verified = checked.missing ? await verifyMissingMaterial(item, request, context, checked.missing, reading.signal) : null;
            if (current !== revision || problem !== item) return;
            request.missing = verified?.missing || '';
            request.checkedOriginal = verified?.checkedOriginal;
            request.recovered = verified?.found;
            request.checkedContext = context;
            request.checkedSupplements = request.supplements;
          }
          if (request.missing) {
            item.preparation?.abort.abort();
            item.preparation = null;
            preparing = false;
            missingNote.textContent = request.missing;
            missingChoices.hidden = false;
            update('');
            scrollToLatest();
            return;
          }
        } catch (failure) {
          if (current !== revision || problem !== item) return;
          preparing = false;
          item.replaceUnclear = failure.code === 'UNCLEAR_SOURCE';
          retryAnswer.hidden = false;
          update(failure.message || '필요한 자료를 확인하지 못했어요. 다시 요청해 주세요.');
          return;
        }
      }
      preparing = false;
      let finalContext = context;
      if (request.recovered) {
        const heading = '\n\n[원본에서 다시 확인한 부분]\n';
        let extra = request.recovered;
        while (extra) {
          const combined = context + heading + extra;
          const excess = encodeQuestion(combined).length - 4000;
          if (excess <= 0) { finalContext = combined; break; }
          extra = extra.slice(0, Math.max(0, extra.length - excess));
        }
      }
      const preparation = item.preparation?.context === finalContext && !request.allowPartial && !request.checkedOriginal &&
        subject === '국어' && item.classification.genre === '비문학' ? item.preparation : null;
      if (!preparation) {
        item.preparation?.abort.abort();
        item.preparation = null;
      }
      await sendTurn(encodeQuestion(finalContext), '', preparation);
    }
    async function sendTurn(question, response = '', preparation = null, action) {
      id ??= crypto.randomUUID();
      const wasChoice = !choices.hidden;
      const wasReadingChoice = !readingChoices.hidden;
      const attempt = retry?.question === question && retry?.action === action ? retry :
        {id, mode, turnCount: turns, question, requestId: crypto.randomUUID(), ...(action && {action})};
      const nextLiterature = /^[1-3]\s*번$/u.test(question) ? literaturePreparation : null;
      if (!nextLiterature) stopLiteraturePreparation();
      finished = false;
      if (completionActions) completionActions.hidden = true;
      retry = pending = attempt;
      choices.hidden = readingChoices.hidden = true;
      input.value = '';
      const bubble = response ? message('user', response) : null;
      update('응답을 작성하고 있어요.');
      scrollToLatest();
      let error;
      let completed;
      let draft;
      let draftText;
      let draftTail = '';
      let followedTop;
      let follow = true;
      const followAnswer = () => {
        if (!follow) return;
        const top = reader.scrollTop;
        if (followedTop !== undefined && Math.abs(top - followedTop) > 2) {
          follow = false;
          return;
        }
        const readerTop = reader.getBoundingClientRect().top + reader.clientTop;
        const answerStart = draft.getBoundingClientRect().top - readerTop;
        const latest = reader.scrollHeight - reader.clientHeight;
        const target = Math.min(latest, top + Math.max(0, answerStart - 8));
        if (target > top) reader.scrollTop = target;
        followedTop = reader.scrollTop;
      };
      const append = text => {
        if (!draft) {
          draft = message('assistant', '');
          draft.setAttribute('aria-hidden', 'true');
          draftText = document.createTextNode('');
          draft.append(draftText);
        }
        const combined = draftTail + text;
        draftTail = combined.match(/(?:\n-{0,3}|\[[^\]\n]{0,8})$/u)?.[0] ?? '';
        const visible = (draftTail ? combined.slice(0, -draftTail.length) : combined)
          .replace(/\[\/?(?:핵심(?:어구)?|어구|영어 원문|한국어 해설)\]/gu, '');
        const parts = visible.split(/\n---(?=\n|$)\n?/u);
        parts.forEach((part, index) => {
          if (index) {
            draftText = document.createTextNode('');
            draft.append(element('hr', 'answer-divider'), draftText);
          }
          draftText.appendData(part);
        });
        if (!document.hidden) followAnswer();
      };
      const showDelta = delta => {
        if (pending === attempt && delta) append(delta);
      };
      try {
        let turn;
        if (preparation) {
          if (preparation.text) append(preparation.text);
          preparation.onDelta = showDelta;
          const prepared = await preparation.result;
          if (pending !== attempt) return;
          if (prepared) {
            try {
              turn = await post('/api/chat', {...attempt, prepared});
            } catch (failure) {
              if (failure.code !== 'OPENING_EXPIRED') throw failure;
            }
          }
          if (!turn) {
            draft?.remove();
            draft = draftText = undefined;
            draftTail = '';
            followedTop = undefined;
            follow = true;
            problem.preparation = null;
          }
        }
        if (!turn) {
          try {
            const nextRequest = nextLiterature?.token ? {...attempt, literatureContinuation: nextLiterature.token}
              : nextLiterature?.pending ? {...attempt, waitForLiterature: true} : attempt;
            turn = await post('/api/chat', nextRequest, {onDelta: showDelta});
            if (turn.awaitingLiterature) {
              const token = await nextLiterature?.result;
              if (pending !== attempt) return;
              turn = await post('/api/chat', {...attempt, ...(token && {literatureContinuation: token})}, {onDelta: showDelta});
            }
          } catch (failure) {
            const canRetry = failure.code === 'CHAT_INTERRUPTED' ||
              (currentSubject === '영어' && [502, 503, 504].includes(failure.status));
            if (!canRetry || pending !== attempt || draft) throw failure;
            // Reuse the request ID in case the first attempt was already saved.
            update('같은 질문으로 다시 연결하고 있어요.');
            turn = await post('/api/chat', attempt, {onDelta: showDelta});
          }
        }
        onSaved(attempt.id, pending === attempt);
        if (pending !== attempt) return;
        turns = turn.position;
        retry = null;
        writing = false;
        directInput.value = '';
        input.placeholder = initialPlaceholder;
        // The original attachment remains visible until another conversation is opened.
        const readingComplete = turn.literatureComplete ?? turn.readingComplete;
        completed = typeof readingComplete === 'boolean'
          ? (readingComplete ? batch?.current : null) : problem;
        if (problem && !batch) {
          problem.release?.();
          uploads.delete(problem);
        }
        for (const extra of problem?.request?.sources ?? []) {
          extra.release?.();
          uploads.delete(extra);
        }
        problem = null;
        if (!draft && !document.hidden) append('');
        assistantTurn(turn, true, draft);
        if (draft && !document.hidden) followAnswer();
      } catch (failure) {
        if (pending !== attempt) return;
        error = failure.message;
        bubble?.remove();
        draft?.remove();
        choices.hidden = !wasChoice;
        readingChoices.hidden = !wasReadingChoice;
        retryAnswer.hidden = !problem;
        if (completionActions) completionActions.hidden = false;
        if (writing || !wasReadingChoice) input.value ||= problem?.request?.response || response;
      } finally {
        if (pending === attempt) { pending = null; update(error); }
      }
      if (completed && batch?.current === completed) {
        batch.done.add(completed);
        const source = completed.source ?? completed;
        if (!batch.items.some(item => (item.source ?? item) === source && !batch.done.has(item))) {
          source.release?.();
          uploads.delete(source);
        }
        batch.current = null;
        const next = batch.items.find(item => !batch.done.has(item));
        if (batch.all && next) startBatchItem(next);
        else showBatchChoices(false);
      }
    }
    function showMathReview(draft = '') {
      writing = true;
      choices.hidden = readingChoices.hidden = true;
      input.value = draft;
      directInput.value = '';
      input.placeholder = '풀이를 적거나 자료를 첨부해 주세요.';
      update();
      scrollToLatest();
      input.focus();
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
    const startMath = button('처음부터 모르겠어요');
    const reviewMath = button('풀이 확인해주세요');
    startMath.addEventListener('click', () => sendOpening(startMath.textContent));
    reviewMath.addEventListener('click', () => {
      if (!enabled || pending || preparing || !problem) return;
      problem.selection = reviewMath.textContent;
      if (problem.attachedWork) return sendOpening(problem.selection);
      message('user', problem.selection);
      showMathReview(directInput.value);
    });
    choices.append(element('p', 'reading-question', '어떤 도움을 원하세요?'), startMath, reviewMath);
    retryAnswer.addEventListener('click', () => {
      if (!problem || pending || preparing || !enabled) return;
      if (writing && problem.request) return sendOpening(problem.request.response, problem.request.intent);
      update('첨부 자료를 다시 확인하고 있어요.');
      return showOpening(problem);
    });
    send.addEventListener('click', () => submit(input.value));
    input.addEventListener('keydown', event => {
      if (event.key === 'Enter' && !event.shiftKey && !event.isComposing && !send.disabled) {
        event.preventDefault(); submit(input.value);
      }
    });
    view.querySelector('.new-question').addEventListener('click', () => { open(); onNew(); });
    update();
    return {open, enable(value) {
      enabled = value;
      if (!value) stopLiteraturePreparation();
      material.enable(value);
      update();
    }};
  }

  function setupProgress(root) {
    const progress = root.querySelector('#view-progress');
    const grid = root.querySelector('#calendar-days');
    const detail = root.querySelector('#calendar-detail');
    const month = root.querySelector('#study-month');
    const progressStatus = element('p', 'metric-note');
    let lastDate = '';
    progress.querySelector('.sample').remove();
    progress.querySelector('.section-head').after(progressStatus);
    progressStatus.setAttribute('role', 'status');
    month.setAttribute('aria-label', '월간 학습 달력');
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
