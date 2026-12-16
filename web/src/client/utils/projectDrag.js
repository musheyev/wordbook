/**
 * My Projects: what dragging on the chart changes (components/ProjectGantt.js).
 *
 *   moveTo       a bar or a diamond dropped on another day  → { start }
 *   resizeTo     a bar's right end dropped on another day   → { days, unit }
 *   linkProblem  may this task wait for that one? ('' = yes)
 *   linkTo       then                                       → { after, start }
 *
 * Each gives only the fields to change on the one task dragged; the tasks
 * after it move by themselves, because their dates are worked out from it
 * (utils/projectSchedule.js). Pure functions, no React and no pointer, so the
 * chart can call them for every step of a drag, and the tests can too.
 *
 * Days are day numbers (projectSchedule.toDay). `tasks` is at least the whole
 * project of the task.
 */
import { schedule, toDay, fromDay, nextWorkday, isWorkday, holidaySet, makesLoop } from './projectSchedule.js';

const placeOf = (tasks, task, holidays) => schedule(tasks.map((t) => (t.id === task.id ? task : t)), { holidays }).get(task.id);

/**
 * Move a task so it starts on `day` (the next workday, if that's a day off).
 *
 * A task that waits for others can't start before they end (decided). Dropped
 * there or earlier, it has no date of its own and follows them; dropped later,
 * the day becomes its "not before" date, as if set in the task window.
 *
 * @returns {{start: string|null}}
 */
export function moveTo(tasks, task, day, { holidays = [] } = {}) {
    const date = fromDay(nextWorkday(day, holidaySet(holidays)));
    if (!(task.after || []).length) return { start: date };
    const earliest = placeOf(tasks, { ...task, start: null }, holidays).start;
    return { start: date > earliest ? date : null };
}

/**
 * Make a task end on `day`: whole workdays, at least one. (Part days are set
 * in the task window.) Dropped where it ended before, it keeps the length it
 * had, so a 4-hour task isn't turned into a day by picking up its end.
 *
 * @returns {{days: number, unit: string}}
 */
export function resizeTo(tasks, task, day, { holidays = [] } = {}) {
    const now = placeOf(tasks, task, holidays);
    if (day === toDay(now.end)) return { days: task.days, unit: task.unit || 'days' };
    const off = holidaySet(holidays);
    let days = 0;
    for (let d = toDay(now.start); d <= day; d += 1) if (isWorkday(d, off)) days += 1;
    days = Math.min(999, Math.max(1, days));
    // One that starts mid-day (after a part-day task) runs half a day over: a day less, then.
    if (days > 1 && toDay(placeOf(tasks, { ...task, days, unit: 'days' }, holidays).end) > day) days -= 1;
    return { days, unit: 'days' };
}

/** Why `task` can't wait for `before`, in words for the user; '' when it can. */
export function linkProblem(tasks, task, before) {
    if (!task || task.id === before.id) return 'Drop it on another task';
    if (task.projectId !== before.projectId) return 'Only tasks of the same project can be linked';
    if ((task.after || []).includes(before.id)) return `It already waits for ${before.name}`;
    if (makesLoop(tasks, task.id, [...(task.after || []), before.id])) return 'They would wait for each other';
    return '';
}

/**
 * `task` also waits for `before`. If it waited for nothing, it now starts when
 * that ends, so the date it had goes. If it waited for something already, its
 * date means "not before", and stays.
 *
 * @returns {{after: string[], start: string|null}}
 */
export function linkTo(task, before) {
    const after = task.after || [];
    return { after: [...after, before.id], start: after.length ? task.start || null : null };
}
