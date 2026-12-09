/* ПРОТОТИП: окно записи на сайте. Открывается кнопкой «Записаться» на странице
   кружка или разового события; по ссылке с ?book=1 открывается сразу. */
(function(){
  "use strict";
  var direct = /[?&]book=1\b/.test(window.location.search);
  // локальный режим (всё в этом браузере) — если демо-база не подключена или явно ?demo=1
  var demo = /[?&]demo=1\b/.test(window.location.search) || !(window.KlubokBookingStore && window.KlubokBookingStore.configured());
  // Запись пока скрыта от посетителей: кнопка «Записаться» на сайте не видна.
  // Включить у себя: открыть любую страницу с ?booking=1 (запомнится в браузере), выключить — ?booking=0.
  var enabled = (function(){
    var q = /[?&]booking=(\d)/.exec(window.location.search);
    try{
      if(q) localStorage.setItem("klubok_booking_on", q[1] === "1" ? "1" : "");
      return !!(q ? q[1] === "1" : localStorage.getItem("klubok_booking_on")) || direct || demo || /\/booking\//.test(window.location.pathname);
    }catch(e){ return !!q && q[1] === "1" || direct || demo; }
  })();
  if(!enabled){
    var hide = document.createElement("style");
    hide.textContent = "[data-book]{display:none !important}";
    document.head.appendChild(hide);
  }
  var autoDone = false;
  var current = null, picked = 0, dates = [], overlay = null, options = {};

  function esc(s){
    return String(s == null ? "" : s).replace(/[&<>"']/g, function(c){
      return {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c];
    });
  }

  var CSS =
    '.kb-ov{position:fixed;inset:0;z-index:60;display:grid;place-items:center;padding:24px;background:rgba(32,30,29,.42);font-family:Figtree,system-ui,sans-serif;color:#201e1d}' +
    '.kb-card{width:100%;max-width:520px;max-height:90vh;overflow:auto;box-sizing:border-box;padding:28px 30px 30px;border-radius:24px;background:#fff;box-shadow:0 24px 56px rgba(32,30,29,.28);display:flex;flex-direction:column;gap:16px}' +
    '.kb-head{display:flex;align-items:flex-start;justify-content:space-between;gap:16px}' +
    '.kb-title{font-size:24px;font-weight:800;line-height:30px;color:#35312c;margin:0}' +
    '.kb-sub{font-size:14px;line-height:20px;color:#6d6357;margin:4px 0 0}' +
    '.kb-x{flex:none;width:40px;height:40px;border:none;border-radius:999px;background:#f1efe6;cursor:pointer;font-size:15px;color:#201e1d}' +
    '.kb-f{display:flex;flex-direction:column;gap:6px;min-width:0}' +
    '.kb-l{font-size:11px;font-weight:500;letter-spacing:.5px;text-transform:uppercase;color:#999}' +
    '.kb-card input:not([type=checkbox]),.kb-card textarea{width:100%;box-sizing:border-box;padding:10px 12px;border:1px solid #d9c9ab;border-radius:10px;font-family:inherit;font-size:16px;color:#201e1d;background:#fff}' +
    '.kb-row{display:grid;grid-template-columns:1fr 96px;gap:12px}' +
    '.kb-dates{display:grid;grid-template-columns:1fr 1fr;gap:8px}' +
    '.kb-date small{display:block;margin-top:2px;font-size:11px;font-weight:500;opacity:.75}' +
    '.kb-date[disabled]{opacity:.45;cursor:not-allowed}' +
    '.kb-date{padding:9px 6px;border:1px solid #d9c9ab;border-radius:14px;background:#fff;cursor:pointer;font-family:inherit;font-size:14px;font-weight:600;color:#201e1d}' +
    '.kb-date.on{background:var(--sel,#96d63e);border-color:var(--sel,#96d63e);color:#222}' +
    '.kb-consent{display:flex;gap:10px;align-items:flex-start;font-size:13px;line-height:18px;color:#6d6357;cursor:pointer}' +
    '.kb-btn{display:flex;justify-content:center;padding:14px 20px;border:none;border-radius:999px;background:var(--acc,#ff6032);color:var(--acc-ink,#fff6ec);font-family:inherit;font-size:16px;font-weight:700;cursor:pointer}' +
    '.kb-btn.sec{background:transparent;border:1px solid #d9c9ab;color:#201e1d;font-weight:600}' +
    '.kb-err{color:#d0432a;font-size:13px;min-height:16px;margin:-6px 0}' +
    '.kb-sum{border:1px solid #efe6d6;border-radius:16px;padding:14px 16px;font-size:14px;line-height:22px}' +
    '.kb-note{font-size:12px;color:#6d6357;text-align:center;margin:0}' +
    '.kb-ov.kb-side{place-items:stretch end;padding:0}' +
    '.kb-side .kb-card{max-width:500px;height:100%;max-height:none;border-radius:0;animation:kb-in .22s ease-out}' +
    '.kb-side form{flex:1 0 auto}.kb-side form .kb-btn[type=submit]{margin-top:auto}' +
    '@keyframes kb-in{from{transform:translateX(40px);opacity:0}to{transform:none;opacity:1}}' +
    '@media (max-width:600px){.kb-side .kb-card{height:100%;max-height:none;max-width:none;border-radius:0}}' +
    '@media (max-width:600px){.kb-ov:not(.kb-side){padding:0;place-items:end stretch}.kb-ov:not(.kb-side) .kb-card{max-width:none;max-height:94vh;border-radius:24px 24px 0 0}}' +
    '@media (max-width:600px){.kb-card{padding:22px 18px 26px}}';

  function close(){
    if(overlay){ overlay.remove(); overlay = null; }
    document.removeEventListener("keydown", onKey);
  }
  function onKey(e){ if(e.key === "Escape") close(); }

  function shell(title, sub, body){
    overlay.innerHTML = '<style>' + CSS + '</style><div class="kb-card" role="dialog" aria-modal="true">' +
      '<div class="kb-head"><div><p class="kb-title">' + title + '</p>' + (sub ? '<p class="kb-sub">' + sub + '</p>' : '') + '</div>' +
      '<button type="button" class="kb-x" data-close aria-label="Закрыть">✕</button></div>' + body + '</div>';
  }

  // opts: side — боковая панель; date — выбранный день; source — метка записи
  function open(ev, opts){
    var S = window.KlubokBookingStore;
    // не демо: сначала узнаём из базы, сколько мест занято
    if(demo) return openNow(ev, opts);
    S.connectPublic(ev.place).then(function(){ openNow(ev, opts); });
  }
  function openNow(ev, opts){
    options = opts || {};
    var S = window.KlubokBookingStore;
    close();
    current = ev; picked = 0;
    // две ближайшие даты; если пришли с конкретного дня — он первым
    dates = S.occurrences({ id: ev.id, date: ev.date, time: ev.time, wd: ev.wd, slots: ev.slots }, 24)
      .filter(function(o){ return S.isOpen(o.rowId, o.date, o.time); });
    if(options.date) dates = dates.filter(function(o){ return o.date >= options.date; });
    dates = dates.slice(0, 2);
    dates.forEach(function(o){ o.left = S.left(ev.place, o.rowId, o.date); });
    picked = dates.findIndex(function(o){ return o.left !== 0; });
    overlay = document.createElement("div");
    overlay.className = "kb-ov" + (options.side ? " kb-side" : "");
    overlay.addEventListener("click", function(e){ if(e.target === overlay || e.target.closest("[data-close]")) close(); });
    document.body.appendChild(overlay);
    document.addEventListener("keydown", onKey);

    if(!demo && !S.onlineOn()){
      shell("Онлайн-запись недоступна", esc(ev.title) + " · " + esc(ev.place), '<p class="kb-sub">Эта площадка пока не принимает запись через сайт. Свяжитесь с ней напрямую.</p><button type="button" class="kb-btn sec" data-close>Понятно</button>');
      return;
    }
    if(!dates.length){
      shell("Запись закрыта", esc(ev.title), '<p class="kb-sub">Запись на ближайшие даты уже закрыта.</p><button type="button" class="kb-btn sec" data-close>Понятно</button>');
      return;
    }

    if(picked < 0){
      shell("Мест нет", esc(ev.title) + " · " + esc(ev.place), '<p class="kb-sub">На ближайшие даты все места заняты.</p><button type="button" class="kb-btn sec" data-close>Понятно</button>');
      return;
    }
    var chips = dates.map(function(o, i){
      return '<button type="button" class="kb-date' + (i === picked ? " on" : "") + '" data-i="' + i + '"' + (o.left === 0 ? " disabled" : "") + '>' + esc(S.dateLabel(o.date)) + (o.time ? " · " + esc(o.time) : "") +
        (o.left === null ? "" : '<small>' + S.seats(o.left) + '</small>') + '</button>';
    }).join("");

    shell("Записаться", esc(ev.title) + " · " + esc(ev.place),
      '<form class="kb-f" style="gap:16px" novalidate>' +
        '<div class="kb-f"><span class="kb-l">' + (ev.date ? "Дата события" : "Выберите дату занятия") + '</span><div class="kb-dates">' + chips + '</div></div>' +
        '<div class="kb-row"><label class="kb-f"><span class="kb-l">Имя ребёнка</span><input name="child" autocomplete="off"></label>' +
          '<label class="kb-f"><span class="kb-l">Возраст</span><input name="age" type="number" min="0" max="18" inputmode="numeric"></label></div>' +
        '<label class="kb-f"><span class="kb-l">Ваше имя</span><input name="parent" autocomplete="name"></label>' +
        '<label class="kb-f"><span class="kb-l">Email — сюда придёт подтверждение</span><input name="email" type="email" autocomplete="email"></label>' +
        '<label class="kb-f"><span class="kb-l">Телефон</span><input name="phone" type="tel" autocomplete="tel" placeholder="+381…"></label>' +
        '<label class="kb-f"><span class="kb-l">Telegram (если нет телефона)</span><input name="tg" placeholder="@username"></label>' +
        '<label class="kb-f"><span class="kb-l">Комментарий (необязательно)</span><textarea name="comment" rows="2"></textarea></label>' +
        '<label class="kb-consent"><input type="checkbox" name="consent"><span>Согласен(на) передать эти данные площадке «' + esc(ev.place) + '» для записи</span></label>' +
        '<div class="kb-err" role="alert"></div>' +
        '<button type="submit" class="kb-btn">Отправить заявку</button>' +
        (demo ? '<p class="kb-note">Прототип: данные остаются только в этом браузере</p>' : '') +
      '</form>');

    var form = overlay.querySelector("form");
    form.addEventListener("click", function(e){
      var c = e.target.closest(".kb-date");
      if(!c) return;
      picked = +c.dataset.i;
      form.querySelectorAll(".kb-date").forEach(function(b){ b.classList.toggle("on", b === c); });
    });
    form.addEventListener("submit", function(e){
      e.preventDefault();
      var v = function(n){ return form.elements[n].value.trim(); };
      var err = form.querySelector(".kb-err");
      if(!v("child")) return void (err.textContent = "Укажите имя ребёнка");
      if(!v("age")) return void (err.textContent = "Укажите возраст ребёнка");
      if(!v("parent")) return void (err.textContent = "Укажите ваше имя");
      if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v("email"))) return void (err.textContent = "Укажите email: на него придёт подтверждение");
      if(!v("phone") && !v("tg")) return void (err.textContent = "Оставьте телефон или Telegram");
      if(!form.elements.consent.checked) return void (err.textContent = "Нужно согласие на передачу данных");
      var o = dates[picked];
      if(!S.isOpen(o.rowId, o.date, o.time)) return void (err.textContent = "Запись на это занятие уже закрыта");
      if(S.left(current.place, o.rowId, o.date) === 0) return void (err.textContent = "Места на эту дату только что закончились");
      var auto = S.settings(current.place).auto;
      var data = {
        eventId: o.rowId, title: current.title, place: current.place,
        date: o.date, time: o.time,
        child: v("child"), age: v("age"), parent: v("parent"), email: v("email"), phone: v("phone"), tg: v("tg"), comment: v("comment"),
        source: options.source || (direct ? "link" : "site"), status: auto ? "confirmed" : "new"
      };
      if(demo){
        var rec = S.add(data);
        S.notifyVenue(current.place, (auto ? "Новая запись: " : "Новая заявка: ") + rec.child,
          rec.title + ", " + S.dateLabel(o.date) + (o.time ? " · " + o.time : "") + ". " + [rec.parent, rec.phone, rec.tg, rec.email].filter(Boolean).join(", "));
        if(auto) S.confirmMail(rec);
        done(o, rec, auto);
        window.dispatchEvent(new Event("klubok-booked"));
        return;
      }
      var btn = form.querySelector("button[type=submit]");
      btn.disabled = true; err.textContent = "";
      S.createBooking(data).then(function(rec){
        done(o, rec, rec.status === "confirmed");
        window.dispatchEvent(new Event("klubok-booked"));
      }, function(ex){
        btn.disabled = false; err.textContent = ex.message;
      });
    });
  }

  function done(o, rec, auto){
    var S = window.KlubokBookingStore;
    shell(auto ? "Вы записаны" : "Заявка отправлена", demo ? (auto ? "Подтверждение отправлено на " + esc(rec.email) + "." : "Когда площадка подтвердит, письмо придёт на " + esc(rec.email) + ".") : (auto ? "Площадка ждёт вас." : "Площадка свяжется с вами по указанным контактам."),
      '<div class="kb-sum"><b>' + esc(current.title) + '</b><br>' + esc(S.dateLabel(o.date)) + (o.time ? " · " + esc(o.time) : "") + '<br>' + esc(current.place) + (current.address ? ", " + esc(current.address) : "") + '</div>' +
      '<button type="button" class="kb-btn" data-close>Готово</button>' +
      (demo ? '<p class="kb-note">Прототип: письма не уходят, их можно <a href="/demo/booking/mail.html" target="_blank">посмотреть здесь</a>.</p>' : ''));
  }

  window.KlubokBooking = {
    direct: direct,
    open: open,
    // вызывается страницей события при отрисовке; по ссылке ?book=1 открывает окно один раз
    autoOpen: function(ev){
      if(!direct || autoDone) return;
      autoDone = true;
      setTimeout(function(){ open(ev); }, 300);
    }
  };
})();
