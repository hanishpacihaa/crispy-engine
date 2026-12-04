/* Coffee Make Cozy — staff dashboard: orders, payment proofs, customers and feedback. */
(() => {
  "use strict";
  const B = window.CMC_BACKEND;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const rm = (n) => "RM" + (Number(n) % 1 ? Number(n).toFixed(2) : Number(n));
  const STATUSES = ["new", "confirmed", "ready", "done", "cancelled"];
  const LABEL = { new: "New", confirmed: "Confirmed", ready: "Ready", done: "Done", cancelled: "Cancelled" };
  const TYPE = { compliment: "Compliment", suggestion: "Suggestion", problem: "Problem with an order", other: "Other" };
  const views = ["v-off", "v-login", "v-reset", "v-denied", "v-app"];
  const show = (id) => views.forEach((v) => { $("#" + v).hidden = v !== id; });
  const fmt = (d, withDate = true) => new Date(d).toLocaleString("en-MY", { timeZone: "Asia/Kuala_Lumpur", ...(withDate ? { day: "numeric", month: "short" } : {}), hour: "numeric", minute: "2-digit" });
  const phonePretty = (p) => (p ? "+" + p : "");
  let toastTimer;
  const toast = (m) => { const el = $("#toast"); el.textContent = m; el.classList.add("show"); clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove("show"), 2800); };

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
    if (error) { err.textContent = /invalid/i.test(error.message) ? "Wrong email or password." : error.message; return; }
    f.password.value = "";
    enter(data.session);
  });
  $("#forgot").addEventListener("click", async () => {
    const email = $("#login-form").elements.email.value.trim(), err = $("#login-error");
    if (!email) { err.textContent = "Type your email above first, then tap Forgot password."; return; }
    const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname });
    err.textContent = error ? error.message : "Check your email for a link to set a new password.";
  });
  $("#reset-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const pw = e.target.elements.password.value, err = $("#reset-error");
    if (pw.length < 8) { err.textContent = "Use at least 8 characters."; return; }
    const { data, error } = await sb.auth.updateUser({ password: pw });
    if (error) { err.textContent = error.message; return; }
    history.replaceState(null, "", location.pathname);
    e.target.reset(); $("#reset-cancel").hidden = true;
    toast("Password saved."); enter((await sb.auth.getSession()).data.session || data);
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
    await Promise.all([loadOrders(), loadFeedback()]);
    renderAll();
    subscribe();
  }

  /* ---------- Data ---------- */
  async function loadOrders() {
    const { data, error } = await sb.from("orders").select("*").order("created_at", { ascending: false }).limit(2000);
    if (error) return toast("Couldn't load orders: " + error.message);
    orders = data;
  }
  async function loadFeedback() {
    const { data, error } = await sb.from("feedback").select("*").order("created_at", { ascending: false }).limit(2000);
    if (error) return toast("Couldn't load feedback: " + error.message);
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
    el.textContent = state === "on" ? "Live: new orders appear instantly" : state === "connecting" ? "Connecting…" : "Checking for new orders every 15 seconds";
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
        if (p.eventType === "INSERT" && !feedback.some((f) => f.id === p.new.id)) { feedback.unshift(p.new); toast("New feedback received"); }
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
      if (i === -1) { feedback.unshift(f); toast("New feedback received"); changed = true; }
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
    b.textContent = soundOn ? "🔔 Sound on" : "🔕 Tap to turn on sound";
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

  function notify(o) {
    toast(`🔔 New order ${o.code} from ${o.name} · ${rm(o.total)}`);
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
      ["Orders today", todays.length], ["Sales today", rm(todays.reduce((s, o) => s + Number(o.total), 0))],
      ["Waiting to confirm", nNew], ["DuitNow without receipt", proofs], ["Feedback to follow up", open],
    ].map(([k, v]) => `<div class="st-stat"><span>${k}</span><strong>${v}</strong></div>`).join("");
    $("#c-new").textContent = nNew || ""; $("#c-fb").textContent = open || "";
    document.title = (nNew ? `(${nNew}) ` : "") + "Staff dashboard | Coffee Make Cozy";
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
    $("#orders-list").innerHTML = list.length ? list.map(orderCard).join("") : `<p class="st-empty">No orders here yet.</p>`;
  }
  function orderCard(o) {
    const items = (o.items || []).map((i) => `<li><span>${i.qty}× ${esc(i.name)}${i.addons?.length ? ` <small>+ ${esc(i.addons.join(", "))}</small>` : ""}</span><b>${i.free ? "FREE" : rm(i.line_total)}</b></li>`).join("");
    const wa = `https://wa.me/${o.phone}?text=${encodeURIComponent(`Hi ${o.name}, this is Coffee Make Cozy about your order ${o.code}.`)}`;
    const proof = o.payment === "duitnow"
      ? (o.proof_path ? `<button type="button" class="st-proof ok" data-proof="${esc(o.proof_path)}">View payment screenshot</button>` : `<span class="st-proof missing">No receipt yet</span>`)
      : "";
    return `<article class="st-order st-${o.status}" data-id="${o.id}">
      <header>
        <div><strong class="st-code">${esc(o.code)}</strong> <span class="st-time">${fmt(o.created_at)}</span>${o.lang === "ar" ? ' <span class="st-tag">Arabic</span>' : ""}</div>
        <select class="st-status st-${o.status}" data-status aria-label="Status for ${esc(o.code)}">${STATUSES.map((s) => `<option value="${s}"${s === o.status ? " selected" : ""}>${LABEL[s]}</option>`).join("")}</select>
      </header>
      <div class="st-order-grid">
        <div>
          <p class="st-name">${esc(o.name)}</p>
          <p><a href="tel:+${esc(o.phone)}">${esc(phonePretty(o.phone))}</a> · <a href="${wa}" target="_blank" rel="noopener">WhatsApp</a></p>
          <p class="st-mode">${esc(o.mode_label)}${o.pickup_time ? ` · <b>${esc(o.pickup_time)}</b>` : ""}</p>
          ${o.address ? `<p class="st-addr">📍 ${esc(o.address)}</p>` : ""}
          ${o.notes ? `<p class="st-notes">📝 ${esc(o.notes)}</p>` : ""}
        </div>
        <div>
          <ul class="st-items">${items}</ul>
          <p class="st-total">${o.fee > 0 ? `Delivery ${rm(o.fee)} · ` : ""}<b>Total ${rm(o.total)}</b></p>
          <p class="st-pay">${o.payment === "duitnow" ? "DuitNow QR" : "Cash"} ${proof}</p>
        </div>
      </div>
      <footer>
        <input class="st-note" data-note value="${esc(o.staff_note || "")}" placeholder="Team note (e.g. paid, out of oat milk…)" maxlength="500">
        ${o.handled_by ? `<span class="st-by">Last updated by ${esc(o.handled_by)}</span>` : ""}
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
    $("#customers-table").innerHTML = `<thead><tr><th>Customer</th><th>Orders</th><th>Spent</th><th>Free drinks</th><th>Favourite</th><th>Last order</th><th>Latest feedback</th></tr></thead><tbody>` +
      (rows.length ? rows.map((c) => `<tr class="st-crow" data-phone="${esc(c.phone)}" tabindex="0">
        <td><strong>${esc(c.name)}</strong><br><small>${esc(phonePretty(c.phone))}</small></td><td>${c.orders}</td><td>${rm(c.spent)}</td><td>${c.free}</td>
        <td>${esc(c.fav)}</td><td>${fmt(c.last)}</td><td>${c.fb ? `${c.fb.rating ? "★".repeat(c.fb.rating) : ""} ${esc(c.fb.message.slice(0, 60))}` : "—"}</td></tr>
        <tr class="st-history" data-for="${esc(c.phone)}" hidden><td colspan="7"><ul>${c.list.map((o) => `<li><b>${esc(o.code)}</b> · ${fmt(o.created_at)} · ${(o.items || []).filter((i) => !i.free).map((i) => `${i.qty}× ${esc(i.name)}`).join(", ")} · ${rm(o.total)} · <span class="st-pill st-${o.status}">${LABEL[o.status]}</span></li>`).join("")}</ul></td></tr>`).join("")
        : `<tr><td colspan="7" class="st-empty">No customers yet.</td></tr>`) + "</tbody>";
  }

  function renderFeedback() {
    const list = feedback.filter((f) => state.fb === "all" || !f.followed_up);
    $("#feedback-list").innerHTML = list.length ? list.map((f) => `<article class="st-fb${f.followed_up ? " done" : ""}" data-id="${f.id}">
      <header><span class="st-tag">${TYPE[f.type] || esc(f.type)}</span>${f.rating ? `<span class="st-stars" aria-label="${f.rating} out of 5">${"★".repeat(f.rating)}${"☆".repeat(5 - f.rating)}</span>` : ""}<span class="st-time">${fmt(f.created_at)}</span>${f.lang === "ar" ? ' <span class="st-tag">Arabic</span>' : ""}</header>
      <p class="st-fb-msg">${esc(f.message)}</p>
      <p class="st-fb-who">${esc(f.name || "Anonymous")}${f.contact ? ` · ${esc(f.contact)}` : ""}${f.order_code ? ` · ${esc(f.order_code)}` : ""}</p>
      <label class="st-check"><input type="checkbox" data-followed${f.followed_up ? " checked" : ""}> Follow-up done</label>
    </article>`).join("") : `<p class="st-empty">${state.fb === "open" ? "All feedback has been followed up. 🎉" : "No feedback yet."}</p>`;
  }

  /* ---------- Actions ---------- */
  $("#orders-list").addEventListener("change", async (e) => {
    const card = e.target.closest(".st-order"); if (!card) return;
    if (e.target.matches("[data-status]")) {
      const { error } = await sb.from("orders").update({ status: e.target.value }).eq("id", card.dataset.id);
      if (error) return toast("Couldn't update: " + error.message);
      const o = orders.find((x) => x.id === card.dataset.id); if (o) o.status = e.target.value;
      toast(`${card.querySelector(".st-code").textContent} marked ${LABEL[e.target.value]}`); renderAll();
    }
    if (e.target.matches("[data-note]")) {
      const { error } = await sb.from("orders").update({ staff_note: e.target.value.trim() || null }).eq("id", card.dataset.id);
      toast(error ? "Couldn't save note: " + error.message : "Note saved");
    }
  });
  $("#orders-list").addEventListener("click", async (e) => {
    const b = e.target.closest("[data-proof]"); if (!b) return;
    const { data, error } = await sb.storage.from("payment-proofs").createSignedUrl(b.dataset.proof, 600);
    if (error) return toast("Couldn't open screenshot: " + error.message);
    $("#proof-img").src = data.signedUrl; $("#proof-open").href = data.signedUrl; $("#proof-modal").showModal();
  });
  $("#proof-modal").addEventListener("click", (e) => { if (e.target.closest("[data-close]") || e.target.id === "proof-modal") $("#proof-modal").close(); });
  $("#feedback-list").addEventListener("change", async (e) => {
    if (!e.target.matches("[data-followed]")) return;
    const id = e.target.closest(".st-fb").dataset.id;
    const { error } = await sb.from("feedback").update({ followed_up: e.target.checked }).eq("id", id);
    if (error) return toast("Couldn't update: " + error.message);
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
    ["orders", "customers", "feedback"].forEach((t) => { $("#p-" + t).hidden = t !== state.tab; });
  }));
  const chips = (sel, key) => $(sel).addEventListener("click", (e) => {
    const b = e.target.closest("[data-v]"); if (!b) return;
    state[key] = b.dataset.v; $$(sel + " [data-v]").forEach((x) => x.setAttribute("aria-pressed", String(x === b))); renderAll();
  });
  chips("#f-status", "status"); chips("#fb-filter", "fb");
  $("#f-range").addEventListener("change", (e) => { state.range = e.target.value; renderOrders(); });
  $("#f-search").addEventListener("input", (e) => { state.q = e.target.value; renderOrders(); });
  $("#c-search").addEventListener("input", (e) => { state.cq = e.target.value; renderCustomers(); });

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
    filteredOrders().map((o) => [o.code, fmt(o.created_at), o.name, phonePretty(o.phone), (o.items || []).filter((i) => !i.free).map((i) => `${i.qty}x ${i.name}${i.addons?.length ? " (+ " + i.addons.join(", ") + ")" : ""}`).join("; "),
      o.free_drinks, o.mode_label, o.address, o.pickup_time, o.payment === "duitnow" ? "DuitNow QR" : "Cash", o.proof_path ? "Yes" : "", o.subtotal, o.fee, o.total, o.notes, LABEL[o.status], o.staff_note, o.handled_by])));
  $("#export-customers").addEventListener("click", () => csv("customers",
    ["Name", "Phone", "Orders", "Total spent", "Free drinks", "Favourite drink", "First order", "Last order", "Latest rating", "Latest feedback"],
    customers().map((c) => [c.name, phonePretty(c.phone), c.orders, c.spent, c.free, c.fav, fmt(c.first), fmt(c.last), c.fb?.rating || "", c.fb?.message || ""])));
  $("#export-feedback").addEventListener("click", () => csv("feedback",
    ["Date", "Type", "Rating", "Message", "Name", "Contact", "Order", "Follow-up done"],
    feedback.map((f) => [fmt(f.created_at), TYPE[f.type] || f.type, f.rating || "", f.message, f.name, f.contact, f.order_code, f.followed_up ? "Yes" : "No"])));

  start().catch((e) => { show("v-login"); $("#login-error").textContent = "Couldn't reach the database: " + e.message; });
})();
