/**
 * Coffee Make Cozy — customer records in Google Sheets.
 *
 * Paste this whole file into Extensions → Apps Script of a blank Google Sheet,
 * run `setup` once, then Deploy → New deployment → Web app
 * (Execute as: Me, Who has access: Anyone). Send the web app URL to Claude
 * (or paste it into RECORDS_URL at the top of script.js on the website).
 *
 * The website sends every order and every feedback message here.
 * Orders and Feedback get one row each; Customers is rebuilt automatically,
 * one row per phone number, and updates again whenever you change a Status.
 */

const TABS = {
  orders: {
    name: "Orders",
    headers: ["Order ID", "Date & time", "Name", "Phone", "Drinks", "Free drinks (Buy 3)", "Order type", "Address",
      "Pickup / delivery time", "Payment", "Drinks total (RM)", "Delivery (RM)", "Total (RM)", "Notes", "Website language", "Status", "Items (data)"],
    widths: [110, 140, 120, 120, 340, 130, 220, 200, 170, 200, 120, 100, 100, 200, 120, 110, 80],
  },
  feedback: {
    name: "Feedback",
    headers: ["Date & time", "Type", "Rating", "Stars", "Message", "Name", "Phone / email", "Follow-up done?"],
    widths: [140, 170, 70, 100, 420, 130, 180, 120],
  },
  customers: {
    name: "Customers",
    headers: ["Phone", "Name", "Orders", "Total spent (RM)", "Free drinks earned", "First order", "Last order",
      "Favourite drink", "Latest rating", "Latest feedback"],
    widths: [130, 130, 70, 120, 130, 120, 120, 200, 100, 380],
  },
};
const STATUSES = ["New", "Confirmed", "Done", "Cancelled"];
const GREEN = "#2E4A31", CREAM = "#FBF6EC";
const O = { id: 0, date: 1, name: 2, phone: 3, drinks: 4, free: 5, type: 6, addr: 7, when: 8, pay: 9, sub: 10, fee: 11, total: 12, notes: 13, lang: 14, status: 15, items: 16 };

/** Run once to build the tabs. Safe to run again: it keeps existing data. */
function setup() {
  const ss = SpreadsheetApp.getActive();
  ss.setSpreadsheetTimeZone("Asia/Kuala_Lumpur");
  const order = [TABS.orders, TABS.customers, TABS.feedback];
  order.forEach((t, i) => {
    let sh = ss.getSheetByName(t.name);
    if (!sh) sh = ss.insertSheet(t.name, i);
    sh.getRange(1, 1, 1, t.headers.length).setValues([t.headers])
      .setFontWeight("bold").setFontColor("#FFFFFF").setBackground(GREEN).setVerticalAlignment("middle");
    sh.setFrozenRows(1);
    sh.setRowHeight(1, 30);
    t.widths.forEach((w, c) => sh.setColumnWidth(c + 1, w));
  });
  // remove the default empty "Sheet1"
  const s1 = ss.getSheetByName("Sheet1");
  if (s1 && s1.getLastRow() === 0 && ss.getSheets().length > 1) ss.deleteSheet(s1);

  const orders = ss.getSheetByName(TABS.orders.name);
  orders.getRange("B2:B").setNumberFormat("d/m/yyyy h:mm");
  orders.getRange("K2:M").setNumberFormat("0.00");
  orders.getRange("P2:P").setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(STATUSES, true).build());
  orders.hideColumns(O.items + 1);
  const st = orders.getRange("P2:P");
  const rule = (txt, bg, fg) => SpreadsheetApp.newConditionalFormatRule().whenTextEqualTo(txt).setBackground(bg).setFontColor(fg).setRanges([st]).build();
  orders.setConditionalFormatRules([rule("New", "#FEF7E0", "#B06000"), rule("Confirmed", "#E8F0FE", "#1967D2"), rule("Done", "#E6F4EA", "#137333"), rule("Cancelled", "#FCE8E6", "#C5221F")]);

  const fb = ss.getSheetByName(TABS.feedback.name);
  fb.getRange("A2:A").setNumberFormat("d/m/yyyy h:mm");
  fb.getRange("H2:H").insertCheckboxes();
  fb.getRange("E2:E").setWrap(true);

  const cu = ss.getSheetByName(TABS.customers.name);
  cu.getRange("D2:D").setNumberFormat("0.00");
  cu.getRange("F2:G").setNumberFormat("d/m/yyyy");
  rebuildCustomers();
  SpreadsheetApp.getUi().alert("CMC Customer Records is ready. Next: Deploy → New deployment → Web app.");
}

/** Website posts arrive here. */
function doPost(e) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const data = JSON.parse((e && e.postData && e.postData.contents) || "{}");
    if (data.kind === "order") addOrder(data);
    else if (data.kind === "feedback") addFeedback(data);
    else return out({ ok: false, error: "unknown kind" });
    rebuildCustomers();
    return out({ ok: true });
  } catch (err) {
    return out({ ok: false, error: String(err) });
  } finally {
    lock.releaseLock();
  }
}
function doGet() { return out({ ok: true, service: "CMC records" }); }
function out(obj) { return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON); }

/** Changing a Status (e.g. to Cancelled) refreshes the Customers tab. */
function onEdit(e) {
  const sh = e.range.getSheet();
  if (sh.getName() === TABS.orders.name && e.range.getColumn() <= O.status + 1 && e.range.getLastColumn() >= O.status + 1) rebuildCustomers();
}

/* ---------- helpers ---------- */
// Text that starts with = + - @ would be run as a formula by Sheets; store it as plain text.
function txt(v, max) {
  let s = String(v == null ? "" : v).replace(/[\u0000-\u0008\u000B-\u001F]/g, "").slice(0, max || 500);
  return /^[=+\-@]/.test(s) ? "'" + s : s;
}
function num(v) { const n = Number(v); return isFinite(n) && n >= 0 && n < 100000 ? n : 0; }
// Malaysian numbers in one format: 60XXXXXXXXX
function normPhone(v) {
  let d = String(v || "").replace(/\D/g, "");
  if (!d) return "";
  if (d.startsWith("0")) d = "6" + d;
  return d.slice(0, 15);
}
function prettyPhone(d) { return d ? "+" + d : ""; }

function addOrder(d) {
  const items = (Array.isArray(d.items) ? d.items : []).slice(0, 50).map((i) => ({
    name: txt(i.name, 80), qty: Math.min(50, Math.max(1, Math.round(num(i.qty)) || 1)), addons: (Array.isArray(i.addons) ? i.addons : []).slice(0, 5).map((a) => txt(a, 40)), price: num(i.price),
  }));
  const drinks = items.map((i) => `${i.qty}x ${i.name}${i.addons.length ? " (+ " + i.addons.join(", ") + ")" : ""}`).join("\n");
  const sh = SpreadsheetApp.getActive().getSheetByName(TABS.orders.name);
  sh.appendRow([
    txt(d.orderId, 20), new Date(), txt(d.name, 80), prettyPhone(normPhone(d.phone)), txt(drinks, 2000),
    Math.min(20, Math.round(num(d.free))), txt(d.type, 80), txt(d.address, 200), txt(d.when, 60), txt(d.payment, 60),
    num(d.subtotal), num(d.fee), num(d.total), txt(d.notes, 300), txt(d.lang, 10), "New", JSON.stringify(items),
  ]);
  sh.getRange(sh.getLastRow(), O.drinks + 1).setWrap(true);
}

function addFeedback(d) {
  const r = Math.round(num(d.rating));
  const rating = r >= 1 && r <= 5 ? r : "";
  const sh = SpreadsheetApp.getActive().getSheetByName(TABS.feedback.name);
  sh.appendRow([new Date(), txt(d.type, 40), rating, rating ? "★".repeat(rating) + "☆".repeat(5 - rating) : "",
    txt(d.message, 2000), txt(d.name, 80), txt(d.contact, 120), false]);
  sh.getRange(sh.getLastRow(), 8).insertCheckboxes();
}

/** Rebuilds Customers from Orders (cancelled orders don't count) and Feedback. */
function rebuildCustomers() {
  const ss = SpreadsheetApp.getActive();
  const orders = ss.getSheetByName(TABS.orders.name), fb = ss.getSheetByName(TABS.feedback.name), cu = ss.getSheetByName(TABS.customers.name);
  if (!orders || !fb || !cu) return;
  const rows = orders.getLastRow() > 1 ? orders.getRange(2, 1, orders.getLastRow() - 1, TABS.orders.headers.length).getValues() : [];
  const people = {};
  rows.forEach((r) => {
    const phone = normPhone(r[O.phone]);
    if (!phone) return;
    const p = people[phone] || (people[phone] = { name: "", orders: 0, spent: 0, free: 0, first: null, last: null, drinks: {}, rating: "", feedback: "", fbDate: null });
    const date = r[O.date] instanceof Date ? r[O.date] : null;
    if (r[O.name]) p.name = r[O.name];
    if (date && (!p.first || date < p.first)) p.first = date;
    if (date && (!p.last || date > p.last)) p.last = date;
    if (r[O.status] === "Cancelled") return;
    p.orders += 1;
    p.spent += Number(r[O.total]) || 0;
    p.free += Number(r[O.free]) || 0;
    try { JSON.parse(r[O.items] || "[]").forEach((i) => { p.drinks[i.name] = (p.drinks[i.name] || 0) + (i.qty || 1); }); } catch (err) { /* ignore */ }
  });
  // latest feedback that includes a phone number
  const fbRows = fb.getLastRow() > 1 ? fb.getRange(2, 1, fb.getLastRow() - 1, TABS.feedback.headers.length).getValues() : [];
  fbRows.forEach((r) => {
    const phone = normPhone(r[6]);
    if (!phone || !people[phone] || phone.length < 9) return;
    const p = people[phone], date = r[0] instanceof Date ? r[0] : null;
    if (!p.fbDate || (date && date > p.fbDate)) { p.fbDate = date; p.rating = r[3] || ""; p.feedback = r[4] || ""; }
  });
  const list = Object.keys(people).map((phone) => {
    const p = people[phone];
    const fav = Object.keys(p.drinks).sort((a, b) => p.drinks[b] - p.drinks[a])[0] || "";
    return [prettyPhone(phone), p.name, p.orders, p.spent, p.free, p.first || "", p.last || "", fav, p.rating, txt(p.feedback, 500)];
  }).sort((a, b) => (b[6] || 0) - (a[6] || 0));
  if (cu.getLastRow() > 1) cu.getRange(2, 1, cu.getLastRow() - 1, TABS.customers.headers.length).clearContent();
  if (list.length) cu.getRange(2, 1, list.length, TABS.customers.headers.length).setValues(list);
}
