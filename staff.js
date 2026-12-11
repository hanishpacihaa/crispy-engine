/* Coffee Make Cozy — staff dashboard: orders, payment proofs, customers and feedback. */
(() => {
  "use strict";
  const B = window.CMC_BACKEND;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const rm = (n) => "RM" + (Number(n) % 1 ? Number(n).toFixed(2) : Number(n));
  const STATUSES = ["new", "confirmed", "ready", "done", "cancelled"];

  /* ---------- Language (English / Arabic) ---------- */
  const DICT = window.CMC_STAFF_I18N || { en: {}, ar: {} };
  let lang = "en";
  try { if (localStorage.getItem("cmc-staff-lang") === "ar") lang = "ar"; } catch { /* private mode */ }
  const fill = (str, v) => String(str).replace(/\{(\w+)\}/g, (_, k) => (v[k] ?? ""));
  const T = (k, v = {}) => fill(DICT[lang][k] ?? DICT.en[k] ?? k, v);
  const TE = (k, v = {}) => fill(DICT.en[k] ?? k, v);          // English, for CSV files
  const LABEL = (s) => T("s." + s), TYPE = (t) => (DICT.en["fb." + t] ? T("fb." + t) : t);
  // Order details are saved in English; show them in Arabic when needed.
  const modeText = (o) => (lang === "ar" && DICT.ar["mode." + o.mode] ? T("mode." + o.mode) : o.mode_label);
  const PT_AR = [[/^SCHEDULED for today/, "مجدول لليوم"], [/^Tonight/, "الليلة"], [/^Today/, "اليوم"], [/^Tomorrow/, "غدًا"], [/As soon as possible/, "في أقرب وقت ممكن"]];
  const timeText = (p) => (lang === "ar" ? PT_AR.reduce((x, [re, ar]) => x.replace(re, ar), p).replace(/, /, "، ").replace(/(\d)\s?am\b/g, "$1 ص").replace(/(\d)\s?pm\b/g, "$1 م") : p);
  function applyStatic() {
    const html = document.documentElement;
    html.lang = lang; html.dir = lang === "ar" ? "rtl" : "ltr";
    $$("[data-s]").forEach((el) => { el.textContent = T(el.dataset.s); });
    $$("[data-s-html]").forEach((el) => { el.innerHTML = T(el.dataset.sHtml); });
    $$("[data-s-ph]").forEach((el) => { el.placeholder = T(el.dataset.sPh); });
    $$("[data-s-aria]").forEach((el) => { el.setAttribute("aria-label", T(el.dataset.sAria)); });
    $$("[data-s-alt]").forEach((el) => { el.alt = T(el.dataset.sAlt); });
    $$("[data-st-lang]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.stLang === lang)));
  }
  const views = ["v-off", "v-login", "v-reset", "v-denied", "v-app"];
  const show = (id) => views.forEach((v) => { $("#" + v).hidden = v !== id; });
  const fmt = (d, withDate = true, L = lang) => new Date(d).toLocaleString(L === "ar" ? "ar-MY-u-nu-latn" : "en-MY", { timeZone: "Asia/Kuala_Lumpur", ...(withDate ? { day: "numeric", month: "short" } : {}), hour: "numeric", minute: "2-digit" });
  const phonePretty = (p) => (p ? "+" + p : "");
  let toastTimer;
  const toast = (m) => { const el = $("#toast"); el.textContent = m; el.classList.add("show"); clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove("show"), 2800); };

  applyStatic();
  if (!B || !B.enabled) { show("v-off"); return; }

  let sb, orders = [], feedback = [], channel = null;
  const state = { tab: "orders", status: "active", range: "all", q: "", cq: "", fb: "open" };

  /* ---------- Auth ---------- */
  async function start() {
    sb = await B.client();
    sb.auth.onAuthStateChange((event, session) => {
      if (event === "PASSWORD_RECOVERY") return show("v-reset");
      if (event === "SIGNED_OUT") { teardown(); show("v-login"); $("#st-user").hidden = true; }
      if (event === "TOKEN_REFRESHED" && session) sb.realtime.setAuth(session.access_token);
    });
    const { data } = await sb.auth.getSession();
    if (location.hash.includes("type=recovery")) return show("v-reset");
    data.session ? enter(data.session) : show("v-login");
  }

  $("#login-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = e.target.elements, err = $("#login-error"); err.textContent = "";
    const btn = e.target.querySelector("button[type=submit]"); btn.disabled = true;
    const { data, error } = await sb.auth.signInWithPassword({ email: f.email.value.trim(), password: f.password.value });
    btn.disabled = false;
    if (error) { err.textContent = /invalid/i.test(error.message) ? T("err.wrongLogin") : error.message; return; }
    f.password.value = "";
    enter(data.session);
  });
  $("#forgot").addEventListener("click", async () => {
    const email = $("#login-form").elements.email.value.trim(), err = $("#login-error");
    if (!email) { err.textContent = T("err.emailFirst"); return; }
    const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname });
    err.textContent = error ? error.message : T("checkEmail");
  });
  $("#reset-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const pw = e.target.elements.password.value, err = $("#reset-error");
    if (pw.length < 8) { err.textContent = T("err.pw8"); return; }
    const { data, error } = await sb.auth.updateUser({ password: pw });
    if (error) { err.textContent = error.message; return; }
    history.replaceState(null, "", location.pathname);
    e.target.reset(); $("#reset-cancel").hidden = true;
    toast(T("pwSaved")); enter((await sb.auth.getSession()).data.session || data);
  });
  $("#st-signout").addEventListener("click", () => sb.auth.signOut());
  // Signed-in staff can change their own password (no email needed).
  $("#st-changepw").addEventListener("click", () => { $("#reset-cancel").hidden = false; show("v-reset"); $("#reset-form").elements.password.focus(); });
  $("#reset-cancel").addEventListener("click", () => { $("#reset-cancel").hidden = true; $("#reset-form").reset(); show("v-app"); });

  async function enter(session) {
    const { data: ok, error } = await sb.rpc("is_staff");
    $("#st-user").hidden = false;
    $("#st-email").textContent = session?.user?.email || "";
    if (error || !ok) return show("v-denied");
    show("v-app");
    refreshAlertsBtn();
    await Promise.all([loadOrders(), loadFeedback()]);
    renderAll();
    subscribe();
  }

  /* ---------- Data ---------- */
  async function loadOrders() {
    const { data, error } = await sb.from("orders").select("*").order("created_at", { ascending: false }).limit(2000);
    if (error) return toast(T("err.loadOrders") + error.message);
    orders = data;
  }
  async function loadFeedback() {
    const { data, error } = await sb.from("feedback").select("*").order("created_at", { ascending: false }).limit(2000);
    if (error) return toast(T("err.loadFeedback") + error.message);
    feedback = data;
  }
  /* ---------- Live updates ----------
     1) Realtime feed (instant). The signed-in token is handed to the feed
        before subscribing, otherwise the database treats it as a stranger.
     2) Backup check every 15 seconds, so no order is missed if the feed drops
        (e.g. iPad screen sleeps, Wi-Fi changes). */
  const seen = new Set();
  let pollTimer = null, liveState = "connecting";
  function setLive(state) {
    liveState = state;
    const el = $("#st-live"); if (!el) return;
    el.className = "st-live " + state;
    el.textContent = T("live." + state);
  }
  async function subscribe() {
    teardown();
    orders.forEach((o) => seen.add(o.id));
    const { data: { session } } = await sb.auth.getSession();
    if (session) sb.realtime.setAuth(session.access_token);
    setLive("connecting");
    channel = sb.channel("cmc-staff")
      .on("postgres_changes", { event: "*", schema: "public", table: "orders" }, (p) => {
        if (p.eventType === "INSERT") addOrder(p.new);
        else if (p.eventType === "UPDATE") { const i = orders.findIndex((o) => o.id === p.new.id); if (i > -1) orders[i] = p.new; }
        else if (p.eventType === "DELETE") orders = orders.filter((o) => o.id !== p.old.id);
        renderAll();
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "feedback" }, (p) => {
        if (p.eventType === "INSERT" && !feedback.some((f) => f.id === p.new.id)) { feedback.unshift(p.new); toast(T("newFeedback")); }
        else if (p.eventType === "UPDATE") { const i = feedback.findIndex((f) => f.id === p.new.id); if (i > -1) feedback[i] = p.new; }
        else if (p.eventType === "DELETE") feedback = feedback.filter((f) => f.id !== p.old.id);
        renderAll();
      })
      .subscribe((status) => setLive(status === "SUBSCRIBED" ? "on" : status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED" ? "backup" : liveState));
    pollTimer = setInterval(poll, 15000);
    document.addEventListener("visibilitychange", onVisible);
  }
  function addOrder(o) {
    if (seen.has(o.id)) return false;
    seen.add(o.id); orders.unshift(o); notify(o); return true;
  }
  async function poll() {
    if (document.hidden || !sb) return;
    const [{ data: os }, { data: fs }] = await Promise.all([
      sb.from("orders").select("*").order("created_at", { ascending: false }).limit(50),
      sb.from("feedback").select("*").order("created_at", { ascending: false }).limit(50),
    ]);
    let changed = false;
    (os || []).slice().reverse().forEach((o) => {
      if (addOrder(o)) changed = true;
      else { const i = orders.findIndex((x) => x.id === o.id); if (i > -1 && orders[i].updated_at !== o.updated_at) { orders[i] = o; changed = true; } }
    });
    (fs || []).slice().reverse().forEach((f) => {
      const i = feedback.findIndex((x) => x.id === f.id);
      if (i === -1) { feedback.unshift(f); toast(T("newFeedback")); changed = true; }
      else if (feedback[i].followed_up !== f.followed_up) { feedback[i] = f; changed = true; }
    });
    if (changed) { orders.sort((a, b) => new Date(b.created_at) - new Date(a.created_at)); feedback.sort((a, b) => new Date(b.created_at) - new Date(a.created_at)); renderAll(); }
  }
  async function onVisible() { if (!document.hidden && sb) { await poll(); keepAwake(); } }
  function teardown() {
    if (channel) { sb.removeChannel(channel); channel = null; }
    clearInterval(pollTimer); pollTimer = null;
    document.removeEventListener("visibilitychange", onVisible);
  }

  /* ---------- Sound + keep the screen on ----------
     Safari only allows sound after a tap, so the first tap anywhere unlocks it. */
  let audioCtx = null, soundOn = false, wakeLock = null;
  function chime() {
    if (!audioCtx || !soundOn) return;
    const t0 = audioCtx.currentTime;
    [[660, 0], [880, 0.18], [1100, 0.36]].forEach(([f, d]) => {
      const osc = audioCtx.createOscillator(), g = audioCtx.createGain();
      osc.type = "sine"; osc.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t0 + d); g.gain.exponentialRampToValueAtTime(0.35, t0 + d + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t0 + d + 0.35);
      osc.connect(g).connect(audioCtx.destination); osc.start(t0 + d); osc.stop(t0 + d + 0.4);
    });
  }
  async function keepAwake() {
    try { if ("wakeLock" in navigator && soundOn && !document.hidden) wakeLock = await navigator.wakeLock.request("screen"); } catch { /* not supported */ }
  }
  function updateSoundBtn() {
    const b = $("#st-sound"); if (!b) return;
    b.textContent = T(soundOn ? "sound.on" : "sound.off");
    b.classList.toggle("on", soundOn);
  }
  async function unlockSound(test) {
    try {
      audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
      if (audioCtx.state !== "running") await audioCtx.resume();
      soundOn = true; updateSoundBtn(); keepAwake();
      if (test) chime();
    } catch { /* sound not available */ }
  }
  $("#st-sound").addEventListener("click", () => { if (soundOn) { soundOn = false; updateSoundBtn(); try { wakeLock && wakeLock.release(); } catch {} } else unlockSound(true); });
  document.addEventListener("pointerdown", () => { if (!soundOn && !audioCtx) unlockSound(false); }, { once: true, capture: true });

  /* ---------- Order alerts on this phone (even when the dashboard is closed) ---------- */
  const PUSH_OK = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window && location.protocol === "https:";
  const IOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const STANDALONE = window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
  const b64ToBytes = (s) => { const p = "=".repeat((4 - (s.length % 4)) % 4), raw = atob((s + p).replace(/-/g, "+").replace(/_/g, "/")); return Uint8Array.from(raw, (c) => c.charCodeAt(0)); };
  const alertsBtn = $("#st-alerts"), alertTip = $("#st-alert-tip");
  async function currentSub() {
    if (!PUSH_OK) return null;
    const reg = await navigator.serviceWorker.getRegistration("sw.js") || await navigator.serviceWorker.getRegistration();
    return reg ? reg.pushManager.getSubscription() : null;
  }
  // Saves this phone for alerts, in the dashboard's language. Falls back if the
  // database hasn't had the Arabic-alerts update yet.
  async function saveStaffPush(sub) {
    const res = await sb.rpc("save_staff_push", { p_sub: sub.toJSON(), p_lang: lang });
    if (res.error && /save_staff_push|function|schema cache/i.test(res.error.message)) return sb.rpc("save_staff_push", { p_sub: sub.toJSON() });
    return res;
  }
  async function refreshAlertsBtn() {
    alertTip.hidden = true;
    if (IOS && !STANDALONE) {
      alertsBtn.hidden = false; alertsBtn.classList.remove("on"); alertsBtn.textContent = T("al.phone");
      return;
    }
    if (!PUSH_OK) { alertsBtn.hidden = true; return; }
    alertsBtn.hidden = false;
    const on = Notification.permission === "granted" && !!(await currentSub()) && localStorage.getItem("cmc-staff-alerts") === "on";
    alertsBtn.classList.toggle("on", on);
    alertsBtn.textContent = T(on ? "al.on" : "al.turnOn");
  }
  alertsBtn.addEventListener("click", async () => {
    if (IOS && !STANDALONE) {
      alertTip.hidden = !alertTip.hidden;
      alertTip.textContent = T("al.ios");
      return;
    }
    if (alertsBtn.classList.contains("on")) {               // turn off
      const sub = await currentSub();
      if (sub) { await sb.rpc("remove_staff_push", { p_endpoint: sub.endpoint }); }
      localStorage.removeItem("cmc-staff-alerts"); toast(T("al.offDone")); return refreshAlertsBtn();
    }
    alertsBtn.disabled = true; alertsBtn.textContent = T("al.turning");
    try {
      const perm = await Notification.requestPermission();
      if (perm !== "granted") throw new Error(T(perm === "denied" ? "al.blocked" : "al.notAllowed"));
      const reg = await navigator.serviceWorker.register("sw.js"); await navigator.serviceWorker.ready;
      const key = await B.pushPublicKey();
      const sub = (await reg.pushManager.getSubscription()) || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(key) });
      const { data: ok, error } = await saveStaffPush(sub);
      if (error || !ok) throw new Error(error ? error.message : T("al.saveFail"));
      localStorage.setItem("cmc-staff-alerts", "on");
      toast(T("al.onDone"));
    } catch (e) { alertTip.hidden = false; alertTip.textContent = e.message || T("al.fail"); }
    finally { alertsBtn.disabled = false; refreshAlertsBtn(); }
  });

  function notify(o) {
    toast(T("newOrder", { code: o.code, name: o.name, total: rm(o.total) }));
    chime();
    if (navigator.vibrate) navigator.vibrate([200, 100, 200]);
  }

  /* ---------- Render ---------- */
  function renderAll() { renderStats(); renderOrders(); renderCustomers(); renderFeedback(); }

  const klDay = (d) => new Date(d).toLocaleDateString("en-CA", { timeZone: "Asia/Kuala_Lumpur" });
  function renderStats() {
    const today = klDay(Date.now());
    const todays = orders.filter((o) => klDay(o.created_at) === today && o.status !== "cancelled");
    const nNew = orders.filter((o) => o.status === "new").length;
    const open = feedback.filter((f) => !f.followed_up).length;
    const proofs = orders.filter((o) => o.payment === "duitnow" && o.status !== "cancelled" && !o.proof_path && o.status !== "done").length;
    $("#st-stats").innerHTML = [
      ["st.ordersToday", todays.length], ["st.salesToday", rm(todays.reduce((s, o) => s + Number(o.total), 0))],
      ["st.waiting", nNew], ["st.noReceipt", proofs], ["st.followUp", open],
    ].map(([k, v]) => `<div class="st-stat"><span>${esc(T(k))}</span><strong dir="ltr">${v}</strong></div>`).join("");
    $("#c-new").textContent = nNew || ""; $("#c-fb").textContent = open || "";
    document.title = (nNew ? `(${nNew}) ` : "") + T("title");
  }

  function filteredOrders() {
    const now = Date.now(), today = klDay(now), q = state.q.toLowerCase().replace(/\s/g, "");
    return orders.filter((o) => {
      if (state.status === "active" && !["new", "confirmed", "ready"].includes(o.status)) return false;
      if (!["active", "all"].includes(state.status) && o.status !== state.status) return false;
      if (state.range === "today" && klDay(o.created_at) !== today) return false;
      if (/^\d+$/.test(state.range) && now - new Date(o.created_at) > state.range * 864e5) return false;
      if (q && !(`${o.code}${o.name}${o.phone}`.toLowerCase().replace(/\s/g, "").includes(q.replace(/^\+?0/, "")))) return false;
      return true;
    });
  }
  function renderOrders() {
    const list = filteredOrders();
    $("#orders-list").innerHTML = list.length ? list.map(orderCard).join("") : `<p class="st-empty">${esc(T("noOrders"))}</p>`;
  }
  /* ---------- Customer updates ---------- */
  const NOTIFY_STATUSES = ["confirmed", "ready", "cancelled"];
  const SITE = "https://coffeemakecozy.com";
  function updateText(o) {
    const track = `${SITE}/track.html?code=${o.code}`;
    const delivery = o.mode !== "pickup";
    if (o.lang === "ar") return {
      confirmed: `مرحبًا ${o.name}، تم تأكيد طلبك ${o.code} ونحن نحضّره الآن ☕\nتابع حالة طلبك: ${track}`,
      ready: delivery ? `مرحبًا ${o.name}، طلبك ${o.code} جاهز وفي الطريق إليك 🚚☕` : `مرحبًا ${o.name}، طلبك ${o.code} جاهز للاستلام من محلّة زيد بن حارثة ☕`,
      cancelled: `مرحبًا ${o.name}، نعتذر، فقد أُلغي طلبك ${o.code}. السبب: `,
    }[o.status];
    return {
      confirmed: `Hi ${o.name}! Your Coffee Make Cozy order ${o.code} is confirmed and we're preparing it now ☕\nTrack it here: ${track}`,
      ready: delivery ? `Hi ${o.name}! Your order ${o.code} is ready and on the way to you 🚚☕` : `Hi ${o.name}! Your order ${o.code} is ready for pickup at Mahallah Zaid bin Harithah ☕`,
      cancelled: `Hi ${o.name}, sorry, your order ${o.code} has been cancelled. Reason: `,
    }[o.status];
  }
  const sentKey = (o) => `${o.id}:${o.status}`;
  const waSent = () => { try { return JSON.parse(localStorage.getItem("cmc-wa-sent") || "{}"); } catch { return {}; } };
  function markSent(o) { try { const m = waSent(); m[sentKey(o)] = Date.now(); localStorage.setItem("cmc-wa-sent", JSON.stringify(m)); } catch { /* ignore */ } }
  async function pushAlert(o) {
    try {
      const { data, error } = await sb.functions.invoke("notify-order", { body: { action: "notify", code: o.code } });
      if (!error && data && data.sent > 0) toast(T("pushSent", { name: o.name }));
    } catch { /* phone alerts are optional */ }
  }

  function orderCard(o) {
    const items = (o.items || []).map((i) => `<li><span>${i.qty}× ${esc(i.name)}${i.addons?.length ? ` <small>+ ${esc(i.addons.join(", "))}</small>` : ""}</span><b>${i.free ? esc(T("free")) : rm(i.line_total)}</b></li>`).join("");
    const wa = `https://wa.me/${o.phone}?text=${encodeURIComponent(`Hi ${o.name}, this is Coffee Make Cozy about your order ${o.code}.`)}`;
    const proof = o.payment === "duitnow"
      ? (o.proof_path ? `<button type="button" class="st-proof ok" data-proof="${esc(o.proof_path)}">${esc(T("viewProof"))}</button>` : `<span class="st-proof missing">${esc(T("noReceipt"))}</span>`)
      : "";
    return `<article class="st-order st-${o.status}" data-id="${o.id}">
      <header>
        <div><strong class="st-code">${esc(o.code)}</strong> <span class="st-time">${fmt(o.created_at)}</span>${o.lang === "ar" ? ` <span class="st-tag">${esc(T("arabicTag"))}</span>` : ""}</div>
        <select class="st-status st-${o.status}" data-status aria-label="${esc(T("statusFor", { code: o.code }))}">${STATUSES.map((s) => `<option value="${s}"${s === o.status ? " selected" : ""}>${esc(LABEL(s))}</option>`).join("")}</select>
      </header>
      <div class="st-order-grid">
        <div>
          <p class="st-name">${esc(o.name)}</p>
          <p><a href="tel:+${esc(o.phone)}" dir="ltr">${esc(phonePretty(o.phone))}</a> · <a href="${wa}" target="_blank" rel="noopener">${esc(T("whatsapp"))}</a></p>
          <p class="st-mode">${esc(modeText(o))}${o.pickup_time ? ` · <b${/^SCHEDULED/.test(o.pickup_time) ? ' class="st-sched"' : ""}>${esc(timeText(o.pickup_time))}</b>` : ""}</p>
          ${o.address ? `<p class="st-addr">📍 ${esc(o.address)}</p>` : ""}
          ${o.notes ? `<p class="st-notes">📝 ${esc(o.notes)}</p>` : ""}
        </div>
        <div>
          <ul class="st-items">${items}</ul>
          <p class="st-total">${o.fee > 0 ? `${esc(T("delivery", { fee: rm(o.fee) }))} · ` : ""}<b>${esc(T("total", { total: rm(o.total) }))}</b></p>
          <p class="st-pay">${o.payment === "duitnow" ? "DuitNow QR" : esc(T("cash"))} ${proof}</p>
        </div>
      </div>
      ${NOTIFY_STATUSES.includes(o.status) ? `<div class="st-update${waSent()[sentKey(o)] ? " sent" : ""}">
        <a class="st-wa-update" data-wa-update href="https://wa.me/${o.phone}?text=${encodeURIComponent(updateText(o))}" target="_blank" rel="noopener">
          ${esc(waSent()[sentKey(o)] ? T("waSent") : T("waTell", { name: o.name, status: LABEL(o.status) }))}</a>
      </div>` : ""}
      <footer>
        <input class="st-note" data-note value="${esc(o.staff_note || "")}" placeholder="${esc(T("notePh"))}" maxlength="500">
        ${o.handled_by ? `<span class="st-by">${esc(T("updatedBy", { who: o.handled_by }))}</span>` : ""}
      </footer>
    </article>`;
  }

  function customers() {
    const map = new Map();
    orders.slice().reverse().forEach((o) => {
      const c = map.get(o.phone) || { phone: o.phone, name: o.name, orders: 0, spent: 0, free: 0, first: o.created_at, last: o.created_at, drinks: {}, list: [] };
      c.name = o.name; c.last = o.created_at; c.list.unshift(o);
      if (o.status !== "cancelled") {
        c.orders += 1; c.spent += Number(o.total); c.free += o.free_drinks || 0;
        (o.items || []).forEach((i) => { if (!i.free) c.drinks[i.name] = (c.drinks[i.name] || 0) + i.qty; });
      }
      map.set(o.phone, c);
    });
    const norm = (s) => { let d = String(s || "").replace(/\D/g, ""); return d.startsWith("0") ? "6" + d : d; };
    feedback.forEach((f) => { const c = map.get(norm(f.contact)); if (c && (!c.fb || f.created_at > c.fb.created_at)) c.fb = f; });
    return [...map.values()].map((c) => ({ ...c, fav: Object.entries(c.drinks).sort((a, b) => b[1] - a[1])[0]?.[0] || "" }))
      .sort((a, b) => new Date(b.last) - new Date(a.last));
  }
  function renderCustomers() {
    const q = state.cq.toLowerCase().replace(/\s/g, "");
    const rows = customers().filter((c) => !q || `${c.name}${c.phone}`.toLowerCase().replace(/\s/g, "").includes(q.replace(/^\+?0/, "")));
    $("#customers-table").innerHTML = `<thead><tr>${["c.customer", "c.orders", "c.spent", "c.free", "c.fav", "c.last", "c.fb"].map((k) => `<th>${esc(T(k))}</th>`).join("")}</tr></thead><tbody>` +
      (rows.length ? rows.map((c) => `<tr class="st-crow" data-phone="${esc(c.phone)}" tabindex="0">
        <td><strong>${esc(c.name)}</strong><br><small dir="ltr">${esc(phonePretty(c.phone))}</small></td><td>${c.orders}</td><td>${rm(c.spent)}</td><td>${c.free}</td>
        <td>${esc(c.fav)}</td><td>${fmt(c.last)}</td><td>${c.fb ? `${c.fb.rating ? "★".repeat(c.fb.rating) : ""} ${esc(c.fb.message.slice(0, 60))}` : "—"}</td></tr>
        <tr class="st-history" data-for="${esc(c.phone)}" hidden><td colspan="7"><ul>${c.list.map((o) => `<li><b>${esc(o.code)}</b> · ${fmt(o.created_at)} · ${(o.items || []).filter((i) => !i.free).map((i) => `${i.qty}× ${esc(i.name)}`).join(", ")} · ${rm(o.total)} · <span class="st-pill st-${o.status}">${esc(LABEL(o.status))}</span></li>`).join("")}</ul></td></tr>`).join("")
        : `<tr><td colspan="7" class="st-empty">${esc(T("noCustomers"))}</td></tr>`) + "</tbody>";
  }

  function renderFeedback() {
    const list = feedback.filter((f) => state.fb === "all" || !f.followed_up);
    $("#feedback-list").innerHTML = list.length ? list.map((f) => `<article class="st-fb${f.followed_up ? " done" : ""}" data-id="${f.id}">
      <header><span class="st-tag">${esc(TYPE(f.type))}</span>${f.rating ? `<span class="st-stars" aria-label="${esc(T("outOf5", { n: f.rating }))}">${"★".repeat(f.rating)}${"☆".repeat(5 - f.rating)}</span>` : ""}<span class="st-time">${fmt(f.created_at)}</span>${f.lang === "ar" ? ` <span class="st-tag">${esc(T("arabicTag"))}</span>` : ""}</header>
      <p class="st-fb-msg">${esc(f.message)}</p>
      <p class="st-fb-who">${esc(f.name || T("anonymous"))}${f.contact ? ` · ${esc(f.contact)}` : ""}${f.order_code ? ` · ${esc(f.order_code)}` : ""}</p>
      <label class="st-check"><input type="checkbox" data-followed${f.followed_up ? " checked" : ""}> ${esc(T("followDone"))}</label>
    </article>`).join("") : `<p class="st-empty">${esc(T(state.fb === "open" ? "allFollowed" : "noFeedback"))}</p>`;
  }

  /* ---------- Actions ---------- */
  $("#orders-list").addEventListener("change", async (e) => {
    const card = e.target.closest(".st-order"); if (!card) return;
    if (e.target.matches("[data-status]")) {
      const { error } = await sb.from("orders").update({ status: e.target.value }).eq("id", card.dataset.id);
      if (error) return toast(T("err.update") + error.message);
      const o = orders.find((x) => x.id === card.dataset.id); if (o) o.status = e.target.value;
      toast(T("marked", { code: card.querySelector(".st-code").textContent, status: LABEL(e.target.value) })); renderAll();
      if (o && NOTIFY_STATUSES.includes(o.status)) pushAlert(o);
    }
    if (e.target.matches("[data-note]")) {
      const { error } = await sb.from("orders").update({ staff_note: e.target.value.trim() || null }).eq("id", card.dataset.id);
      toast(error ? T("err.note") + error.message : T("noteSaved"));
    }
  });
  $("#orders-list").addEventListener("click", async (e) => {
    const wa = e.target.closest("[data-wa-update]");
    if (wa) { const o = orders.find((x) => x.id === wa.closest(".st-order").dataset.id); if (o) { markSent(o); setTimeout(renderOrders, 300); } return; }
    const b = e.target.closest("[data-proof]"); if (!b) return;
    const { data, error } = await sb.storage.from("payment-proofs").createSignedUrl(b.dataset.proof, 600);
    if (error) return toast(T("err.proof") + error.message);
    $("#proof-img").src = data.signedUrl; $("#proof-open").href = data.signedUrl; $("#proof-modal").showModal();
  });
  $("#proof-modal").addEventListener("click", (e) => { if (e.target.closest("[data-close]") || e.target.id === "proof-modal") $("#proof-modal").close(); });
  $("#feedback-list").addEventListener("change", async (e) => {
    if (!e.target.matches("[data-followed]")) return;
    const id = e.target.closest(".st-fb").dataset.id;
    const { error } = await sb.from("feedback").update({ followed_up: e.target.checked }).eq("id", id);
    if (error) return toast(T("err.update") + error.message);
    const f = feedback.find((x) => x.id === id); if (f) f.followed_up = e.target.checked; renderAll();
  });
  $("#customers-table").addEventListener("click", (e) => {
    const row = e.target.closest(".st-crow"); if (!row) return;
    const h = $(`.st-history[data-for="${CSS.escape(row.dataset.phone)}"]`); h.hidden = !h.hidden;
  });
  $("#customers-table").addEventListener("keydown", (e) => { if (e.key === "Enter" && e.target.matches(".st-crow")) e.target.click(); });

  $$(".st-tabs [data-tab]").forEach((b) => b.addEventListener("click", () => {
    state.tab = b.dataset.tab;
    $$(".st-tabs [data-tab]").forEach((x) => x.setAttribute("aria-selected", String(x === b)));
    ["orders", "customers", "feedback", "menu"].forEach((t) => { $("#p-" + t).hidden = t !== state.tab; });
    if (state.tab === "menu") loadMenu();
  }));
  const chips = (sel, key) => $(sel).addEventListener("click", (e) => {
    const b = e.target.closest("[data-v]"); if (!b) return;
    state[key] = b.dataset.v; $$(sel + " [data-v]").forEach((x) => x.setAttribute("aria-pressed", String(x === b))); renderAll();
  });
  chips("#f-status", "status"); chips("#fb-filter", "fb");
  $("#f-range").addEventListener("change", (e) => { state.range = e.target.value; renderOrders(); });
  $("#f-search").addEventListener("input", (e) => { state.q = e.target.value; renderOrders(); });
  $("#c-search").addEventListener("input", (e) => { state.cq = e.target.value; renderCustomers(); });

  /* ---------- Menu manager ---------- */
  const PROMO_DRINK = "buttercreme";        // the free drink in Buy 3 — can't be deleted
  let drinks = [], addonsList = [];
  const slug = (s) => s.toLowerCase().normalize("NFKD").replace(/[^\w\s-]/g, "").trim().replace(/[\s_]+/g, "-").replace(/-+/g, "-").slice(0, 36) || "drink";

  async function loadMenu() {
    const [p, a] = await Promise.all([
      sb.from("products").select("*").order("sort").order("name"),
      sb.from("addons").select("*").order("sort").order("name"),
    ]);
    const missing = (p.error && /column|sold_out|sort|description/i.test(p.error.message)) || (p.data && p.data[0] && !("sold_out" in p.data[0]));
    $("#menu-off").hidden = !missing; $("#menu-on").hidden = !!missing;
    if (missing) return;
    if (p.error || a.error) return toast(T("err.loadMenu") + (p.error || a.error).message);
    drinks = p.data; addonsList = a.data; menuLoaded = true; renderMenu();
  }

  function renderMenu() {
    $("#drinks-list").innerHTML = drinks.map((d, i) => `
      <article class="st-drink${d.active ? "" : " is-hidden"}${d.sold_out ? " is-sold" : ""}" data-id="${esc(d.id)}">
        <div class="st-drink-photo">
          ${d.image_url ? `<img src="${esc(d.image_url)}" alt="">` : `<span>${esc(T("m.noPhoto"))}</span>`}
          <label class="st-link st-photo-btn">${esc(T("m.changePhoto"))}<input type="file" accept="image/*" data-photo hidden></label>
        </div>
        <div class="st-drink-fields">
          <div class="st-row2">
            <label>${esc(T("m.name"))}<input data-f="name" value="${esc(d.name)}" maxlength="60" dir="ltr"></label>
            <label class="st-price">${esc(T("m.price"))}<input data-f="price" type="number" inputmode="decimal" min="0" step="0.10" value="${Number(d.price).toFixed(2)}"></label>
          </div>
          <label>${esc(T("m.descEn"))}<input data-f="description_en" value="${esc(d.description_en || "")}" maxlength="300" dir="ltr"></label>
          <label>${esc(T("m.descAr"))}<input data-f="description_ar" value="${esc(d.description_ar || "")}" maxlength="300" dir="rtl" lang="ar"></label>
          <div class="st-toggles">
            <label class="st-toggle"><input type="checkbox" data-quick="sold_out"${d.sold_out ? " checked" : ""}> ${esc(T("m.soldOut"))}</label>
            <label class="st-toggle"><input type="checkbox" data-quick="active"${d.active ? "" : " checked"} data-invert> ${esc(T("m.hideMenu"))}</label>
            <label class="st-toggle"><input type="checkbox" data-quick="signature"${d.signature ? " checked" : ""}> ${esc(T("m.signature"))}</label>
          </div>
          <div class="st-drink-actions">
            <button type="button" class="btn btn-primary st-small" data-save disabled>${esc(T("m.saveChanges"))}</button>
            <button type="button" class="st-icon" data-move="-1" aria-label="${esc(T("m.up", { name: d.name }))}"${i === 0 ? " disabled" : ""}>↑</button>
            <button type="button" class="st-icon" data-move="1" aria-label="${esc(T("m.down", { name: d.name }))}"${i === drinks.length - 1 ? " disabled" : ""}>↓</button>
            ${d.id === PROMO_DRINK ? `<span class="st-by">${esc(T("m.promoLock"))}</span>` : `<button type="button" class="st-link st-danger" data-delete>${esc(T("m.delete"))}</button>`}
          </div>
        </div>
      </article>`).join("") || `<p class="st-empty">${esc(T("m.noDrinks"))}</p>`;

    $("#addons-table").innerHTML = `<thead><tr>${["m.addon", "m.arName", "m.price", "m.soldOut", "m.hide"].map((k) => `<th>${esc(T(k))}</th>`).join("")}<th></th></tr></thead><tbody>` +
      addonsList.map((a) => `<tr data-id="${esc(a.id)}">
        <td><input data-f="name" value="${esc(a.name)}" maxlength="40" dir="ltr" aria-label="${esc(T("m.name"))}"></td>
        <td><input data-f="name_ar" value="${esc(a.name_ar || "")}" maxlength="60" dir="rtl" lang="ar" aria-label="${esc(T("m.arName"))}"></td>
        <td><input data-f="price" type="number" inputmode="decimal" min="0" step="0.10" value="${Number(a.price).toFixed(2)}" aria-label="${esc(T("m.price"))}"></td>
        <td><input type="checkbox" data-quick="sold_out"${a.sold_out ? " checked" : ""} aria-label="${esc(T("m.soldOut"))}"></td>
        <td><input type="checkbox" data-quick="active" data-invert${a.active ? "" : " checked"} aria-label="${esc(T("m.hide"))}"></td>
        <td class="st-nowrap"><button type="button" class="btn btn-primary st-small" data-save disabled>${esc(T("m.save"))}</button> <button type="button" class="st-link st-danger" data-delete>${esc(T("m.delete"))}</button></td>
      </tr>`).join("") + "</tbody>";
  }

  const readFields = (root) => {
    const out = {};
    $$("[data-f]", root).forEach((el) => { out[el.dataset.f] = el.type === "number" ? Math.round(Number(el.value) * 100) / 100 : el.value.trim(); });
    return out;
  };
  const validDrink = (f) => {
    if (!f.name || f.name.length < 2) return T("m.errName");
    if (!(f.price >= 0) || f.price > 999) return T("m.errPrice");
    return "";
  };

  async function saveRow(table, id, changes, label) {
    const { error } = await sb.from(table).update(changes).eq("id", id);
    if (error) { toast(T("err.save") + error.message); return false; }
    const list = table === "products" ? drinks : addonsList;
    Object.assign(list.find((x) => x.id === id), changes);
    toast(label || T("m.saved"));
    return true;
  }

  // Resize photos to max 900px before upload, so the menu stays fast.
  function shrink(file) {
    return new Promise((resolve, reject) => {
      const img = new Image(), url = URL.createObjectURL(file);
      img.onload = () => {
        const scale = Math.min(1, 900 / Math.max(img.width, img.height));
        const c = document.createElement("canvas"); c.width = Math.round(img.width * scale); c.height = Math.round(img.height * scale);
        c.getContext("2d").drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
        c.toBlob((b) => (b ? resolve(b) : reject(new Error(T("m.badPhoto")))), "image/jpeg", 0.85);
      };
      img.onerror = () => reject(new Error(T("m.badPhoto2")));
      img.src = url;
    });
  }
  async function uploadPhoto(id, file) {
    const blob = await shrink(file);
    const path = `${id}-${Date.now()}.jpg`;
    const { error } = await sb.storage.from("menu-images").upload(path, blob, { contentType: "image/jpeg", upsert: false });
    if (error) throw error;
    return sb.storage.from("menu-images").getPublicUrl(path).data.publicUrl;
  }

  // Drinks: typing enables Save; toggles save instantly.
  $("#drinks-list").addEventListener("input", (e) => {
    const card = e.target.closest(".st-drink"); if (card && e.target.matches("[data-f]")) card.querySelector("[data-save]").disabled = false;
  });
  $("#drinks-list").addEventListener("change", async (e) => {
    const card = e.target.closest(".st-drink"); if (!card) return;
    const id = card.dataset.id, d = drinks.find((x) => x.id === id);
    if (e.target.matches("[data-quick]")) {
      const key = e.target.dataset.quick, val = e.target.hasAttribute("data-invert") ? !e.target.checked : e.target.checked;
      const msg = T(key === "sold_out" ? (val ? "m.markedSold" : "m.backOnSale") : key === "active" ? (val ? "m.shown" : "m.hidden") : "saved", { name: d.name });
      if (key === "signature" && val) {   // only one signature drink
        await Promise.all(drinks.filter((x) => x.signature && x.id !== id).map((x) => saveRow("products", x.id, { signature: false }, " ")));
      }
      if (await saveRow("products", id, { [key]: val }, msg)) renderMenu(); else e.target.checked = !e.target.checked;
    }
    if (e.target.matches("[data-photo]") && e.target.files[0]) {
      toast(T("m.uploading"));
      try { const url = await uploadPhoto(id, e.target.files[0]); if (await saveRow("products", id, { image_url: url }, T("m.photoDone"))) renderMenu(); }
      catch (err) { toast(T("err.upload") + err.message); }
    }
  });
  $("#drinks-list").addEventListener("click", async (e) => {
    const card = e.target.closest(".st-drink"); if (!card) return;
    const id = card.dataset.id, i = drinks.findIndex((x) => x.id === id);
    if (e.target.matches("[data-save]")) {
      const f = readFields(card), problem = validDrink(f);
      if (problem) return toast(problem);
      if (await saveRow("products", id, { ...f, updated_at: new Date().toISOString() })) renderMenu();
    }
    if (e.target.matches("[data-move]")) {
      const j = i + Number(e.target.dataset.move); if (j < 0 || j >= drinks.length) return;
      [drinks[i], drinks[j]] = [drinks[j], drinks[i]];
      await Promise.all(drinks.map((x, k) => (x.sort !== (k + 1) * 10 ? saveRow("products", x.id, { sort: (k + 1) * 10 }, " ") : null)));
      toast(T("m.orderSaved")); renderMenu();
    }
    if (e.target.matches("[data-delete]")) {
      if (!confirm(T("m.confirmDelete", { name: drinks[i].name }))) return;
      const { error } = await sb.from("products").delete().eq("id", id);
      if (error) return toast(T("err.delete") + error.message);
      drinks.splice(i, 1); renderMenu(); toast(T("m.drinkDeleted"));
    }
  });
  $("#add-drink-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const form = e.target, err = $("#add-drink-error"), f = readFields(form);
    f.name = form.elements.name.value.trim(); f.price = Math.round(Number(form.elements.price.value) * 100) / 100;
    f.description_en = form.elements.description_en.value.trim(); f.description_ar = form.elements.description_ar.value.trim();
    err.textContent = validDrink(f); if (err.textContent) return;
    let id = slug(f.name), n = 2; while (drinks.some((x) => x.id === id)) id = `${slug(f.name)}-${n++}`;
    const btn = form.querySelector("button[type=submit]"); btn.disabled = true;
    try {
      let image_url = null;
      if (form.elements.photo.files[0]) image_url = await uploadPhoto(id, form.elements.photo.files[0]);
      const row = { id, name: f.name, price: f.price, description_en: f.description_en || null, description_ar: f.description_ar || null, image_url, sort: (drinks.length + 1) * 10 };
      const { error } = await sb.from("products").insert(row);
      if (error) throw error;
      form.reset(); $("#add-drink").open = false; toast(T("m.drinkAdded", { name: row.name })); await loadMenu();
    } catch (e2) { err.textContent = T("err.addDrink") + e2.message; }
    finally { btn.disabled = false; }
  });

  // Add-ons
  $("#addons-table").addEventListener("input", (e) => { const tr = e.target.closest("tr[data-id]"); if (tr && e.target.matches("[data-f]")) tr.querySelector("[data-save]").disabled = false; });
  $("#addons-table").addEventListener("change", async (e) => {
    const tr = e.target.closest("tr[data-id]"); if (!tr || !e.target.matches("[data-quick]")) return;
    const key = e.target.dataset.quick, val = e.target.hasAttribute("data-invert") ? !e.target.checked : e.target.checked;
    if (!(await saveRow("addons", tr.dataset.id, { [key]: val }))) e.target.checked = !e.target.checked;
  });
  $("#addons-table").addEventListener("click", async (e) => {
    const tr = e.target.closest("tr[data-id]"); if (!tr) return;
    const id = tr.dataset.id, a = addonsList.find((x) => x.id === id);
    if (e.target.matches("[data-save]")) {
      const f = readFields(tr);
      if (!f.name) return toast(T("m.errName1"));
      if (!(f.price >= 0) || f.price > 99) return toast(T("m.errPrice99"));
      f.name_ar = f.name_ar || null;
      if (await saveRow("addons", id, f)) e.target.disabled = true;
    }
    if (e.target.matches("[data-delete]")) {
      if (!confirm(T("m.confirmDeleteAddon", { name: a.name }))) return;
      const { error } = await sb.from("addons").delete().eq("id", id);
      if (error) return toast(T("err.delete") + error.message);
      addonsList = addonsList.filter((x) => x.id !== id); renderMenu(); toast(T("m.addonDeleted"));
    }
  });
  $("#add-addon-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = e.target.elements, name = f.name.value.trim(), price = Math.round(Number(f.price.value) * 100) / 100;
    if (!name || !(price >= 0) || price > 99) return toast(T("m.errAddon"));
    let id = slug(name), n = 2; while (addonsList.some((x) => x.id === id)) id = `${slug(name)}-${n++}`;
    const { error } = await sb.from("addons").insert({ id, name, name_ar: f.name_ar.value.trim() || null, price, sort: (addonsList.length + 1) * 10 });
    if (error) return toast(T("err.add") + error.message);
    e.target.reset(); toast(T("m.added", { name })); loadMenu();
  });

  /* ---------- CSV export (opens in Excel / Google Sheets) ---------- */
  function csv(name, header, rows) {
    const cell = (v) => { let s = String(v ?? ""); if (/^[=+\-@]/.test(s)) s = "'" + s; return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
    const text = "﻿" + [header, ...rows].map((r) => r.map(cell).join(",")).join("\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
    a.download = `cmc-${name}-${klDay(Date.now())}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }
  $("#export-orders").addEventListener("click", () => csv("orders",
    ["Order", "Date", "Name", "Phone", "Drinks", "Free drinks", "Type", "Address", "Time", "Payment", "Receipt", "Drinks total", "Delivery", "Total", "Notes", "Status", "Team note", "Updated by"],
    filteredOrders().map((o) => [o.code, fmt(o.created_at, true, "en"), o.name, phonePretty(o.phone), (o.items || []).filter((i) => !i.free).map((i) => `${i.qty}x ${i.name}${i.addons?.length ? " (+ " + i.addons.join(", ") + ")" : ""}`).join("; "),
      o.free_drinks, o.mode_label, o.address, o.pickup_time, o.payment === "duitnow" ? "DuitNow QR" : "Cash", o.proof_path ? "Yes" : "", o.subtotal, o.fee, o.total, o.notes, TE("s." + o.status), o.staff_note, o.handled_by])));
  $("#export-customers").addEventListener("click", () => csv("customers",
    ["Name", "Phone", "Orders", "Total spent", "Free drinks", "Favourite drink", "First order", "Last order", "Latest rating", "Latest feedback"],
    customers().map((c) => [c.name, phonePretty(c.phone), c.orders, c.spent, c.free, c.fav, fmt(c.first, true, "en"), fmt(c.last, true, "en"), c.fb?.rating || "", c.fb?.message || ""])));
  $("#export-feedback").addEventListener("click", () => csv("feedback",
    ["Date", "Type", "Rating", "Message", "Name", "Contact", "Order", "Follow-up done"],
    feedback.map((f) => [fmt(f.created_at, true, "en"), DICT.en["fb." + f.type] || f.type, f.rating || "", f.message, f.name, f.contact, f.order_code, f.followed_up ? "Yes" : "No"])));

  let menuLoaded = false;
  // If alerts are on, switch this phone's alerts to the new language too.
  async function relangAlerts() {
    try {
      if (localStorage.getItem("cmc-staff-alerts") !== "on" || Notification.permission !== "granted") return;
      const sub = await currentSub(); if (sub) await saveStaffPush(sub);
    } catch { /* alerts are optional */ }
  }
  $$("[data-st-lang]").forEach((b) => b.addEventListener("click", () => {
    if (b.dataset.stLang === lang) return;
    lang = b.dataset.stLang;
    try { localStorage.setItem("cmc-staff-lang", lang); } catch { /* private mode */ }
    applyStatic(); setLive(liveState); updateSoundBtn();
    if (!$("#v-app").hidden) { renderAll(); refreshAlertsBtn(); if (menuLoaded) renderMenu(); relangAlerts(); }
  }));
  setLive(liveState); updateSoundBtn();

  start().catch((e) => { show("v-login"); $("#login-error").textContent = T("err.db") + e.message; });
})();
