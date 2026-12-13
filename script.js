/* Coffee Make Cozy — shared layout, menu, cart, WhatsApp checkout, feedback, EN/AR */
(() => {
  "use strict";

  /* ---------- Settings (edit here) ---------- */
  const WHATSAPP = "601129186169";           // +60 11-2918 6169
  const PHONE_DISPLAY = "+60 11-2918 6169";
  const EMAIL = "coffeemakecozy@gmail.com";
  const SOCIAL = {
    instagram: "https://www.instagram.com/coffeemakecozy",
    tiktok: "https://www.tiktok.com/@coffeemakecozy",
    threads: "https://www.threads.com/@coffeemakecozy",
  };
  const MAPS = "https://www.google.com/maps/search/?api=1&query=Mahallah+Zaid+bin+Harithah+Pagoh+Johor";
  // Opening hours, in minutes from the start of the business day.
  // Times after midnight are written as 24h + minutes (1am = 25 * 60).
  const OPEN_MIN = 17 * 60;                  // 5:00pm
  const CLOSE_MIN = 25 * 60;                 // 1:00am (next morning)
  const LAST_ORDER_MIN = 24 * 60 + 45;       // 12:45am
  const DAY_START = 5 * 60;                  // before 5am still counts as the previous night
  const SLOT_STEP = 30;                      // minutes between time slots
  const PREP_MIN = 20;                       // earliest slot from now
  const FREE_ITEM = "buttercreme";           // Buy 3 promo reward
  // Music to enjoy with your coffee (shown after ordering). Swap these for your own playlists any time.
  const PLAYLISTS = {
    en: { // Indonesian / Malay acoustic café songs
      spotify: "https://open.spotify.com/playlist/292W0wyPIZ8KYpHHMZZXsU",
      youtube: "https://www.youtube.com/results?search_query=lagu+akustik+cafe+santai+indonesia&sp=EgIQAw%253D%253D",
      ytmusic: "https://music.youtube.com/search?q=lagu+akustik+cafe+santai+indonesia",
      apple: "https://music.apple.com/my/search?term=lagu%20akustik%20cafe%20santai",
    },
    ar: { // Arabic café classics: Fairuz, Umm Kulthum
      spotify: "https://open.spotify.com/playlist/0yChWPdfabtege5yaF7vmC",
      youtube: "https://www.youtube.com/playlist?list=PLSdon9XRbJUnXxCC6D2uaBTPE9FsUoC9r",
      ytmusic: "https://music.youtube.com/search?q=fairuz+morning+coffee",
      apple: "https://music.apple.com/search?term=fairuz%20morning",
    },
  };
  const PROMO_EVERY = 3;
  // Google Sheet web app URL (see google-sheet/SETUP.md). Leave empty to switch saving off.
  const RECORDS_URL = "";

  const DRINKS = [
    { id: "buttercreme", name: "Iced Buttercreme Latte", price: 6, img: "assets/img/buttercreme-cup.jpg", signature: true,
      desc: { en: "Creamy and buttery with a gentle touch of espresso. Smooth, not bitter, so even non-coffee lovers enjoy it.", ar: "كريمي بنكهة الزبدة مع لمسة خفيفة من الإسبريسو. ناعم وغير مُرّ، يحبّه حتى من لا يشربون القهوة عادةً." } },
    { id: "caramel", name: "Iced Caramel Latte", price: 7, img: "assets/img/caramel-latte.jpg",
      desc: { en: "Espresso, milk and rich caramel over ice.", ar: "إسبريسو وحليب وكراميل غني فوق الثلج." } },
    { id: "spanish", name: "Iced Spanish Latte", price: 7, img: "assets/img/spanish-latte.jpg",
      desc: { en: "Espresso with sweetened condensed milk. Sweet and smooth.", ar: "إسبريسو مع الحليب المكثّف المحلّى. حلو وناعم." } },
    { id: "honey-cinnamon", name: "Iced Honey Cinnamon Latte", price: 10, img: "assets/img/honey-cinnamon-latte.jpg",
      desc: { en: "A honey drizzle and a dusting of cinnamon on soft foam.", ar: "رشّة من العسل وقليل من القرفة فوق رغوة ناعمة." } },
    { id: "dirty", name: "Iced Dirty Latte", price: 10, img: "assets/img/dirty-latte.jpg",
      desc: { en: "A hot espresso shot poured over cold milk. Bold and layered.", ar: "جرعة إسبريسو ساخنة تُسكب فوق حليب بارد. نكهة قوية وطبقات واضحة." } },
  ];

  const ADDONS = [
    { id: "shot", price: 4, name: { en: "Extra shot", ar: "جرعة إسبريسو إضافية" } },
    { id: "oat", price: 3, name: { en: "Oat milk", ar: "حليب الشوفان" } },
    { id: "syrup", price: 2, name: { en: "Syrup", ar: "شراب منكّه" } },
  ];

  const MODES = {
    pickup: { fee: 0, label: "Pickup at Mahallah Zaid bin Harithah" },
    d1: { fee: 1, label: "Delivery around Mahallah Zaid bin Harithah" },
    d3: { fee: 3, label: "Delivery within 3 km" },
  };

  const T = window.CMC_I18N;
  const B = window.CMC_BACKEND || { enabled: false };
  const DB = B.enabled;   // true once config.js has the Supabase details
  const LANGS = ["en", "ar"];

  /* ---------- Helpers ---------- */
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const rm = (n) => "RM" + (Number.isInteger(n) ? n : n.toFixed(2));
  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* ignore */ } },
  };
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  let lang = store.get("cmc-lang", (navigator.language || "").toLowerCase().startsWith("ar") ? "ar" : "en");
  if (!LANGS.includes(lang)) lang = "en";
  const t = (k) => T[lang][k] ?? T.en[k] ?? k;
  const en = (k) => T.en[k];
  const page = document.body.dataset.page || "home";

  // Malaysia time, whatever the visitor's device timezone
  function klNow() {
    const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kuala_Lumpur", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date());
    return +parts.find((p) => p.type === "hour").value * 60 + +parts.find((p) => p.type === "minute").value;
  }
  // Minutes since midnight, but 12am–5am count as the end of the previous night (e.g. 12:30am = 1470).
  const bizNow = () => { const n = klNow(); return n < DAY_START ? n + 1440 : n; };
  // Orders are only taken between opening and last orders (the database checks this too).
  const isOpen = () => { const n = bizNow(); return n >= OPEN_MIN && n <= LAST_ORDER_MIN; };
  // After midnight, the "next business day" (opening at 5pm) is today's date.
  const dayKey = (v) => (v === "tomorrow" && klNow() < DAY_START ? "today" : v);
  function fmtTime(min, L = lang) {
    min = ((min % 1440) + 1440) % 1440;
    const h = Math.floor(min / 60), m = min % 60, h12 = ((h + 11) % 12) + 1;
    const suf = T[L][h < 12 ? "am" : "pm"];
    return `${h12}:${String(m).padStart(2, "0")}${L === "ar" ? " " : ""}${suf}`;
  }

  /* ---------- Icons ---------- */
  const ICON = {
    instagram: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 2h10a5 5 0 0 1 5 5v10a5 5 0 0 1-5 5H7a5 5 0 0 1-5-5V7a5 5 0 0 1 5-5zm0 2a3 3 0 0 0-3 3v10a3 3 0 0 0 3 3h10a3 3 0 0 0 3-3V7a3 3 0 0 0-3-3H7zm5 3.5a4.5 4.5 0 1 1 0 9 4.5 4.5 0 0 1 0-9zm0 2a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5zm5.3-4a1.2 1.2 0 1 1 0 2.4 1.2 1.2 0 0 1 0-2.4z"/></svg>',
    tiktok: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M16.6 2c.4 2.3 1.9 3.9 4.4 4.1v3.2c-1.6.1-3-.4-4.4-1.3v6.2c0 4-3.3 6.8-7 6.2-2.9-.5-5-3.1-4.8-6.1.3-3.4 3.5-5.9 6.9-5.2v3.4c-1.5-.4-3.3.5-3.6 2.1-.3 1.5.8 3 2.4 3 1.6.1 2.8-1.1 2.8-2.7V2h3.3z"/></svg>',
    threads: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12.2 22C6.3 22 3 18.4 3 12S6.3 2 12.2 2c4.6 0 7.7 2.3 8.8 6.3l-2.3.6c-.8-2.9-3-4.5-6.5-4.5-4.4 0-6.8 2.7-6.8 7.6s2.4 7.6 6.8 7.6c3 0 5.4-1.4 5.4-3.6 0-1.2-.6-2.1-1.7-2.6-.3 2.6-1.9 4.1-4.4 4.1-2.3 0-3.9-1.4-3.9-3.4 0-2.2 1.9-3.6 4.8-3.6.6 0 1.2 0 1.7.1-.2-1.4-1-2.1-2.5-2.1-1.1 0-1.9.4-2.4 1.2l-1.9-1.2c.9-1.4 2.4-2.1 4.3-2.1 3 0 4.6 1.8 4.8 5 2.1.9 3.3 2.6 3.3 4.7 0 3.6-3.5 5.9-7.8 5.9zm-.4-8.6c-1.6 0-2.5.6-2.5 1.5 0 .8.7 1.3 1.7 1.3 1.4 0 2.2-.9 2.4-2.7-.5-.1-1-.1-1.6-.1z"/></svg>',
    whatsapp: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm5.3 14.1c-.2.6-1.3 1.2-1.8 1.2-.5.1-1 .2-3.3-.7-2.8-1.1-4.5-4-4.7-4.2-.1-.2-1.1-1.5-1.1-2.9s.7-2 1-2.3c.2-.3.5-.3.7-.3h.5c.2 0 .4 0 .6.5l.8 2c.1.2.1.4 0 .5l-.3.5-.4.4c-.1.2-.3.3-.1.6.2.3.8 1.3 1.7 2.1 1.2 1 2.1 1.3 2.4 1.5.3.1.5.1.6-.1l.9-1c.2-.3.4-.2.6-.1l1.9.9c.3.1.5.2.5.3.1.2.1.7-.1 1.3z"/></svg>',
    spotify: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm4.6 14.4a.6.6 0 0 1-.9.2c-2.4-1.5-5.3-1.8-8.8-1a.6.6 0 1 1-.3-1.2c3.8-.9 7.1-.5 9.8 1.1.3.2.4.6.2.9zm1.2-2.7a.8.8 0 0 1-1.1.3c-2.7-1.7-6.9-2.2-10.1-1.2a.8.8 0 1 1-.5-1.5c3.7-1.1 8.3-.6 11.4 1.3.4.2.5.7.3 1.1zm.1-2.8C14.7 9 9.4 8.8 6.3 9.7a.9.9 0 1 1-.5-1.8c3.5-1.1 9.4-.8 13.1 1.4a.9.9 0 0 1-.9 1.6z"/></svg>',
    youtube: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M23 7.2a3 3 0 0 0-2.1-2.1C19 4.6 12 4.6 12 4.6s-7 0-8.9.5A3 3 0 0 0 1 7.2 31 31 0 0 0 .5 12 31 31 0 0 0 1 16.8a3 3 0 0 0 2.1 2.1c1.9.5 8.9.5 8.9.5s7 0 8.9-.5a3 3 0 0 0 2.1-2.1 31 31 0 0 0 .5-4.8 31 31 0 0 0-.5-4.8zM9.7 15.1V8.9l5.8 3.1-5.8 3.1z"/></svg>',
    ytmusic: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm0 15.5a5.5 5.5 0 1 1 0-11 5.5 5.5 0 0 1 0 11zm0-10.2a4.7 4.7 0 1 0 0 9.4 4.7 4.7 0 0 0 0-9.4zM10 9.2l4.6 2.8L10 14.8V9.2z"/></svg>',
    apple: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M17.5 3.2v11.3a3 3 0 1 1-1.8-2.8V7.3l-7.2 1.6v7.6a3 3 0 1 1-1.8-2.8V6.1L17.5 3.2z"/></svg>',
    cup: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4h10l-1 3H8L7 4zm-1 5h12l-1.4 10.2A2 2 0 0 1 14.6 21H9.4a2 2 0 0 1-2-1.8L6 9z"/></svg>',
  };
  const socials = (cls) => `<nav class="social ${cls}" aria-label="Social">
      <a href="${SOCIAL.instagram}" target="_blank" rel="noopener" aria-label="Instagram @coffeemakecozy">${ICON.instagram}</a>
      <a href="${SOCIAL.tiktok}" target="_blank" rel="noopener" aria-label="TikTok @coffeemakecozy">${ICON.tiktok}</a>
      <a href="${SOCIAL.threads}" target="_blank" rel="noopener" aria-label="Threads @coffeemakecozy">${ICON.threads}</a>
    </nav>`;

  /* ---------- Shared layout (header, footer, cart, dialogs) ---------- */
  const NAV = [
    ["menu", "menu.html", "nav.menu"], ["promo", "promo.html", "nav.promo"], ["how", "how-to-order.html", "nav.how"],
    ["story", "our-story.html", "nav.story"], ["find", "find-us.html", "nav.find"],
  ];
  function renderLayout() {
    const top = $("#site-top"), bottom = $("#site-bottom");
    if (top) top.outerHTML = `
  <a class="skip-link" href="#main" data-i18n="skip">Skip to content</a>
  <div class="topbar">
    <div class="wrap topbar-inner">
      <p class="status" id="open-status"><span class="status-dot"></span><span id="open-status-text">Open daily, 5pm to 1am</span></p>
      <div class="topbar-right">
        ${socials("social-sm")}
        <div class="lang" role="group" data-i18n-aria="lang.label" aria-label="Language">
          <button type="button" data-lang="en" lang="en" aria-pressed="true">EN</button>
          <button type="button" data-lang="ar" lang="ar" aria-pressed="false">عربي</button>
        </div>
      </div>
    </div>
  </div>
  <header class="header">
    <div class="wrap header-inner">
      <a href="index.html" class="brand" aria-label="Coffee Make Cozy"><img src="assets/img/mark-green.png" alt="" width="96" height="42"></a>
      <nav class="nav" id="nav" aria-label="Main">
        ${NAV.map(([id, href, key]) => `<a href="${href}" data-i18n="${key}"${id === page ? ' aria-current="page"' : ""}>${esc(en(key))}</a>`).join("")}
      </nav>
      <div class="header-actions">
        <button type="button" class="cart-btn" id="cart-open" aria-haspopup="dialog">${ICON.cup}<span data-i18n="cart.button">Your order</span><span class="cart-count" id="cart-count" aria-live="polite">0</span></button>
        <button type="button" class="menu-toggle" id="menu-toggle" aria-expanded="false" aria-controls="nav"><span class="sr-only" data-i18n="nav.toggle">Open menu</span><span></span><span></span></button>
      </div>
    </div>
  </header>`;

    if (bottom) bottom.outerHTML = `
  <footer class="footer">
    <div class="wrap">
      <div class="footer-grid">
        <div class="footer-brand">
          <img src="assets/img/logo-cream.png" alt="Coffee Make Cozy" width="808" height="416" loading="lazy">
          <p data-i18n="footer.tagline">${esc(en("footer.tagline"))}</p>
          <h3 data-i18n="footer.follow">Follow us</h3>
          ${socials("social-lg")}
          <p class="handle" dir="ltr">@coffeemakecozy</p>
        </div>
        <div>
          <h3 data-i18n="footer.explore">Explore</h3>
          <ul>
            <li><a href="index.html" data-i18n="nav.home">Home</a></li>
            ${NAV.map(([, href, key]) => `<li><a href="${href}" data-i18n="${key}">${esc(en(key))}</a></li>`).join("")}
          </ul>
        </div>
        <div>
          <h3 data-i18n="footer.care">Customer care</h3>
          <ul>
            <li><a href="feedback.html" class="footer-strong" data-i18n="footer.feedback">Feedback form</a></li>
            <li><a href="https://wa.me/${WHATSAPP}" target="_blank" rel="noopener" data-i18n="footer.wa">WhatsApp us</a></li>
            <li><a href="mailto:${EMAIL}" data-i18n="footer.email">Email us</a></li>
            <li><a href="track.html" data-i18n="footer.track">Track your order</a></li>
            <li><a href="privacy.html" data-i18n="footer.privacy">Privacy policy</a></li>
          </ul>
        </div>
        <div>
          <h3 data-i18n="footer.visit">Visit us</h3>
          <ul class="footer-contact">
            <li><a href="${MAPS}" target="_blank" rel="noopener" data-i18n="addr">${esc(en("addr"))}</a></li>
            <li data-i18n="footer.hours">${esc(en("footer.hours"))}</li>
            <li><a href="https://wa.me/${WHATSAPP}" target="_blank" rel="noopener" dir="ltr">${PHONE_DISPLAY}</a></li>
            <li><a href="mailto:${EMAIL}" dir="ltr">${EMAIL}</a></li>
          </ul>
        </div>
      </div>
      <div class="footer-row">
        <p><bdi dir="ltr">© <span id="year"></span> Coffee Make Cozy.</bdi> <span data-i18n="footer.rights">All rights reserved.</span></p>
        <a href="privacy.html" data-i18n="footer.privacy">Privacy policy</a>
      </div>
    </div>
  </footer>

  <button type="button" class="fab" id="fab" hidden><span data-i18n="cart.view">View order</span><span class="fab-total" id="fab-total">RM0</span></button>

  <dialog class="sheet" id="item-dialog" aria-labelledby="item-title">
    <form method="dialog" class="sheet-body" id="item-form">
      <div class="sheet-head">
        <h2 id="item-title" dir="ltr">Drink</h2>
        <button type="button" class="icon-btn" data-close data-i18n-aria="close" aria-label="Close">×</button>
      </div>
      <p class="item-desc" id="item-desc"></p>
      <fieldset class="opts"><legend data-i18n="item.addons">Add-ons (optional)</legend><div id="item-addons"></div></fieldset>
      <div class="qty-row">
        <span data-i18n="item.qty">Quantity</span>
        <div class="qty"><button type="button" data-step="-1" aria-label="−">−</button><output id="item-qty">1</output><button type="button" data-step="1" aria-label="+">+</button></div>
      </div>
      <button type="submit" class="btn btn-primary btn-block" id="item-submit">Add to order</button>
    </form>
  </dialog>

  <dialog class="drawer" id="cart" aria-labelledby="cart-title">
    <div class="drawer-body">
      <div class="sheet-head">
        <h2 id="cart-title" data-i18n="cart.title">Your order</h2>
        <button type="button" class="icon-btn" data-close data-i18n-aria="close" aria-label="Close">×</button>
      </div>
      <div id="cart-empty" class="cart-empty">
        <p data-i18n="cart.empty">Your order is empty.</p>
        <a href="menu.html" class="btn btn-primary" data-i18n="cart.browse">Browse the menu</a>
      </div>
      <form id="checkout" novalidate>
        <ul class="cart-lines" id="cart-lines"></ul>
        <p class="promo-hint" id="promo-hint"></p>
        <p class="closed-note" id="closed-note" hidden></p>
        <fieldset class="opts">
          <legend data-i18n="co.how">Pickup or delivery</legend>
          <label class="choice"><input type="radio" name="mode" value="pickup" checked> <span><strong data-i18n="co.pickup">Pickup</strong><small data-i18n="addr">Mahallah Zaid bin Harithah</small></span><em>RM0</em></label>
          <label class="choice"><input type="radio" name="mode" value="d1"> <span><strong data-i18n="co.d1">Delivery around the mahallah</strong><small data-i18n="co.d1s">Around Mahallah Zaid bin Harithah</small></span><em>RM1</em></label>
          <label class="choice"><input type="radio" name="mode" value="d3"> <span><strong data-i18n="co.d3">Delivery within 3 km</strong><small data-i18n="co.d3s">Further? Ask us on WhatsApp first</small></span><em>RM3</em></label>
        </fieldset>
        <fieldset class="opts">
          <legend data-i18n="co.when">When</legend>
          <div class="field-row">
            <label><span data-i18n="co.day">Day</span><select name="day" id="day"></select></label>
            <label><span data-i18n="co.time">Time</span><select name="time" id="time"></select></label>
          </div>
        </fieldset>
        <fieldset class="opts">
          <legend data-i18n="co.details">Your details</legend>
          <label><span data-i18n="co.name">Name</span><input name="name" required autocomplete="name"></label>
          <label><span data-i18n="co.phone">Phone number</span><input name="phone" type="tel" required autocomplete="tel" inputmode="tel" dir="ltr" placeholder="01X-XXX XXXX"></label>
          <label id="address-field" hidden><span data-i18n="co.address">Delivery address</span><textarea name="address" rows="2" autocomplete="street-address"></textarea></label>
          <label><span data-i18n="co.notes">Notes (optional)</span><input name="notes" data-i18n-placeholder="co.notesPh" placeholder="Less ice, less sweet…"></label>
        </fieldset>
        <fieldset class="opts">
          <legend data-i18n="co.payment">Payment</legend>
          <label class="choice"><input type="radio" name="pay" value="cash" checked> <span><strong data-i18n="co.cash">Cash</strong><small data-i18n="co.cashS">Pay when you collect or when we deliver</small></span></label>
          <label class="choice"><input type="radio" name="pay" value="duitnow"> <span><strong>DuitNow QR</strong><small data-i18n="co.duitnowS">Scan with any banking or e-wallet app</small></span></label>
        </fieldset>
        <div class="pay-box" id="duitnow-box" hidden>
          <img class="qr" id="duitnow-qr" src="assets/img/duitnow-qr.png" alt="Coffee Make Cozy DuitNow QR code" width="220" height="220" loading="lazy">
          <a class="qr-save" id="duitnow-save" href="assets/img/duitnow-qr.png" download="CMC-DuitNow-QR.png" data-i18n="co.qrSave">Save QR to your phone</a>
          <p data-i18n="${DB ? "co.duitnowNoteDb" : "co.duitnowNote"}">Pay the total after we confirm your order on WhatsApp.</p>
          <p class="qr-missing" id="duitnow-missing" hidden data-i18n="co.duitnowMissing">We'll send our DuitNow QR on WhatsApp.</p>
          ${DB ? `<label class="proof-field"><span data-i18n="co.proof">Payment screenshot (optional)</span>
            <input type="file" name="proof" accept="image/jpeg,image/png,image/webp,image/heic">
            <small data-i18n="co.proofHint">Paid already? Upload your receipt. You can also upload it later on the order tracking page.</small></label>` : ""}
        </div>
        <dl class="totals">
          <div><dt data-i18n="co.subtotal">Drinks</dt><dd id="t-sub">RM0</dd></div>
          <div><dt data-i18n="co.fee">Delivery</dt><dd id="t-fee">RM0</dd></div>
          <div class="grand"><dt data-i18n="co.total">Total</dt><dd id="t-total">RM0</dd></div>
        </dl>
        <p class="form-error" id="form-error" role="alert"></p>
        ${DB
          ? `<button type="submit" class="btn btn-primary btn-block" id="co-submit"><span data-i18n="co.place">Place order</span></button>
        <p class="send-note" data-i18n="co.placeNote">We'll confirm your order shortly. You'll get an order number to track it.</p>`
          : `<button type="submit" class="btn btn-wa btn-block" id="co-submit">${ICON.whatsapp}<span data-i18n="co.send">Send order on WhatsApp</span></button>
        <p class="send-note"><span data-i18n="co.sendNote">Your order isn't confirmed until we reply on WhatsApp.</span> <span data-i18n="co.langNote"></span></p>`}
      </form>
      <div id="order-done" class="order-done" hidden>
        <div class="done-check" aria-hidden="true">✓</div>
        <h3 data-i18n="done.title">Order received!</h3>
        <p data-i18n="done.body">Thank you. We'll confirm it shortly. Keep your order number to check its status.</p>
        <p class="done-code" dir="ltr" id="done-code">CMC-000000</p>
        <p class="done-total"><span data-i18n="co.total">Total</span>: <b id="done-total" dir="ltr"></b></p>
        <a class="btn btn-primary btn-block" id="done-track" href="track.html" data-i18n="done.track">Track my order</a>
        <div class="done-links">
          <div class="notify-box" data-notify-box></div>
          <a class="quiet-link" id="done-wa" href="#" target="_blank" rel="noopener">💬 <span data-i18n="done.waShort">WhatsApp us</span></a>
        </div>
        <div class="music" data-music></div>
        <button type="button" class="link-btn" data-close data-i18n="done.close">Close</button>
      </div>
    </div>
  </dialog>

  <div class="toast" id="toast" role="status" aria-live="polite"></div>`;
  }
  renderLayout();

  /* ---------- Language ---------- */
  function applyLang() {
    const root = document.documentElement;
    root.lang = lang;
    root.dir = lang === "ar" ? "rtl" : "ltr";
    const titleKey = document.body.dataset.title;
    if (titleKey) document.title = t(titleKey);
    $$("[data-i18n]").forEach((el) => { const v = t(DB && el.dataset.i18nDb ? el.dataset.i18nDb : el.dataset.i18n); if (typeof v === "string") el.textContent = v; });
    $$("[data-i18n-placeholder]").forEach((el) => { el.placeholder = t(el.dataset.i18nPlaceholder); });
    $$("[data-i18n-aria]").forEach((el) => { el.setAttribute("aria-label", t(el.dataset.i18nAria)); });
    $$(".lang button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.lang === lang)));
    renderMenu();
    updateStatus();
    buildTimes();
    renderCart();
    document.dispatchEvent(new CustomEvent("cmc:lang", { detail: lang }));
  }
  $$(".lang button").forEach((b) => b.addEventListener("click", () => { lang = b.dataset.lang; store.set("cmc-lang", lang); applyLang(); }));

  /* ---------- Open status ---------- */
  let wasOpen = null;
  function updateStatus() {
    const now = bizNow(), open = isOpen();
    const el = $("#open-status"), txt = $("#open-status-text");
    el.classList.toggle("is-open", open);
    txt.textContent = now < OPEN_MIN ? t("closedEarly") : now <= LAST_ORDER_MIN ? t("openNow") : now < CLOSE_MIN ? t("lastOrderPassed") : t("closedLate");
    document.body.classList.toggle("ordering-closed", !open);
    const banner = $("#closed-banner");
    if (banner) { banner.hidden = open; banner.textContent = t("closed.banner"); }
    if (wasOpen !== null && wasOpen !== open) { renderMenu(); buildTimes(); renderCart(); }   // opened or closed while the page is open
    wasOpen = open;
  }

  /* ---------- Menu (menu page) ---------- */
  function renderMenu() {
    const list = $("#menu-list");
    if (list) list.innerHTML = DRINKS.map((d) => `
      <li class="menu-item${d.soldOut ? " is-sold-out" : ""}">
        <div class="menu-thumb">${d.img ? `<img src="${esc(d.img)}" alt="" loading="lazy">` : ICON.cup}</div>
        <div>
          <h3><span dir="ltr">${esc(d.name)}</span>${d.signature ? ` <span class="badge">${esc(t("menu.best"))}</span>` : ""}</h3>
          <p>${esc(d.desc[lang])}</p>
        </div>
        <span class="menu-price">${rm(d.price)}</span>
        ${d.soldOut
          ? `<button type="button" class="add-btn sold-out" disabled>${esc(t("menu.soldOut"))}</button>`
          : !isOpen() ? `<button type="button" class="add-btn later" data-add="${esc(d.id)}" aria-label="${esc(t("closed.btn"))}: ${esc(d.name)}">${esc(t("closed.btn"))}</button>`
          : `<button type="button" class="add-btn" data-add="${esc(d.id)}" aria-label="${esc(t("menu.add"))}: ${esc(d.name)}">${esc(t("menu.add"))}</button>`}
      </li>`).join("");
    renderMood();
    const addons = $("#addon-list");
    if (addons) addons.innerHTML = ADDONS.filter((a) => !a.soldOut).map((a) => `<li>${esc(a.name[lang])}<b dir="ltr">+${rm(a.price)}</b></li>`).join("");
  }

  /* ---------- "What's your mood today?" ---------- */
  // Each mood suggests drinks in order of preference (skips sold-out or hidden ones).
  const MOODS = [
    { id: "boost", emoji: "😴", picks: ["dirty", "caramel", "buttercreme"] },
    { id: "sweet", emoji: "🍬", picks: ["spanish", "caramel", "buttercreme"] },
    { id: "cozy", emoji: "🧸", picks: ["honey-cinnamon", "buttercreme", "spanish"] },
    { id: "treat", emoji: "✨", picks: ["buttercreme", "honey-cinnamon", "caramel"] },
    { id: "study", emoji: "📚", picks: ["caramel", "dirty", "spanish"], tip: "shot" },
    { id: "nocoffee", emoji: "🥛", picks: ["buttercreme", "honey-cinnamon", "spanish"] },
  ];
  let moodChosen = null;
  function renderMood() {
    const chips = $("#mood-chips"); if (!chips) return;
    chips.innerHTML = MOODS.map((m) => `<button type="button" class="mood-chip" data-mood="${m.id}" aria-pressed="${m.id === moodChosen}"><span aria-hidden="true">${m.emoji}</span> ${esc(t("mood." + m.id))}</button>`).join("");
    const box = $("#mood-result");
    const mood = MOODS.find((m) => m.id === moodChosen);
    if (!mood) { box.hidden = true; return; }
    const d = mood.picks.map((id) => DRINKS.find((x) => x.id === id && !x.soldOut)).find(Boolean) || DRINKS.find((x) => !x.soldOut);
    if (!d) { box.hidden = true; return; }
    const tipAddon = mood.tip && ADDONS.find((a) => a.id === mood.tip && !a.soldOut);
    box.innerHTML = `
      <div class="mood-photo">${d.img ? `<img src="${esc(d.img)}" alt="">` : ICON.cup}</div>
      <div class="mood-copy">
        <p class="mood-kicker">${esc(t("mood.pick"))}</p>
        <h3 dir="ltr">${esc(d.name)}</h3>
        <p class="mood-msg">${esc(t("moodmsg." + mood.id + (mood.picks[0] === d.id ? "" : "Alt")))}</p>
        ${tipAddon ? `<p class="mood-tip">💡 ${esc(t("mood.tipShot"))} <b dir="ltr">+${rm(tipAddon.price)}</b></p>` : ""}
        <div class="mood-buy"><span class="menu-price">${rm(d.price)}</span>
          <button type="button" class="btn btn-primary" data-add="${esc(d.id)}">${esc(t("menu.add"))}</button></div>
      </div>`;
    box.hidden = false;
  }
  document.addEventListener("click", (e) => {
    const chip = e.target.closest("[data-mood]"); if (!chip) return;
    moodChosen = moodChosen === chip.dataset.mood ? null : chip.dataset.mood;
    renderMood();
    if (moodChosen) {
      const box = $("#mood-result");
      box.classList.remove("pop"); void box.offsetWidth; box.classList.add("pop");
      if (box.getBoundingClientRect().bottom > innerHeight) box.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  });

  /* ---------- Item dialog ---------- */
  const itemDialog = $("#item-dialog");
  let current = null, qty = 1;
  document.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-add]");
    if (!btn) return;
    current = DRINKS.find((d) => d.id === btn.dataset.add);
    if (!current || current.soldOut) return;
    qty = 1;
    $("#item-title").textContent = current.name;
    $("#item-desc").textContent = current.desc[lang];
    $("#item-addons").innerHTML = ADDONS.filter((a) => !a.soldOut).map((a) => `
      <label class="choice"><input type="checkbox" name="addon" value="${a.id}"> <span><strong>${esc(a.name[lang])}</strong></span><em dir="ltr">+${rm(a.price)}</em></label>`).join("");
    updateItemBtn();
    itemDialog.showModal();
  });
  itemDialog.addEventListener("change", updateItemBtn);
  itemDialog.addEventListener("click", (e) => {
    const step = e.target.closest("[data-step]");
    if (step) { qty = Math.max(1, Math.min(20, qty + Number(step.dataset.step))); updateItemBtn(); }
    if (e.target.closest("[data-close]") || e.target === itemDialog) itemDialog.close();
  });
  const chosenAddons = () => $$("#item-addons input:checked").map((i) => i.value).sort();
  function unitPrice(drinkId, addons) {
    const d = DRINKS.find((x) => x.id === drinkId);
    return d.price + addons.reduce((s, id) => s + ADDONS.find((a) => a.id === id).price, 0);
  }
  function updateItemBtn() {
    $("#item-qty").textContent = qty;
    $("#item-submit").textContent = `${t("item.add")}  ${rm(unitPrice(current.id, chosenAddons()) * qty)}`;
  }
  $("#item-form").addEventListener("submit", (e) => {
    e.preventDefault();
    addToCart(current.id, chosenAddons(), qty);
    itemDialog.close();
    toast(t("added"));
  });

  /* ---------- Cart ---------- */
  let cart = store.get("cmc-cart", []).filter((l) => DRINKS.some((d) => d.id === l.id));
  const save = () => store.set("cmc-cart", cart);
  function addToCart(id, addons, n) {
    const key = id + "|" + addons.join(",");
    const line = cart.find((l) => l.key === key);
    if (line) line.qty = Math.min(50, line.qty + n);
    else cart.push({ key, id, addons, qty: n });
    save(); renderCart();
    const c = $("#cart-count"); c.classList.remove("bump"); void c.offsetWidth; c.classList.add("bump");
  }
  function totals() {
    const count = cart.reduce((s, l) => s + l.qty, 0);
    const sub = cart.reduce((s, l) => s + unitPrice(l.id, l.addons) * l.qty, 0);
    const free = Math.floor(count / PROMO_EVERY);
    const mode = $("#checkout").elements.mode.value || "pickup";
    const fee = count ? MODES[mode].fee : 0;
    return { count, sub, free, fee, total: sub + fee, mode };
  }
  const extrasOf = (l, L) => l.addons.map((id) => ADDONS.find((a) => a.id === id).name[L]);
  const nameOf = (l) => DRINKS.find((x) => x.id === l.id).name;
  function renderCart() {
    const { count, sub, free, fee, total } = totals();
    $("#cart-count").textContent = count;
    $("#fab").hidden = count === 0;
    document.body.classList.toggle("has-fab", count > 0);
    $("#fab-total").textContent = rm(total);
    const done = !$("#order-done").hidden, open = isOpen();
    const cn = $("#closed-note"); cn.hidden = open; cn.textContent = t("closed.cart");
    $("#cart-empty").hidden = count > 0 || done;
    $("#checkout").hidden = count === 0 || done;
    const freeName = DRINKS.find((d) => d.id === FREE_ITEM).name;
    $("#cart-lines").innerHTML = cart.map((l, i) => {
      const extras = extrasOf(l, lang);
      return `<li class="cart-line">
        <h3 dir="ltr">${esc(nameOf(l))}</h3>
        <span class="line-price">${rm(unitPrice(l.id, l.addons) * l.qty)}</span>
        ${extras.length ? `<small>+ ${esc(extras.join(lang === "ar" ? "، " : ", "))}</small>` : ""}
        <div class="line-controls">
          <div class="qty qty-sm">
            <button type="button" data-line="${i}" data-d="-1" aria-label="−">−</button>
            <output>${l.qty}</output>
            <button type="button" data-line="${i}" data-d="1" aria-label="+">+</button>
          </div>
          <button type="button" class="remove-btn" data-remove="${i}">${esc(t("remove"))}</button>
        </div>
      </li>`;
    }).join("") + (free ? `<li class="cart-line free"><h3><span dir="ltr">${free}× ${esc(freeName)}</span></h3><span class="line-price">${esc(t("freeTag"))}</span><small>${esc(t("freeLine"))}</small></li>` : "");
    const toNext = PROMO_EVERY - (count % PROMO_EVERY);
    $("#promo-hint").textContent = count === 0 ? "" : free ? t("hintGot")(free) + (toNext < PROMO_EVERY ? " " + t("hintNext")(toNext) : "") : t("hintMore")(toNext);
    $("#t-sub").textContent = rm(sub);
    $("#t-fee").textContent = rm(fee);
    $("#t-total").textContent = rm(total);
  }
  $("#cart-lines").addEventListener("click", (e) => {
    const step = e.target.closest("[data-line]"), rem = e.target.closest("[data-remove]");
    if (step) { const l = cart[+step.dataset.line]; l.qty += +step.dataset.d; if (l.qty < 1) cart.splice(+step.dataset.line, 1); }
    else if (rem) cart.splice(+rem.dataset.remove, 1);
    else return;
    save(); renderCart();
  });

  /* ---------- Cart drawer ---------- */
  const drawer = $("#cart");
  const openCart = () => { renderCart(); buildTimes(); drawer.showModal(); };
  $("#cart-open").addEventListener("click", openCart);
  $("#fab").addEventListener("click", openCart);
  $$("[data-open-cart]").forEach((b) => b.addEventListener("click", (e) => { e.preventDefault(); openCart(); }));
  drawer.addEventListener("click", (e) => { if (e.target === drawer || e.target.closest("[data-close]")) drawer.close(); });

  /* ---------- Checkout ---------- */
  const form = $("#checkout");
  form.addEventListener("change", (e) => {
    if (e.target.name === "mode") { $("#address-field").hidden = e.target.value === "pickup"; renderCart(); }
    if (e.target.name === "day") buildTimes(true);
    if (e.target.name === "pay") $("#duitnow-box").hidden = e.target.value !== "duitnow";
  });
  form.addEventListener("input", (e) => { if (e.target.classList.contains("invalid")) { e.target.classList.remove("invalid"); $("#form-error").textContent = ""; } });

  function buildTimes(keepDay) {
    const daySel = $("#day"), timeSel = $("#time");
    const now = bizNow();
    const prevDay = daySel.value, prevTime = timeSel.value;
    daySel.innerHTML = isOpen() ? `<option value="today">${esc(t(klNow() < DAY_START ? "tonight" : "today"))}</option>` : `<option value="later">${esc(t("laterToday"))}</option>`;
    if (keepDay !== false && [...daySel.options].some((o) => o.value === prevDay)) daySel.value = prevDay;
    const isToday = daySel.value === "today";
    const start = isToday ? Math.max(OPEN_MIN, Math.ceil((now + PREP_MIN) / SLOT_STEP) * SLOT_STEP) : OPEN_MIN;
    const opts = [];
    if (isToday && now >= OPEN_MIN) opts.push(`<option value="asap">${esc(t("asap"))}</option>`);
    for (let m = start; m <= CLOSE_MIN; m += SLOT_STEP) opts.push(`<option value="${m}">${fmtTime(m)}</option>`);
    timeSel.innerHTML = opts.join("");
    if ([...timeSel.options].some((o) => o.value === prevTime)) timeSel.value = prevTime;
  }

  // The order message is always written in English, so the CMC team can read every order.
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const f = form.elements;
    const { sub, free, fee, total, mode } = totals();
    const err = $("#form-error");
    $$(".invalid", form).forEach((x) => x.classList.remove("invalid"));
    const fail = (field, msg) => { if (field) { field.classList.add("invalid"); field.focus(); } err.textContent = msg; };
    if (!f.name.value.trim()) return fail(f.name, t("errName"));
    if (f.phone.value.replace(/\D/g, "").length < 9) return fail(f.phone, t("errPhone"));
    if (mode !== "pickup" && !f.address.value.trim()) return fail(f.address, t("errAddress"));
    if (!f.time.value) return fail(f.time, t("errTime"));
    err.textContent = "";
    if (!isOpen() && f.day.value !== "later") { buildTimes(false); return fail(f.time, t("closed.pick")); }
    if (DB) return placeOnSite(f, mode, fail);

    const day = f.day.value === "later" ? "SCHEDULED for today" : f.day.value === "today" && klNow() < DAY_START ? "Tonight" : dayKey(f.day.value) === "today" ? "Today" : "Tomorrow";
    const time = f.time.value === "asap" ? "As soon as possible" : fmtTime(+f.time.value, "en");
    const lines = cart.map((l) => {
      const extras = extrasOf(l, "en");
      return `• ${l.qty}x ${nameOf(l)}${extras.length ? ` (+ ${extras.join(", ")})` : ""} — ${rm(unitPrice(l.id, l.addons) * l.qty)}`;
    });
    if (free) lines.push(`• ${free}x ${DRINKS.find((d) => d.id === FREE_ITEM).name} — FREE (Buy 3 promo)`);
    const orderId = newOrderId();
    const msg = [
      `Hi CMC! I'd like to order (${orderId}):`, "", ...lines, "",
      `Drinks: ${rm(sub)}`, `Delivery: ${rm(fee)}`, `*Total: ${rm(total)}*`, "",
      `Order type: ${MODES[mode].label}`,
      `Time: ${day}, ${time}`,
      `Name: ${f.name.value.trim()}`,
      `Phone: ${f.phone.value.trim()}`,
      mode !== "pickup" ? `Address: ${f.address.value.trim()}` : null,
      f.notes.value.trim() ? `Notes: ${f.notes.value.trim()}` : null,
      `Payment: ${f.pay.value === "duitnow" ? "DuitNow QR (I'll send the receipt screenshot)" : "Cash"}`,
      lang === "ar" ? "Website language: Arabic" : null,
    ].filter((x) => x !== null).join("\n");

    store.set("cmc-details", { name: f.name.value, phone: f.phone.value, address: f.address.value });
    saveRecord({
      kind: "order", orderId, name: f.name.value.trim(), phone: f.phone.value.trim(),
      items: cart.map((l) => ({ name: nameOf(l), qty: l.qty, addons: extrasOf(l, "en"), price: unitPrice(l.id, l.addons) * l.qty })),
      free, type: MODES[mode].label, address: mode !== "pickup" ? f.address.value.trim() : "",
      when: `${day}, ${time}`, payment: f.pay.value === "duitnow" ? "DuitNow QR" : "Cash",
      subtotal: sub, fee, total, notes: f.notes.value.trim(), lang,
    });
    window.open(`https://wa.me/${WHATSAPP}?text=${encodeURIComponent(msg)}`, "_blank", "noopener");
    toast(t("sent"));
  });

  /* ---------- Orders saved on the website (Supabase) ---------- */
  async function placeOnSite(f, mode, fail) {
    const btn = $("#co-submit"), label = btn.querySelector("span");
    btn.disabled = true; label.textContent = t("co.placing");
    try {
      const file = f.proof && f.pay.value === "duitnow" ? f.proof.files[0] : null;
      const proofPath = file ? await B.uploadProof(file) : null;
      const day = f.day.value === "later" ? "SCHEDULED for today" : f.day.value === "today" && klNow() < DAY_START ? "Tonight" : dayKey(f.day.value) === "today" ? "Today" : "Tomorrow";
      const time = f.time.value === "asap" ? "As soon as possible" : fmtTime(+f.time.value, "en");
      const res = await B.placeOrder({
        name: f.name.value.trim(), phone: f.phone.value.trim(), mode,
        address: mode !== "pickup" ? f.address.value.trim() : "", pickup_time: `${day}, ${time}`,
        payment: f.pay.value, notes: f.notes.value.trim(), lang, proof_path: proofPath,
        scheduled: f.day.value === "later",
        items: cart.map((l) => ({ id: l.id, qty: l.qty, addons: l.addons })),
      });
      const last4 = f.phone.value.replace(/\D/g, "").slice(-4);
      const mine = store.get("cmc-orders", []);
      mine.unshift({ code: res.code, last4, at: Date.now() });
      store.set("cmc-orders", mine.slice(0, 10));
      store.set("cmc-details", { name: f.name.value, phone: f.phone.value, address: f.address.value });
      cart = []; save(); renderCart();
      B.staffCheck();
      showDone(res.code, last4, res.total);
    } catch (e2) {
      fail(null, t(e2.key || B.errKey(e2)));
    } finally {
      btn.disabled = false; label.textContent = t("co.place");
    }
  }
  function showDone(code, last4, total) {
    $("#checkout").hidden = true; $("#cart-empty").hidden = true;
    $("#done-code").textContent = code;
    $("#done-total").textContent = rm(Number(total));
    $("#done-track").href = `track.html?code=${encodeURIComponent(code)}&p=${encodeURIComponent(last4)}`;
    $("#done-wa").href = `https://wa.me/${WHATSAPP}?text=${encodeURIComponent(`Hi CMC! I just placed order ${code} on the website.`)}`;
    renderNotify($("#order-done [data-notify-box]"), code, last4);
    $("#order-done").hidden = false;
    $("#order-done").focus?.();
  }
  drawer.addEventListener("close", () => { if (!$("#order-done").hidden) { $("#order-done").hidden = true; renderCart(); } });

  const saved = store.get("cmc-details", null);
  if (saved) { form.elements.name.value = saved.name || ""; form.elements.phone.value = saved.phone || ""; form.elements.address.value = saved.address || ""; }

  const qr = $("#duitnow-qr");
  const qrMissing = () => { qr.hidden = true; $("#duitnow-save").hidden = true; $("#duitnow-missing").hidden = false; };
  qr.addEventListener("error", qrMissing);

  /* ---------- Feedback page ---------- */
  const fb = $("#feedback-form");
  if (fb) {
    const build = () => {
      const f = fb.elements;
      const typeLabel = { compliment: "Compliment", suggestion: "Suggestion", problem: "Problem with an order", other: "Other" }[f.type.value];
      const rating = f.rating.value ? `${f.rating.value}/5` : "Not given";
      return [
        "CMC feedback", "",
        `Type: ${typeLabel}`, `Rating: ${rating}`,
        f.fbname.value.trim() ? `Name: ${f.fbname.value.trim()}` : null,
        f.fbcontact.value.trim() ? `Contact: ${f.fbcontact.value.trim()}` : null,
        "", f.message.value.trim(),
      ].filter((x) => x !== null).join("\n");
    };
    const record = () => {
      const f = fb.elements;
      return {
        kind: "feedback",
        type: { compliment: "Compliment", suggestion: "Suggestion", problem: "Problem with an order", other: "Other" }[f.type.value],
        rating: f.rating.value || "", message: f.message.value.trim(), name: f.fbname.value.trim(), contact: f.fbcontact.value.trim(),
      };
    };
    const valid = () => {
      const m = fb.elements.message;
      if (m.value.trim()) { $("#fb-error").textContent = ""; m.classList.remove("invalid"); return true; }
      m.classList.add("invalid"); m.focus(); $("#fb-error").textContent = t("fb.err"); return false;
    };
    if (DB) {
      const sendBtn = fb.querySelector('button[type="submit"]');
      sendBtn.classList.replace("btn-wa", "btn-primary");
      sendBtn.innerHTML = `<span data-i18n="fb.sendDb">${esc(t("fb.sendDb"))}</span>`;
      $("#fb-email").hidden = true;
      const note = fb.querySelector(".send-note"); if (note) note.dataset.i18n = "fb.noteDb", note.textContent = t("fb.noteDb");
    }
    fb.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!valid()) return;
      if (DB) {
        const f = fb.elements, btn = fb.querySelector('button[type="submit"]');
        btn.disabled = true;
        try {
          await B.sendFeedback({
            type: f.type.value, rating: f.rating.value ? Number(f.rating.value) : null, message: f.message.value.trim().slice(0, 2000),
            name: f.fbname.value.trim().slice(0, 80) || null, contact: f.fbcontact.value.trim().slice(0, 120) || null, lang,
          });
          B.staffCheck();
          fb.hidden = true; $("#fb-done").hidden = false; $("#fb-done").focus();
        } catch (e2) { $("#fb-error").textContent = t(B.errKey(e2)); }
        finally { btn.disabled = false; }
        return;
      }
      saveRecord(record());
      window.open(`https://wa.me/${WHATSAPP}?text=${encodeURIComponent(build())}`, "_blank", "noopener");
      toast(t("fb.sent"));
    });
    $("#fb-email").addEventListener("click", (e) => {
      e.preventDefault();
      if (!valid()) return;
      saveRecord(record());
      location.href = `mailto:${EMAIL}?subject=${encodeURIComponent("CMC feedback")}&body=${encodeURIComponent(build())}`;
    });
    fb.addEventListener("input", (e) => { if (e.target.name === "message" && e.target.classList.contains("invalid")) valid(); });
  }

  /* ---------- Music to enjoy with your coffee ---------- */
  function renderMusic() {
    const p = PLAYLISTS[lang] || PLAYLISTS.en;
    const apps = [["spotify", "Spotify", ICON.spotify], ["ytmusic", "YouTube Music", ICON.ytmusic], ["youtube", "YouTube", ICON.youtube], ["apple", "Apple Music", ICON.apple]];
    $$("[data-music]").forEach((box) => {
      box.innerHTML = `
        <p class="music-line">${esc(t("music.line"))}</p>
        <button type="button" class="music-cta" aria-expanded="false">🎧 ${esc(t("music.cta"))}</button>
        <div class="music-apps" hidden>
          ${apps.map(([k, name, icon]) => `<a class="music-app ${k}" href="${p[k]}" target="_blank" rel="noopener">${icon}<span>${name}</span></a>`).join("")}
        </div>`;
      const cta = box.querySelector(".music-cta"), list = box.querySelector(".music-apps");
      cta.onclick = () => { list.hidden = !list.hidden; cta.setAttribute("aria-expanded", String(!list.hidden)); };
    });
  }
  document.addEventListener("cmc:lang", renderMusic);

  /* ---------- Phone alerts for order updates (Web Push) ---------- */
  const PUSH = {
    supported: "serviceWorker" in navigator && "PushManager" in window && "Notification" in window && location.protocol === "https:",
    ios: /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1),
    standalone: window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true,
  };
  const b64ToBytes = (s) => { const p = "=".repeat((4 - (s.length % 4)) % 4), raw = atob((s + p).replace(/-/g, "+").replace(/_/g, "/")); return Uint8Array.from(raw, (c) => c.charCodeAt(0)); };
  function renderNotify(box, code, last4) {
    if (!box || !DB) return;
    const on = store.get("cmc-notify", []).includes(code);
    let html;
    if (on) html = `<span class="quiet-link ok">✓ ${esc(t("nt.onShort"))}</span>`;
    else if (PUSH.ios && !PUSH.standalone) html = `<button type="button" class="quiet-link notify-tip-btn" aria-expanded="false">🔔 ${esc(t("nt.btnShort"))}</button><p class="notify-msg tip" hidden>${esc(t("nt.ios"))}</p>`;
    else if (!PUSH.supported) html = "";
    else if (Notification.permission === "denied") html = "";
    else html = `<button type="button" class="quiet-link notify-btn">🔔 ${esc(t("nt.btnShort"))}</button><p class="notify-msg" role="status"></p>`;
    box.innerHTML = html; box.hidden = !html;
    const btn = box.querySelector(".notify-btn");
    if (btn) btn.onclick = () => enablePush(box, btn, code, last4);
    const tipBtn = box.querySelector(".notify-tip-btn");
    if (tipBtn) tipBtn.onclick = () => { const tip = box.querySelector(".tip"); tip.hidden = !tip.hidden; tipBtn.setAttribute("aria-expanded", String(!tip.hidden)); };
  }
  async function enablePush(box, btn, code, last4) {
    const msg = box.querySelector(".notify-msg");
    btn.disabled = true; btn.textContent = "🔔 " + t("nt.working");
    try {
      const perm = await Notification.requestPermission();      // ask first, while the tap still counts
      if (perm !== "granted") { msg.textContent = t(perm === "denied" ? "nt.denied" : "nt.fail"); btn.disabled = false; btn.textContent = "🔔 " + t("nt.btnShort"); return; }
      const reg = await navigator.serviceWorker.register("sw.js");
      await navigator.serviceWorker.ready;
      const key = await B.pushPublicKey();
      const sub = (await reg.pushManager.getSubscription()) || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(key) });
      const ok = await B.savePush(code, last4, sub.toJSON());
      if (!ok) throw new Error("not saved");
      const list = store.get("cmc-notify", []); list.unshift(code); store.set("cmc-notify", list.slice(0, 20));
      renderNotify(box, code, last4);
    } catch (e) {
      msg.textContent = t("nt.fail"); btn.disabled = false; btn.textContent = "🔔 " + t("nt.btnShort");
    }
  }

  /* ---------- Track page ---------- */
  const tf = $("#track-form");
  if (tf) {
    const ORDER = ["new", "confirmed", "ready", "done"];
    let last = null, query = null, timer = null;
    const recent = $("#recent-orders");
    if (!DB) { $("#track-off").hidden = false; tf.hidden = true; }
    const showRecent = () => {
      const mine = store.get("cmc-orders", []);
      recent.hidden = !mine.length || !DB;
      recent.innerHTML = mine.length ? `<li class="recent-title">${esc(t("tr.recent"))}</li>` + mine.slice(0, 5).map((o) =>
        `<li><button type="button" class="chip-btn" data-code="${esc(o.code)}" data-p="${esc(o.last4)}" dir="ltr">${esc(o.code)}</button></li>`).join("") : "";
    };
    recent.addEventListener("click", (e) => { const b = e.target.closest("[data-code]"); if (b) { tf.elements.code.value = b.dataset.code; tf.elements.last4.value = b.dataset.p; check(); } });

    function render() {
      const r = last; if (!r) return;
      $("#track-result").hidden = false;
      $("#tr-code").textContent = r.code;
      const badge = $("#tr-badge"); badge.textContent = t("st." + r.status); badge.className = "tr-badge st-" + r.status;
      const idx = ORDER.indexOf(r.status);
      $$("#tr-steps li").forEach((li, i) => { li.classList.toggle("on", r.status !== "cancelled" && i <= idx); li.classList.toggle("now", i === idx); });
      $("#tr-steps").hidden = r.status === "cancelled";
      $("#tr-msg").textContent = t("trmsg." + r.status + (r.status === "ready" && r.mode !== "pickup" ? "Delivery" : ""));
      $("#tr-items").innerHTML = (r.items || []).map((i) => `<li><span dir="ltr">${i.qty}× ${esc(i.name)}</span>${i.addons && i.addons.length ? `<small dir="ltr"> + ${esc(i.addons.join(", "))}</small>` : ""}<b>${i.free ? esc(t("freeTag")) : rm(Number(i.line_total))}</b></li>`).join("");
      $("#tr-totals").innerHTML = `<div><dt>${esc(t("co.subtotal"))}</dt><dd>${rm(Number(r.subtotal))}</dd></div><div><dt>${esc(t("co.fee"))}</dt><dd>${rm(Number(r.fee))}</dd></div><div class="grand"><dt>${esc(t("co.total"))}</dt><dd>${rm(Number(r.total))}</dd></div>`;
      const nbox = $("#tr-notify");
      if (["done", "cancelled"].includes(r.status)) nbox.hidden = true; else renderNotify(nbox, r.code, query.last4);
      const needsProof = r.payment === "duitnow" && !r.has_proof && r.status !== "cancelled";
      $("#tr-proof").hidden = !needsProof;
      $("#tr-proof-ok").hidden = !(r.payment === "duitnow" && r.has_proof);
      const when = new Date(r.updated_at || r.created_at);
      $("#tr-updated").textContent = t("tr.updated") + " " + when.toLocaleTimeString(lang === "ar" ? "ar" : "en-MY", { hour: "numeric", minute: "2-digit" });
    }
    async function check() {
      const code = tf.elements.code.value.trim().toUpperCase(), last4 = tf.elements.last4.value.replace(/\D/g, "");
      const err = $("#track-error"); err.textContent = "";
      if (!/^CMC-[A-Z0-9]{6}$/.test(code) || last4.length !== 4) { err.textContent = t("tr.errInput"); return; }
      query = { code, last4 };
      try {
        const r = await B.trackOrder(code, last4);
        if (!r) { last = null; $("#track-result").hidden = true; err.textContent = t("tr.notFound"); return; }
        last = r; render();
        clearInterval(timer);
        if (!["done", "cancelled"].includes(r.status)) timer = setInterval(() => refresh(), 30000);
      } catch (e2) { err.textContent = t(B.errKey(e2)); }
    }
    async function refresh() { if (!query || document.hidden) return; try { const r = await B.trackOrder(query.code, query.last4); if (r) { last = r; render(); } } catch { /* try again later */ } }
    tf.addEventListener("submit", (e) => { e.preventDefault(); check(); });
    $("#tr-upload").addEventListener("click", async () => {
      const file = $("#tr-file").files[0], perr = $("#tr-proof-error"); perr.textContent = "";
      if (!file) { perr.textContent = t("tr.pickFile"); return; }
      const btn = $("#tr-upload"); btn.disabled = true;
      try {
        const path = await B.uploadProof(file);
        const ok = await B.attachProof(query.code, query.last4, path);
        if (!ok) throw new Error("not attached");
        await refresh(); toast(t("tr.proofOk"));
      } catch (e2) { perr.textContent = t(e2.key || B.errKey(e2)); }
      finally { btn.disabled = false; }
    });
    document.addEventListener("cmc:lang", () => { render(); showRecent(); });
    const qs = new URLSearchParams(location.search);
    if (qs.get("code")) {
      const c = qs.get("code").toUpperCase();
      tf.elements.code.value = c;
      tf.elements.last4.value = qs.get("p") || (store.get("cmc-orders", []).find((o) => o.code === c) || {}).last4 || "";
      history.replaceState(null, "", "track.html");
    }
    showRecent();
    if (DB && tf.elements.code.value && tf.elements.last4.value) check();
  }

  /* ---------- Customer records (Google Sheet) ---------- */
  // Sends a copy to the CMC Google Sheet. It never blocks or delays WhatsApp.
  function saveRecord(data) {
    if (!RECORDS_URL) return;
    const body = JSON.stringify(data);
    try {
      if (navigator.sendBeacon && navigator.sendBeacon(RECORDS_URL, new Blob([body], { type: "text/plain;charset=utf-8" }))) return;
    } catch (e) { /* fall through */ }
    fetch(RECORDS_URL, { method: "POST", mode: "no-cors", keepalive: true, headers: { "Content-Type": "text/plain;charset=utf-8" }, body }).catch(() => {});
  }
  const newOrderId = () => "CMC-" + Date.now().toString(36).toUpperCase().slice(-6);

  /* ---------- Toast ---------- */
  let toastTimer;
  function toast(text) {
    const el = $("#toast"); el.textContent = text; el.classList.add("show");
    clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove("show"), 2400);
  }

  /* ---------- Header + nav ---------- */
  const header = $(".header");
  const onScroll = () => header.classList.toggle("scrolled", scrollY > 8);
  addEventListener("scroll", onScroll, { passive: true }); onScroll();
  const toggle = $("#menu-toggle"), nav = $("#nav");
  toggle.addEventListener("click", () => { const o = nav.classList.toggle("open"); toggle.setAttribute("aria-expanded", String(o)); });
  nav.addEventListener("click", (e) => { if (e.target.closest("a")) { nav.classList.remove("open"); toggle.setAttribute("aria-expanded", "false"); } });

  /* ---------- Live menu from the database ----------
     Uses the last copy saved on this device first (instant), then refreshes. */
  function applyMenu(m) {
    if (!m || !Array.isArray(m.products) || !m.products.length) return false;
    const drinks = m.products.filter((p) => p.active).map((p) => ({
      id: p.id, name: p.name, price: Number(p.price), img: p.image_url || "", signature: !!p.signature, soldOut: !!p.sold_out,
      desc: { en: p.description_en || "", ar: p.description_ar || p.description_en || "" },
    }));
    const addons = (m.addons || []).filter((a) => a.active).map((a) => ({
      id: a.id, price: Number(a.price), soldOut: !!a.sold_out, name: { en: a.name, ar: a.name_ar || a.name },
    }));
    DRINKS.splice(0, DRINKS.length, ...drinks);
    ADDONS.splice(0, ADDONS.length, ...addons);
    // drop anything from the cart that's no longer on sale
    const before = JSON.stringify(cart);
    cart = cart.filter((l) => DRINKS.some((d) => d.id === l.id && !d.soldOut))
      .map((l) => ({ ...l, addons: l.addons.filter((id) => ADDONS.some((a) => a.id === id && !a.soldOut)) }));
    if (JSON.stringify(cart) !== before) { save(); toast(t("menu.cartChanged")); }
    $$("[data-price]").forEach((el) => { const d = DRINKS.find((x) => x.id === el.dataset.price); if (d) el.textContent = rm(d.price); });
    return true;
  }
  if (DB) {
    applyMenu(store.get("cmc-menu", null));
    B.fetchMenu().then((m) => {
      if (applyMenu(m)) { store.set("cmc-menu", m); renderMenu(); renderCart(); }
    }).catch(() => { /* keep the saved or built-in menu */ });
  }

  $("#year").textContent = new Date().getFullYear();
  applyLang();

  /* ---------- Gentle scroll reveals (inner pages) ---------- */
  const single = [".page-head", ".addons", ".promo-copy", ".promo-cups", ".promo-terms", ".how-note", ".pay-cards", ".story-arch", ".story-photo",
    ".story-copy", ".review figure", ".review-ask", ".find-grid > div", ".feedback-form", ".legal", ".footer-brand"];
  const groups = ["#menu-list", ".steps"];
  single.forEach((sel) => $$(sel).forEach((el) => el.classList.add("reveal")));
  groups.forEach((sel) => $$(sel).forEach((el) => el.classList.add("reveal-stagger")));
  const setIndexes = () => $$(".reveal-stagger").forEach((g) => [...g.children].forEach((c, i) => c.style.setProperty("--i", i)));
  setIndexes();
  const ml = $("#menu-list"); if (ml) new MutationObserver(setIndexes).observe(ml, { childList: true });
  const targets = $$(".reveal, .reveal-stagger");
  if ("IntersectionObserver" in window) {
    const io = new IntersectionObserver((entries) => entries.forEach((en2) => {
      if (en2.isIntersecting) { en2.target.classList.add("in"); io.unobserve(en2.target); }
    }), { threshold: 0.12, rootMargin: "0px 0px -40px 0px" });
    targets.forEach((el) => io.observe(el));
  } else targets.forEach((el) => el.classList.add("in"));
  setInterval(updateStatus, 60000);
})();
