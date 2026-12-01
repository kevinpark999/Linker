(() => {
  const root = document.getElementById('study-screens');
  const app = root.querySelector('.app');
  const login = root.querySelector('#account-login');
  const setup = root.querySelector('#account-setup');
  const form = root.querySelector('#learning-profile-form');
  const status = root.querySelector('#setup-status');
  const profiles = new Map();
  let provider = '';
  let current = null;
  let editing = false;
  let stepIndex = 0;
  const get = name => form.elements.namedItem(name)?.value || '';
  const put = (name, value) => { const field = form.elements.namedItem(name); if (field) field.value = value; };
  const text = (id, value) => { root.querySelector(id).textContent = value; };
  const enrolled = () => ['중학교', '고등학교'].includes(get('schoolType'));
  const steps = () => ['age', 'schoolType', ...(!get('schoolType') || enrolled() ? ['schoolGrade'] : []), 'school', 'ability', 'nickname', 'learningStyle'];
  function advanceStep() {
    const sequence = steps();
    if (!get(sequence[stepIndex]).trim() || stepIndex >= sequence.length - 1) return;
    stepIndex++;
    status.textContent = '';
    renderStep();
  }
  function route(view) {
    login.hidden = view !== 'login';
    setup.hidden = view !== 'setup';
    app.hidden = view !== 'app';
  }

  const ages = form.elements.namedItem('age');
  for (let age = 1; age <= 120; age++) {
    const option = document.createElement('option');
    option.value = String(age);
    option.textContent = '만 ' + age + '세';
    ages.append(option);
  }
  for (let age = 14; age <= 20; age++) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = '만 ' + age + '세';
    button.dataset.age = String(age);
    button.addEventListener('click', () => { put('age', String(age)); advanceStep(); });
    root.querySelector('#quick-ages').append(button);
  }
  function schoolChoices(selected = '') {
    put('school', selected);
    root.querySelector('#school-search').value = selected && selected !== '미입력' ? selected : '';
    renderSchools();
  }
  function renderSchools() {
    const list = root.querySelector('#wizard-schools');
    list.replaceChildren();
    const prefix = get('schoolType') === '중학교' ? '예시중학교' : get('schoolType') === '고등학교' ? '예시고등학교' : '예시학교';
    const query = root.querySelector('#school-search').value.trim().toLocaleLowerCase('ko-KR');
    const matches = query ? [prefix + ' A', prefix + ' B', prefix + ' C'].filter(value => value.toLocaleLowerCase('ko-KR').includes(query)) : [];
    text('#school-search-help', '학교 목록 예시 · 검색 예시: ' + prefix);
    text('#school-search-status', query ? (matches.length ? matches.length + '개 학교' : '검색 결과가 없습니다. 이름을 다시 확인해 주세요.') : '학교 이름을 입력해 주세요.');
    matches.forEach(value => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'school-result';
      const caption = document.createElement('span');
      caption.textContent = value;
      const cue = document.createElement('small');
      cue.textContent = '선택 →';
      button.append(caption, cue);
      button.addEventListener('click', () => { put('school', value); advanceStep(); });
      list.append(button);
    });
  }
  root.querySelector('#school-search').addEventListener('input', () => { put('school', ''); renderSchools(); });
  root.querySelector('#school-skip').addEventListener('click', () => { put('school', '미입력'); advanceStep(); });
  function renderStep() {
    const sequence = steps();
    stepIndex = Math.min(stepIndex, sequence.length - 1);
    const key = sequence[stepIndex];
    root.querySelectorAll('.wizard-step').forEach(section => { section.hidden = section.dataset.step !== key; });
    const active = root.querySelector('[data-step="' + key + '"]');
    setup.removeAttribute('aria-labelledby');
    setup.setAttribute('aria-label', active.querySelector('h1').textContent);
    text('#wizard-count', (stepIndex + 1) + ' / ' + sequence.length);
    const track = root.querySelector('#wizard-track');
    track.setAttribute('aria-valuemax', String(sequence.length));
    track.setAttribute('aria-valuenow', String(stepIndex + 1));
    track.replaceChildren();
    sequence.forEach((_, index) => {
      const segment = document.createElement('span');
      segment.className = index <= stepIndex ? 'complete' : '';
      track.append(segment);
    });
    root.querySelector('#wizard-previous').hidden = stepIndex === 0;
    root.querySelector('#wizard-next').hidden = key !== 'nickname';
    root.querySelector('#setup-submit').hidden = key !== 'learningStyle';
    root.querySelector('#wizard-skip-style').hidden = key !== 'learningStyle';
    const valid = Boolean(get(key).trim());
    root.querySelector('#wizard-next').disabled = !valid;
    root.querySelector('#setup-submit').disabled = false;
    root.querySelectorAll('[data-age]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.age === get('age'))));
    root.querySelectorAll('[data-nickname]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.nickname === get('nickname'))));
    const review = ['만 ' + get('age') + '세', get('schoolType'), enrolled() ? get('schoolGrade') : '', get('school') === '미입력' ? '' : get('school'), '학습 능력 ' + get('ability')];
    text('#wizard-review', review.filter(Boolean).join(' · '));
  }
  root.querySelector('#wizard-next').addEventListener('click', advanceStep);
  root.querySelector('#wizard-previous').addEventListener('click', () => { stepIndex = Math.max(0, stepIndex - 1); status.textContent = ''; renderStep(); });
  function selectAndAdvance(event) {
    const name = event.target.name;
    if (!['age', 'schoolType', 'schoolGrade', 'ability'].includes(name) || name !== steps()[stepIndex]) return;
    if (event.type === 'click' && event.target.type !== 'radio') return;
    if (name === 'schoolType') { put('schoolGrade', ''); schoolChoices(); }
    advanceStep();
  }
  form.addEventListener('change', selectAndAdvance);
  form.addEventListener('click', selectAndAdvance);
  form.addEventListener('input', event => { if (event.target.name === 'nickname') renderStep(); });
  root.querySelectorAll('[data-nickname]').forEach(button => button.addEventListener('click', () => { put('nickname', button.dataset.nickname); advanceStep(); }));
  root.querySelector('#wizard-skip-style').addEventListener('click', () => { put('learningStyle', ''); form.requestSubmit(); });

  root.querySelector('.body').append(root.querySelector('#profile-page-template').content.cloneNode(true));
  const mypage = root.querySelector('#view-profile');
  const preferences = root.querySelector('#profile-preferences');
  const menu = root.querySelector('#view-menu');
  const profileEntry = document.createElement('button');
  profileEntry.type = 'button';
  profileEntry.className = 'profile-summary-row';
  const menuText = document.createElement('span');
  const title = document.createElement('strong');
  title.textContent = '마이페이지';
  const menuCaption = document.createElement('small');
  menuText.append(title, menuCaption);
  const arrow = document.createElement('i');
  arrow.dataset.lucide = 'arrow-up-right';
  arrow.setAttribute('aria-hidden', 'true');
  profileEntry.append(menuText, arrow);
  menu.querySelector('.section-head').after(profileEntry);
  const chip = document.createElement('button');
  chip.type = 'button';
  chip.className = 'account-chip';
  chip.setAttribute('aria-label', '마이페이지 열기');
  const icon = document.createElement('i');
  icon.dataset.lucide = 'user-round';
  icon.setAttribute('aria-hidden', 'true');
  const chipName = document.createElement('span');
  chipName.textContent = '마이페이지';
  chip.append(icon, chipName);
  root.querySelector('.session').append(chip);

  function renderProfile() {
    if (!current) return;
    text('#profile-nickname', current.nickname);
    text('#profile-provider', provider + '로 계속하기 · 화면 미리보기');
    text('#profile-age', '만 ' + current.age + '세');
    text('#profile-stage', current.schoolStage);
    text('#profile-school', current.school || '선택하지 않음');
    text('#profile-ability', current.ability);
    root.querySelector('#profile-learning-style').value = current.learningStyle || '';
    chipName.textContent = current.nickname;
    menuCaption.textContent = current.nickname + ' · ' + current.schoolStage + ' · 학습 능력 ' + current.ability;
    Object.entries(current.preferences).forEach(([name, value]) => { if (preferences.elements[name]) preferences.elements[name].value = value; });
    root.classList.toggle('profile-large', current.preferences.textSize === 'large');
    root.querySelectorAll('.chat').forEach(chat => {
      let context = chat.querySelector('.learning-context');
      if (!context) { context = document.createElement('span'); context.className = 'learning-context'; chat.querySelector('.mode-line').after(context); }
      context.textContent = '학습 정보 · 만 ' + current.age + '세 · ' + current.schoolStage + (current.school ? ' / ' + current.school : '') + ' · 학습 능력 ' + current.ability;
    });
  }
  function showProfile() {
    if (!current) return;
    route('app');
    root.querySelector('#tab-menu').click();
    root.querySelector('#view-menu').hidden = true;
    mypage.hidden = false;
    renderProfile();
  }
  root.querySelectorAll('[data-open]').forEach(button => button.addEventListener('click', () => { mypage.hidden = true; }));
  profileEntry.addEventListener('click', showProfile);
  chip.addEventListener('click', showProfile);

  function openSetup(edit) {
    editing = edit;
    stepIndex = 0;
    form.reset();
    status.textContent = '';
    if (edit && current) {
      ['age', 'schoolType', 'schoolGrade', 'ability', 'nickname', 'learningStyle'].forEach(name => put(name, String(current[name] || '')));
      schoolChoices(current.school || '미입력');
    } else schoolChoices();
    text('#setup-back', edit ? '마이페이지로 돌아가기' : '로그인으로 돌아가기');
    text('#setup-submit', edit ? '변경 사항 반영' : '학습 시작하기');
    text('#setup-provider', '선택한 로그인 방식 · ' + provider);
    renderStep();
    route('setup');
  }
  root.querySelectorAll('[data-provider]').forEach(button => button.addEventListener('click', () => {
    provider = button.dataset.provider;
    current = profiles.get(provider) || null;
    if (current) { renderProfile(); route('app'); mypage.hidden = true; root.querySelector('#tab-think').click(); }
    else openSetup(false);
  }));
  root.querySelector('#setup-back').addEventListener('click', () => editing ? showProfile() : route('login'));
  root.querySelector('#edit-profile').addEventListener('click', () => openSetup(true));
  form.addEventListener('submit', event => {
    event.preventDefault();
    const sequence = steps();
    if (sequence[stepIndex] !== 'learningStyle') { if (sequence[stepIndex] === 'nickname') advanceStep(); return; }
    const missing = sequence.findIndex(key => key !== 'learningStyle' && !get(key).trim());
    if (missing !== -1) { stepIndex = missing; renderStep(); status.textContent = '항목을 선택해 주세요.'; return; }
    current = {
      nickname: get('nickname').trim(), age: Number(get('age')), schoolType: get('schoolType'),
      schoolGrade: enrolled() ? get('schoolGrade') : '',
      schoolStage: get('schoolType') + (enrolled() ? ' ' + get('schoolGrade') : ''),
      school: get('school') === '미입력' ? '' : get('school'), ability: get('ability'),
      learningStyle: get('learningStyle').trim(),
      preferences: current?.preferences || { targetGrade: '', dailyGoal: '정하지 않음', explanation: '핵심 위주로 간결하게', textSize: 'normal' }
    };
    profiles.set(provider, current);
    renderProfile();
    if (editing) { showProfile(); text('#preferences-status', '학습 정보를 반영했습니다.'); }
    else { route('app'); mypage.hidden = true; root.querySelector('#tab-think').click(); }
  });
  preferences.addEventListener('submit', event => {
    event.preventDefault();
    if (!current) return;
    const data = new FormData(preferences);
    current.learningStyle = String(data.get('learningStylePreference') || '').trim();
    current.preferences = Object.fromEntries(['targetGrade', 'dailyGoal', 'explanation', 'textSize'].map(name => [name, data.get(name)]));
    renderProfile();
    text('#preferences-status', '이 미리보기에 설정을 반영했습니다.');
    root.querySelector('#tab-menu').click();
  });
  root.querySelector('#profile-open-progress').addEventListener('click', () => root.querySelector('#tab-progress').click());
  root.querySelector('#preview-logout').addEventListener('click', () => {
    const timer = root.querySelector('#timer-toggle');
    if (timer.getAttribute('aria-pressed') === 'true') timer.click();
    current = null; provider = ''; mypage.hidden = true; route('login');
  });
  schoolChoices();
  route('login');
  if (globalThis.lucide) globalThis.lucide.createIcons();
})();
