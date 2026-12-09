/* Записи в кабинете площадки. В демо-режиме (?demo=1) данные в браузере, после входа — в Supabase (см. store.js). */
(function(){
  "use strict";
  var SOURCES = { link:"По ссылке", site:"С сайта", instagram:"Instagram", telegram:"Telegram", phone:"Телефон", walkin:"Лично", pass:"Абонемент" };
  var STATUS = { new:"Новая", confirmed:"Подтверждена", came:"Пришли", noshow:"Не пришли", cancelled:"Отменена", burned:"Поздняя отмена", hold:"Ждём продления" };
  var ctx, S, routes = { e:{}, v:{} }, filter = "upcoming", eventFilter = "", editingId = null;
  function $(id){ return document.getElementById(id); }
  function esc(s){ return ctx.escapeHtml(s == null ? "" : s); }
  function today(){ return S.iso(new Date()); }

  function eventById(id){ return ctx.venue.events.find(function(e){ return e.id === id; }); }
  // запись хранит id строки расписания; в кабинете несколько строк — одна карточка
  function eventByRow(rowId){ return ctx.venue.events.find(function(e){ return e.rowIds.indexOf(rowId) !== -1; }); }
  function mine(){ return S.all().filter(function(b){ return b.place === ctx.venue.name; }); }
  function active(b){ return b.status === "new" || b.status === "confirmed"; }

  function dates(ev){
    var o = S.occurrences(ev.type === "oneoff" ? { date:ev.date, time:ev.time } : { slots:ev.schedule }, 8);
    var slotRow = function(x){
      if(ev.type === "oneoff") return ev.rowIds[0];
      var wd = (new Date(x.date + "T00:00:00").getDay() + 6) % 7;
      var i = ev.schedule.findIndex(function(s){ return s.time === x.time && s.wd.indexOf(wd) !== -1; });
      return ev.rowIds[i < 0 ? 0 : i];
    };
    return o.map(function(x){ x.rowId = slotRow(x); return x; });
  }

  function seed(){
    // примеры добавляются один раз, заявки, уже отправленные с сайта, остаются
    var flag = S.KEY + "_seeded_" + ctx.venue.name;
    if(localStorage.getItem(flag)) return;
    localStorage.setItem(flag, "1");
    var evs = ctx.venue.events.filter(function(e){ return dates(e).length; });
    var rec = evs.filter(function(e){ return e.type === "recurring"; });
    var one = evs.filter(function(e){ return e.type === "oneoff"; }).sort(function(a,b){ return a.date.localeCompare(b.date); });
    [[rec[0],"Миша",3,"Анна","link","new"],[rec[0],"Соня",4,"Ольга","instagram","confirmed"],
     [rec[1],"Лёва",3,"Дмитрий","phone","confirmed"],[one[0],"Ева",7,"Мария","link","new"],
     [one[0],"Тимур",9,"Алина","walkin","confirmed"]].forEach(function(r){
      if(!r[0]) return;
      var o = dates(r[0])[0];
      S.add({ eventId:o.rowId, title:r[0].title, place:ctx.venue.name, date:o.date, time:o.time,
        child:r[1], age:r[2], parent:r[3], phone:"+381 60 000 00 00", tg:"", comment:"", source:r[4], status:r[5] });
    });
  }

  function slotsOf(ev){
    var out = [];
    (ev.schedule || []).forEach(function(s, i){ (s.wd || []).forEach(function(d){ out.push({ rowId:ev.rowIds[i], wd:d, time:s.time || "" }); }); });
    return out.sort(function(a,b){ return a.wd - b.wd || a.time.localeCompare(b.time); });
  }

  function seedPasses(){
    var flag = S.KEY + "_passes_seeded_" + ctx.venue.name;
    if(localStorage.getItem(flag)) return;
    localStorage.setItem(flag, "1");
    var rec = ctx.venue.events.filter(function(e){ return e.type === "recurring" && dates(e).length; });
    [rec[0], rec[1]].forEach(function(e){ if(e) S.setPassTypes(e.rowIds, [{ n:4, price:5400 }, { n:8, price:9600 }]); });
    var d = new Date(); d.setDate(d.getDate() - 7);
    [["Миша", rec[0], 4, 5400, true], ["Лёва", rec[1], 4, 5400, false]].forEach(function(r){
      var ev = r[1]; if(!ev) return;
      var b = mine().find(function(x){ return x.child === r[0] && ev.rowIds.indexOf(x.eventId) !== -1; }); if(!b) return;
      S.issuePass({ place:ctx.venue.name, client:clientKey(b), contact:contactOf(b), slots:slotsOf(ev).filter(function(s, i){ return usualSlots(slotsOf(ev), [b])[i]; }), rowIds:ev.rowIds.slice(), title:ev.title, total:r[2], price:r[3], paid:r[4], from:S.iso(d) });
    });
  }
  // дни по умолчанию — те, на которые ребёнок уже записывался; иначе первый в расписании
  function usualSlots(slots, rows){
    var on = slots.map(function(s){
      return rows.some(function(b){ return b.eventId === s.rowId && b.time === s.time && (new Date(b.date + "T00:00:00").getDay() + 6) % 7 === s.wd; });
    });
    if(on.indexOf(true) === -1 && on.length) on[0] = true;
    return on;
  }
  function contactOf(c){
    var o = {};
    ["child","age","parent","email","phone","tg"].forEach(function(k){ o[k] = c[k] || ""; });
    return o;
  }

  function countFor(ev){
    return mine().filter(function(b){ return ev.rowIds.indexOf(b.eventId) !== -1 && b.date >= today() && active(b); }).length;
  }
  function publicUrl(rowId){
    return location.origin + (routes.e[rowId] ? "/" + routes.e[rowId] + "/" : "/event/" + encodeURIComponent(rowId) + "/") + "?book=1";
  }
  function copy(url){
    var fallback = function(){ window.prompt("Скопируйте ссылку", url); };
    if(!navigator.clipboard) return fallback();
    navigator.clipboard.writeText(url).then(function(){ ctx.toast("Ссылка скопирована"); }, fallback);
  }

  function venueUrl(){
    return location.origin + "/demo/booking/?v=" + encodeURIComponent(routes.v[ctx.venue.name] || ctx.venue.name);
  }

  function rowHtml(b){
    var btn = function(st, text, cls){ return '<button class="btn ' + cls + '" data-set="' + st + '">' + text + '</button>'; };
    var acts = "";
    if(b.status === "new") acts = btn("confirmed","Подтвердить","btn-primary") + btn("cancelled","Нет мест","btn-secondary");
    else if(b.status === "hold") acts = btn("release","Освободить место","btn-secondary");
    else if(b.status === "confirmed") acts = btn("came","Пришли","btn-secondary") + btn("noshow","Не пришли","btn-ghost") + btn("cancelled","Отменить","btn-ghost");
    var meta = [b.parent, b.phone, b.tg, b.email, SOURCES[b.source]].filter(Boolean).map(esc).join(" · ");
    return '<div class="book-row' + (!S.taken(b) ? " off" : "") + '" data-id="' + esc(b.id) + '">' +
      '<div class="book-main"><p class="book-name">' + esc(b.child) + (b.age ? ", " + esc(b.age) : "") +
      ' <span class="st st-' + b.status + '">' + STATUS[b.status] + '</span>' + (passFor(b) ? ' <span class="st st-pass">Абонемент · осталось ' + passFor(b).left + '</span>' + (passFor(b).paid ? '' : ' <span class="st st-unpaid">Не оплачен</span>') : '') + '</p>' +
      '<div class="book-meta">' + meta + (b.comment ? "<br>«" + esc(b.comment) + "»" : "") + '</div></div>' +
      '<div class="book-actions">' + acts + '</div></div>';
  }

  function render(){
    var all = mine();
    var sel = $("booking-event-filter");
    sel.innerHTML = '<option value="">Все занятия и события</option>' + ctx.venue.events.map(function(e){
      return '<option value="' + esc(e.id) + '">' + esc(e.title) + (e.date ? " · " + esc(S.dateLabel(e.date)) : "") + '</option>';
    }).join("");
    sel.value = eventFilter;

    var list = all.filter(function(b){
      if(eventFilter){ var ev = eventById(eventFilter); if(!ev || ev.rowIds.indexOf(b.eventId) === -1) return false; }
      if(filter === "new") return b.status === "new";
      return filter === "past" ? b.date < today() : b.date >= today();
    }).sort(function(a,b){
      var k = (a.date + a.time + a.title).localeCompare(b.date + b.time + b.title);
      return filter === "past" ? -k : k;
    });

    var groups = [], map = {};
    list.forEach(function(b){
      var key = b.date + "|" + b.time + "|" + b.eventId;
      if(!map[key]){ map[key] = { b:b, rows:[] }; groups.push(map[key]); }
      map[key].rows.push(b);
    });
    $("bookings-list").innerHTML = groups.length ? groups.map(function(g){
      var c = g.rows.filter(S.taken).length;
      var lim = S.limit(ctx.venue.name, g.b.eventId);
      return '<div class="event-group"><p class="session-head"><span>' + esc(S.dateLabel(g.b.date)) + ' · ' + esc(g.b.time) + ' — ' + esc(g.b.title) + '</span><span' + (lim && c >= lim ? ' class="full"' : '') + '>записано: ' + c + (lim ? ' из ' + lim : '') + '</span></p>' + g.rows.map(rowHtml).join("") + '</div>';
    }).join("") : '<div class="empty-state">Записей пока нет. Отправьте ссылку на запись или нажмите «+ Записать».</div>';
  }

  // онлайн-запись площадки: переключает только супер-админ, площадка видит статус
  function setVenueLink(){
    var a = $("open-venue-link"), u = venueUrl();
    a.href = u; a.textContent = u.replace(/^https?:\/\//, "");
  }

  function renderOnline(){
    var box = $("vp-online");
    if(!box) return;
    if(!ctx.live){ box.hidden = true; return; }
    var on = S.onlineOn();
    if(on && !ctx.canToggleOnline){ box.hidden = true; return; } // включена — ничего не показываем
    box.hidden = false;
    box.innerHTML = '<span class="onl ' + (on ? "on" : "off") + '">Онлайн-запись: ' + (on ? "включена" : "выключена") + '</span>' +
      (ctx.canToggleOnline ? '<button type="button" id="vp-online-btn">' + (on ? "Выключить" : "Включить") + '</button>' : "");
    var b = $("vp-online-btn");
    if(b) b.addEventListener("click", function(){ S.setOnline(!on); renderOnline(); ctx.toast(on ? "Онлайн-запись выключена" : "Онлайн-запись включена"); });
  }
  function refresh(){ render(); renderPage(); renderOnline(); renderBell(); }

  // ---------- расписание, кружки, события ----------
  var WD = ["Пн","Вт","Ср","Чт","Пт","Сб","Вс"];
  var WDFULL = ["Понедельник","Вторник","Среда","Четверг","Пятница","Суббота","Воскресенье"];
  var MON = ["января","февраля","марта","апреля","мая","июня","июля","августа","сентября","октября","ноября","декабря"];
  var confirmSession = null;
  var DAYS = 14, week = 0, selected = null, opened = {}, themed = null, view = "main";

  function date(iso){ return new Date(iso + "T00:00:00"); }
  function plus(n){ var d = new Date(); d.setDate(d.getDate() + n); return S.iso(d); }
  function wd(iso){ return (date(iso).getDay() + 6) % 7; }
  function dayNum(iso){ var d = date(iso); return d.getDate() + " " + MON[d.getMonth()]; }
  function years(a, b){ var n = b % 10, m = b % 100; return (a === b ? a : a + "–" + b) + (n === 1 && m !== 11 ? " год" : n >= 2 && n <= 4 && (m < 12 || m > 14) ? " года" : " лет"); }
  function picture(e){
    var u = e.image || (e.category ? "data/images/placeholder-" + e.category + ".jpg" : "");
    return u ? '<img src="' + esc(ctx.imgSrc(u)) + '" alt="" onerror="this.remove()">' : "";
  }

  // занятия на дату: строка расписания + кружок, к которому она относится
  function sessions(iso){
    var out = [];
    ctx.venue.events.forEach(function(e){
      if(e.type === "oneoff"){
        if(e.date === iso) out.push({ ev:e, rowId:e.rowIds[0], date:iso, time:e.time || "", dur:e.dur });
        return;
      }
      (e.schedule || []).forEach(function(s, i){
        if((s.wd || []).indexOf(wd(iso)) !== -1) out.push({ ev:e, rowId:e.rowIds[i], date:iso, time:s.time || "", dur:s.dur });
      });
    });
    return out.sort(function(a,b){ return a.time.localeCompare(b.time); });
  }
  function records(rowId, iso){
    return mine().filter(function(b){ return b.eventId === rowId && b.date === iso; });
  }
  function nearest(from){
    for(var i = 0; i < 70; i++){
      var d = date(from); d.setDate(d.getDate() + i);
      if(sessions(S.iso(d)).length) return S.iso(d);
    }
    return null;
  }

  function icon(paths){ return '<svg class="i" viewBox="0 0 24 24" aria-hidden="true">' + paths + '</svg>'; }
  var ICON = {
    pin:'<path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="2.6"/>',
    phone:'<path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.8 19.8 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.12 4.18 2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.13.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.34 1.85.57 2.81.7A2 2 0 0 1 22 16.92z"/>',
    tg:'<line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/>',
    ig:'<rect x="2" y="2" width="20" height="20" rx="5"/><path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z"/><line x1="17.5" y1="6.5" x2="17.51" y2="6.5"/>',
    web:'<circle cx="12" cy="12" r="10"/><path d="M2 12h20M12 2a15 15 0 0 1 0 20 15 15 0 0 1 0-20z"/>'
  };

  function renderHead(){
    var v = ctx.venue;
    $("topbar-venue-name").textContent = v.name;
    $("vp-logo").innerHTML = v.logo ? '<img src="' + esc(ctx.imgSrc(v.logo)) + '" alt="">' : esc(v.name.charAt(0));
    $("vp-name").textContent = v.name;
    $("vp-addr").innerHTML = v.address ? icon(ICON.pin) + '<span>' + esc(v.address) + '</span>' : "";
    $("vp-addr").href = "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(v.address + ", Белград");
    var link = function(href, label, paths){ return '<a href="' + esc(href) + '" target="_blank" rel="noopener" aria-label="' + label + '" title="' + label + '">' + icon(paths) + '</a>'; };
    var full = function(u, base){ return /^https?:/.test(u) ? u : base + u.replace(/^@/, ""); };
    $("vp-contacts").innerHTML =
      (v.phone ? '<a class="phone" href="tel:' + esc(v.phone.replace(/[^+\d]/g, "")) + '">' + icon(ICON.phone) + esc(v.phone) + '</a>' : "") +
      (v.telegram ? link(full(v.telegram, "https://t.me/"), "Telegram", ICON.tg) : "") +
      (v.instagram ? link(full(v.instagram, "https://www.instagram.com/"), "Instagram", ICON.ig) : "") +
      (v.site ? link(full(v.site, "https://"), "Сайт", ICON.web) : "");
    if(themed !== v.logo){ themed = v.logo; if(v.logo) window.KlubokTheme.fromLogo(ctx.imgSrc(v.logo)); }
    setVenueLink();
  }

  function renderStrip(){
    var html = "";
    for(var i = week * 7; i < week * 7 + DAYS; i++){
      var d = plus(i), cls = "day" + (wd(d) > 4 ? " we" : "") + (d === today() ? " today" : "") + (d === selected ? " on" : "") + (sessions(d).length ? "" : " none");
      html += '<button type="button" class="' + cls + '" data-d="' + d + '" aria-pressed="' + (d === selected) + '"><span class="wd">' + WD[wd(d)] + '</span><span class="num">' + ("0" + date(d).getDate()).slice(-2) + '</span></button>';
    }
    $("vp-days").innerHTML = html;
    $("vp-prev").disabled = week === 0;
    $("vp-next").disabled = week >= 8;
  }

  function renderList(){
    var list = sessions(selected);
    $("vp-daytitle").textContent = (selected === today() ? "Сегодня, " : WDFULL[wd(selected)] + ", ") + dayNum(selected);
    if(!list.length){
      $("vp-list").innerHTML = '<div class="empty"><img src="/demo/booking/empty.png" alt=""><p>В этот день занятий нет</p><button type="button" data-nearest>Показать ближайший день</button></div>';
      return;
    }
    $("vp-list").innerHTML = list.map(function(x){
      var e = x.ev, rows = records(x.rowId, x.date), key = x.rowId + "|" + x.date;
      var count = rows.filter(S.taken).length;
      var gone = S.isCancelled(x.rowId, x.date), ahead = S.hoursUntil(x.date, x.time) > 0;
      var fresh = rows.filter(function(b){ return b.status === "new"; }).length;
      var lim = S.limit(ctx.venue.name, x.rowId), open = !!opened[key];
      return '<div class="session" data-key="' + esc(key) + '" data-ev="' + esc(e.id) + '" data-row="' + esc(x.rowId) + '" data-time="' + esc(x.time) + '">' +
        '<article class="row"><span class="time">' + esc(x.time) + '</span><div class="thumb">' + picture(e) + '</div>' +
        '<div class="main"><h3>' + esc(e.title) + '</h3><div class="meta">' + (x.dur ? '<span>' + esc(x.dur) + '</span>' : '') +
        '<span class="age">' + esc(years(e.age_min, e.age_max)) + '</span>' + (e.type === "oneoff" ? '<span class="tag">Разовое событие</span>' : '') + (gone ? '<span class="st st-cancelled">Занятие отменено</span>' : '') +
        (e.price ? '<span>' + esc(e.price) + '</span>' : '') + '</div></div>' +
        '<button type="button" class="signed' + (lim && count >= lim ? " full" : "") + (count ? "" : " zero") + '" aria-expanded="' + open + '">' +
          '<span><b>' + count + (lim ? " из " + lim : "") + '</b> записано</span>' + (fresh ? '<em>новых: ' + fresh + '</em>' : '') + '<i>' + (open ? "▴" : "▾") + '</i></button>' +
        '<button type="button" class="plus" aria-label="Записать" title="Записать"' + (gone ? ' disabled' : '') + '>+</button></article>' +
        (open ? '<div class="people">' + (rows.length ? rows.map(rowHtml).join("") : '<p>Пока никто не записан.' + (gone ? '' : ' Нажмите «+», чтобы добавить.') + '</p>') +
          (!gone && ahead ? '<button type="button" class="cancel-session" data-cancel-session>' + (confirmSession === key ? "Точно отменить? Родители получат письма" : "Отменить это занятие") + '</button>' : '') + '</div>' : '') +
      '</div>';
    }).join("");
  }

  function when(e){
    if(e.type === "oneoff") return '<li><b>' + (e.date ? esc(S.dateLabel(e.date)) : "дата не выбрана") + '</b> ' + esc(e.time) + '</li>';
    var out = [];
    for(var i = 0; i < 7; i++){
      var t = (e.schedule || []).filter(function(s){ return s.wd.indexOf(i) !== -1; }).map(function(s){ return s.time; }).sort();
      if(t.length) out.push('<li><b>' + WD[i] + '</b> ' + esc(t.join(", ")) + '</li>');
    }
    return out.join("") || '<li>время не выбрано</li>';
  }
  function passLine(e){
    var types = S.passTypes(e.rowIds[0]), n = passHolders(e).length;
    if(!types.length && !n) return "";
    return '<div class="passline"><b>По абонементу: ' + plural(n, "человек", "человека", "человек") + '</b>' +
      (types.length ? '<span>' + types.map(function(t){ return lessons(t.n) + ' — ' + money(t.price); }).join(" · ") + '</span>' : '') + '</div>';
  }
  function card(e){
    var n = countFor(e), lim = S.limit(ctx.venue.name, e.rowIds[0]), past = ctx.isPast(e);
    var btn = function(action, label, glyph){ return '<button type="button" class="icon-btn' + (action === "delete" ? " del" : "") + '" data-action="' + action + '" aria-label="' + label + '" title="' + label + '"><span class="material-symbols-outlined">' + glyph + '</span></button>'; };
    return '<article class="card' + (past ? " past" : "") + '" data-ev="' + esc(e.id) + '"><div class="pic">' + picture(e) + '</div>' +
      '<h3>' + esc(e.title) + '</h3><div class="meta"><span class="age">' + esc(years(e.age_min, e.age_max)) + '</span><span class="seats">' + (lim ? "мест: " + lim : "без лимита") + '</span></div>' +
      '<ul class="when">' + when(e) + '</ul>' +
      (e.price ? '<p class="price">' + esc(e.price) + '</p>' : '') +
      passLine(e) +
      (e.short || e.desc ? '<p class="about">' + esc(e.short || e.desc) + '</p>' : '') +
      (n ? '<button type="button" class="records" data-action="records">Предстоящих записей: ' + n + '</button>' : '') +
      '<div class="tools"><button type="button" class="edit" data-action="edit">Редактировать</button>' +
      (past ? '' : btn("book", "Записать", "person_add") + btn("link", "Скопировать ссылку на запись", "link")) +
      btn("delete", "Удалить", "delete") + '</div></article>';
  }
  function renderCards(){
    var all = ctx.venue.events;
    var cards = function(list, empty){ return list.length ? '<div class="cards">' + list.map(card).join("") + '</div>' : '<div class="empty">' + empty + '</div>'; };
    var clubs = all.filter(function(e){ return e.type === "recurring"; });
    var one = all.filter(function(e){ return e.type === "oneoff"; }).sort(function(a,b){ return (a.date || "").localeCompare(b.date || ""); });
    var next = one.filter(function(e){ return !ctx.isPast(e); }), past = one.filter(ctx.isPast).reverse();
    $("clubs-total").textContent = clubs.length || "";
    $("clubs-list").innerHTML = cards(clubs, "Регулярных кружков пока нет.");
    $("oneoffs-total").textContent = next.length || "";
    $("oneoffs-list").innerHTML = cards(next, "Предстоящих событий пока нет.") +
      (past.length ? '<h2 class="section">Прошедшие</h2>' + cards(past) : '');
  }

  function renderPage(){
    renderHead(); renderStrip(); renderList(); renderCards(); renderClients();
    if(view === "client") renderClient();
    var n = mine().filter(function(b){ return b.status === "new"; }).length;
    $("vp-new").hidden = !n; $("vp-new").textContent = n;
  }

  // ---------- клиенты: все, кто когда-либо записывался ----------
  var clientQuery = "", clientId = null, passForm = false, confirmPass = null;
  function digits(v){ return String(v || "").replace(/\D/g, ""); }
  function clientKey(b){ return S.clientKey(b); }
  function plural(n, one, few, many){ var a = n % 10, b = n % 100; return n + " " + (a === 1 && b !== 11 ? one : a >= 2 && a <= 4 && (b < 12 || b > 14) ? few : many); }
  function lessons(n){ return plural(n, "занятие", "занятия", "занятий"); }
  function money(n){ return Number(n).toLocaleString("ru-RU") + " дин."; }
  // один клиент = ребёнок + контакт родителя; контакты берём из самой свежей записи
  function clients(){
    var map = {}, list = [];
    mine().filter(function(b){ return b.status !== "hold"; }).sort(function(a,b){ return (a.createdAt || "").localeCompare(b.createdAt || ""); }).forEach(function(b){
      var k = clientKey(b), c = map[k];
      if(!c){ c = map[k] = { key:k, rows:[] }; list.push(c); }
      ["child","age","parent","email","phone","tg"].forEach(function(f){ if(b[f]) c[f] = b[f]; });
      c.rows.push(b);
    });
    return list.sort(function(a,b){ return String(a.child).localeCompare(String(b.child), "ru"); });
  }

  // ---------- абонементы ----------
  // прошедшее занятие списывается само; вручную отмечаются только пропуски и отмены
  function spent(b){ return b.status === "came" || b.status === "noshow" || b.status === "burned" || (b.status === "confirmed" && S.hoursUntil(b.date, b.time) <= 0); }
  function allPasses(){
    var records = mine();
    return S.passes().filter(function(p){ return p.place === ctx.venue.name; }).map(function(p){
      var own = records.filter(function(b){ return b.passId === p.id; }), used = own.filter(spent).length;
      return Object.assign({}, p, { used:used, left:Math.max(0, p.total - used), hold:own.find(function(b){ return b.status === "hold" && S.hoursUntil(b.date, b.time) > 0; }) });
    });
  }
  function sameEvent(p, ev){ return p.rowIds.some(function(id){ return ev.rowIds.indexOf(id) !== -1; }); }
  function passHolders(ev){
    return allPasses().filter(function(p){ return p.left > 0 && sameEvent(p, ev); })
      .map(function(p){ return p.client; }).filter(function(k, i, a){ return a.indexOf(k) === i; });
  }
  function passFor(b){
    return b.passId ? allPasses().find(function(p){ return p.id === b.passId; }) : null;
  }
  function passEvents(){
    return ctx.venue.events.filter(function(e){ return e.type === "recurring" && S.passTypes(e.rowIds[0]).length; });
  }

  function contactsHtml(c){
    var tg = c.tg ? '<a href="https://t.me/' + esc(c.tg.replace(/^(https?:\/\/t\.me\/|@)/, "")) + '" target="_blank" rel="noopener">' + esc(c.tg) + '</a>' : "";
    return [c.parent ? esc(c.parent) : "", c.email ? '<a href="mailto:' + esc(c.email) + '">' + esc(c.email) + '</a>' : "", c.phone ? '<a href="tel:' + esc(c.phone.replace(/[^+\d]/g, "")) + '">' + esc(c.phone) + '</a>' : "", tg].filter(Boolean).join(" · ");
  }
  function nextOf(c){
    return c.rows.filter(function(b){ return b.date >= today() && active(b); }).sort(function(a,b){ return (a.date + a.time).localeCompare(b.date + b.time); })[0];
  }
  function clientHtml(c, passList){
    var next = nextOf(c), contacts = contactsHtml(c);
    var live = passList.filter(function(p){ return p.client === c.key && p.left > 0; });
    return '<article class="client" data-key="' + esc(c.key) + '">' +
      '<div class="client-top"><span class="client-ava">' + esc(String(c.child || "?").charAt(0).toUpperCase()) + '</span>' +
      '<div class="client-main"><p class="client-name"><button type="button">' + esc(c.child) + (c.age ? ", " + esc(c.age) : "") + '</button></p>' +
        (contacts ? '<p class="client-meta">' + contacts + '</p>' : '') +
        live.map(function(p){ return '<p class="client-pass">Абонемент: ' + esc(p.title) + ' · осталось ' + p.left + ' из ' + p.total + '</p>'; }).join("") +
        (next ? '<p class="client-next">Ближайшее: ' + esc(S.dateLabel(next.date)) + ' · ' + esc(next.time) + '</p>' : '') + '</div>' +
      '<span class="client-count">' + plural(c.rows.length, "запись", "записи", "записей") + ' ›</span></div></article>';
  }
  function renderClients(){
    var all = clients(), q = clientQuery.trim().toLowerCase(), qd = digits(q), passList = allPasses();
    var list = all.filter(function(c){
      if(!q) return true;
      var text = [c.child, c.parent, c.tg].concat(c.rows.map(function(b){ return b.title; })).join(" ").toLowerCase();
      return text.indexOf(q) !== -1 || (qd.length > 2 && digits(c.phone).indexOf(qd) !== -1);
    });
    $("clients-total").textContent = all.length;
    $("clients-list").innerHTML = list.length ? list.map(function(c){ return clientHtml(c, passList); }).join("") : '<div class="empty">' + (all.length ? "Никого не нашлось" : "Пока никто не записывался") + '</div>';
  }

  // ---------- страница клиента ----------
  function currentClient(){ return clients().find(function(c){ return c.key === clientId; }); }
  function passCard(p){
    var on = p.left > 0;
    return '<article class="pass' + (on ? '' : ' done') + '"><div class="pass-main"><p class="pass-title">' + esc(p.title) + ' <span class="st ' + (on ? "st-came" : "st-noshow") + '">' + (on ? "Активен" : "Закончился") + '</span></p>' +
      '<p class="pass-meta">' + lessons(p.total) + ' · ' + money(p.price) + ' · с ' + esc(S.dateLabel(p.from)) + '</p>' +
      '<div class="pass-bar"><i style="width:' + Math.round(p.used / p.total * 100) + '%"></i></div>' +
      '<p class="pass-meta"><b>Осталось ' + p.left + ' из ' + p.total + '</b> · использовано ' + p.used + '</p>' +
      (p.hold ? '<p class="pass-meta">Место держится на ' + esc(S.dateLabel(p.hold.date)) + ' — ждём продления <button type="button" class="linkbtn" data-release="' + esc(p.id) + '">Освободить</button></p>' : '') +
      '<label class="pass-paid"><input type="checkbox" data-paid="' + esc(p.id) + '"' + (p.paid ? " checked" : "") + '> Оплачен</label></div>' +
      '<button type="button" class="pass-del" data-del="' + esc(p.id) + '">' + (confirmPass === p.id ? "Точно удалить?" : "Удалить") + '</button></article>';
  }
  function passFormHtml(){
    var evs = passEvents();
    if(!evs.length) return '<div class="pass-form"><p>Ни у одного кружка не включены абонементы. Откройте кружок в «Расписании», нажмите «Редактировать» и отметьте «Доступны абонементы».</p><button type="button" class="outline" data-pass-cancel>Закрыть</button></div>';
    return '<div class="pass-form"><label>Кружок<select id="p-event">' + evs.map(function(e){ return '<option value="' + esc(e.id) + '">' + esc(e.title + " · " + years(e.age_min, e.age_max)) + '</option>'; }).join("") + '</select></label>' +
      '<label>Абонемент<select id="p-type"></select></label>' +
      '<fieldset class="pass-days" id="p-days"></fieldset>' +
      '<label>Действует с<input id="p-from" type="date" value="' + today() + '"></label>' +
      '<label class="pass-paid"><input type="checkbox" id="p-paid"> Уже оплачен</label>' +
      '<div id="p-preview"></div>' +
      '<div class="pass-actions"><button type="button" class="book" data-pass-save>Выдать</button><button type="button" class="outline" data-pass-cancel>Отмена</button></div></div>';
  }
  function fillPassTypes(){
    var ev = $("p-event") && eventById($("p-event").value); if(!ev) return;
    $("p-type").innerHTML = S.passTypes(ev.rowIds[0]).map(function(t, i){ return '<option value="' + i + '">' + lessons(t.n) + ' — ' + money(t.price) + '</option>'; }).join("");
    var c = currentClient(), usual = usualSlots(slotsOf(ev), c ? c.rows : []);
    $("p-days").innerHTML = '<legend>Дни занятий</legend>' + slotsOf(ev).map(function(s, i){
      return '<label><input type="checkbox" data-slot="' + i + '"' + (usual[i] ? " checked" : "") + '> ' + WD[s.wd] + ' ' + esc(s.time) + '</label>';
    }).join("");
  }
  // абонемент из формы; null — чего-то не хватает
  function draftPass(){
    var ev = $("p-event") && eventById($("p-event").value), t = ev && S.passTypes(ev.rowIds[0])[Number($("p-type").value)], c = currentClient();
    if(!t || !c || !$("p-from").value) return null;
    var all = slotsOf(ev);
    var slots = Array.prototype.filter.call($("p-days").querySelectorAll("input"), function(i){ return i.checked; }).map(function(i){ return all[+i.getAttribute("data-slot")]; });
    if(!slots.length) return null;
    return { place:ctx.venue.name, client:clientId, contact:contactOf(c), slots:slots, rowIds:ev.rowIds.slice(), title:ev.title, total:t.n, price:t.price, from:$("p-from").value, paid:$("p-paid").checked };
  }
  function renderPreview(){
    if(!$("p-preview")) return;
    var p = draftPass(), over = !!($("p-over") && $("p-over").checked);
    if(!p){ $("p-preview").innerHTML = '<p class="client-none">Выберите хотя бы один день.</p>'; return; }
    var plan = S.planPass(p, over), short = function(o){ return esc(S.dateLabel(o.date) + " · " + o.time); };
    $("p-preview").innerHTML = '<p class="pass-meta"><b>Займём места:</b> ' + plan.dates.map(short).join(", ") + '</p>' +
      (plan.full.length ? '<p class="pass-warn">Мест уже нет: ' + plan.full.slice(0, 5).map(short).join(", ") + (over ? ". Запишем сверх лимита." : ". Эти даты пропустим.") + '</p>' +
        '<label class="pass-paid"><input type="checkbox" id="p-over"' + (over ? " checked" : "") + '> Записать сверх лимита</label>' : '');
  }
  function renderClient(){
    var c = currentClient();
    if(!c){ $("client-body").innerHTML = '<div class="empty">Клиент не найден</div>'; return; }
    // перерисовка не должна сбрасывать выбранное в форме
    var keep = $("p-event") ? [$("p-event").value, $("p-type").value, $("p-from").value, $("p-paid").checked,
      Array.prototype.map.call($("p-days").querySelectorAll("input"), function(i){ return i.checked; })] : null;
    var list = allPasses().filter(function(p){ return p.client === c.key; }).sort(function(a,b){ return (b.left > 0) - (a.left > 0); });
    var history = c.rows.slice().sort(function(a,b){ return (b.date + b.time).localeCompare(a.date + a.time); }).map(function(b){
      return '<li><button type="button" data-booking="' + esc(b.id) + '"><span class="h-date">' + esc(S.dateLabel(b.date)) + ' · ' + esc(b.time) + '</span><span class="h-title">' + esc(b.title) + '</span><span class="st st-' + b.status + '">' + STATUS[b.status] + '</span></button></li>';
    }).join("");
    $("client-body").innerHTML =
      '<div class="client-head"><span class="client-ava">' + esc(String(c.child || "?").charAt(0).toUpperCase()) + '</span><div><h2 class="daytitle">' + esc(c.child) + (c.age ? ", " + esc(c.age) : "") + '</h2><p class="client-meta">' + contactsHtml(c) + '</p></div></div>' +
      '<div class="bar"><h3>Абонементы</h3>' + (passForm ? '' : '<button type="button" class="outline" data-pass-new>+ Выдать абонемент</button>') + '</div>' +
      (passForm ? passFormHtml() : '') +
      (list.length ? list.map(passCard).join("") : '<p class="client-none">Абонементов пока нет.</p>') +
      '<div class="bar"><h3>Записи</h3><button type="button" class="outline" data-client-book>+ Записать</button></div>' +
      '<ul class="client-history">' + history + '</ul>';
    if(passForm && $("p-event")){
      if(keep) $("p-event").value = keep[0];
      fillPassTypes();
      if(keep && keep[0] === $("p-event").value){
        $("p-type").value = keep[1]; $("p-from").value = keep[2]; $("p-paid").checked = keep[3];
        $("p-days").querySelectorAll("input").forEach(function(i, n){ if(n < keep[4].length) i.checked = keep[4][n]; });
      }
      renderPreview();
    }
  }
  function openClient(key){ clientId = key; passForm = false; confirmPass = null; $("client-body").innerHTML = ""; renderClient(); showView("client"); }
  function clientClick(e){
    if(e.target.closest("[data-pass-new]")){ passForm = true; return renderClient(); }
    if(e.target.closest("[data-pass-cancel]")){ passForm = false; return renderClient(); }
    if(e.target.closest("[data-pass-save]")){
      var draft = draftPass();
      if(!draft) return ctx.toast("Выберите абонемент, дни и дату");
      passForm = false; S.issuePass(draft, !!($("p-over") && $("p-over").checked)); refresh();
      return ctx.toast("Абонемент выдан, места заняты" + (draft.contact.email ? ". Письмо родителю — в «Настройках» → «Письма»" : ""));
    }
    var rel = e.target.closest("[data-release]");
    if(rel){ S.releaseHold(rel.getAttribute("data-release")); refresh(); return ctx.toast("Место освобождено"); }
    var del = e.target.closest("[data-del]");
    if(del){
      if(confirmPass !== del.dataset.del){ confirmPass = del.dataset.del; return renderClient(); }
      S.removePass(confirmPass);
      confirmPass = null; refresh(); return ctx.toast("Абонемент удалён, будущие места освобождены");
    }
    if(e.target.closest("[data-client-book]")){
      var c = currentClient(); openModal(null);
      ["child","age","parent","email","phone","tg"].forEach(function(k){ $("b-" + k).value = c[k] || ""; });
      return;
    }
    var rec = e.target.closest("[data-booking]");
    if(rec) openModal(null, mine().find(function(b){ return b.id === rec.dataset.booking; }));
  }

  var recordsFrom = "main", BACK = { main:"К расписанию", clubs:"К кружкам", oneoffs:"К событиям" };
  function showView(name, back){
    view = name;
    var schedule = name === "main" || name === "records";
    if(name === "records"){ recordsFrom = back || "main"; $("records-back").textContent = "‹ " + BACK[recordsFrom]; }
    $("vp").classList.toggle("records-open", name === "records");
    $("vp-top").hidden = !schedule;
    $("vp-main").hidden = name !== "main";
    $("vp-strip").hidden = name !== "main";
    $("bookings-view").hidden = name !== "records";
    $("clients-view").hidden = name !== "clients";
    $("client-view").hidden = name !== "client";
    $("settings-view").hidden = name !== "settings";
    $("clubs-view").hidden = name !== "clubs";
    $("oneoffs-view").hidden = name !== "oneoffs";
    var tab = name === "records" ? recordsFrom : name === "client" ? "clients" : name;
    document.querySelectorAll(".mainnav button").forEach(function(b){
      if(b.dataset.nav === tab) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current");
    });
    window.scrollTo(0, 0);
  }
  function fillSettings(){
    var v = S.settings(ctx.venue.name);
    $("s-auto").checked = v.auto; $("s-email-on").checked = v.emailOn; $("s-email").value = v.email;
    $("s-tg-on").checked = v.tgOn; $("s-tg").value = v.tg; $("s-cancel").value = v.cancelHours; $("s-error").textContent = "";
  }
  function openClients(){ clientQuery = ""; $("clients-search").value = ""; renderClients(); showView("clients"); }

  function build(){
    var page = document.createElement("div");
    page.id = "vp";
    page.innerHTML =
      '<header class="top" id="vp-top"><div class="wrap"><div class="head">' +
        '<div class="logo" id="vp-logo"></div>' +
        '<div class="who"><h1 id="vp-name"></h1><a class="addr" id="vp-addr" target="_blank" rel="noopener"></a>' +
          '<div class="pagelinks"><a id="open-venue-link" target="_blank" rel="noopener" title="Открыть страницу записи"></a><button type="button" id="copy-venue-link" class="copyicon" title="Скопировать ссылку" aria-label="Скопировать ссылку"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/></svg></button></div><div class="onlinebar" id="vp-online" hidden></div></div>' +
        '<div class="side"><button type="button" class="editvenue" id="vp-edit">Редактировать</button><div class="contacts" id="vp-contacts"></div></div>' +
      '</div></div></header>' +
      '<div class="stripbar" id="vp-strip"><div class="wrap"><div class="strip">' +
        '<button type="button" class="arrow" id="vp-prev" aria-label="Раньше">‹</button><div class="days" id="vp-days"></div><button type="button" class="arrow" id="vp-next" aria-label="Позже">›</button>' +
      '</div></div></div>' +
      '<div class="wrap" id="vp-main">' +
        '<div class="bar"><h2 class="daytitle" id="vp-daytitle"></h2><button type="button" class="outline" id="vp-all">Все записи<span class="tab-count" id="vp-new" hidden></span></button></div>' +
        '<div id="vp-list"></div>' +
        '<div class="addbar"><button type="button" class="book" data-add="recurring">+ Добавить кружок</button><button type="button" class="book" data-add="oneoff">+ Добавить событие</button></div>' +
      '</div>' +
      '<div class="wrap listpage" id="clubs-view" hidden>' +
        '<div class="bar"><h2 class="daytitle">Кружки <span class="total" id="clubs-total"></span></h2><button type="button" class="book" data-add="recurring">+ Добавить кружок</button></div>' +
        '<div class="cardlist" id="clubs-list"></div>' +
      '</div>' +
      '<div class="wrap listpage" id="oneoffs-view" hidden>' +
        '<div class="bar"><h2 class="daytitle">События <span class="total" id="oneoffs-total"></span></h2><button type="button" class="book" data-add="oneoff">+ Добавить событие</button></div>' +
        '<div class="cardlist" id="oneoffs-list"></div>' +
      '</div>' +
      '<div class="wrap page" id="clients-view" hidden>' +
        '<h2 class="daytitle">Клиенты <span id="clients-total"></span></h2>' +
        '<input type="search" id="clients-search" placeholder="Имя, телефон или занятие" aria-label="Поиск по клиентам">' +
        '<div id="clients-list"></div>' +
      '</div>' +
      '<div class="wrap page" id="client-view" hidden><button type="button" class="back" id="client-back">‹ Все клиенты</button><div id="client-body"></div></div>' +
      '<div class="wrap page" id="settings-view" hidden><h2 class="daytitle">Настройки</h2>' +
        '<form class="settings" id="settings-form" novalidate>' +
          '<section><h3>Приём заявок</h3><label class="set-check"><input type="checkbox" id="s-auto"> Принимать автоматически, без подтверждения</label><p>Пока есть свободные места, родитель сразу получает письмо с подтверждением.</p></section>' +
          '<section><h3>Куда присылать заявки и отмены</h3>' +
            '<label class="set-check"><input type="checkbox" id="s-email-on"> На email</label><input type="email" id="s-email" placeholder="studio@example.com" aria-label="Email площадки">' +
            '<label class="set-check"><input type="checkbox" id="s-tg-on"> В Telegram</label><input type="text" id="s-tg" placeholder="@username или название чата" aria-label="Telegram площадки">' +
            '<p>Для Telegram в рабочей версии нужно будет один раз нажать Start у бота.</p></section>' +
          '<section><h3>Отмена родителем</h3><label class="set-num">Без списания занятия — не позже чем за<input type="number" id="s-cancel" min="0" max="336">часов</label></section>' +
          '<p class="pass-warn" id="s-error" role="alert"></p>' +
          '<div class="pass-actions"><button type="submit" class="book">Сохранить</button><a class="outline" href="/demo/booking/mail.html" target="_blank" rel="noopener">Письма и уведомления (демо)</a></div>' +
        '</form></div>';
    var holder = $("app-screen").querySelector(".container");
    holder.querySelector(".venue-card").hidden = true;
    $("events-view").hidden = true;
    holder.parentNode.insertBefore(page, holder);
    var inner = document.createElement("div");
    inner.className = "wrap";
    inner.appendChild($("bookings-view"));
    page.appendChild(inner);

    $("vp-edit").addEventListener("click", ctx.editVenue);
    page.querySelectorAll("[data-add]").forEach(function(b){ b.addEventListener("click", function(){ ctx.add(b.dataset.add); }); });
    $("vp-all").addEventListener("click", function(){ eventFilter = ""; filter = mine().some(function(b){ return b.status === "new"; }) ? "new" : "upcoming"; syncChips(); render(); showView("records"); });
    $("records-back").addEventListener("click", function(){ showView(recordsFrom); });
    $("copy-venue-link").addEventListener("click", function(){ copy(venueUrl()); });
    var nav = document.createElement("nav");
    nav.className = "mainnav";
    nav.innerHTML = '<button type="button" data-nav="main" aria-current="page">Расписание</button><button type="button" data-nav="clubs">Кружки</button><button type="button" data-nav="oneoffs">События</button><button type="button" data-nav="clients">Клиенты</button><button type="button" data-nav="settings">Настройки</button>';
    var topbar = $("app-screen").querySelector(".topbar");
    topbar.insertBefore(nav, topbar.querySelector(".topbar-right"));
    nav.addEventListener("click", function(e){
      var b = e.target.closest("[data-nav]"); if(!b) return;
      if(b.dataset.nav === "settings") fillSettings();
      if(b.dataset.nav === "clients") openClients(); else showView(b.dataset.nav);
    });
    $("settings-form").addEventListener("submit", function(e){
      e.preventDefault();
      var v = { auto:$("s-auto").checked, emailOn:$("s-email-on").checked, email:$("s-email").value.trim(), tgOn:$("s-tg-on").checked, tg:$("s-tg").value.trim(),
        cancelHours:Math.max(0, Math.floor(Number($("s-cancel").value) || 0)) };
      var error = v.emailOn && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.email) ? "Проверьте email" : v.tgOn && !v.tg ? "Укажите Telegram" : "";
      $("s-error").textContent = error;
      if(error) return;
      S.setSettings(ctx.venue.name, v); ctx.toast("Настройки сохранены");
    });
    $("client-back").addEventListener("click", openClients);
    $("client-body").addEventListener("click", clientClick);
    $("client-body").addEventListener("change", function(e){
      var paid = e.target.getAttribute("data-paid");
      if(paid){ S.savePasses(S.passes().map(function(p){ return p.id === paid ? Object.assign({}, p, { paid:e.target.checked }) : p; })); return refresh(); }
      if(e.target.id === "p-event") fillPassTypes();
      if(e.target.closest(".pass-form")) renderPreview();
    });
    $("clients-search").addEventListener("input", function(){ clientQuery = this.value; renderClients(); });
    $("clients-list").addEventListener("click", function(e){
      if(e.target.closest("a")) return;
      var c = e.target.closest(".client"); if(c) openClient(c.dataset.key);
    });
    $("vp-days").addEventListener("click", function(e){ var b = e.target.closest(".day"); if(b){ selected = b.dataset.d; renderPage(); } });
    $("vp-prev").addEventListener("click", function(){ week = Math.max(0, week - 1); selected = plus(week * 7); renderPage(); });
    $("vp-next").addEventListener("click", function(){ week = Math.min(8, week + 1); selected = plus(week * 7); renderPage(); });
    $("vp-list").addEventListener("click", function(e){
      if(e.target.closest("[data-nearest]")){
        var d = date(selected); d.setDate(d.getDate() + 1);
        var next = nearest(S.iso(d)) || nearest(today());
        if(next){ selected = next; week = Math.max(0, Math.min(8, Math.floor(Math.round((date(next) - date(today())) / 864e5) / 7) - 1)); renderPage(); }
        return;
      }
      var box = e.target.closest(".session"); if(!box) return;
      if(e.target.closest("[data-cancel-session]")){
        if(confirmSession !== box.dataset.key){ confirmSession = box.dataset.key; return renderList(); }
        confirmSession = null;
        var n = S.cancelSession(ctx.venue.name, box.dataset.row, selected); refresh();
        return ctx.toast("Занятие отменено, записей: " + n + ". Абонементы перенесены");
      }
      if(e.target.closest(".people")) return bookingClick(e);
      if(e.target.closest(".plus")) return openModal(box.dataset.ev, null, { date:selected, time:box.dataset.time, eventId:box.dataset.row });
      opened[box.dataset.key] = !opened[box.dataset.key];
      renderList();
    });
    var cardClick = function(e){
      var c = e.target.closest(".card"); if(!c) return;
      var ev = eventById(c.dataset.ev), b = e.target.closest("[data-action]");
      var action = b ? b.dataset.action : "edit";
      if(action === "edit") ctx.edit(ev.id);
      if(action === "delete") ctx.remove(ev.id);
      if(action === "book") openModal(ev.id);
      if(action === "link"){ var d = dates(ev)[0]; copy(publicUrl(d ? d.rowId : ev.rowIds[0])); }
      if(action === "records"){ eventFilter = ev.id; filter = "upcoming"; syncChips(); render(); showView("records", view); }
    };
    $("clubs-list").addEventListener("click", cardClick);
    $("oneoffs-list").addEventListener("click", cardClick);
  }

  // действия над записью — одинаковые в расписании и в списке всех записей
  function bookingClick(e){
    var row = e.target.closest(".book-row"); if(!row) return;
    var id = row.getAttribute("data-id"), set = e.target.closest("[data-set]");
    if(set){
      var to = set.dataset.set, before = S.find(id), msg = "";
      if(to === "confirmed") msg = S.confirm(id) ? "Подтверждено, письмо родителю отправлено (демо)" : "Подтверждено. Email не указан, письмо не отправлено";
      else if(to === "cancelled"){ var r = S.cancel(id, "venue"); msg = r && r.moved ? "Отменено, занятие перенесено на " + S.dateLabel(r.moved.date) : "Запись отменена"; }
      else if(to === "release"){ S.releaseHold(before.passId); msg = "Место освобождено"; }
      else S.update(id, { status:to });
      refresh();
      if(msg) ctx.toast(msg);
      return;
    }
    if(e.target.closest(".book-main")) openModal(null, mine().find(function(b){ return b.id === id; }));
  }

  function cancelFor(rowIds){
    mine().forEach(function(b){ if(rowIds.indexOf(b.eventId) !== -1 && b.date >= today() && (active(b) || b.status === "hold")) S.update(b.id, { status:"cancelled" }); });
  }

  function fillDates(current){
    var ev = eventById($("b-event").value);
    var opts = ev ? dates(ev) : [];
    if(current && !opts.some(function(o){ return o.date === current.date && o.rowId === current.eventId; }))
      opts.unshift({ date:current.date, time:current.time, rowId:current.eventId });
    $("b-date").innerHTML = opts.map(function(o){
      return '<option value="' + o.date + '|' + o.time + '|' + esc(o.rowId) + '">' + esc(S.dateLabel(o.date)) + ' · ' + esc(o.time) + '</option>';
    }).join("");
    if(current) $("b-date").value = current.date + "|" + current.time + "|" + current.eventId;
  }

  function openModal(eventId, booking, slot){
    editingId = booking ? booking.id : null;
    var evs = ctx.venue.events.filter(function(e){ return dates(e).length || (booking && e.rowIds.indexOf(booking.eventId) !== -1); });
    $("b-event").innerHTML = evs.map(function(e){
      return '<option value="' + esc(e.id) + '">' + esc(e.title) + (e.date ? " (разовое)" : "") + '</option>';
    }).join("");
    var ev = booking ? eventByRow(booking.eventId) : eventById(eventId);
    if(ev) $("b-event").value = ev.id;
    fillDates(booking || slot);
    ["child","age","parent","email","phone","tg","comment"].forEach(function(k){ $("b-" + k).value = booking ? booking[k] || "" : ""; });
    $("b-source").value = booking ? booking.source : "instagram";
    $("booking-modal-title").textContent = booking ? "Запись" : "Новая запись";
    $("booking-cancel-record").hidden = !booking || !S.taken(booking) || booking.status === "hold";
    $("booking-form-error").textContent = "";
    $("booking-modal-overlay").hidden = false;
  }
  function closeModal(){ $("booking-modal-overlay").hidden = true; }

  function save(){
    var err = $("booking-form-error"), ev = eventById($("b-event").value), d = $("b-date").value.split("|");
    if(!ev || d.length < 3){ err.textContent = "Выберите занятие и дату"; return; }
    if(!$("b-child").value.trim()){ err.textContent = "Укажите имя ребёнка"; return; }
    var data = { eventId:d[2], title:ev.title, place:ctx.venue.name, date:d[0], time:d[1], source:$("b-source").value };
    ["child","age","parent","email","phone","tg","comment"].forEach(function(k){ data[k] = $("b-" + k).value.trim(); });
    if(editingId){
      var before = mine().find(function(b){ return b.id === editingId; }), oldKey = clientKey(before);
      S.update(editingId, data);
      var newKey = clientKey(data);
      if(newKey !== oldKey && !mine().some(function(b){ return clientKey(b) === oldKey; })){
        S.savePasses(S.passes().map(function(p){ return p.place === ctx.venue.name && p.client === oldKey ? Object.assign({}, p, { client:newKey }) : p; }));
        if(clientId === oldKey) clientId = newKey;
      }
    }
    else { data.status = "confirmed"; S.confirmMail(S.add(data)); }
    var lim = S.limit(ctx.venue.name, data.eventId), over = lim && S.booked(data.eventId, data.date) > lim;
    closeModal();
    if(view === "main" && data.date >= today()) opened[data.eventId + "|" + data.date] = true;
    refresh();
    ctx.toast((editingId ? "Запись обновлена" : "Записали: " + data.child) + (over ? ". Внимание: мест больше лимита" : ""));
  }

  function syncChips(){
    document.querySelectorAll(".chip[data-filter]").forEach(function(c){ c.classList.toggle("active", c.dataset.filter === filter); });
  }


  // ---------- колокольчик: последние заявки ----------
  var BELL = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/></svg>';
  function seenKey(){ return S.KEY + "_seen_" + ctx.venue.name; }
  function seenAt(){ try{ return localStorage.getItem(seenKey()) || ""; }catch(e){ return ""; } }
  function latest(){
    return mine().filter(function(b){ return b.createdAt; }).sort(function(a, b){ return b.createdAt < a.createdAt ? -1 : 1; });
  }
  function unseen(){ var t = seenAt(); return latest().filter(function(b){ return b.createdAt > t && b.status !== "cancelled"; }); }
  function ago(iso){
    var m = Math.max(0, Math.round((Date.now() - new Date(iso)) / 6e4));
    if(m < 1) return "только что";
    if(m < 60) return m + " мин назад";
    var h = Math.round(m / 60); if(h < 24) return h + " ч назад";
    return Math.round(h / 24) + " дн назад";
  }
  function renderBell(){
    var n = unseen().length, dot = $("notif-n");
    if(!dot) return;
    dot.hidden = !n; dot.textContent = n > 9 ? "9+" : n;
    var panel = $("notif-panel");
    var list = latest().slice(0, 8);
    panel.innerHTML = '<div class="notif-head">Последние заявки</div>' + (list.length ? list.map(function(b){
      var fresh = b.createdAt > seenAt();
      return '<button type="button" class="notif-item' + (fresh ? " fresh" : "") + '" data-booking="' + esc(b.id) + '">' +
        '<span class="notif-top"><b>' + esc(b.child || "Без имени") + (b.age ? ", " + esc(b.age) : "") + '</b><span class="notif-ago">' + ago(b.createdAt) + '</span></span>' +
        '<span class="notif-sub">' + esc(b.title || "") + '</span>' +
        '<span class="notif-sub">' + esc(S.dateLabel(b.date)) + (b.time ? " · " + esc(b.time) : "") + ' · ' + esc(STATUS[b.status] || b.status) + '</span></button>';
    }).join("") : '<div class="notif-empty">Заявок пока нет</div>') +
      '<button type="button" class="notif-all" id="notif-all">Все записи</button>';
  }
  function setupBell(){
    var right = document.querySelector("#app-screen .topbar-right");
    if(!right || $("notif-btn")) return;
    var box = document.createElement("div");
    box.className = "notif";
    box.innerHTML = '<button type="button" class="notif-btn" id="notif-btn" aria-label="Заявки на запись" title="Заявки на запись">' + BELL + '<span class="notif-dot" id="notif-n" hidden></span></button><div class="notif-panel" id="notif-panel" hidden></div>';
    right.insertBefore(box, right.firstChild);
    function close(){ $("notif-panel").hidden = true; }
    $("notif-btn").addEventListener("click", function(e){
      e.stopPropagation();
      var p = $("notif-panel");
      if(!p.hidden){ close(); return; }
      renderBell(); p.hidden = false;
      try{ localStorage.setItem(seenKey(), new Date().toISOString()); }catch(x){}
      $("notif-n").hidden = true; // отметили прочитанными, подсветка в списке остаётся до закрытия
    });
    $("notif-panel").addEventListener("click", function(e){
      e.stopPropagation();
      if(e.target.closest("#notif-all")){ close(); showView("records"); return; }
      var it = e.target.closest("[data-booking]");
      if(it){ close(); openModal(null, mine().find(function(b){ return b.id === it.dataset.booking; })); }
    });
    document.addEventListener("click", close);
    document.addEventListener("keydown", function(e){ if(e.key === "Escape") close(); });
  }
  // свежие заявки с сайта: опрос базы раз в 15 секунд
  function poll(){
    if(!ctx.live || !S.refreshRemote) return;
    setInterval(function(){
      if(document.hidden || !$("booking-modal-overlay").hidden) return;
      var before = unseen().length;
      S.refreshRemote().then(function(changed){
        if(!changed) return;
        refresh();
        if(unseen().length > before) ctx.toast("Новая заявка на запись");
      }).catch(function(){});
    }, 15000);
  }

  var inited = false;
  function init(c){
    ctx = c; S = window.KlubokBookingStore;
    if(inited){ selected = nearest(today()) || today(); refresh(); return; }
    inited = true;
    if(!ctx.live){ seed(); seedPasses(); }
    build();
    setupBell(); poll();
    selected = nearest(today()) || today();
    var banner = document.createElement("div");
    banner.className = "mock-banner";
    banner.innerHTML = 'Прототип записи: данные хранятся только в этом браузере<button type="button">Сбросить демо</button>';
    if(ctx.live){
      banner.innerHTML = 'Демо-стенд: данные тестовые, на настоящий Клубок не влияют. Можно создавать и удалять события и записи.<button type="button">Сбросить демо</button>';
    }
    $("app-screen").prepend(banner);
    banner.querySelector("button").addEventListener("click", async function(){
      if(ctx.live){
        if(!confirm("Вернуть демо-данные в исходное состояние? Ваши тестовые события и записи удалятся.")) return;
        try{ await ctx.reset(); location.reload(); }catch(e){ ctx.toast("Не удалось сбросить: " + (e.message || e)); }
        return;
      }
      [S.KEY, S.LKEY, S.OKEY, S.PKEY, S.SKEY, S.CKEY, S.XKEY, S.MKEY, S.KEY + "_seeded_" + ctx.venue.name, S.KEY + "_passes_seeded_" + ctx.venue.name, ctx.resetKey].forEach(function(k){ localStorage.removeItem(k); });
      location.reload();
    });
    fetch("/data/routes.json").then(function(r){ return r.json(); }).then(function(j){ routes = j; setVenueLink(); }).catch(function(){});
    document.querySelector(".filters").addEventListener("click", function(e){
      var c = e.target.closest(".chip"); if(!c) return;
      filter = c.dataset.filter; syncChips(); render();
    });
    $("booking-event-filter").addEventListener("change", function(){ eventFilter = this.value; render(); });
    $("bookings-list").addEventListener("click", bookingClick);
    $("add-booking-btn").addEventListener("click", function(){ openModal(eventFilter || null); });
    $("b-event").addEventListener("change", function(){ fillDates(null); });
    $("booking-save-btn").addEventListener("click", save);
    $("booking-form").addEventListener("submit", function(e){ e.preventDefault(); save(); });
    $("booking-cancel-record").addEventListener("click", function(){ var r = S.cancel(editingId, "venue"); closeModal(); refresh(); ctx.toast(r && r.moved ? "Отменено, занятие перенесено на " + S.dateLabel(r.moved.date) : "Запись отменена"); });
    $("booking-modal-close").addEventListener("click", closeModal);
    $("booking-close-btn").addEventListener("click", closeModal);
    $("booking-modal-overlay").addEventListener("click", function(e){ if(e.target === this) closeModal(); });
    // заявка с сайта в соседней вкладке появляется сразу
    window.addEventListener("storage", function(e){
      if(e.key !== S.KEY && e.key !== S.PKEY) return;
      var had = Number($("vp-new").hidden ? 0 : $("vp-new").textContent);
      refresh();
      if(Number($("vp-new").textContent) > had) ctx.toast("Новая заявка на запись");
    });
    refresh();
  }

  window.KlubokBookingsAdmin = { refresh:refresh, init:init, cancelFor:cancelFor };
})();
