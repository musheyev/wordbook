/**
 * Project files: one project saved as a file that anyone can open at
 * /open without an account (pages/ProjectFilePage.js), read-only.
 *
 * Why JSON (decided): the app already sends projects back and forth as JSON
 * (JavaScript Object Notation: text made of {"name": value} pairs), so the
 * browser writes and reads it with JSON.stringify / JSON.parse and no
 * library. A file looks like this:
 *
 *   {
 *     "format": "myremembrancer-project",   ← what kind of file this is
 *     "version": 1,                         ← bumped if the shape ever changes
 *     "exportedAt": "2026-12-13T17:40:00.000Z",
 *     "project": { "name": "Kitchen remodel", "color": "blue" },
 *     "tasks": [ { "id": "t1", "name": "Measure and plan",
 *                  "starts": "2026-11-16", "ends": "2026-11-20",
 *                  "days": 5, "unit": "days", "after": [], "progress": 50,
 *                  "updates": [ { "date": "2026-11-18", "text": "…" } ], ... } ],
 *     "plan": { "date": "2026-11-01", "tasks": { "t1": { "start", "end" } } },  ← if one was saved
 *     "groups": [ { "id": "g1", "name": "Prep", "order": 0, "color": "teal" } ],
 *     "holidays": [ { "date": "2026-12-25", "name": "Christmas" } ],
 *     "layout": { "widths": {}, "folded": [], "tableFolded": false }
 *   }
 *
 * Dates are frozen (decided): each task carries the "starts" and "ends" it
 * had on the day it was exported, so the copy shows exactly what was sent,
 * even if the app's date rules change later. Linked notes travel as their
 * titles only: the notes themselves stay private to the account.
 *
 * A milestone has "milestone": true, and its "starts" and "ends" are the same.
 *
 * Files made before progress, updates, plans and milestones were added simply
 * lack them, and open as before; an older copy of the app ignores them (a
 * milestone shows as a one-day bar there). So the version stays 1.
 *
 * A file is someone else's text, so reading one (readProjectFile) checks
 * every field and builds clean objects from scratch: anything unknown is
 * dropped, and anything wrong stops with a short message instead of
 * reaching the chart.
 */
import { COLOR_CHOICES } from './projectColors.js';
import { PROGRESS_CHOICES } from './projectTracking.js';

export const FILE_FORMAT = 'myremembrancer-project';
export const FILE_VERSION = 1;
/** The biggest file /open accepts (a 300-task project is about 100 KB). */
export const MAX_FILE_BYTES = 5 * 1024 * 1024;

const MAX_TASKS = 2000;
const MAX_GROUPS = 500;
const MAX_UPDATES = 200;
const COLOR_KEYS = new Set(COLOR_CHOICES.map((c) => c.key));
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
/** The days on either side of a project whose holidays go in its file (the chart shows a little more than the project). */
const HOLIDAY_MARGIN_DAYS = 60;

/** True for a real calendar date written "2026-12-13" (not "2026-02-30"). */
export function isDate(value) {
    if (typeof value !== 'string' || !DATE_RE.test(value)) return false;
    const [y, m, d] = value.split('-').map(Number);
    const date = new Date(Date.UTC(y, m - 1, d));
    return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

/** "2026-12-13" moved by `days` days. */
const addDays = (date, days) => {
    const [y, m, d] = date.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
};

/**
 * The file's name: "Kitchen remodel.project.json". Characters that file
 * systems don't allow (/ \ : * ? " < > |) become spaces.
 */
export function projectFileName(name) {
    // eslint-disable-next-line no-control-regex
    const safe = String(name || '').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100);
    return `${safe || 'Project'}.project.json`;
}

/**
 * Build the file for one project (as a plain object; JSON.stringify makes
 * it text).
 *
 * @param {object} p
 * @param {{name: string}} p.project
 * @param {string} p.color the project's colour name ("blue"), from its place in the list
 * @param {Array} p.tasks the project's tasks, as the store has them
 * @param {Array} p.groups the project's groups
 * @param {Map<string, {start: string, end: string}>} p.placed each task's dates (utils/projectSchedule.js)
 * @param {Array<{date: string, name?: string}>} [p.holidays] all of the account's holidays; only those near the project go in
 * @param {object} [p.layout] the chart table's column layout
 * @param {Date} [p.now]
 */
export function makeProjectFile({ project, color, tasks, groups, placed, holidays = [], layout, now = new Date() }) {
    const ids = new Set(tasks.map((t) => t.id));
    const groupIds = new Set(groups.map((g) => g.id));
    const outTasks = tasks.filter((t) => placed.has(t.id)).map((t) => {
        const { start, end } = placed.get(t.id);
        const after = (t.after || []).filter((id) => ids.has(id));
        const task = {
            id: t.id,
            name: t.name || '',
            starts: start,
            ends: end,
            days: t.days,
            unit: t.unit === 'hours' ? 'hours' : 'days',
            after,
            who: t.who || '',
            group: t.group && groupIds.has(t.group) ? t.group : null,
            color: COLOR_KEYS.has(t.color) ? t.color : null,
            lines: t.lines || 1,
            done: t.done || null,
            progress: t.progress || 0,
            milestone: t.milestone === true,
            updates: (t.updates || []).map((u) => ({ date: u.date, text: u.text })),
            order: t.order || 0,
            // Titles only: a note itself stays in its owner's account.
            notes: (t.notes || []).map((n) => String((n && n.title) || 'Untitled note')),
        };
        // A waiting task's own date means "not before" (decided in #103).
        if (after.length && t.start) task.notBefore = t.start;
        return task;
    });
    // Holidays near the project only: the rest say nothing about it.
    const starts = outTasks.map((t) => t.starts).sort();
    const ends = outTasks.map((t) => t.ends).sort();
    const from = starts.length ? addDays(starts[0], -HOLIDAY_MARGIN_DAYS) : null;
    const to = ends.length ? addDays(ends[ends.length - 1], HOLIDAY_MARGIN_DAYS) : null;
    return {
        format: FILE_FORMAT,
        version: FILE_VERSION,
        exportedAt: now.toISOString(),
        project: { name: project.name, color: COLOR_KEYS.has(color) ? color : 'blue' },
        tasks: outTasks,
        groups: groups.map((g) => ({ id: g.id, name: g.name || '', order: g.order || 0, color: COLOR_KEYS.has(g.color) ? g.color : null })),
        holidays: from ? holidays
            .map((h) => (typeof h === 'string' ? { date: h, name: '' } : { date: h.date, name: h.name || '' }))
            .filter((h) => isDate(h.date) && h.date >= from && h.date <= to)
            .sort((a, b) => (a.date < b.date ? -1 : 1)) : [],
        ...(project.plan ? { plan: { date: project.plan.date, tasks: project.plan.tasks } } : {}),
        ...(layout ? { layout: cleanLayout(layout) } : {}),
    };
}

/**
 * The saved plan in a file, rebuilt from its real dates only; null if there's
 * none. Tasks deleted since the plan are kept: they count for where the
 * project was meant to end. No prototype on the list, so a task whose id is
 * a word like "constructor" can't find something that isn't a date.
 */
function cleanPlan(plan) {
    if (!plan || typeof plan !== 'object' || !isDate(plan.date) || !plan.tasks || typeof plan.tasks !== 'object') return null;
    const tasks = Object.create(null);
    Object.entries(plan.tasks).slice(0, MAX_TASKS).forEach(([id, d]) => {
        if (id.length <= 100 && d && isDate(d.start) && isDate(d.end) && d.end >= d.start) tasks[id] = { start: d.start, end: d.end };
    });
    return Object.keys(tasks).length ? { date: plan.date, tasks } : null;
}

/** Stop reading a file: `what` says what's wrong, for the message. */
const damaged = (what) => { throw new Error(`This project file is damaged (${what}).`); };

const isText = (v, max) => typeof v === 'string' && v.length <= max;
const isNumber = (v) => typeof v === 'number' && Number.isFinite(v);

/** The table layout, rebuilt from known parts only (anything odd falls back to the defaults). */
function cleanLayout(layout) {
    const out = { widths: {}, folded: [], tableFolded: false };
    if (!layout || typeof layout !== 'object') return out;
    if (layout.widths && typeof layout.widths === 'object') {
        Object.keys(layout.widths).slice(0, 20).forEach((key) => {
            const w = layout.widths[key];
            if (isText(key, 30) && isNumber(w)) out.widths[key] = Math.min(1000, Math.max(20, Math.round(w)));
        });
    }
    if (Array.isArray(layout.folded)) out.folded = layout.folded.filter((k) => isText(k, 30)).slice(0, 20);
    out.tableFolded = layout.tableFolded === true;
    return out;
}

/**
 * Read a project file's text: check it and return a clean copy.
 * Throws an Error whose message can be shown as it is.
 *
 * @param {string} text the file's contents
 * @returns {{exportedAt: string|null, project: {name, color}, tasks: Array, groups: Array, holidays: Array<{date, name}>, plan: object|null, layout: object}}
 */
export function readProjectFile(text) {
    let data;
    try {
        data = JSON.parse(text);
    } catch (e) {
        throw new Error('This file couldn’t be read. Choose a .json file exported from My Projects.');
    }
    if (!data || typeof data !== 'object' || data.format !== FILE_FORMAT) {
        throw new Error('This isn’t a project file. Choose a .json file exported from My Projects.');
    }
    if (!Number.isInteger(data.version) || data.version < 1) damaged('no version');
    if (data.version > FILE_VERSION) {
        throw new Error('This file was made by a newer version of the app. Reload the page and try again.');
    }

    const project = data.project;
    if (!project || !isText(project.name, 200) || !project.name.trim()) damaged('no project name');

    const rawGroups = Array.isArray(data.groups) ? data.groups : [];
    if (rawGroups.length > MAX_GROUPS) damaged('too many groups');
    const groupIds = new Set();
    const groups = rawGroups.map((g) => {
        if (!g || !isText(g.id, 100) || !g.id || groupIds.has(g.id)) damaged('a group without its own id');
        groupIds.add(g.id);
        return {
            id: g.id,
            name: isText(g.name, 200) ? g.name : damaged('a group’s name'),
            order: isNumber(g.order) ? g.order : 0,
            color: COLOR_KEYS.has(g.color) ? g.color : null,
        };
    });

    if (!Array.isArray(data.tasks)) damaged('no task list');
    if (data.tasks.length > MAX_TASKS) damaged('too many tasks');
    const taskIds = new Set();
    data.tasks.forEach((t) => {
        if (!t || !isText(t.id, 100) || !t.id || taskIds.has(t.id)) damaged('a task without its own id');
        taskIds.add(t.id);
    });
    const tasks = data.tasks.map((t) => {
        const name = isText(t.name, 500) ? t.name : damaged('a task’s name');
        if (!isDate(t.starts) || !isDate(t.ends) || t.ends < t.starts) damaged(`the dates of “${name}”`);
        if (!isNumber(t.days) || t.days <= 0 || t.days > 999) damaged(`how long “${name}” takes`);
        const after = Array.isArray(t.after) ? t.after : [];
        if (!after.every((id) => typeof id === 'string' && taskIds.has(id) && id !== t.id)) damaged(`what “${name}” waits for`);
        if (t.notBefore != null && !isDate(t.notBefore)) damaged(`the “not before” date of “${name}”`);
        if (t.done != null && !isDate(t.done)) damaged(`when “${name}” was done`);
        const notes = Array.isArray(t.notes) ? t.notes : [];
        const task = {
            id: t.id,
            name,
            starts: t.starts,
            ends: t.ends,
            days: t.days,
            unit: t.unit === 'hours' ? 'hours' : 'days',
            after: [...new Set(after)],
            who: isText(t.who, 200) ? t.who : '',
            group: typeof t.group === 'string' && groupIds.has(t.group) ? t.group : null,
            color: COLOR_KEYS.has(t.color) ? t.color : null,
            lines: Number.isInteger(t.lines) ? Math.min(5, Math.max(1, t.lines)) : 1,
            done: t.done || null,
            progress: PROGRESS_CHOICES.includes(t.progress) ? t.progress : 0,
            milestone: t.milestone === true,
            updates: (Array.isArray(t.updates) ? t.updates : [])
                .filter((u) => u && isDate(u.date) && isText(u.text, 2000) && u.text)
                .slice(0, MAX_UPDATES)
                .map((u, i) => ({ id: String(i), date: u.date, text: u.text })),
            order: isNumber(t.order) ? t.order : 0,
            notes: notes.slice(0, 50).filter((n) => typeof n === 'string').map((n) => n.slice(0, 300)),
        };
        if (t.notBefore) task.notBefore = t.notBefore;
        return task;
    });

    // Holidays: { date, name }, as the account keeps them.
    const holidays = (Array.isArray(data.holidays) ? data.holidays : [])
        .filter((h) => h && isDate(h.date))
        .slice(0, 2000)
        .map((h) => ({ date: h.date, name: isText(h.name, 200) ? h.name : '' }));
    const exported = typeof data.exportedAt === 'string' ? new Date(data.exportedAt) : null;
    return {
        exportedAt: exported && !Number.isNaN(exported.getTime()) ? exported.toISOString() : null,
        project: { name: project.name.trim(), color: COLOR_KEYS.has(project.color) ? project.color : 'blue' },
        tasks,
        groups,
        holidays,
        plan: cleanPlan(data.plan),
        layout: cleanLayout(data.layout),
    };
}

/** The id the chart gives the one project in an opened file (its tasks and groups need one). */
export const FILE_PROJECT_ID = 'file';

/**
 * What the chart needs from a file that readProjectFile checked: tasks and
 * groups shaped like the store's (with a project id), and the frozen dates
 * as the Map that utils/projectSchedule.js `schedule` would give.
 */
export function fileForChart(file) {
    const tasks = file.tasks.map((t) => ({
        ...t,
        projectId: FILE_PROJECT_ID,
        start: t.notBefore || (t.after.length ? null : t.starts),
    }));
    const groups = file.groups.map((g) => ({ ...g, projectId: FILE_PROJECT_ID }));
    const placed = new Map(file.tasks.map((t) => [t.id, { start: t.starts, end: t.ends }]));
    return { tasks, groups, placed };
}
