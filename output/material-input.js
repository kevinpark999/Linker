(() => {
  const make = (tag, text) => { const node = document.createElement(tag); if (text) node.textContent = text; return node; };
  window.linkerMaterial = function(view, post, {status, confirm, busy, stage, results}) {
    const input = view.querySelector('.message');
    const composer = view.querySelector('.composer');
    const buttons = [...view.querySelectorAll('.attach')];
    const photo = buttons[0], file = buttons[1];
    const picker = make('div'); picker.className = 'material-picker'; picker.hidden = true;
    picker.setAttribute('role', 'group'); picker.setAttribute('aria-label', '사진 가져오기');
    const gallery = make('button', '사진 보관함에서 선택');
    const camera = make('button', '카메라로 촬영');
    const cancel = make('button', '닫기');
    for (const b of [gallery, camera, cancel]) b.type = 'button';
    picker.append(gallery, camera, cancel);
    const preview = make('div'); preview.className = 'material-preview'; preview.hidden = true;
    const result = make('section'); result.className = 'material-result'; result.hidden = true;
    result.setAttribute('aria-live', 'polite');
    const route = make('label'); route.className = 'material-route';
    const direct = make('input'); direct.type = 'checkbox';
    route.append(direct, document.createTextNode('문제를 직접 입력했어요 · 검색 없이 시작'));
    if (results) results.append(result);
    else composer.before(result);
    composer.prepend(preview); composer.append(picker, route);
    const createInput = capture => {
      const node = make('input'); node.type = 'file'; node.hidden = true;
      node.accept = 'image/jpeg,image/png,image/webp';
      if (capture) node.setAttribute('capture', 'environment');
      composer.append(node); return node;
    };
    const library = createInput(false), lens = createInput(true), files = createInput(false);
    files.accept += ',text/plain,.txt';
    let attachment = null, version = 0, active = false, bypass = false;
    let enabled = false;
    const setActive = value => { active = value; busy(value); photo.disabled = file.disabled = value; };
    photo.disabled = file.disabled = false;
    photo.setAttribute('aria-label', '사진 첨부'); file.setAttribute('aria-label', '파일 첨부');
    photo.removeAttribute('title'); file.removeAttribute('title');
    photo.setAttribute('aria-expanded', 'false');
    const close = () => { picker.hidden = true; photo.setAttribute('aria-expanded', 'false'); };
    photo.addEventListener('click', () => { picker.hidden = !picker.hidden; photo.setAttribute('aria-expanded', String(!picker.hidden)); if (!picker.hidden) gallery.focus(); });
    gallery.addEventListener('click', () => { close(); library.click(); });
    camera.addEventListener('click', () => { close(); lens.click(); });
    cancel.addEventListener('click', () => { close(); photo.focus(); });
    composer.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
    file.addEventListener('click', () => files.click());
    const clear = () => { attachment = null; preview.replaceChildren(); preview.hidden = true; };
    const dataURL = value => new Promise((resolve, reject) => {
      const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.onerror = () => reject(new Error('사진을 읽지 못했어요. 다시 선택해 주세요.')); reader.readAsDataURL(value);
    });
    async function uploadImage(selected) {
      if (selected.size > 12000000) throw new Error('사진은 12MB 이하로 선택해 주세요.');
      if (selected.size <= 2000000) return dataURL(selected);
      const image = await createImageBitmap(selected, {imageOrientation: 'from-image'});
      try {
        const scale = Math.min(1, 2400 / Math.max(image.width, image.height));
        const canvas = make('canvas');
        canvas.width = Math.max(1, Math.round(image.width * scale)); canvas.height = Math.max(1, Math.round(image.height * scale));
        const ctx = canvas.getContext('2d'); ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, canvas.width, canvas.height); ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
        const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', .85));
        if (!blob || blob.size > 2000000) throw new Error('사진 용량을 줄이지 못했어요. 문제 부분만 잘라 다시 선택해 주세요.');
        return dataURL(blob);
      } finally { image.close(); }
    }
    async function select(selected) {
      if (!selected || active) return;
      const mine = ++version;
      try {
        if (selected.type === 'text/plain' || /\.txt$/i.test(selected.name)) {
          if (selected.size > 12000) throw new Error('텍스트 파일은 12KB 이하로 선택해 주세요.');
          const text = await selected.text();
          if (mine !== version) return;
          if (text.length > 3000) throw new Error('텍스트 파일 내용은 3000자 이내로 선택해 주세요.');
          if (stage) {
            showAttachment({file: selected, text, name: selected.name});
          } else {
            clear(); input.value = text; direct.checked = true; status('파일 내용을 확인하고 보내 주세요.');
          }
          return;
        }
        if (!['image/jpeg', 'image/png', 'image/webp'].includes(selected.type)) throw new Error('JPG·PNG·WebP 사진을 선택해 주세요.');
        const image = await uploadImage(selected);
        if (mine !== version) return;
        showAttachment({image, file: selected, name: selected.name});
      } catch (error) { if (mine === version) status(error.message); }
    }
    function showAttachment(item) {
      attachment = item; preview.replaceChildren();
      if (item.image) {
        const thumbnail = make('img'); thumbnail.src = item.image; thumbnail.alt = '첨부한 문제 사진';
        preview.append(thumbnail);
      }
      const remove = make('button', '첨부 삭제'); remove.type = 'button'; remove.addEventListener('click', clear);
      preview.append(make('span', item.name), remove); preview.hidden = false; result.hidden = true;
      status('자료를 첨부했어요. 보내기를 눌러 주세요.');
    }
    for (const node of [library, lens, files]) node.addEventListener('change', () => { const selected = node.files[0]; node.value = ''; select(selected); });
    composer.addEventListener('paste', event => {
      const image = [...event.clipboardData.items].find(item => item.kind === 'file' && item.type.startsWith('image/'));
      if (image) { event.preventDefault(); select(image.getAsFile()); }
    });
    return {
      hasImage: () => Boolean(attachment),
      enable(value) { enabled = value; },
      setNewProblem(value) { route.hidden = !value; },
      reset() { version++; clear(); close(); result.hidden = true; result.replaceChildren(); direct.checked = false; bypass = false; setActive(false); },
      async prepare(question, first, signal) {
        if (active) return null;
        if (!enabled) { status('로그인과 GPT 연결 후 자료를 읽고 문제를 찾을 수 있어요.'); return null; }
        if (bypass) { bypass = false; return question; }
        const mine = version;
        if (attachment) {
          if (first && stage) {
            const item = attachment;
            clear();
            stage({description: question, file: item.file, image: Boolean(item.image),
              read: item.image ? options => post('/api/material', {image: item.image}, options).then(result => result.text) : async () => item.text});
            return null;
          }
          if (!attachment.image) {
            const content = [question, attachment.text].filter(Boolean).join('\n\n');
            if (content.length > 4000) { status('파일과 입력 내용이 너무 깁니다.'); return null; }
            clear(); return content;
          }
          setActive(true); status('사진의 조건과 수식을 읽고 있어요.');
          try {
            const {text} = await post('/api/material', {image: attachment.image}, {signal});
            if (mine !== version) return null;
            const combined = [question, '[사진에서 읽은 내용 · 기호와 조건을 확인해 주세요]', text].filter(Boolean).join('\n\n');
            if (combined.length > 4000) throw new Error('사진 내용과 설명이 너무 깁니다. 한 문제씩 나눠 주세요.');
            if (stage) { clear(); return combined; }
            input.value = combined; clear(); direct.checked = true;
            status('읽은 내용을 입력란에 옮겼어요. 잘못 읽은 기호를 수정한 뒤 다시 보내 주세요.'); input.focus();
          } catch (error) { if (mine === version) status(error.message); }
          finally { if (mine === version) setActive(false); }
          return null;
        }
        if (!first || direct.checked) {
          result.hidden = true;
          return question;
        }
        setActive(true); status('설명에 해당하는 문제를 찾고 있어요.'); result.hidden = true;
        try {
          const found = await post('/api/problem-search', {description: question}, {signal});
          if (mine !== version) return null;
          result.replaceChildren(); result.hidden = false;
          if (!found.found) {
            result.append(make('p', found.message));
            status('설명에 연도나 문항 번호를 추가해 보세요.');
            result.scrollIntoView({block: 'nearest'});
            return null;
          }
          const problemText = make('p');
          window.linkerMathText(problemText, found.problem);
          result.append(make('h3', '찾은 문제가 맞는지 확인해 주세요.'), problemText);
          const sources = make('div'); sources.className = 'material-sources';
          for (const source of found.sources) {
            const link = make('a', source.title); link.href = source.url; link.target = '_blank'; link.rel = 'noopener noreferrer'; sources.append(link);
          }
          const start = make('button', stage ? '이 문제가 맞아요' : '이 문제로 시작'); start.type = 'button';
          start.addEventListener('click', () => {
            if (active) return;
            result.hidden = true;
            const problem = found.problem + '\n\n출처: ' + found.sources[0].url;
            if (stage) stage({description: problem});
            else { bypass = true; direct.checked = true; confirm('[검색으로 찾은 문제]\n' + problem); }
          });
          result.append(sources, start); status(stage ? '찾은 문제가 맞는지 확인해 주세요.' : '조건과 수치가 맞으면 ‘이 문제로 시작’을 눌러 주세요.');
          result.scrollIntoView({block: 'nearest'});
        } catch (error) { if (mine === version) status('문제 검색을 완료하지 못했어요. ' + error.message); }
        finally { if (mine === version) setActive(false); }
        return null;
      }
    };
  };
  document.addEventListener('DOMContentLoaded', () => {
    if (document.body.hasAttribute('data-live-app')) return;
    for (const mode of ['think', 'solve']) {
      const view = document.querySelector('#view-' + mode);
      if (!view) continue;
      const material = window.linkerMaterial(view, () => Promise.reject(new Error('미리보기에서는 실제 인식을 연결하지 않습니다.')), {
        status: value => { view.querySelector('.input-note').textContent = value; }, confirm() {}, busy() {}
      });
      view.querySelector('.send').addEventListener('click', () => material.prepare(view.querySelector('.message').value, true));
      view.querySelector('.new-question').addEventListener('click', () => material.reset());
    }
  });
})();
