// Portfolio page: clicking anywhere on a case card opens that case's "한눈에 보기" summary in a dialog.
// Modified clicks and browsers without <dialog> keep the normal link.
(function () {
  if (typeof HTMLDialogElement !== 'function') return;
  var links = document.querySelectorAll('.post-content .step h3 a[href^="/portfolio/"]');
  if (!links.length) return;

  var dlg = document.createElement('dialog');
  dlg.className = 'case-preview';
  dlg.innerHTML =
    '<div class="cp-head"><h3></h3><button type="button" class="cp-close" aria-label="닫기">×</button></div>' +
    '<div class="cp-body post-content"></div>' +
    '<div class="cp-foot"><a>사례 페이지 전체 보기 →</a></div>';
  document.body.appendChild(dlg);
  var title = dlg.querySelector('h3');
  var body = dlg.querySelector('.cp-body');
  var full = dlg.querySelector('.cp-foot a');
  dlg.querySelector('.cp-close').addEventListener('click', function () { dlg.close(); });
  dlg.addEventListener('click', function (e) { if (e.target === dlg) dlg.close(); });

  var cache = {};
  function load(url) {
    if (!cache[url]) {
      cache[url] = fetch(url).then(function (r) {
        if (!r.ok) throw new Error(r.status);
        return r.text();
      }).then(function (html) {
        var doc = new DOMParser().parseFromString(html, 'text/html');
        var s = doc.querySelector('.summary');
        if (!s) throw new Error('no summary');
        s.querySelectorAll('a[href^="#"]').forEach(function (a) {
          a.setAttribute('href', url + a.getAttribute('href'));
        });
        return s.innerHTML;
      });
      cache[url].catch(function () { delete cache[url]; });
    }
    return cache[url];
  }

  function open(a) {
    var url = a.getAttribute('href');
    title.textContent = a.textContent;
    full.setAttribute('href', url);
    body.textContent = '불러오는 중…';
    dlg.showModal();
    load(url).then(function (h) { body.innerHTML = h; },
                   function () { window.location.href = url; });
  }

  links.forEach(function (a) {
    var card = a.closest('.step') || a;
    card.classList.add('cp-card');
    card.addEventListener('click', function (e) {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      var hit = e.target.closest('a');
      if (hit && hit !== a) return;               // other links in the card keep working
      if (!hit && String(window.getSelection())) return;  // let the reader select text
      e.preventDefault();
      open(a);
    });
  });
})();
