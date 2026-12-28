/* 목동그린섬미술학원 · 예비고3 하이퍼 클래스 공지 — 라이트박스 */
(function () {
  var lb = document.getElementById('lb');
  if (!lb) return;
  var img = lb.querySelector('.lb-img');
  var cap = lb.querySelector('.lb-cap');
  var count = lb.querySelector('.lb-count');
  var btnClose = lb.querySelector('.lb-close');
  var btnPrev = lb.querySelector('.lb-prev');
  var btnNext = lb.querySelector('.lb-next');

  var group = [];
  var idx = 0;
  var lastFocus = null;

  function preload(i) {
    if (group.length < 2) return;
    var el = group[(i + group.length) % group.length];
    if (el && el.dataset.lb) new Image().src = el.dataset.lb;
  }

  function render() {
    var el = group[idx];
    if (!el) return;
    img.src = el.dataset.lb;
    img.alt = el.dataset.cap || '';
    cap.textContent = el.dataset.cap || '';
    count.textContent = group.length > 1 ? (idx + 1) + ' / ' + group.length : '';
    var multi = group.length > 1;
    btnPrev.hidden = !multi;
    btnNext.hidden = !multi;
    preload(idx + 1);
    preload(idx - 1);
  }

  function open(el) {
    var g = el.dataset.group || '';
    group = g
      ? Array.prototype.slice.call(document.querySelectorAll('[data-lb][data-group="' + g + '"]'))
      : [el];
    idx = Math.max(0, group.indexOf(el));
    lastFocus = el;
    render();
    lb.hidden = false;
    document.documentElement.style.overflow = 'hidden';
    document.body.style.overflow = 'hidden';
    try { btnClose.focus({ preventScroll: true }); } catch (e) { btnClose.focus(); }
  }

  function close() {
    lb.hidden = true;
    img.removeAttribute('src');
    document.documentElement.style.overflow = '';
    document.body.style.overflow = '';
    if (lastFocus && lastFocus.focus) {
      try { lastFocus.focus({ preventScroll: true }); } catch (e) {}
    }
  }

  function step(d) {
    if (group.length < 2) return;
    idx = (idx + d + group.length) % group.length;
    render();
  }

  Array.prototype.forEach.call(document.querySelectorAll('[data-lb]'), function (el) {
    el.addEventListener('click', function (e) {
      e.preventDefault();
      open(el);
    });
  });

  btnClose.addEventListener('click', close);
  btnPrev.addEventListener('click', function (e) { e.stopPropagation(); step(-1); });
  btnNext.addEventListener('click', function (e) { e.stopPropagation(); step(1); });

  lb.addEventListener('click', function (e) {
    if (e.target === lb || e.target.classList.contains('lb-stage')) close();
  });

  document.addEventListener('keydown', function (e) {
    if (lb.hidden) return;
    if (e.key === 'Escape') close();
    else if (e.key === 'ArrowLeft') step(-1);
    else if (e.key === 'ArrowRight') step(1);
  });

  var sx = 0, sy = 0, tracking = false;
  lb.addEventListener('touchstart', function (e) {
    var t = e.changedTouches[0];
    sx = t.clientX; sy = t.clientY; tracking = true;
  }, { passive: true });
  lb.addEventListener('touchend', function (e) {
    if (!tracking) return;
    tracking = false;
    var t = e.changedTouches[0];
    var dx = t.clientX - sx, dy = t.clientY - sy;
    if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy) * 1.4) step(dx < 0 ? 1 : -1);
  }, { passive: true });
})();
