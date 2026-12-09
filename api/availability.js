// GET /api/availability?date=YYYY-MM-DD&service=<id>&type=regular|after
// Returns the open slots for that day. If storage is not configured yet it
// falls back to the full schedule (booking will report the real error).
// GET /api/availability?from=YYYY-MM-DD&to=YYYY-MM-DD&service=<id>&addons=a,b
// Range mode (Tony Nov 17, 2026): per-date free/total slot counts for BOTH
// modes, so the booking wizard's date grid can show open / few left /
// fully booked. Counts only — never client names or booking details.
// At most 31 days per call.
const { kvGet, configured } = require("../lib/kv");
const { findService, parseDateLocal, dateKey, freeTimes, timesFor, dayIsFull, countActiveBookings, countsTowardCap, ADDON_IDS } = require("../lib/schedule");
const { studioForDate } = require("../lib/studio");

module.exports = async (req, res) => {
  try {
    const { date, service, type, addons, from, to } = req.query || {};
    const svc = findService(service);
    if (!svc) return res.status(400).json({ error: "Unknown treatment." });
    const addonIds = addons ? String(addons).split(",").map((s) => s.trim()).filter(Boolean) : [];
    // Multi-treatment (Tony Dec 9, 2026): a signed-in admin may ask for
    // whole treatments as extras (the dashboard walk-in); the website
    // stays on the four enhancements. One session check, only when the
    // request actually asks for a full treatment as an extra.
    const allowFull = addonIds.some((id) => !ADDON_IDS.includes(id))
      ? !!(await require("../lib/auth").getSession(req))
      : false;
    if (from || to) {
      const fromD = parseDateLocal(from);
      const toD = parseDateLocal(to);
      if (!fromD || !toD) return res.status(400).json({ error: "Choose a valid date range." });
      if (fromD.getTime() > toD.getTime()) return res.status(400).json({ error: "The range starts after it ends." });
      const days = Math.round((toD.getTime() - fromD.getTime()) / 86400000) + 1;
      if (days > 31) return res.status(400).json({ error: "That range is too long — at most 31 days." });
      const { listBookingsForDate } = require("../lib/bookings");
      const dates = {};
      const cur = new Date(fromD.getFullYear(), fromD.getMonth(), fromD.getDate());
      for (let i = 0; i < days; i++) {
        const key = dateKey(cur);
        const allRegular = timesFor(key, "regular", svc.id);
        const allAfter = timesFor(key, "after", svc.id);
        if (!configured()) {
          dates[key] = { regular: { free: allRegular.length, total: allRegular.length }, after: { free: allAfter.length, total: allAfter.length } };
        } else {
          const bookings = await listBookingsForDate(key);
          const { bufferMins, blocks, maxBookingsPerDay } = await studioForDate(key);
          const opts = { bufferMins, blocks };
          // Four appointments a day, whatever they are (Tony Nov 19) —
          // a full day shows no free slots. Consultations share the
          // cap with treatments (A4). After-hours is never bookable
          // online, so its free count is always zero.
          const full = countsTowardCap(svc.id) && dayIsFull(bookings, undefined, maxBookingsPerDay);
          dates[key] = {
            regular: { free: full ? 0 : freeTimes(key, "regular", service, bookings, opts, addonIds, allowFull).length, total: allRegular.length },
            after: { free: 0, total: allAfter.length },
          };
        }
        cur.setDate(cur.getDate() + 1);
      }
      return res.status(200).json({ from: dateKey(fromD), to: dateKey(toD), dates, storageConfigured: configured() });
    }
    if (!parseDateLocal(date)) return res.status(400).json({ error: "Choose a valid date." });
    // Override times (Tony Dec 9, 2026): a signed-in admin asking with
    // overrideGap=1 gets the times a walk-in could book with the gap
    // override on — free times plus gap-blocked ones. The session is
    // only checked when the flag is present, so public calls cost
    // nothing extra, and the public booking path never honours the
    // override — this leaks nothing bookable.
    let overrideGap = false;
    if (req.query.overrideGap === "1" || req.query.overrideGap === "true") {
      const { getSession } = require("../lib/auth");
      overrideGap = !!(await getSession(req));
    }
    // Whole-visit length (Tony Dec 9, 2026): the dashboard already
    // knows the combined minutes for a multi-person booking (the same
    // treatment twice counts twice) — a signed-in admin may pass it
    // as mins, and the free times fit the whole visit. The public
    // path never sends it, so nothing changes there.
    let durOverride = null;
    if (req.query.mins != null && req.query.mins !== "") {
      const { getSession } = require("../lib/auth");
      if (await getSession(req)) {
        const m = Number(req.query.mins);
        if (Number.isFinite(m) && m > 0 && m <= 720) durOverride = m;
      }
    }
    // After-hours is by request through the studio — never offered online
    // (Tony Nov 19, 2026). The dashboard needs the real times, though:
    // the studio books Private Hours walk-ins and moves from there, and
    // this endpoint is the dashboard's only time source. A signed-in admin
    // gets the real after-hours times; everyone else still gets none.
    if (type === "after") {
      const { getSession } = require("../lib/auth");
      const admin = await getSession(req);
      if (!admin) return res.status(200).json({ date, times: [], dayFull: false, bookedCount: 0, storageConfigured: configured() });
      const allAfter = timesFor(date, "after", svc.id);
      if (!configured()) return res.status(200).json({ date, times: allAfter, storageConfigured: false });
      const { listBookingsForDate } = require("../lib/bookings");
      const bookingsAfter = await listBookingsForDate(date);
      const { bufferMins, blocks, maxBookingsPerDay } = await studioForDate(date);
      const bookedCountAfter = countActiveBookings(bookingsAfter);
      const dayFullAfter = countsTowardCap(svc.id) && dayIsFull(bookingsAfter, undefined, maxBookingsPerDay);
      return res.status(200).json({ date, times: dayFullAfter ? [] : freeTimes(date, "after", service, bookingsAfter, { bufferMins, blocks, overrideGap }, addonIds, allowFull, durOverride), dayFull: dayFullAfter, bookedCount: bookedCountAfter, storageConfigured: true });
    }
    const all = timesFor(date, "regular", svc.id);
    if (!configured()) return res.status(200).json({ date, times: all, storageConfigured: false });
    const { listBookingsForDate } = require("../lib/bookings");
    const bookings = await listBookingsForDate(date);
    const { bufferMins, blocks, maxBookingsPerDay } = await studioForDate(date);
    const bookedCount = countActiveBookings(bookings);
    // A full day blocks every booking, consultations included (A4).
    const dayFull = countsTowardCap(svc.id) && dayIsFull(bookings, undefined, maxBookingsPerDay);
    return res.status(200).json({ date, times: dayFull ? [] : freeTimes(date, "regular", service, bookings, { bufferMins, blocks, overrideGap }, addonIds, allowFull, durOverride), dayFull, bookedCount, storageConfigured: true });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};
