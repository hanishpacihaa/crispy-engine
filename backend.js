/* Coffee Make Cozy — talks to the Supabase database.
   The Supabase library is only downloaded when it is first needed. */
(() => {
  "use strict";
  const cfg = window.CMC_CONFIG || {};
  const enabled = Boolean(cfg.supabaseUrl && cfg.supabaseKey);
  let clientPromise = null;
  const LIB = "assets/vendor/supabase.min.js";

  function client() {
    if (!enabled) return Promise.reject(new Error("not-configured"));
    if (!clientPromise) {
      clientPromise = new Promise((resolve, reject) => {
        const make = () => resolve(window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseKey, {
          auth: { persistSession: true, storageKey: "cmc-staff-auth" },
        }));
        if (window.supabase && window.supabase.createClient) return make();
        const s = document.createElement("script");
        s.src = LIB; s.async = true; s.onload = make;
        s.onerror = () => { clientPromise = null; reject(new Error("network")); };
        document.head.appendChild(s);
      });
    }
    return clientPromise;
  }

  // Turn server messages into translation keys the site understands.
  const KNOWN = [
    [/closed now/i, "closed.toast"], [/valid Malaysian phone/i, "errPhone"], [/your name/i, "errName"], [/delivery address/i, "errAddress"],
    [/empty/i, "cart.empty"], [/no longer available/i, "err.unavailable"], [/over 60 drinks/i, "err.tooMany"],
  ];
  function errKey(err) {
    const msg = (err && (err.message || err.error_description || err.details)) || "";
    if (/fetch|network|Failed to load/i.test(msg)) return "err.network";
    const hit = KNOWN.find(([re]) => re.test(msg));
    return hit ? hit[1] : "err.generic";
  }

  const ALLOWED = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/heic": "heic" };
  const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : "10000000-1000-4000-8000-100000000000".replace(/[018]/g, (c) => (c ^ crypto.getRandomValues(new Uint8Array(1))[0] & 15 >> c / 4).toString(16)));

  async function uploadProof(file) {
    if (!file) return null;
    const ext = ALLOWED[file.type];
    if (!ext) throw Object.assign(new Error("type"), { key: "err.fileType" });
    if (file.size > 6 * 1024 * 1024) throw Object.assign(new Error("size"), { key: "err.fileSize" });
    const sb = await client();
    const path = `proofs/${uuid()}.${ext}`;
    const { error } = await sb.storage.from("payment-proofs").upload(path, file, { contentType: file.type, upsert: false });
    if (error) throw error;
    return path;
  }

  async function rpc(name, args) {
    const sb = await client();
    const { data, error } = await sb.rpc(name, args);
    if (error) throw error;
    return data;
  }

  // Public menu read, straight from the REST API (fast; no library download).
  async function fetchMenu() {
    const h = { apikey: cfg.supabaseKey, Authorization: `Bearer ${cfg.supabaseKey}` };
    const get = (path) => fetch(`${cfg.supabaseUrl}/rest/v1/${path}`, { headers: h }).then((r) => { if (!r.ok) throw new Error("menu " + r.status); return r.json(); });
    const [products, addons] = await Promise.all([
      get("products?select=id,name,price,active,sold_out,signature,sort,description_en,description_ar,image_url&order=sort.asc,name.asc"),
      get("addons?select=id,name,name_ar,price,active,sold_out,sort&order=sort.asc,name.asc"),
    ]);
    return { products, addons, at: Date.now() };
  }

  async function pushPublicKey() {
    const r = await fetch(`${cfg.supabaseUrl}/functions/v1/notify-order`, {
      method: "POST", headers: { apikey: cfg.supabaseKey, Authorization: `Bearer ${cfg.supabaseKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ action: "public_key" }),
    });
    if (!r.ok) throw new Error("push-key " + r.status);
    return (await r.json()).publicKey;
  }

  function staffCheck() {
    try {
      fetch(`${cfg.supabaseUrl}/functions/v1/notify-order`, {
        method: "POST", keepalive: true,
        headers: { apikey: cfg.supabaseKey, Authorization: `Bearer ${cfg.supabaseKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({ action: "staff_check" }),
      }).catch(() => {});
    } catch { /* alerts are optional */ }
  }

  window.CMC_BACKEND = {
    enabled,
    fetchMenu,
    pushPublicKey,
    staffCheck,
    savePush: (code, last4, sub) => rpc("save_push_subscription", { p_code: code, p_last4: last4, p_sub: sub }),
    client,
    errKey,
    uploadProof,
    placeOrder: (payload) => rpc("place_order", { payload }),
    trackOrder: (code, last4) => rpc("track_order", { p_code: code, p_last4: last4 }),
    attachProof: (code, last4, path) => rpc("attach_proof", { p_code: code, p_last4: last4, p_path: path }),
    async sendFeedback(row) {
      const sb = await client();
      const { error } = await sb.from("feedback").insert(row);
      if (error) throw error;
      return true;
    },
  };
})();
