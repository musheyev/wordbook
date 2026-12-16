// My Projects: works out when each task starts and ends.
//
// A task is stored with how many workdays it takes (`days`) and what it
// waits for (`after`, ids of other tasks in the project). A task that waits
// for nothing has a `start` of its own. Every other task starts when the
// last task it waits for ends; it may also have a `start`, meaning "not
// before": then it starts on the later of the two (decided). An arrow is
// never broken: a task never starts before what it waits for is done. Because those dates
// are worked out here each time (not saved), changing one task's length
// moves every task after it at once.
//
// Weekends don't count. A task of 5 days that starts on a Thursday runs Thu,
// Fri, Mon, Tue, Wed: it ends on Wednesday, and its bar on the chart still
// spans the weekend in between. A start that falls on a weekend moves to the
// Monday.
//
// A task can also take part of a day: 1.5 days, or 4 hours (a workday is 8
// hours, decided). Inside, lengths are counted in half hours, 16 to a day,
// so the sums are whole numbers. A task that waits starts the moment the last
// thing it waits for ends, even mid-day: two 4-hour tasks, one after the
// other, share one day. A task that ends exactly at the end of a day is
// followed the next workday, so projects of whole days work as they always
// did. A task with a start date of its own starts at the beginning of that day.
// On the chart a bar fills every day the task touches (decided), so those two
// 4-hour tasks show as two one-day bars on the same day, one under the other.
//
// Holidays count exactly like weekends (decided): the user keeps one list of
// dates for all their projects, and those days are skipped too. Every
// function below takes them as `off`, a Set of day numbers (holidaySet).
//
// A milestone ("Handover", `milestone: true`) is a moment, not work: a date
// and no length. One that waits is reached the day the last thing it waits
// for ends (decided), or on its "not before" date if that's later. What waits
// for a milestone goes on from there: after one that has only a date, the
// next workday, like after a task that ends that day.
//
// Dates come and go as "YYYY-MM-DD" strings. Inside, each date is a day
// number: days since 1 Jan 1970, counted in UTC so time zones and
// daylight-saving changes can't shift a date by one.
//
// Example:
//   schedule([
//     { id: 'a', days: 5, after: [], start: '2026-11-16' },   // Mon
//     { id: 'b', days: 3, after: ['a'] },
//   ])
//   → Map { 'a' => { start: '2026-11-16', end: '2026-11-20' },   // Mon–Fri
//           'b' => { start: '2026-11-23', end: '2026-11-25' } }  // Mon–Wed

const DAY_MS = 86400000;

/** "YYYY-MM-DD" → day number. */
export function toDay(date) {
    const [y, m, d] = String(date).split('-').map(Number);
    return Math.round(Date.UTC(y, m - 1, d) / DAY_MS);
}

/** Day number → "YYYY-MM-DD". */
export function fromDay(day) {
    return new Date(day * DAY_MS).toISOString().slice(0, 10);
}

/** Today on this computer's calendar, as "YYYY-MM-DD". */
export const todayDate = () => localDate(new Date());

/** The day a moment falls on, on this computer's calendar, as "YYYY-MM-DD". */
export function localDate(time) {
    const pad = (n) => String(n).padStart(2, '0');
    return `${time.getFullYear()}-${pad(time.getMonth() + 1)}-${pad(time.getDate())}`;
}

/** 0 = Sunday … 6 = Saturday. Day 0 (1 Jan 1970) was a Thursday. */
export const weekday = (day) => (((day + 4) % 7) + 7) % 7;

const NO_DAYS_OFF = new Set();

/**
 * The holidays as day numbers, for the functions here.
 * @param {Array<string|{date: string}>} [holidays] "YYYY-MM-DD" or { date, name }
 */
export function holidaySet(holidays) {
    return new Set((holidays || []).map((h) => toDay(typeof h === 'string' ? h : h.date)));
}

/** Not a Saturday, a Sunday or a holiday. */
export const isWorkday = (day, off = NO_DAYS_OFF) => weekday(day) !== 0 && weekday(day) !== 6 && !off.has(day);

/** The day itself if it's a workday, else the next one. */
export function nextWorkday(day, off = NO_DAYS_OFF) {
    let d = day;
    // A guard against a list that blocks every day (it can't, but never loop forever).
    for (let n = 0; !isWorkday(d, off) && n < 3660; n += 1) d += 1;
    return d;
}

/** Hours in a workday (decided). */
export const HOURS_A_DAY = 8;
/** Half hours in a workday: the smallest step a task's length can take. */
const SLOTS = HOURS_A_DAY * 2;

/** A task's length in half hours: `days` may be a fraction (0.5 = 4 hours). At least one. */
const slotsOf = (days) => Math.max(1, Math.round((Number(days) || 1) * SLOTS));

/**
 * When a task ends, if it starts on day `start` with `from` half hours of
 * that day already gone (0 = at the beginning of the day).
 *
 * @returns {{day: number, at: number}} the day it ends on, and how many half
 *   hours of that day are gone when it ends (1–16; 16 = the end of the day)
 */
export function finish(start, from, days, off = NO_DAYS_OFF) {
    let day = nextWorkday(start, off);
    let at = from;
    let left = slotsOf(days);
    // Use up the rest of each day, then go on to the next workday.
    while (left > SLOTS - at) {
        left -= SLOTS - at;
        day = nextWorkday(day + 1, off);
        at = 0;
    }
    return { day, at: at + left };
}

/**
 * The last workday of a task that starts at the beginning of `start` and
 * takes `days` workdays (the start day counts as the first; 1.5 days ends on
 * the second day).
 */
export function endDay(start, days, off = NO_DAYS_OFF) {
    return finish(start, 0, days, off).day;
}

/**
 * Start and end of every task.
 *
 * @param {Array<{id: string, days: number, after?: string[], start?: string|null, milestone?: boolean}>} tasks
 *   (`days` may be a fraction: 0.5 is 4 hours)
 *   one project's tasks (or several projects': ids are unique)
 * @param {{today?: string, holidays?: Array}} [options] `today`: the date used
 *   for a task with no start (only possible with damaged data), defaults to
 *   today; `holidays`: days skipped like weekends ("YYYY-MM-DD" or { date })
 * @returns {Map<string, {start: string, end: string}>}
 */
export function schedule(tasks, { today = todayDate(), holidays = [] } = {}) {
    const off = holidaySet(holidays);
    const byId = new Map(tasks.map((t) => [t.id, t]));
    const days = new Map();         // id → { start, end, endAt } (day numbers; endAt in half hours)
    const working = new Set();      // ids being worked out right now (to stop at a loop)

    function place(task) {
        if (days.has(task.id)) return days.get(task.id);
        working.add(task.id);
        // Tasks it waits for that exist (a deleted one is skipped) and aren't
        // part of a loop (the server refuses loops; this is only a guard).
        const before = (task.after || []).map((id) => byId.get(id)).filter((t) => t && !working.has(t.id));
        // The one that ends last (latest day, then latest in that day).
        const last = before.length
            ? before.map(place).reduce((a, b) => (b.end * SLOTS + b.endAt > a.end * SLOTS + a.endAt ? b : a))
            : null;
        if (task.milestone) {
            // No length: it starts and ends at one moment. On a date of its
            // own, that's the end of the day.
            const own = task.start || !last ? nextWorkday(toDay(task.start || today), off) : null;
            const placed = last && (own == null || own <= last.end)
                ? { start: last.end, end: last.end, endAt: last.endAt }
                : { start: own, end: own, endAt: SLOTS };
            working.delete(task.id);
            days.set(task.id, placed);
            return placed;
        }
        let start;
        let from = 0;               // half hours of the start day already gone
        if (last) {
            if (last.endAt >= SLOTS) start = nextWorkday(last.end + 1, off);   // ended with the day: next workday
            else { start = last.end; from = last.endAt; }                       // ended mid-day: same day, from then
            // "Not before" a later date: wait for that day, from its beginning.
            const notBefore = task.start ? nextWorkday(toDay(task.start), off) : null;
            if (notBefore != null && notBefore > start) { start = notBefore; from = 0; }
        } else {
            start = nextWorkday(toDay(task.start || today), off);
        }
        const end = finish(start, from, task.days, off);
        const placed = { start, end: end.day, endAt: end.at };
        working.delete(task.id);
        days.set(task.id, placed);
        return placed;
    }

    tasks.forEach(place);
    const out = new Map();
    days.forEach((value, id) => out.set(id, { start: fromDay(value.start), end: fromDay(value.end) }));
    return out;
}

/**
 * The tasks that move when `taskId` moves: every task that waits for it,
 * directly or through other tasks. In the order of `tasks`.
 * ("If this changes, Install cabinets, Countertops and Paint move with it.")
 *
 * @returns {string[]} their ids
 */
export function movesWith(tasks, taskId) {
    const moved = new Set([taskId]);
    let grew = true;
    while (grew) {
        grew = false;
        for (const t of tasks) {
            if (!moved.has(t.id) && (t.after || []).some((id) => moved.has(id))) {
                moved.add(t.id);
                grew = true;
            }
        }
    }
    moved.delete(taskId);
    return tasks.filter((t) => moved.has(t.id)).map((t) => t.id);
}

/**
 * Before deleting `taskId`: the tasks that wait only for it will then wait
 * for nothing, so they need a start of their own. They keep the start they
 * have now. Sent to the server with the delete (DELETE …/tasks/:id { starts }).
 *
 * @returns {Object<string, string>} { taskId: "YYYY-MM-DD" }
 */
export function startsAfterDeleting(tasks, taskId, options) {
    const now = schedule(tasks, options);
    const starts = {};
    tasks.forEach((t) => {
        const after = t.after || [];
        if (t.id !== taskId && after.length && after.every((id) => id === taskId)) {
            starts[t.id] = now.get(t.id).start;
        }
    });
    return starts;
}

/**
 * Would `taskId` waiting for `after` make a loop (A waits for B, B waits
 * for A)? Used to leave such tasks out of the "Waits for" choices. The
 * server checks this too.
 */
export function makesLoop(tasks, taskId, after) {
    const waitsFor = new Map(tasks.map((t) => [t.id, t.after || []]));
    waitsFor.set(taskId, after);
    const seen = new Set();
    const stack = [...after];
    while (stack.length) {
        const id = stack.pop();
        if (id === taskId) return true;
        if (seen.has(id)) continue;
        seen.add(id);
        stack.push(...(waitsFor.get(id) || []));
    }
    return false;
}

/**
 * First start and last end of a set of scheduled tasks: a project's whole
 * span, the dark line on its row in "All projects". Null when it has none.
 *
 * @param {Map<string, {start: string, end: string}>} placed from schedule()
 * @param {string[]} ids the project's task ids
 */
export function span(placed, ids) {
    const dates = ids.map((id) => placed.get(id)).filter(Boolean);
    if (!dates.length) return null;
    return {
        start: dates.map((d) => d.start).sort()[0],
        end: dates.map((d) => d.end).sort().slice(-1)[0],
    };
}

// A task's length as typed and shown. It's stored in workdays (`days`, 0.5 =
// 4 hours); `unit` says whether it was typed in "days" or "hours", so it can
// be shown the same way.

/** A number without trailing zeros: 1.5, 0.0625, 4. */
const plain = (n) => String(parseFloat(Number(n).toFixed(4)));

/** What's typed in the task window for this task: 4 (hours) for days 0.5 and unit "hours". */
export const amountOf = (task) => (task.unit === 'hours' ? task.days * HOURS_A_DAY : task.days);

/** Workdays from what's typed: 4 hours → 0.5. */
export const daysFrom = (amount, unit) => (unit === 'hours' ? Number(amount) / HOURS_A_DAY : Number(amount));

/**
 * A task's length in words: "4h" / "1.5" (the Days column), or with
 * `long`, "4 hours" / "1.5 days" / "1 day". A milestone has none: "" / "milestone".
 */
export function lengthLabel(task, { long = false } = {}) {
    if (task.milestone) return long ? 'milestone' : '';
    const amount = plain(amountOf(task));
    if (task.unit === 'hours') return long ? `${amount} ${amount === '1' ? 'hour' : 'hours'}` : `${amount}h`;
    return long ? `${amount} ${amount === '1' ? 'day' : 'days'}` : amount;
}

/**
 * The days a chart shows (on screen and in Excel): from 2 days before today
 * or the first task, whichever is earlier, to a Sunday at least `after` days
 * past today or the last task. Starting close to today (decided) leaves
 * little empty space on the left; days further back are scrolled to, not shown.
 *
 * @param {Array<{start: string, end: string}>} placedList the shown tasks' dates
 * @param {number} today a day number
 * @param {{after?: number}} [options] days to show past the end
 * @returns {{first: number, last: number, count: number}} day numbers
 */
export function chartRange(placedList, today, { after = 10 } = {}) {
    const starts = placedList.map((p) => toDay(p.start));
    const ends = placedList.map((p) => toDay(p.end));
    const first = Math.min(today, ...starts) - 2;
    let last = Math.max(today, ...ends) + after;
    while (weekday(last) !== 0) last += 1;
    return { first, last, count: last - first + 1 };
}
