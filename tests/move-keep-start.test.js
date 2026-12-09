// node tests/move-keep-start.test.js — Dec 9, 2026: the Move panel's
// "New time" dropdown only listed FREE times, so it never offered the
// booking's own start time. Sarah could not keep the start and only
// change the end: the form defaulted to the next free time (11:30 AM
// for Lynda) and an 11:00 AM end was refused ("The end time has to
// be after the start time"). The dropdown must now include the
// booking's current start, selected by default, on the booking's own
// day. Server side already accepts that save — moveBooking excludes
// the booking itself from overlap checks — so the server path is
// pinned here with the pure functions it relies on. A direct
// moveBooking call is NOT tested: it writes to real KV and sends a
// real move email. The shipped loadTimesInto is run here against
// stubbed fetch/DOM.
const assert = require("assert");
const fs = require("fs"), path = require("path");
const S = require("../lib/schedule");
let n = 0;
const t = (name, fn) => { fn(); n++; console.log("PASS", name); };
const at = async (name, fn) => { await fn(); n++; console.log("PASS", name); };

// --- pull the shipped functions out of the dashboard ---
const html = fs.readFileSync(path.join(__dirname, "..", "admin", "dashboard.html"), "utf8");
function extractFn(src, name) {
  const start = src.indexOf("function " + name + "(");
  assert(start >= 0, name + " not found in dashboard.html");
  let i = src.indexOf("{", start), depth = 0;
  for (; i < src.length; i++) {
    if (src[i] === "{") depth++;
    else if (src[i] === "}") { depth--; if (depth === 0) return src.slice(start, i + 1); }
  }
  throw new Error("unbalanced braces in " + name);
}
const shipped = extractFn(html, "mcalTimeMin") + "\n" + extractFn(html, "loadTimesInto");
assert(shipped.includes("keepTime"), "loadTimesInto must take a keepTime");
eval(shipped); // defines mcalTimeMin + loadTimesInto in this scope

// --- stub DOM + fetch ---
function fakeSelect() {
  let inner = "";
  const el = { options: [] };
  Object.defineProperty(el, "innerHTML", {
    get() { return inner; },
    set(v) {
      inner = v;
      el.options = [];
      const re = /<option value="([^"]*)"( selected)?>([^<]*)<\/option>/g;
      let m;
      while ((m = re.exec(v))) el.options.push({ value: m[1], selected: !!m[2], label: m[3] });
    },
  });
  Object.defineProperty(el, "value", {
    get() {
      const s = el.options.find((o) => o.selected);
      return s ? s.value : (el.options[0] ? el.options[0].value : "");
    },
  });
  return el;
}
async function run(times, keep) {
  global.fetch = async () => ({ json: async () => ({ times }) });
  const sel = fakeSelect();
  loadTimesInto(sel, "2026-12-16", "classic-facial", "regular", false, keep);
  await new Promise((r) => setTimeout(r, 10));
  return sel;
}
const values = (sel) => sel.options.map((o) => o.value);

(async () => {
  await at("Lynda's case: 9:30 AM is kept and selected when free times start at 11:30 AM", async () => {
    const sel = await run(["11:30 AM", "12:00 PM"], "9:30 AM");
    assert.deepStrictEqual(values(sel), ["9:30 AM", "11:30 AM", "12:00 PM"]);
    assert.strictEqual(sel.value, "9:30 AM");
    assert.strictEqual(sel.options[0].label, "9:30 AM (current time)");
  });
  await at("keep time already free is not duplicated, just marked current", async () => {
    const sel = await run(["9:30 AM", "10:00 AM"], "9:30 AM");
    assert.deepStrictEqual(values(sel), ["9:30 AM", "10:00 AM"]);
    assert.strictEqual(sel.value, "9:30 AM");
  });
  await at("no keep time: first free time is selected, nothing marked current", async () => {
    const sel = await run(["11:30 AM", "12:00 PM"], null);
    assert.deepStrictEqual(values(sel), ["11:30 AM", "12:00 PM"]);
    assert.strictEqual(sel.value, "11:30 AM");
    assert(!sel.options.some((o) => /current time/.test(o.label)));
  });
  await at("fully booked day: the keep time alone is offered", async () => {
    const sel = await run([], "9:30 AM");
    assert.deepStrictEqual(values(sel), ["9:30 AM"]);
    assert.strictEqual(sel.value, "9:30 AM");
  });
  await at("fully booked day, no keep time: no free times message", async () => {
    const sel = await run([], null);
    assert(/No free times/.test(sel.innerHTML));
  });
  await at("keep time sorts into the middle of the list", async () => {
    const sel = await run(["9:00 AM", "11:30 AM"], "10:00 AM");
    assert.deepStrictEqual(values(sel), ["9:00 AM", "10:00 AM", "11:30 AM"]);
    assert.strictEqual(sel.value, "10:00 AM");
  });

  // --- wiring: both Move entry points keep the start on the booking's own day ---
  t("both Move refresh closures pass the current start only on its own day", () => {
    const hits = html.split("b.date) ? b.time : null").length - 1;
    assert.strictEqual(hits, 2, "expected the keep wiring in the talk flow and the calendar-row flow, found " + hits);
  });
  t("Move panel copy says the current time is listed", () => {
    assert(html.includes("plus your current time"));
  });

  // --- server path for the unchanged-start save (what moveBooking checks) ---
  t("server: 9:30 AM is a valid Classic slot on Dec 16", () => {
    assert(S.timesFor("2026-12-16", "regular", "classic-facial").includes("9:30 AM"));
  });
  t("server: same start 9:30 + stretched end 11:00 fits once the booking itself is excluded", () => {
    const day = [{ id: "lynda", service: "classic-facial", addons: [], time: "9:30 AM" }];
    const others = day.filter((x) => x.id !== "lynda"); // exactly what moveBooking does
    assert.strictEqual(S.parseEndTime("11:00", 570, 55, "Classic Facial"), 660);
    assert(!S.slotTaken(others, 570, 90, { bufferMins: 60, blocks: [] }));
  });

  console.log(n + " move keep-start tests passed");
})().catch((e) => { console.error(e); process.exit(1); });
