
(() => {
  const make = (tag, text) => {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    return node;
  };
  const button = text => { const node = make('button', text); node.type = 'button'; return node; };
  const pdfLimit = 10000000;
  const pdfPartSize = 2000000;
  const dataURL = blob => new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('파일을 읽지 못했어요. 다시 선택해 주세요.'));
    reader.readAsDataURL(blob);
  });
  const jpeg = (canvas, quality = .85) => new Promise((resolve, reject) => canvas.toBlob(
    blob => blob ? resolve(blob) : reject(new Error('사진을 저장하지 못했어요.')), 'image/jpeg', quality
  ));
  async function uploadPDF(file, post, options) {
    let ticket;
    try {
      const first = await dataURL(file.slice(0, pdfPartSize, 'application/pdf'));
      const start = await post('/api/material', {action: 'start-pdf', size: file.size, pdf: first}, options);
      ticket = start.ticket;
      const offsets = Array.from({length: Math.ceil(file.size / pdfPartSize) - 1},
        (_, index) => (index + 1) * pdfPartSize);
      const uploaded = await Promise.allSettled(offsets.map(async offset => {
        const pdf = await dataURL(file.slice(offset, offset + pdfPartSize, 'application/pdf'));
        const part = await post('/api/material', {action: 'pdf-part', ticket, pdf}, options);
        return part.partId;
      }));
      const parts = [start.partId, ...uploaded.map(part => {
        if (part.status === 'rejected') throw part.reason;
        return part.value;
      })];
      return await post('/api/material', {action: 'finish-pdf', ticket, parts, prepareOnly: true}, options);
    } catch (error) {
      if (ticket) await post('/api/material', {action: 'cancel-pdf', ticket}).catch(() => {});
      throw error;
    }
  }
  function draw(source, width, height) {
    const scale = Math.min(1, 2400 / Math.max(width, height));
    const canvas = make('canvas');
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
    return canvas;
  }
  async function imageData(file) {
    if (file.size > 12000000) throw new Error('사진은 12MB 이하로 선택해 주세요.');
    if (file.size <= 2000000 && /^image\/(?:jpeg|png|webp)$/.test(file.type)) return dataURL(file);
    let bitmap;
    try { bitmap = await createImageBitmap(file); }
    catch { throw new Error('기기에서 이 사진을 읽지 못했어요. JPG·PNG·WebP 사진으로 다시 시도해 주세요.'); }
    try {
      const converted = await jpeg(draw(bitmap, bitmap.width, bitmap.height));
      if (converted.size > 2000000) throw new Error('사진 크기를 줄이지 못했어요. 문제 부분만 잘라 다시 선택해 주세요.');
      return dataURL(converted);
    } finally { bitmap.close(); }
  }
  async function imageHeader(file) {
    const bitmap = await createImageBitmap(file);
    try {
      const height = Math.max(1, Math.ceil(bitmap.height * .36));
      const scale = Math.min(1, 1050 / bitmap.width);
      const canvas = make('canvas');
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(height * scale));
      const context = canvas.getContext('2d');
      context.fillStyle = '#fff';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(bitmap, 0, 0, bitmap.width, height, 0, 0, canvas.width, canvas.height);
      return await dataURL(await jpeg(canvas));
    } finally { bitmap.close(); }
  }

  // Enlarge small print only on a second look. Keep the original if PNG exceeds the upload limit.
  async function enlargedReading(file) {
    const bitmap = await createImageBitmap(file);
    try {
      if (Math.max(bitmap.width, bitmap.height) > 1000) return null;
      const canvas = make('canvas');
      canvas.width = bitmap.width * 2;
      canvas.height = bitmap.height * 2;
      const context = canvas.getContext('2d');
      context.imageSmoothingEnabled = false;
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
      return blob && blob.size <= 2000000 ? dataURL(blob) : null;
    } finally { bitmap.close(); }
  }

  function examColumnBoundary(bitmap) {
    if (bitmap.width / bitmap.height < .54 || bitmap.width / bitmap.height > 1.35) return null;
    const canvas = make('canvas');
    const width = canvas.width = 240, height = canvas.height = 320;
    const context = canvas.getContext('2d', {willReadFrequently: true});
    context.drawImage(bitmap, 0, 0, width, height);
    const {data} = context.getImageData(0, 0, width, height);
    const ink = new Uint16Array(width);
    const dark = (x, y) => {
      const i = (y * width + x) * 4;
      return data[i + 3] > 127 && data[i] + data[i + 1] + data[i + 2] < 495;
    };
    const top = 40, bottom = 290;
    for (let y = top; y < bottom; y++) {
      for (let x = 20; x < width - 20; x++) if (dark(x, y)) ink[x]++;
    }
    const density = (start, end) => {
      let total = 0;
      for (let x = start; x < end; x++) total += ink[x];
      return total / ((end - start) * (bottom - top));
    };
    // Look for a clear gutter with text on both sides. A narrow printed divider may run down the gutter.
    let boundary = null, best = Infinity;
    for (let x = 104; x <= 136; x++) {
      const gutter = density(x - 5, x - 1) + density(x + 2, x + 6);
      const left = density(x - 44, x - 9), right = density(x + 9, x + 44);
      const score = gutter + Math.abs(x - width / 2) * .0004;
      if (left >= .028 && right >= .028 && gutter < Math.min(left, right) * .45 && score < best) {
        boundary = x;
        best = score;
      }
    }
    return boundary === null ? null : Math.round(bitmap.width * boundary / width);
  }

  async function examCrop(bitmap, {x, y, width, height}, retry) {
    const canvas = make('canvas');
    const limit = retry ? 3800 : 3200;
    for (const maxSide of [limit, 2400]) {
      const enlargement = retry && height < 220 ? 2 : 1;
      const scale = Math.min(enlargement, maxSide / Math.max(width, height));
      canvas.width = Math.max(1, Math.round(width * scale));
      canvas.height = Math.max(1, Math.round(height * scale));
      const context = canvas.getContext('2d');
      context.fillStyle = '#fff';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(bitmap, x, y, width, height, 0, 0, canvas.width, canvas.height);
      const blob = await jpeg(canvas, maxSide === limit ? .92 : .84);
      if (blob.size <= 2000000) return dataURL(blob);
    }
    throw new Error('잘라낸 시험지 사진이 너무 커요.');
  }

  async function koreanExamReading(file, post, options, trySingleColumn) {
    const bitmap = await createImageBitmap(file);
    try {
      const boundary = examColumnBoundary(bitmap);
      if (!boundary && !trySingleColumn) return null;
      const {width, height} = bitmap;
      const regions = boundary ? [
        {x: 0, y: 0, width: boundary, height, label: '왼쪽 단'},
        {x: boundary, y: 0, width: width - boundary, height, label: '오른쪽 단'}
      ] : [{x: 0, y: 0, width, height, label: '사진'}];
      const read = async (region, retry = false) => {
        const image = await examCrop(bitmap, region, retry);
        return post('/api/material', {action: 'read-korean-crop', image, retry}, options);
      };
      const columns = await Promise.all(regions.map(region => read(region)));
      const unresolved = [];
      const texts = await Promise.all(columns.map(async ({text, gaps}, index) => {
        const region = regions[index];
        if (!text?.trim()) return '';
        const fixes = await Promise.all((gaps ?? []).map(async (gap, position) => {
          if (!gap) return '';
          const y = Math.floor(height * gap.start / 1000);
          const end = Math.ceil(height * gap.end / 1000);
          const result = await read({...region, y, height: end - y}, true);
          if (result?.text?.trim() && !/\[(?:판독 불가|첨부 잘림|나머지 생략)/u.test(result.text)) return result.text.trim();
          const middle = (gap.start + gap.end) / 2;
          const vertical = middle < 340 ? '상단' : middle < 670 ? '중간' : '하단';
          unresolved.push({index, position, label: `${region.label} ${vertical}`});
          return '';
        }));
        const repaired = text.replace(/\[판독 불가(?: (\d+))?\]/gu, (_, number) => {
          const position = number ? Number(number) - 1 : -1;
          if (fixes[position]) return fixes[position];
          if (!unresolved.some(gap => gap.index === index && gap.position === position)) {
            unresolved.push({index, position, label: region.label});
          }
          return '[판독 불가]';
        });
        return repaired;
      }));
      unresolved.sort((a, b) => a.index - b.index || a.position - b.position);
      return {text: texts.filter(Boolean).join('\n\n'), unclearRegions: [...new Set(unresolved.map(region => region.label))]};
    } finally { bitmap.close(); }
  }

  window.linkerMaterial = function(view, post, {status, stage, stageBatch, busy, demo = false}) {
    const composer = view.querySelector('.composer');
    const controls = [...view.querySelectorAll('[data-pick]')];
    const appleMobile = /iPad|iPhone|iPod/i.test(navigator.userAgent) ||
      (/Macintosh/i.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
    const android = /Android/i.test(navigator.userAgent) || navigator.userAgentData?.platform === 'Android';
    const nativeCamera = appleMobile || android;
    // A media accept type can add camera and photo sources to the mobile file picker.
    const fileTypes = nativeCamera ? 'application/octet-stream,application/pdf,text/plain' : 'image/*,application/pdf,.pdf,text/plain,.txt';
    const picker = kind => {
      const input = make('input');
      input.type = 'file';
      input.hidden = true;
      input.accept = kind === 'file' ? fileTypes : 'image/*';
      input.multiple = kind !== 'camera' && Boolean(stageBatch);
      if (kind === 'camera') input.setAttribute('capture', 'environment');
      composer.append(input);
      return input;
    };
    const cameraInput = picker('camera'), files = picker('file'), gallery = picker('gallery');
    const preview = make('div');
    preview.className = 'material-preview';
    preview.hidden = true;
    composer.prepend(preview);

    const camera = make('dialog');
    camera.className = 'material-camera';
    camera.setAttribute('aria-label', '문제 사진 촬영');
    const video = make('video');
    video.autoplay = video.muted = video.playsInline = true;
    const take = button('촬영'), close = button('취소');
    camera.append(video, take, close);
    composer.append(camera);
    let stream, cameraRequest = 0, revision = 0, attachment, previewURL;
    let enabled = demo, locked = false, loading = false;
    const sync = () => controls.forEach(control => { control.disabled = !enabled || locked || loading; });
    function stopCamera() {
      cameraRequest++;
      stream?.getTracks().forEach(track => track.stop());
      stream = null;
      video.srcObject = null;
      if (camera.open) camera.close();
    }
    async function useCamera() {
      if (nativeCamera || !navigator.mediaDevices?.getUserMedia || typeof camera.showModal !== 'function') {
        cameraInput.click();
        return;
      }
      const request = ++cameraRequest;
      try {
        const next = await navigator.mediaDevices.getUserMedia({video: {facingMode: {ideal: 'environment'}}, audio: false});
        if (request !== cameraRequest || view.hidden || document.hidden) {
          next.getTracks().forEach(track => track.stop());
          return;
        }
        stream = next;
        video.srcObject = next;
        take.disabled = true;
        camera.showModal();
      } catch {
        if (request !== cameraRequest) return;
        stopCamera();
        status('카메라를 열지 못했어요. 카메라 권한을 확인하거나 갤러리에서 사진을 선택해 주세요.');
      }
    }
    video.addEventListener('loadeddata', () => { take.disabled = !video.videoWidth; });
    close.addEventListener('click', stopCamera);
    camera.addEventListener('cancel', stopCamera);
    camera.addEventListener('close', () => { if (stream && !camera.open) stopCamera(); });
    take.addEventListener('click', async () => {
      if (!video.videoWidth) return;
      take.disabled = true;
      const request = cameraRequest;
      try {
        const blob = await jpeg(draw(video, video.videoWidth, video.videoHeight));
        if (request !== cameraRequest) return;
        stopCamera();
        await select([new File([blob], '촬영한 문제.jpg', {type: blob.type})]);
      } catch (error) { stopCamera(); status(error.message); }
    });
    document.addEventListener('visibilitychange', () => { if (document.hidden) stopCamera(); });
    view.closest('#study-screens').querySelectorAll('[data-open]').forEach(link => link.addEventListener('click', stopCamera));
    async function openFiles() {
      if (!enabled || locked || loading) return;
      stopCamera();
      if (!android || typeof window.showOpenFilePicker !== 'function') {
        files.click();
        return;
      }
      const current = revision;
      let handles;
      try { handles = await window.showOpenFilePicker({multiple: files.multiple}); }
      catch (error) {
        if (current === revision && error.name !== 'AbortError') files.click();
        return;
      }
      try {
        const selected = await Promise.all(handles.map(handle => handle.getFile()));
        if (current === revision) await select(selected);
      } catch {
        if (current === revision) status('파일을 읽지 못했어요. 다시 선택해 주세요.');
      }
    }
    for (const control of controls) control.addEventListener('click', () => {
      if (control.dataset.pick === 'camera') void useCamera();
      else if (control.dataset.pick === 'file') void openFiles();
      else {
        stopCamera();
        gallery.click();
      }
    });

    function clear() {
      attachment = null;
      preview.replaceChildren();
      preview.hidden = true;
      if (previewURL) URL.revokeObjectURL(previewURL);
      previewURL = null;
    }
    async function prepareFile(file) {
      if (file.type === 'text/plain' || /\.txt$/i.test(file.name)) {
        if (file.size > 12000) throw new Error('텍스트 파일은 12KB 이하로 선택해 주세요.');
        const text = (await file.text()).trim();
        if (!text || text.length > 3000) throw new Error('내용이 있는 3000자 이하의 텍스트 파일을 선택해 주세요.');
        return {file, sample: text.slice(0, 300), classify: options => post('/api/material', {text, headerOnly: true}, options),
          read: async (options, section, focus, opening) => opening || section || focus?.verifyMissing
            ? post('/api/material', {text, section, focus, classify: Boolean(section)}, options) : {text}};
      }
      if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) {
        if (file.size > pdfLimit) throw new Error('PDF는 10MB 이하로 선택해 주세요.');
        const pdf = file.slice(0, file.size, 'application/pdf');
        let prepared;
        const prepare = options => {
          if (!prepared) {
            const upload = pdf.size <= pdfPartSize ? dataURL(pdf).then(pdf => ({pdf})) : uploadPDF(pdf, post, options);
            const current = upload.catch(error => {
              if (prepared === current) prepared = null;
              throw error;
            });
            prepared = current;
          }
          return prepared;
        };
        return {
          file,
          async classify(options) {
            const {recognitionTicket: ticket, pdf} = await prepare(options);
            return post('/api/material', ticket ? {action: 'classify-pdf', ticket, headerOnly: true} : {pdf, headerOnly: true}, options);
          },
          async read(options, section, focus, inspect) {
            const {recognitionTicket: ticket, pdf} = await prepare(options);
            const request = {section, focus, inspect, classify: Boolean(section)};
            return post('/api/material', ticket ? {action: 'read-pdf', ticket, ...request} : {pdf, ...request}, options);
          },
          release() {
            const current = prepared;
            prepared = null;
            void current?.then(({recognitionTicket: ticket}) => ticket &&
              post('/api/material', {action: 'release-pdf', ticket})).catch(() => {});
          }
        };
      }
      if (!file.type.startsWith('image/') && !/\.(?:jpe?g|png|webp|heic|heif|gif|bmp|avif)$/i.test(file.name)) {
        throw new Error('PDF·텍스트·이미지 파일을 선택해 주세요.');
      }
      if (file.size > 12000000) throw new Error('사진은 12MB 이하로 선택해 주세요.');
      let original;
      const fullImage = () => original ??= imageData(file).catch(error => { original = null; throw error; });
      return {
        file, image: true,
        readKoreanColumns: (options, trySingleColumn = false) => koreanExamReading(file, post, options, trySingleColumn),
        classify: async options => post('/api/material', {image: await imageHeader(file).catch(fullImage), headerOnly: true}, options),
        async read(options, section, focus, inspect) {
          const enlarged = focus?.verifyMissing && focus.subject === '국어'
            ? await enlargedReading(file).catch(() => null) : null;
          return post('/api/material',
            {image: enlarged ?? await fullImage(), section, focus, inspect, classify: Boolean(section)}, options);
        }
      };
    }
    async function select(selected) {
      if (!selected.length || !enabled || locked || loading) return;
      const current = ++revision;
      loading = true;
      sync(); busy(true);
      try {
        const items = [];
        const failures = [];
        for (const file of selected) {
          try { items.push(await prepareFile(file)); }
          catch (error) { failures.push(selected.length === 1 ? error.message : file.name + ' · ' + error.message); }
          if (current !== revision) return;
        }
        loading = false;
        busy(false); sync();
        if (!items.length) { status(failures.join('\n')); return; }
        if (items.length > 1) {
          if (stageBatch?.(items)) {
            clear();
            if (failures.length) status(failures.join('\n'));
          } else status('자료 선택을 열지 못했어요. 첨부를 다시 선택해 주세요.');
          return;
        }
        const [item] = items;
        const {file} = item;
        if (stage?.(item)) {
          clear();
          if (failures.length) status(failures.join('\n'));
          return;
        }
        clear();
        attachment = item;
        if (item.image) {
          const thumb = make('img'); thumb.src = previewURL = URL.createObjectURL(file);
          thumb.alt = '첨부한 자료 사진'; preview.append(thumb);
        }
        const remove = button('첨부 삭제');
        remove.addEventListener('click', () => { clear(); status(''); });
        preview.append(make('span', file.name), remove);
        preview.hidden = false;
        status(demo ? '자료를 선택했어요.' : '자료를 첨부했어요. 보내기를 눌러 주세요.');
      } catch (error) { if (current === revision) status(error.message); }
      finally {
        if (current === revision && loading) { loading = false; busy(false); sync(); }
      }
    }
    for (const input of [gallery, cameraInput, files]) input.addEventListener('change', () => {
      const selected = [...input.files];
      input.value = '';
      void select(selected);
    });
    view.addEventListener('paste', event => {
      const images = [...(event.clipboardData?.items ?? [])]
        .filter(item => item.kind === 'file' && item.type.startsWith('image/')).map(item => item.getAsFile()).filter(Boolean);
      if (images.length && enabled && !loading && !locked) { event.preventDefault(); void select(images); }
    });
    sync();
    return {
      hasAttachment: () => Boolean(attachment),
      openFiles,
      enable(value) { enabled = value; sync(); },
      lock(value) { locked = value; sync(); },
      reset() { revision++; loading = false; locked = false; stopCamera(); clear(); busy(false); sync(); },
      async prepare(question, signal) {
        if (!attachment) return question;
        const current = revision, item = attachment;
        loading = true;
        busy(true); sync();
        status('첨부 자료를 읽고 있어요.');
        try {
          const {text} = await item.read({signal});
          if (current !== revision) return null;
          const combined = [question, text].filter(Boolean).join('\n\n');
          if (combined.length > 4000) throw new Error('첨부 내용과 설명을 합쳐 4000자 이내로 보내 주세요.');
          clear();
          return combined;
        } catch (error) {
          if (current === revision) status(error.message);
          return null;
        } finally {
          if (current === revision) { loading = false; busy(false); sync(); }
        }
      }
    };
  };

  document.addEventListener('DOMContentLoaded', () => {
    if (document.body.hasAttribute('data-live-app')) return;
    for (const mode of ['think', 'solve']) {
      const view = document.querySelector('#view-' + mode);
      if (!view?.querySelector('[data-pick]')) continue;
      const material = window.linkerMaterial(view, null, {
        status: value => { view.querySelector('.input-note').textContent = value; }, busy() {}, demo: true
      });
      view.querySelector('.new-question').addEventListener('click', () => material.reset());
    }
  });
})();
