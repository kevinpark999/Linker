(() => {
  if (!document.body.hasAttribute('data-live-app') || !window.isSecureContext) return;
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js').catch(error => console.warn('Linker service worker', error));
  }

  const standalone = matchMedia('(display-mode: standalone)');
  if (standalone.matches || navigator.standalone) return;
  const root = document.getElementById('study-screens');
  const link = document.createElement('button');
  link.type = 'button';
  link.className = 'install-link';
  link.innerHTML = '<img src="linker-192.png" alt="" width="20" height="20">앱 설치';
  root.querySelector('#account-login .account-preview').replaceWith(link);
  const row = document.createElement('button');
  row.type = 'button';
  row.className = 'menu-row';
  row.textContent = 'Linker 앱 설치';
  root.querySelector('#view-menu').append(row);

  let pending;
  let help;
  function installed() {
    pending = null;
    link.remove();
    row.remove();
    help?.remove();
  }
  function showHelp() {
    if (!help) {
      help = document.createElement('dialog');
      help.id = 'install-help';
      help.setAttribute('aria-labelledby', 'install-title');
      help.innerHTML = '<img src="linker-192.png" width="48" height="48" alt="">' +
        '<h2 id="install-title">Linker 앱 설치</h2><p></p><button type="button">확인</button>';
      const apple = /iPhone|iPad|iPod/.test(navigator.userAgent) ||
        (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
      help.querySelector('p').textContent = apple
        ? 'Safari에서 이 페이지를 열고 공유 버튼을 누른 다음 ‘홈 화면에 추가’를 선택하세요.'
        : /Android/.test(navigator.userAgent)
          ? 'Chrome에서 이 페이지를 열고 오른쪽 위 ⋮ 메뉴에서 ‘앱 설치’ 또는 ‘홈 화면에 추가’ → ‘설치’를 선택하세요. 이미 설치했다면 앱 목록에서 Linker를 열어 주세요.'
          : 'Chrome 또는 Edge의 주소창에서 설치 아이콘을 눌러 주세요. 휴대폰에서는 브라우저 메뉴에서 ‘홈 화면에 추가’를 선택하세요.';
      help.querySelector('button').onclick = () => help.close();
      root.append(help);
    }
    help.showModal();
  }
  window.addEventListener('beforeinstallprompt', event => {
    event.preventDefault();
    pending = event;
  });
  window.addEventListener('appinstalled', installed, {once: true});
  standalone.addEventListener('change', () => { if (standalone.matches) installed(); });
  async function install() {
    if (!pending) return showHelp();
    const event = pending;
    pending = null;
    try {
      await event.prompt();
      if ((await event.userChoice).outcome === 'accepted') installed();
    } catch {
      showHelp();
    }
  }
  link.onclick = row.onclick = install;
})();
