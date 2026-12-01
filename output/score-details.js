(() => {
  const root = document.getElementById('study-screens');
  const button = root.querySelector('#score-detail-toggle');
  const details = root.querySelector('#score-details');
  root.querySelector('#view-progress .metrics').after(details);
  button.addEventListener('click', () => {
    const open = button.getAttribute('aria-expanded') !== 'true';
    button.setAttribute('aria-expanded', String(open));
    details.hidden = !open;
    button.textContent = open ? '접기' : '상세';
  });
})();
