// Coffee Make Cozy — notify-order (Supabase Edge Function)
// Paste this into Supabase → Edge Functions → Deploy a new function → Via Editor,
// name it exactly: notify-order
//
// • { action: "public_key" }  → anyone: returns the public key phones need to sign up.
// • { action: "notify", code } → staff only: sends a phone alert about that order's status.
// The alert keys are created on first use and stored in public.push_config (server-only).
import webpush from "npm:web-push@3.6.7";
import { createClient } from "npm:@supabase/supabase-js@2.45.4";

const URL_ = Deno.env.get("SUPABASE_URL")!;
const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ANON = Deno.env.get("SUPABASE_ANON_KEY")!;
const SITE = "https://coffeemakecozy.com";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

const MESSAGES: Record<string, Record<string, string>> = {
  en: {
    confirmed: "We've confirmed your order and we're preparing it now.",
    ready: "Your drinks are ready for pickup at Mahallah Zaid bin Harithah. ☕",
    readyDelivery: "Your drinks are ready and on the way to you. ☕",
    done: "Order completed. Enjoy your coffee!",
    cancelled: "Your order was cancelled. Message us on WhatsApp if you have any questions.",
  },
  ar: {
    confirmed: "تم تأكيد طلبك ونحن نحضّره الآن.",
    ready: "مشروباتك جاهزة للاستلام من محلّة زيد بن حارثة. ☕",
    readyDelivery: "مشروباتك جاهزة وفي الطريق إليك. ☕",
    done: "اكتمل الطلب. استمتع بقهوتك!",
    cancelled: "أُلغي طلبك. راسلنا عبر واتساب إن كان لديك أي استفسار.",
  },
};

async function keys(admin: ReturnType<typeof createClient>) {
  let { data } = await admin.from("push_config").select("*").eq("id", 1).maybeSingle();
  if (!data) {
    const k = webpush.generateVAPIDKeys();
    await admin.from("push_config").upsert({ id: 1, public_key: k.publicKey, private_key: k.privateKey }, { onConflict: "id", ignoreDuplicates: true });
    ({ data } = await admin.from("push_config").select("*").eq("id", 1).single());
  }
  return data as { public_key: string; private_key: string; subject: string };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  try {
    const admin = createClient(URL_, SERVICE, { auth: { persistSession: false } });
    const body = await req.json().catch(() => ({}));
    const cfg = await keys(admin);

    if (body.action === "public_key") return json({ publicKey: cfg.public_key });

    if (body.action !== "notify" || typeof body.code !== "string") return json({ error: "bad request" }, 400);

    // Only signed-in CMC staff may send alerts.
    const asCaller = createClient(URL_, ANON, { global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } }, auth: { persistSession: false } });
    const { data: isStaff } = await asCaller.rpc("is_staff");
    if (!isStaff) return json({ error: "not allowed" }, 403);

    const { data: order } = await admin.from("orders").select("code, status, lang, mode").eq("code", body.code.toUpperCase()).maybeSingle();
    if (!order) return json({ error: "order not found" }, 404);
    const lang = order.lang === "ar" ? "ar" : "en";
    const key = order.status === "ready" && order.mode !== "pickup" ? "readyDelivery" : order.status;
    const text = MESSAGES[lang][key];
    if (!text) return json({ sent: 0, total: 0, skipped: "status has no message" });

    const { data: subs } = await admin.from("push_subscriptions").select("*").eq("order_code", order.code);
    webpush.setVapidDetails(cfg.subject, cfg.public_key, cfg.private_key);
    const payload = JSON.stringify({
      title: lang === "ar" ? `طلبك ${order.code}` : `Order ${order.code}`,
      body: text,
      url: `${SITE}/track.html?code=${encodeURIComponent(order.code)}`,
      tag: order.code,
    });
    let sent = 0;
    for (const s of subs ?? []) {
      try {
        await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 3600, urgency: "high" });
        sent++;
      } catch (e) {
        const code = (e as { statusCode?: number }).statusCode;
        if (code === 404 || code === 410) await admin.from("push_subscriptions").delete().eq("id", s.id);   // phone unsubscribed
      }
    }
    return json({ sent, total: subs?.length ?? 0 });
  } catch (e) {
    return json({ error: String((e as Error).message ?? e) }, 500);
  }
});
