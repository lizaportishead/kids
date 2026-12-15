/* Оболочка кабинета площадки: шапка площадки и разделы «Кружки» / «События». Данные приходят из index.html (боевая база Клубка). */
(function(){
  "use strict";
  var ctx, view = "clubs", themed = null, inited = false;
  var WD = ["Пн","Вт","Ср","Чт","Пт","Сб","Вс"];
  var MON = ["января","февраля","марта","апреля","мая","июня","июля","августа","сентября","октября","ноября","декабря"];
  function $(id){ return document.getElementById(id); }
  function esc(s){ return ctx.escapeHtml(s == null ? "" : s); }

  function years(a, b){ var n = b % 10, m = b % 100; return (a === b ? a : a + "–" + b) + (n === 1 && m !== 11 ? " год" : n >= 2 && n <= 4 && (m < 12 || m > 14) ? " года" : " лет"); }
  function dateLabel(iso){ var d = new Date(iso + "T00:00:00"); return d.getDate() + " " + MON[d.getMonth()] + ", " + WD[(d.getDay() + 6) % 7]; }
  function picture(e){
    var u = e.image || (e.category ? "data/images/placeholder-" + e.category + ".jpg" : "");
    return u ? '<img src="' + esc(ctx.imgSrc(u)) + '" alt="" onerror="this.remove()">' : "";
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
    $("vp-addr").href = "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent((v.address || "") + ", Белград");
    var link = function(href, label, paths){ return '<a href="' + esc(href) + '" target="_blank" rel="noopener" title="' + label + '">' + icon(paths) + label + '</a>'; };
    var full = function(u, base){ return /^https?:/.test(u) ? u : base + u.replace(/^@/, ""); };
    $("vp-contacts").innerHTML =
      (v.phone ? '<a class="phone" href="tel:' + esc(v.phone.replace(/[^+\d]/g, "")) + '">' + icon(ICON.phone) + esc(v.phone) + '</a>' : "") +
      (v.telegram ? link(full(v.telegram, "https://t.me/"), "Telegram", ICON.tg) : "") +
      (v.instagram ? link(full(v.instagram, "https://www.instagram.com/"), "Instagram", ICON.ig) : "") +
      (v.site ? link(full(v.site, "https://"), "Сайт", ICON.web) : "");
    if(themed !== v.logo){ themed = v.logo; if(v.logo && window.KlubokTheme) window.KlubokTheme.fromLogo(ctx.imgSrc(v.logo)); }
  }

  // строки расписания: «Вт, Чт 17:00 • 1 час», возраст — плашкой в первой строке (как на Клубке)
  function whenRows(e, age){
    var rows = [];
    if(e.type === "oneoff"){
      rows.push({ t:(e.date ? dateLabel(e.date) : "дата не выбрана") + (e.time ? " " + e.time : ""), dur:e.dur });
    } else {
      (e.schedule || []).forEach(function(s){
        var days = (s.wd || []).slice().sort(function(a,b){ return a - b; }).map(function(i){ return WD[i]; }).join(", ");
        rows.push({ t:'<b>' + days + '</b> ' + (s.time || ""), dur:s.dur, raw:true });
      });
    }
    if(!rows.length) rows.push({ t:"время не выбрано" });
    return rows.map(function(r, i){
      return '<div class="when-row"><span class="wt">' + (r.raw ? r.t : esc(r.t)) + '</span>' + (r.dur ? '<span class="dot">•</span><span class="dur">' + esc(r.dur) + '</span>' : '') +
        (i === 0 ? age : '') + '</div>';
    }).join("");
  }
  function card(e){
    var past = ctx.isPast(e);
    return '<article class="card' + (past ? " past" : "") + '" data-ev="' + esc(e.id) + '"><div class="pic">' + picture(e) + '</div>' +
      '<h3>' + esc(e.title) + '</h3>' +
      whenRows(e, '<span class="age">' + esc(years(e.age_min, e.age_max)) + '</span>') +
      (e.price ? '<p class="price">' + esc(e.price) + '</p>' : '') +
      (e.short || e.desc ? '<p class="about">' + esc(e.short || e.desc) + '</p>' : '') +
      '<div class="tools"><button type="button" class="edit" data-action="edit">Редактировать</button>' +
      '<button type="button" class="icon-btn del" data-action="delete" aria-label="Удалить" title="Удалить"><span class="material-symbols-outlined">delete</span></button></div></article>';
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

  function showView(name){
    view = name;
    $("clubs-view").hidden = name !== "clubs";
    $("oneoffs-view").hidden = name !== "oneoffs";
    document.querySelectorAll(".mainnav button").forEach(function(b){
      if(b.dataset.nav === name) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current");
    });
    window.scrollTo(0, 0);
  }
  function refresh(){ if(ctx){ renderHead(); renderCards(); } }

  function build(){
    var page = document.createElement("div");
    page.id = "vp";
    page.innerHTML =
      '<header class="top" id="vp-top"><div class="wrap"><div class="head">' +
        '<div class="logo" id="vp-logo"></div>' +
        '<div class="who"><h1 id="vp-name"></h1><div class="infoline"><a class="addr" id="vp-addr" target="_blank" rel="noopener"></a><div class="contacts" id="vp-contacts"></div></div></div>' +
        '<div class="side"><button type="button" class="editvenue" id="vp-edit">Редактировать</button></div>' +
      '</div></div></header>' +
      '<div class="wrap listpage" id="clubs-view">' +
        '<div class="bar"><h2 class="daytitle">Кружки <span class="total" id="clubs-total"></span></h2><button type="button" class="book" data-add="recurring">+ Добавить кружок</button></div>' +
        '<div class="cardlist" id="clubs-list"></div>' +
      '</div>' +
      '<div class="wrap listpage" id="oneoffs-view" hidden>' +
        '<div class="bar"><h2 class="daytitle">События <span class="total" id="oneoffs-total"></span></h2><button type="button" class="book" data-add="oneoff">+ Добавить событие</button></div>' +
        '<div class="cardlist" id="oneoffs-list"></div>' +
      '</div>';
    var holder = $("app-screen").querySelector(".container");
    holder.querySelector(".venue-card").hidden = true;
    $("events-view").hidden = true;
    holder.parentNode.insertBefore(page, holder);

    $("vp-edit").addEventListener("click", function(){ ctx.editVenue(); });
    page.querySelectorAll("[data-add]").forEach(function(b){ b.addEventListener("click", function(){ ctx.add(b.dataset.add); }); });
    var nav = document.createElement("nav");
    nav.className = "mainnav";
    nav.innerHTML = '<button type="button" data-nav="clubs" aria-current="page">Кружки</button><button type="button" data-nav="oneoffs">События</button>';
    var topbar = $("app-screen").querySelector(".topbar");
    topbar.insertBefore(nav, topbar.querySelector(".topbar-right"));
    nav.addEventListener("click", function(e){ var b = e.target.closest("[data-nav]"); if(b) showView(b.dataset.nav); });
    var cardClick = function(e){
      var c = e.target.closest(".card"); if(!c) return;
      var b = e.target.closest("[data-action]");
      var action = b ? b.dataset.action : "edit";
      if(action === "edit") ctx.edit(c.dataset.ev);
      if(action === "delete") ctx.remove(c.dataset.ev);
    };
    $("clubs-list").addEventListener("click", cardClick);
    $("oneoffs-list").addEventListener("click", cardClick);
  }

  function init(c){
    ctx = c;
    if(!inited){ inited = true; build(); }
    showView("clubs");
    refresh();
  }

  window.KlubokAdminShell = { init:init, refresh:refresh };
})();
