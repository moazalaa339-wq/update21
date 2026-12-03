/* Hawa Engine — شريط التحديث في شاشة اختيار الوضع.
 * بيعرض حالة التحديث اللي جاية من updater.js عن طريق window.hawaDesktop.updater.
 * لو الصفحة اتفتحت من المتصفح مش من البرنامج، الملف بيخرج من غير ما يعمل حاجة.
 */
(function () {
  'use strict';
  var api = window.hawaDesktop && window.hawaDesktop.updater;
  if (!api) return;

  var css = [
    '#hawaUpd{position:fixed;left:50%;bottom:52px;transform:translate(-50%,24px);opacity:0;pointer-events:none;',
    'z-index:2147483000;width:min(560px,92vw);background:#14101a;border:1px solid rgba(255,190,61,.55);',
    'border-radius:14px;padding:12px 14px;box-shadow:0 12px 32px rgba(0,0,0,.55);color:#f4efe4;',
    'font:14px/1.6 Cairo,Tahoma,"Segoe UI",Arial,sans-serif;transition:opacity .25s ease,transform .25s ease}',
    '#hawaUpd.show{opacity:1;transform:translate(-50%,0);pointer-events:auto}',
    '#hawaUpd .hu-msg{margin-bottom:8px}',
    '#hawaUpd .hu-btns{display:flex;gap:8px;flex-wrap:wrap}',
    '#hawaUpd button,#hawaUpdChip{font:inherit;cursor:pointer;border-radius:9px;border:0}',
    '#hawaUpd button{padding:7px 14px;font-weight:700;background:#ffbe3d;color:#1c1005}',
    '#hawaUpd button.hu-sec{background:transparent;color:#f4efe4;border:1px solid rgba(255,214,150,.3);font-weight:600}',
    '#hawaUpdChip{position:fixed;left:12px;bottom:12px;z-index:2147483000;padding:4px 10px;font-size:12px;',
    'background:rgba(14,12,20,.8);color:#a199ae;border:1px solid rgba(255,214,150,.2)}',
    '#hawaUpdChip:hover{color:#f4efe4}',
    '#hawaUpdChip.hu-new{background:#ffbe3d;color:#1c1005;font-weight:700;border-color:#ffbe3d}'
  ].join('');

  var style = document.createElement('style');
  style.textContent = css;
  document.head.appendChild(style);

  var box = document.createElement('div');
  box.id = 'hawaUpd';
  box.setAttribute('role', 'status');
  box.innerHTML = '<div class="hu-msg"></div><div class="hu-btns"></div>';
  document.body.appendChild(box);

  var chip = document.createElement('button');
  chip.id = 'hawaUpdChip';
  chip.type = 'button';
  chip.textContent = 'تحقق من التحديثات';
  document.body.appendChild(chip);

  var msgEl = box.querySelector('.hu-msg');
  var btnsEl = box.querySelector('.hu-btns');
  var dismissedVersion = '';
  var currentVersion = '';

  function button(label, onClick, secondary) {
    var b = document.createElement('button');
    b.type = 'button';
    b.textContent = label;
    if (secondary) b.className = 'hu-sec';
    b.addEventListener('click', onClick);
    return b;
  }

  function hide() { box.classList.remove('show'); }

  function shortText(t) {
    t = String(t || '');
    return t.length > 160 ? t.slice(0, 160) + '…' : t;
  }

  function render(s) {
    if (!s) return;
    if (s.currentVersion) currentVersion = s.currentVersion;
    chip.textContent = s.state === 'checking'
      ? 'جاري الفحص…'
      : s.state === 'available'
        ? '🔔 تحديث جديد' + (s.version ? ' v' + s.version : '') + ' · اضغط للتحديث'
        : (currentVersion ? 'v' + currentVersion + ' · تحقق من التحديثات' : 'تحقق من التحديثات');
    chip.classList.toggle('hu-new', s.state === 'available');

    // الفحص التلقائي ما يخفيش رسالة ظاهرة، بس الفحص اليدوي يظهر حالته
    if (s.state === 'checking' && !s.manual) return;

    var v = s.version ? ' v' + s.version : '';
    var show = false;
    msgEl.textContent = '';
    btnsEl.innerHTML = '';

    switch (s.state) {
      case 'available':
        if (dismissedVersion !== s.version) {
          show = true;
          msgEl.textContent = 'لقد ظهر تحديث جديد' + v + '، قم بالتحديث الآن للاستفادة بالمزايا الجديدة';
          btnsEl.appendChild(button('تحديث الآن', function () { api.download(); }));
          btnsEl.appendChild(button('لاحقاً', function () { dismissedVersion = s.version; hide(); }, true));
        }
        break;
      case 'downloading':
        show = true;
        msgEl.textContent = 'جاري تنزيل التحديث' + v + ' … ' + (s.percent || 0) + '%';
        break;
      case 'downloaded':
        show = true;
        msgEl.textContent = 'التحديث' + v + ' اتنزل. اقفل البرنامج وافتحه تاني بالإصدار الجديد.';
        btnsEl.appendChild(button('إعادة التشغيل والتحديث', function () { api.install(); }));
        btnsEl.appendChild(button('لاحقاً', hide, true));
        break;
      case 'checking':
        show = true;
        msgEl.textContent = 'جاري فحص التحديثات…';
        break;
      case 'not-available':
        if (s.manual) {
          show = true;
          msgEl.textContent = 'أنت على أحدث إصدار (v' + (s.currentVersion || currentVersion) + ').';
          btnsEl.appendChild(button('تمام', hide, true));
        }
        break;
      case 'error':
        if (s.manual) {
          show = true;
          msgEl.textContent = 'تعذر فحص التحديثات: ' + shortText(s.message);
          btnsEl.appendChild(button('تمام', hide, true));
        }
        break;
      case 'dev':
        if (s.manual) {
          show = true;
          msgEl.textContent = s.message || 'التحديث التلقائي مش شغال في وضع التطوير.';
          btnsEl.appendChild(button('تمام', hide, true));
        }
        break;
    }
    box.classList.toggle('show', show);
  }

  chip.addEventListener('click', function () { api.check(); });
  api.onStatus(render);
  api.getStatus().then(render).catch(function () {});
})();
