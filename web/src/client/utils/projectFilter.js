/**
 * Find and Filter on the Gantt chart of My Projects (decided; the box and
 * menu are components/ProjectFilter.js):
 *
 *   [🔍 Find tasks      ] [Filter ▾ (2)]  Sam ✕  Late ✕
 *
 * - Find: every word typed must be found somewhere in the task: its name,
 *   who does it, its group, its project (All projects), any of its updates,
 *   or a linked note's title. Capitals and accents don't matter.
 * - Filter: Who (people, or Nobody), Show (Late, At risk), Type (Tasks,
 *   Milestones), When (this week, the next two weeks). Several choices in one
 *   line: any of them. Different lines: all of them.
 * - Hide done: done tasks and reached milestones are hidden, and so is a group
 *   once all its tasks are. Unlike Find and Filter it's remembered for each
 *   project on this device, like folded groups.
 *
 * While finding or filtering every group is opened, so nothing that matches
 * is hidden in a fold. The chart's dates don't change: only rows go.
 *
 * Find and Filter live in the page's address (?find=…&who=…), so Back takes
 * them away and brings them back, and a reload keeps them.
 */
import { toDay, weekday, todayDate } from './projectSchedule.js';

/** Nothing found or filtered. */
export const NO_FILTER = { find: '', who: [], show: [], type: [], when: 'any' };

export const SHOW_CHOICES = [{ key: 'late', label: 'Late' }, { key: 'risk', label: 'At risk' }];
export const TYPE_CHOICES = [{ key: 'tasks', label: 'Tasks' }, { key: 'milestones', label: 'Milestones' }];
export const WHEN_CHOICES = [
    { key: 'any', label: 'Any time' },
    { key: 'week', label: 'This week' },
    { key: 'two', label: 'Next 2 weeks' },
];
/** How "Nobody" is written in the Who list and the address. */
export const NOBODY = '';

/**
 * Lower case, without accents, so "Café" and "cafe" are the same. Each
 * letter stays one letter, so a place in this text is the same place in the
 * original (for highlighting).
 */
export function fold(text) {
    return Array.from(String(text || '')).map((ch) => ch.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().slice(0, 1) || ch).join('');
}

/** The words typed in Find, folded. "  Sam  cab " → ["sam", "cab"] */
export const wordsOf = (text) => fold(text).split(/\s+/).filter(Boolean);

/** True when Find or any filter is on (Hide done isn't one of these). */
export const isFiltering = (f) => !!(wordsOf(f.find).length || f.who.length || f.show.length || f.type.length || f.when !== 'any');

/** How many filters are on, for "Filter (2)". Find isn't counted. */
export const filterCount = (f) => f.who.length + f.show.length + f.type.length + (f.when !== 'any' ? 1 : 0);

/** Find and Filter from the page's address. */
export function readFilter(params) {
    const list = (key, ok) => [...new Set(params.getAll(key))].filter(ok);
    const when = params.get('when');
    return {
        find: params.get('find') || '',
        who: list('who', () => true),
        show: list('show', (v) => SHOW_CHOICES.some((c) => c.key === v)),
        type: list('type', (v) => TYPE_CHOICES.some((c) => c.key === v)),
        when: WHEN_CHOICES.some((c) => c.key === when) ? when : 'any',
    };
}

/** Find and Filter for the page's address: [[key, value], …], nothing when off. */
export function filterParams(f) {
    const out = [];
    if (f.find) out.push(['find', f.find]);
    f.who.forEach((v) => out.push(['who', v]));
    f.show.forEach((v) => out.push(['show', v]));
    f.type.forEach((v) => out.push(['type', v]));
    if (f.when !== 'any') out.push(['when', f.when]);
    return out;
}

/**
 * Where Find looks in a task. Name and Who are on the row, and its group's
 * and project's names on the rows above it; updates and notes aren't, so a
 * match there is said beside the name ("update: waiting on the supplier").
 * A linked note is { title } on a project, or just its title in a project file.
 */
function fieldsOf(task, { groupName, projectName }) {
    return [
        { kind: 'name', text: task.name },
        { kind: 'who', text: task.who },
        { kind: 'group', text: groupName },
        { kind: 'project', text: projectName },
        ...(task.updates || []).map((u) => ({ kind: 'update', text: u && u.text })),
        ...(task.notes || []).map((n) => ({ kind: 'note', text: typeof n === 'string' ? n : n && n.title })),
    ].filter((f) => f.text);
}
const ON_ROW = new Set(['name', 'who', 'group', 'project']);

/**
 * Is every word somewhere in this task?
 *
 * @param {object} task
 * @param {string[]} words from wordsOf
 * @param {{groupName?: string, projectName?: string}} [where] the names of its group and project
 * @returns {null|{hint: {kind: string, text: string}|null}} null: not found. `hint`: a
 *   field that isn't on the row and holds a word found nowhere on it
 */
export function findIn(task, words, where = {}) {
    const fields = fieldsOf(task, where).map((f) => ({ ...f, folded: fold(f.text) }));
    let hint = null;
    for (const word of words) {
        const hits = fields.filter((f) => f.folded.includes(word));
        if (!hits.length) return null;
        if (!hint && !hits.some((f) => ON_ROW.has(f.kind))) hint = { kind: hits[0].kind, text: hits[0].text };
    }
    return { hint };
}

/** The Monday of the week `date` is in, as a day number (projectSchedule.toDay). */
const mondayOf = (date) => { const day = toDay(date); return day - ((weekday(day) + 6) % 7); };

/**
 * Does this task pass the filters (Who, Show, Type, When)? Find is findIn.
 *
 * @param {object} task
 * @param {object} f the filters
 * @param {{tracking: {late: Map, risk: Set}, dates?: {start, end}, today?: string}} ctx
 */
export function passes(task, f, { tracking, dates, today = todayDate() }) {
    if (f.who.length && !f.who.includes((task.who || '').trim() || NOBODY)) return false;
    if (f.show.length && !f.show.some((s) => (s === 'late' ? tracking.late.has(task.id) : tracking.risk.has(task.id)))) return false;
    if (f.type.length && !f.type.includes(task.milestone ? 'milestones' : 'tasks')) return false;
    if (f.when !== 'any') {
        if (!dates) return false;
        // Any part of it in this week (Monday to Sunday), or in this and next.
        const from = mondayOf(today);
        const to = from + (f.when === 'week' ? 6 : 13);
        if (toDay(dates.start) > to || toDay(dates.end) < from) return false;
    }
    return true;
}

/**
 * The chart's rows with only the tasks `check` keeps, and the groups (and
 * projects) that still have some. A kept task row gets `found` (check's
 * answer: its hint and the words to highlight).
 *
 * A folded group stays when any of its tasks would. An empty group stays only
 * with `keepEmpty` (Hide done alone hides nothing in it).
 *
 * @param {Array} rows utils/projectRows.js rows (and project rows on All projects)
 * @param {(task) => object|null} check
 * @param {{keepEmpty?: boolean}} [opts]
 */
export function filterRows(rows, check, { keepEmpty = false } = {}) {
    const kept = rows.map((r) => (r.kind === 'task' ? check(r.task) : null));
    const stays = kept.map(Boolean);
    // Bottom up, so a group knows about the groups inside it (a project's, on All projects).
    for (let i = rows.length - 1; i >= 0; i -= 1) {
        const r = rows[i];
        if (r.kind !== 'group') continue;
        if (r.folded) {
            const members = r.memberTasks || [];
            stays[i] = members.length ? members.some((t) => check(t)) : keepEmpty;
            continue;
        }
        let j = i + 1;
        let any = false;
        while (j < rows.length && rows[j].level > r.level) { if (stays[j]) any = true; j += 1; }
        stays[i] = any || (j === i + 1 && keepEmpty);
    }
    return rows.flatMap((r, i) => (!stays[i] ? [] : r.kind === 'task' ? [{ ...r, found: kept[i] }] : [r]));
}

/**
 * The rows a page shows: `rows` without what Hide done, Find and Filter
 * leave out (the same rows when none of them is on).
 *
 * @param {Array} rows every row (unfolded while finding or filtering)
 * @param {object} p
 * @param {object} p.filter
 * @param {boolean} p.hideDone
 * @param {{late: Map, risk: Set}} p.tracking
 * @param {Map} p.placed every task's dates
 * @param {(task) => string} [p.groupName] its group's name
 * @param {(task) => string} [p.projectName] its project's name (All projects)
 */
export function shownRows(rows, { filter, hideDone, tracking, placed, groupName = () => '', projectName = () => '' }) {
    const filtering = isFiltering(filter);
    if (!filtering && !hideDone) return rows;
    const words = wordsOf(filter.find);
    const check = (task) => {
        if (hideDone && task.done) return null;
        if (!filtering) return { hint: null };
        if (!passes(task, filter, { tracking, dates: placed.get(task.id) })) return null;
        if (!words.length) return { hint: null };
        return findIn(task, words, { groupName: groupName(task), projectName: projectName(task) });
    };
    return filterRows(rows, check, { keepEmpty: !filtering });
}

/**
 * Pieces of `text` with the words in it marked, for highlighting:
 * "Order cabinets", ["cab"] → [{ text: "Order " }, { text: "cab", hit: true }, { text: "inets" }]
 */
export function markWords(text, words) {
    const s = String(text || '');
    if (!words || !words.length) return [{ text: s }];
    const folded = fold(s);
    const hit = new Array(s.length).fill(false);
    words.forEach((w) => {
        let at = folded.indexOf(w);
        while (at >= 0) { for (let k = at; k < at + w.length; k += 1) hit[k] = true; at = folded.indexOf(w, at + 1); }
    });
    // fold keeps one letter for each, but an emoji is two UTF-16 units: go by letters.
    const chars = Array.from(s);
    if (chars.length !== s.length) return [{ text: s }];
    const out = [];
    chars.forEach((ch, k) => {
        const last = out[out.length - 1];
        if (last && !!last.hit === hit[k]) last.text += ch;
        else out.push(hit[k] ? { text: ch, hit: true } : { text: ch });
    });
    return out;
}
