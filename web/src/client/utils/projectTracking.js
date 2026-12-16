/**
 * My Projects: is it on time? Works out, from the tasks and their dates
 * (utils/projectSchedule.js):
 *
 *   Late      a task past its last day that isn't done, and by how many workdays
 *   At risk   a task that isn't late itself but waits for one that is
 *   Per cent  how much of a group or a project is done
 *   Slip      how much later (+) or earlier (−) a task ends than in the saved plan
 *
 * Nothing here moves a date (decided): a late task and the tasks waiting for
 * it stay where they are and are only marked. Pure functions, no React, so
 * the chart, the side panel, Excel and the tests all share them.
 */
import { toDay, isWorkday, holidaySet, todayDate } from './projectSchedule.js';

/** The per cents that can be picked for a task that isn't done. */
export const PROGRESS_CHOICES = [0, 25, 50, 75];

/**
 * How far along a task is, 0 to 100. Done is 100, whatever was picked before.
 * A milestone is reached (100) or not (0), with nothing in between (decided).
 */
export const percentOf = (task) => (task.done ? 100 : task.milestone ? 0 : task.progress || 0);

/** "Not started", "50%", "Done". */
export const progressLabel = (percent) => (percent >= 100 ? 'Done' : percent > 0 ? `${percent}%` : 'Not started');

/** The workdays after day `from`, up to and including day `to` (day numbers; 0 if `to` isn't later). */
function workdaysAfter(from, to, off) {
    let count = 0;
    for (let day = from + 1; day <= to; day += 1) if (isWorkday(day, off)) count += 1;
    return count;
}

/**
 * Which tasks are late or at risk.
 *
 * Late counts workdays, like a task's length: one that should have ended on
 * Friday isn't late over the weekend, and is 1 day late on Monday.
 *
 * At risk is only the tasks waiting directly for a late one. Marking the
 * whole chain after it would turn most of a project amber for one late task.
 *
 * @param {Array} tasks
 * @param {Map<string, {start: string, end: string}>} placed
 * @param {{today?: string, holidays?: Array}} [options]
 * @returns {{late: Map<string, number>, risk: Set<string>, today: string}} late: task id → workdays late
 */
export function trackTasks(tasks, placed, { today = todayDate(), holidays = [] } = {}) {
    const off = holidaySet(holidays);
    const now = toDay(today);
    const late = new Map();
    tasks.forEach((t) => {
        const dates = placed.get(t.id);
        if (t.done || !dates) return;
        const days = workdaysAfter(toDay(dates.end), now, off);
        if (days > 0) late.set(t.id, days);
    });
    const risk = new Set(tasks
        .filter((t) => !t.done && !late.has(t.id) && (t.after || []).some((id) => late.has(id)))
        .map((t) => t.id));
    return { late, risk, today };
}

/** How many of these tasks are late, and how many at risk. */
export const countTracked = (tracking, ids) => ({
    late: ids.filter((id) => tracking.late.has(id)).length,
    risk: ids.filter((id) => tracking.risk.has(id)).length,
});

/**
 * What's in a list, in words: { tasks: 6, done: 1, milestones: 2, reached: 1 }.
 * Milestones are counted apart from tasks.
 */
export function countKinds(tasks) {
    const milestones = tasks.filter((t) => t.milestone);
    const work = tasks.filter((t) => !t.milestone);
    return {
        tasks: work.length, done: work.filter((t) => t.done).length,
        milestones: milestones.length, reached: milestones.filter((t) => t.done).length,
    };
}

/** "2 days late" */
export const lateLabel = (days) => `${days} ${days === 1 ? 'day' : 'days'} late`;

/**
 * How much of these tasks is done, 0 to 100. A task counts for its length
 * (decided), so 10 days of work weigh more than 1:
 *   2 days done + 3 days at 50% + 3 days not started = 3.5 of 8 days = 44%
 * 100 only when every task is done, not when it merely rounds up to it.
 * Milestones aren't work, so they don't count.
 *
 * @returns {number|null} null when there are no tasks
 */
export function percentDone(tasks) {
    const work = tasks.filter((t) => !t.milestone);
    const all = work.reduce((sum, t) => sum + t.days, 0);
    if (!all) return null;
    const percent = Math.round(work.reduce((sum, t) => sum + t.days * percentOf(t), 0) / all);
    return percent >= 100 && !work.every((t) => t.done) ? 99 : percent;
}

/**
 * How many workdays later (+) or earlier (−) `end` is than `planned`. Dates
 * with only days off between them count as the same.
 */
export function slipDays(planned, end, holidays = []) {
    const off = holidaySet(holidays);
    const [a, b] = [toDay(planned), toDay(end)];
    return b >= a ? workdaysAfter(a, b, off) : -workdaysAfter(b, a, off);
}

/** "+3 days", "−1 day", "on plan". */
export function slipLabel(days) {
    if (!days) return 'on plan';
    const n = Math.abs(days);
    return `${days > 0 ? '+' : '−'}${n} ${n === 1 ? 'day' : 'days'}`;
}

/** The plan to save: every task's dates as they are now (POSTed as it is; api/projects.js savePlan). */
export function makePlan(tasks, placed, today = todayDate()) {
    const dates = {};
    tasks.forEach((t) => { if (placed.has(t.id)) dates[t.id] = { ...placed.get(t.id) }; });
    return { date: today, tasks: dates };
}

/** The last day in a plan, of all its tasks or just these; null if none of them is in it. */
export function plannedEnd(plan, ids = Object.keys(plan.tasks)) {
    return ids.map((id) => plan.tasks[id]).filter(Boolean).map((d) => d.end).sort().slice(-1)[0] || null;
}

/**
 * The slip of a group of tasks: where the last of them ends now, against
 * where the last of them ended in the plan. Null if none was in the plan.
 */
export function groupSlip(plan, ids, span, holidays) {
    const planned = plannedEnd(plan, ids);
    return planned && span ? slipDays(planned, span.end, holidays) : null;
}
