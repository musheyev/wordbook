import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { toDay, fromDay, weekday, todayDate, lengthLabel, chartRange, span } from '../utils/projectSchedule';
import { percentOf, percentDone, countTracked, groupSlip, lateLabel } from '../utils/projectTracking';
import { placeFromRows } from '../utils/projectArrange';
import { projectColor } from '../utils/projectColors';
import GripIcon from './GripIcon';
import ColorSwatches from './ColorSwatches';
import useBarDrag from './useBarDrag';
import { Marked, FoundHint } from './ProjectFilter';
import { TrackChips, TaskChip, ProgressCell, SlipText, SlipDays, UpdateCell } from './ProjectTracking';

// The Gantt chart of My Projects (pages/ProjectsPage.js): a table of tasks on
// the left, and on the right a timeline with one bar per task.
//
//   TASK            STARTS  DAYS  WHO            │ Nov          Dec
//                                                │ 16   23   30   7
//   Measure & plan  Nov 16   5                   │ ███▌
//   Pick cabinets   Nov 23   7    (M) Mike        │    └▶███████
//
// - A bar runs from the task's first day to its last; it spans the weekends
//   in between (they're shaded), which the task's days don't count.
// - An arrow goes from the end of each task to the start of every task that
//   waits for it.
// - The red line is today.
// - "All projects" puts each project in a group: its row shows the project's
//   whole span as a dark line, and ▸ / ▾ folds its tasks away.
//
// It's built from plain boxes (divs) placed by their dates, and one SVG
// drawing on top for the arrows. No chart library: the layout is simple, and
// this keeps it looking like the rest of the app.
//
// The table stays put when the timeline is scrolled sideways (position:
// sticky). How wide a day is depends on the room there is (decided): the
// whole span fits as long as a day stays at least MIN_DAY wide, where one-day
// bars, tasks sharing a day and weekends are still easy to see. With less
// room the chart keeps that width and scrolls sideways instead of shrinking
// further, and it opens with today near the left (earlier days are a scroll
// to the left away).
//
// The table's columns (decided):
// - Drag the line at the right of a header to resize that column;
//   double-click the line to fit the column to its longest entry.
// - Point at a header and « folds that column into a thin strip with its
//   name standing up; click the strip to open it again. Task can't fold.
// - The line between the table and the timeline drags too (it resizes the
//   Task column), and its « folds the whole table down to the task names;
//   » brings the other columns back as they were.
// The layout is kept on the account (actions: saveProjectsLayout).
//
// Groups (a project's own page): a group is a row like a project's, with its
// name, its number of tasks and a dark line for its span; ▾ folds it. While
// folded, arrows to and from its tasks join its row. There, tasks and groups
// can be dragged by their grip ⋮⋮ (a blue line shows where they'll land),
// a group's ⋯ has Rename, Ungroup and its Colour, and "Select" puts tick boxes on tasks
// (clicking a task then ticks it). On "All projects" the groups show and
// fold, nothing more.
//
// Row heights (decided): a task's row can be 1 to 5 lines of its name tall.
// Drag the row's bottom edge (it turns blue on hover) down or up; it snaps to
// whole lines and a label says how many. Double-click the edge for one line.
// The name wraps to fill the row; the bar stays in the middle. It's saved
// with the task (`lines`, actions: setTaskLines). Group rows are one line.
// Because rows differ in height, everything placed by row (the arrows, the
// blue drop line, dragging by the grip) uses `tops`: where each row starts.
//
// Done (decided): a small circle before each task's name; click it to mark
// the task done (today's date is kept), again to undo. A done task's ✓ is
// green, its row grey, its bar faded with a ✓ after it. Its dates don't
// change. A group shows how many of its tasks are done ("2/3").
//
// Is it on time? (decided; the sums are in utils/projectTracking.js)
// - Late: past its last day and not done. A red stretch runs from its end to
//   today, and "2 days late" follows its name. A task waiting for a late one
//   gets an amber outline and "at risk". No dates move.
// - Progress: 25, 50 or 75%, picked in the Progress column. The bar is darker
//   for the part that's done, and the circle fills like a pie. A group works
//   out its own from its tasks.
// - Saved plan, while comparing: a thin grey bar under each task's bar where
//   the plan had it, and the Slip column.
// - The Slip column shows only while comparing, and Latest update only once
//   a task has one: empty columns would just take room from the timeline.
//
// Milestones (decided): a date with no length, drawn as a diamond in the
// middle of its day with its date beside it; red once its day has passed and
// it isn't reached.
//
// Zoom (decided; components/ProjectZoom.js): Days is the chart as described
// above. Weeks and Months make a day WEEK_DAY or MONTH_DAY wide, and the
// chart runs on to the right until it fills the window. In Months weekends
// aren't shaded and only the months have lines: they'd be a blur.
//
// Dragging bars (decided; components/useBarDrag.js): drag a bar to move it,
// its right end to change its length, or the circle after it onto another
// task, which then waits for it.
//
// A task whose bar is off to one side of the window shows its date there
// with an arrow (OffscreenDates); click that to scroll to the bar.

const ROW_H = 38;                       // a one-line row
const LINE_H = 20;                      // each extra line of a taller task row
const MAX_LINES = 5;
/** A task row's height for `lines` lines of its name (1 to MAX_LINES). */
export const rowHeight = (lines) => ROW_H + (Math.min(MAX_LINES, Math.max(1, Math.round(lines) || 1)) - 1) * LINE_H;
const HEAD_H = 46;
const MIN_DAY = 14;      // narrowest a day gets before the chart scrolls instead
const MAX_DAY = 36;
const WEEK_DAY = 9;      // a day's width in Weeks
const MONTH_DAY = 4;     // and in Months
const DIAMOND = 8;       // half a milestone's width
const MS_DATE_GAP = 11;  // from the diamond to its date: past where an arrow turns

/** The table's columns, with the widths they have until resized. */
const COLUMNS = [
    { key: 'name', label: 'Task', width: 260 },
    { key: 'start', label: 'Starts', width: 74 },
    { key: 'days', label: 'Days', width: 52 },
    { key: 'progress', label: 'Progress', width: 84 },
    { key: 'slip', label: 'Slip', width: 78 },
    { key: 'who', label: 'Who', width: 150 },
    { key: 'notes', label: 'Notes', width: 58 },
    { key: 'update', label: 'Latest update', width: 210 },
];
const FOLDED_W = 26;                    // a folded column's strip
const minWidth = (key) => (key === 'name' ? 100 : 40);
const MAX_WIDTH = 600;
// The timeline always gets this much room (if the window has it): columns fold
// by themselves until it does, these first (see visibleColumns).
const MIN_TIMELINE = 260;
const FOLD_FIRST = ['update', 'notes', 'who', 'days'];
const clampWidth = (key, w) => Math.round(Math.min(MAX_WIDTH, Math.max(minWidth(key), w)));
const EMPTY_LAYOUT = { widths: {}, folded: [], tableFolded: false };
const TICK_W = 34;                      // the tick-box column while selecting
const DONE_W = 24;                      // the done circle before a task's name
const LEVEL_W = 22;                     // indent per level (project › group › task)

/**
 * The columns as they show now: each with its width `w`, and `folded`. With
 * the whole table folded, only Task. `empty`: columns with nothing to show.
 *
 * The table stays put while the timeline scrolls beneath it, so in a small
 * window a wide table would hide the timeline completely. When it's wider
 * than `room`, the least needed columns fold, one by one. That's only how
 * this window shows them: it isn't saved, and a wider window shows them
 * again. A column opened by hand (`opened`) is left open.
 */
function visibleColumns(layout, drag, empty, room, opened) {
    const cols = COLUMNS
        .filter((c) => (!layout.tableFolded || c.key === 'name') && !empty.includes(c.key))
        .map((c) => {
            const folded = c.key !== 'name' && layout.folded.includes(c.key);
            const w = folded ? FOLDED_W : (drag && drag.key === c.key ? drag.width : (layout.widths[c.key] || c.width));
            return { ...c, folded, w };
        });
    FOLD_FIRST.forEach((key) => {
        const c = cols.find((col) => col.key === key);
        if (!c || c.folded || opened.includes(key) || cols.reduce((sum, col) => sum + col.w, 0) <= room) return;
        c.folded = true;
        c.w = FOLDED_W;
    });
    return cols;
}

/** How wide a cell's content is, even when it's cut off (plus its padding). */
function contentWidth(cell) {
    const range = document.createRange();
    range.selectNodeContents(cell);
    const style = window.getComputedStyle(cell);
    // A name cut short to leave room for "2 days late": add what's hidden.
    const name = cell.querySelector('.pg__nametext');
    const hidden = name ? name.scrollWidth - name.clientWidth : 0;
    return range.getBoundingClientRect().width + hidden + parseFloat(style.paddingLeft) + parseFloat(style.paddingRight) + 2;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "2026-11-28" → "Nov 28". */
export const shortDate = (date) => {
    const [, m, d] = date.split('-').map(Number);
    return `${MONTHS[m - 1]} ${d}`;
};

/** A colour for each project, by its place in the list (see utils/projectColors.js). */
export { projectColor };

/** A steady colour for a person's initial, from their name. */
const PERSON_COLORS = ['#7c3aed', '#0891b2', '#b45309', '#db2777', '#15803d', '#4338ca', '#be123c', '#0f766e'];
export function personColor(name) {
    let h = 0;
    for (const ch of String(name)) h = (h * 31 + ch.codePointAt(0)) >>> 0;
    return PERSON_COLORS[h % PERSON_COLORS.length];
}

/** A person's initial in a coloured circle, then their name. */
export function Person({ name }) {
    if (!name) return null;
    return (
        <span className="pg-who">
            <i className="pg-who__dot" style={{ background: personColor(name) }} aria-hidden="true">
                {Array.from(name)[0].toUpperCase()}
            </i>
            <span className="pg-who__name">{name}</span>
        </span>
    );
}

/** Measures an element's width, and again whenever it changes. */
function useWidth(ref) {
    const [width, setWidth] = useState(0);
    useLayoutEffect(() => {
        if (!ref.current) return undefined;
        const measure = () => setWidth(ref.current ? ref.current.clientWidth : 0);
        measure();
        if (typeof ResizeObserver === 'undefined') return undefined;
        const observer = new ResizeObserver(measure);
        observer.observe(ref.current);
        return () => observer.disconnect();
    }, [ref]);
    return width;
}


/**
 * @param {object} props
 * @param {Array} props.rows what to draw, top to bottom:
 *   { kind: 'group', project, color, span: {start,end}|null, folded, count }
 *   { kind: 'group', key, name, level, span, folded, count, editable,
 *     members: [task ids], memberTasks: [tasks] }  (a project or a group of tasks)
 *   or { kind: 'task', task, color, level }
 * @param {Map<string, {start: string, end: string}>} props.placed every task's
 *   dates (projectSchedule.schedule)
 * @param {string|null} props.selectedId the task open in the task window
 * @param {(task) => void} props.onOpenTask
 * @param {(projectId) => void} [props.onToggleGroup]
 * @param {{widths: object, folded: string[], tableFolded: boolean}} [props.layout]
 *   the table's saved layout
 * @param {(layout) => void} [props.onLayoutChange] a column was resized or folded
 * @param {{active: boolean, isPicked: (id) => boolean, toggle: (id) => void}} [props.selection]
 *   while selecting, tasks show tick boxes and clicking one ticks it
 * @param {Array} [props.dragRows] the rows as projectArrange.visibleRows gives
 *   them (same order as `rows`); with `onDrop`, tasks and groups can be dragged
 * @param {(dragged: {type, id}, place) => void} [props.onDrop] where it landed
 * @param {(groupId, action: 'rename'|'ungroup'|'color', color?: string|null) => void} [props.onGroupAction] a group's ⋯
 * @param {Array<{date, name}>} [props.holidays] shaded like weekends, named on hover
 * @param {Set<string>} [props.pendingIds] tasks changed offline, not sent yet (an amber dot)
 * @param {(task, lines: number) => void} [props.onResizeTask] a task row's bottom edge
 *   was dragged to `lines` lines (or double-clicked: 1); without it, rows can't be resized
 * @param {(task, done: boolean) => void} [props.onToggleDone] a task's done circle was clicked
 * @param {(task, percent: number) => void} [props.onProgress] a per cent was picked (100 = done);
 *   without it, the Progress column only shows
 * @param {{late: Map, risk: Set, today: string}} props.tracking what's late and at risk (projectTracking.trackTasks)
 * @param {{date: string, tasks: object}} [props.plan] the saved plan to compare with
 * @param {'days'|'weeks'|'months'} [props.zoom]
 * @param {string} [props.chartId] which chart this is (a project's id, "all"): a
 *   different one opens at today, the same one stays where it was scrolled to
 * @param {Array} [props.dragTasks] every task, folded ones too; with `onDragTask`, bars can be dragged
 * @param {Function} [props.onDragTask] a bar was dragged (useBarDrag says what it's given)
 * @param {string[]} [props.findWords] the words typed in Find, marked in names; a task row's
 *   `found.hint` says where else they were found (utils/projectFilter.js)
 */
export default function ProjectGantt({
    rows, placed: placedNow, selectedId, onOpenTask, onToggleGroup, layout, onLayoutChange,
    selection, dragRows, onDrop, onGroupAction, onResizeTask, onToggleDone, onProgress,
    tracking: trackingNow, plan, holidays = [], pendingIds, zoom = 'days', chartId = '', dragTasks, onDragTask, findWords,
}) {
    const boxRef = useRef(null);
    const boxWidth = useWidth(boxRef);
    const today = toDay(todayDate());
    // While a line is being dragged: { key, width }, shown before it's saved.
    const [drag, setDrag] = useState(null);

    const saved = { ...EMPTY_LAYOUT, ...(layout || {}) };
    const anyUpdates = rows.some((r) => (r.kind === 'task' ? [r.task] : r.memberTasks || []).some((t) => (t.updates || []).length));
    const selecting = !!(selection && selection.active);
    // Columns opened by hand, which don't fold by themselves any more.
    const [opened, setOpened] = useState([]);
    const cols = visibleColumns(saved, drag, [...(plan ? [] : ['slip']), ...(anyUpdates ? [] : ['update'])],
        boxWidth ? boxWidth - MIN_TIMELINE - (selecting ? TICK_W : 0) : Infinity, opened);
    const tableW = cols.reduce((sum, c) => sum + c.w, 0) + (selecting ? TICK_W : 0);
    const bodyRef = useRef(null);
    const canDragBars = !!(dragTasks && onDragTask) && !selecting;
    const bars = useBarDrag({
        boxRef, bodyRef, tasks: canDragBars ? dragTasks : null, placed: placedNow, holidays, lockedId: selectedId, onDragTask,
    });
    const barDrag = bars.drag;
    // While a bar is dragged, everything is drawn with the dates it would have.
    const placed = barDrag ? barDrag.placed : placedNow;
    const tracking = barDrag ? barDrag.tracking : trackingNow;
    // A task or group being dragged: { item, gap, into, inside, y }.
    const [moving, setMoving] = useState(null);
    // The group whose ⋯ menu is open.
    const [menuFor, setMenuFor] = useState(null);
    useEffect(() => {
        if (!menuFor) return undefined;
        const close = (e) => { if (!e.target.closest || !e.target.closest('.pg__menu')) setMenuFor(null); };
        window.addEventListener('pointerdown', close);
        return () => window.removeEventListener('pointerdown', close);
    }, [menuFor]);
    const canDrag = !!(onDrop && dragRows);
    // How far a row's name is indented: by level, with room for the grip when dragging is on.
    const indentOf = (level) => (canDrag ? 26 : 8) + level * LEVEL_W;

    // A task row's bottom edge being dragged: { id, lines }, shown before it's saved.
    const [sizing, setSizing] = useState(null);
    const linesOf = (task) => (sizing && sizing.id === task.id ? sizing.lines : task.lines || 1);
    // Each row's height, and where each row starts (tops[i]; tops[rows.length] is the bottom).
    const heights = rows.map((r) => (r.kind === 'task' ? rowHeight(linesOf(r.task)) : ROW_H));
    const tops = [0];
    heights.forEach((h, i) => tops.push(tops[i] + h));
    const bodyH = tops[rows.length];
    /** The row at `y` (from the top of the rows), and how far down it `y` is (0 to 1). */
    const rowAt = (y) => {
        let index = 0;
        while (index < rows.length - 1 && tops[index + 1] <= y) index += 1;
        return { index, frac: (y - tops[index]) / heights[index] };
    };
    const canSize = !!onResizeTask && !(selection && selection.active);

    // Drag a task row's bottom edge: the row grows or shrinks a line for each
    // LINE_H the pointer moves; saved on letting go, if it changed.
    const startSize = (task) => (e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        e.stopPropagation();
        const startY = e.clientY;
        const startLines = task.lines || 1;
        let lines = startLines;
        setSizing({ id: task.id, lines });
        const move = (ev) => {
            lines = Math.min(MAX_LINES, Math.max(1, startLines + Math.round((ev.clientY - startY) / LINE_H)));
            setSizing({ id: task.id, lines });
        };
        const up = () => {
            window.removeEventListener('pointermove', move);
            window.removeEventListener('pointerup', up);
            setSizing(null);
            if (lines !== startLines) onResizeTask(task, lines);
        };
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', up);
    };
    // Double-click the edge: back to one line.
    const resetSize = (task) => () => { if ((task.lines || 1) > 1) onResizeTask(task, 1); };

    // Drag by the grip: follow the pointer over the rows; the gap it's over
    // (or a group's name, to drop into that group) is where it lands.
    const startMove = (item) => (e) => {
        if (e.button !== 0 || !canDrag) return;
        e.preventDefault();
        e.stopPropagation();
        let state = null;
        const at = (ev) => {
            const box = bodyRef.current.getBoundingClientRect();
            const y = Math.max(0, Math.min(bodyH - 1, ev.clientY - box.top));
            const { index, frac } = rowAt(y);
            const over = dragRows[index];
            const into = item.type === 'task' && over && over.type === 'group' && frac > 0.3 && frac < 0.7 ? over.id : null;
            const inside = ev.clientX - box.left > (selecting ? TICK_W : 0) + indentOf(1) + 10;
            return { item, gap: frac < 0.5 ? index : index + 1, into, inside, y };
        };
        const move = (ev) => { state = at(ev); setMoving(state); };
        const up = () => {
            window.removeEventListener('pointermove', move);
            window.removeEventListener('pointerup', up);
            setMoving(null);
            if (!state) return;
            const place = state.into ? { group: state.into, before: null } : placeFromRows(dragRows, state.gap, item, state.inside);
            onDrop(item, place);
        };
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', up);
    };
    // Where the dragged thing would land, for the blue line.
    const landing = moving && !moving.into
        ? placeFromRows(dragRows, moving.gap, moving.item, moving.inside)
        : null;
    const change = (next) => onLayoutChange && onLayoutChange({ ...saved, ...next });
    const keepOpen = (key) => setOpened((was) => (was.includes(key) ? was : [...was, key]));
    const widthOf = (key) => cols.find((c) => c.key === key).w;

    // Drag a line: the column's width follows the pointer; saved on letting go.
    const startResize = (key) => (e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        e.stopPropagation();
        const startX = e.clientX;
        const startW = widthOf(key);
        let width = startW;
        keepOpen(key);
        const move = (ev) => { width = clampWidth(key, startW + ev.clientX - startX); setDrag({ key, width }); };
        const up = () => {
            window.removeEventListener('pointermove', move);
            window.removeEventListener('pointerup', up);
            setDrag(null);
            if (width !== startW) change({ widths: { ...saved.widths, [key]: width } });
        };
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', up);
    };
    // Double-click a line: as wide as the column's longest entry (or its name).
    const fit = (key) => () => {
        const box = boxRef.current;
        if (!box) return;
        const widths = [...box.querySelectorAll(`[data-col="${key}"]`)].map(contentWidth);
        if (!widths.length) return;
        change({ widths: { ...saved.widths, [key]: clampWidth(key, Math.max(...widths)) } });
    };
    const fold = (key) => { setOpened((was) => was.filter((k) => k !== key)); change({ folded: [...saved.folded, key] }); };
    const unfold = (key) => {
        keepOpen(key);
        // One that folded by itself was never saved as folded.
        if (saved.folded.includes(key)) change({ folded: saved.folded.filter((k) => k !== key) });
    };
    const toggleTable = () => change({ tableFolded: !saved.tableFolded });

    // The plan's dates count too, so its grey bars fit on the chart.
    const natural = useMemo(() => chartRange([
        ...placedNow.values(),
        ...(plan ? [...placedNow.keys()].map((id) => plan.tasks[id]).filter(Boolean) : []),
    ], today), [placedNow, plan, today]);
    const room = Math.max(0, boxWidth - tableW - 2);
    const scale = () => {
        if (zoom === 'days') return { range: natural, dayW: Math.max(MIN_DAY, Math.min(MAX_DAY, room ? room / natural.count : MIN_DAY)) };
        const w = zoom === 'weeks' ? WEEK_DAY : MONTH_DAY;
        const count = Math.max(natural.count, Math.ceil(room / w));
        return { range: { first: natural.first, last: natural.first + count - 1, count }, dayW: w };
    };
    /** While a bar is dragged: the scale it had, longer if the dates now need it. */
    const dragScale = () => {
        const last = Math.max(barDrag.range.last, ...[...placed.values()].map((d) => toDay(d.end) + 10));
        return { range: { ...barDrag.range, last, count: last - barDrag.range.first + 1 }, dayW: barDrag.dayW };
    };
    const { range, dayW } = barDrag ? dragScale() : scale();
    const timelineW = Math.round(range.count * dayW);
    // A group's name has the room of the columns before Progress; its own per
    // cent and slip then line up under those headers.
    const progressAt = cols.findIndex((c) => c.key === 'progress');
    const groupCols = progressAt < 0 ? [] : cols.slice(progressAt);
    const groupNameW = tableW - groupCols.reduce((sum, c) => sum + c.w, 0);
    const x = (date) => (toDay(date) - range.first) * dayW;
    /** Where a task's bar (or diamond) begins and ends, across the timeline. */
    const edges = (task, dates) => {
        if (!task.milestone) return { from: x(dates.start), to: Math.max(x(dates.start) + 4, x(dates.end) + dayW) };
        const middle = x(dates.start) + dayW / 2;
        return { from: middle - DIAMOND, to: middle + DIAMOND };
    };
    // For the drag: the scale, and which task's row is at a height (none for a group's).
    bars.chart.current = {
        range, dayW, tableW,
        rowAt: (y) => {
            if (y < 0 || y >= bodyH) return null;
            const r = rows[rowAt(y).index];
            return r && r.kind === 'task' ? r.task : null;
        },
    };

    // Holidays (all projects): skipped like weekends, shaded like them, and
    // marked on the dates row with their name on hover.
    const holidayMarks = new Map(holidays.map((h) => [toDay(h.date), h.name || 'Holiday']));
    // Month names over the 1st of each month (and the first day shown); the
    // day of the month over each Monday.
    const marks = [];
    for (let i = 0; i < range.count; i += 1) {
        const day = range.first + i;
        const date = fromDay(day);
        const dom = Number(date.slice(8));
        // The first day's month is named too, unless that month ends within a
        // few days (its name would run into the next month's).
        const monthEndsSoon = i === 0 && fromDay(day + Math.max(5, Math.ceil(44 / dayW))).slice(5, 7) !== date.slice(5, 7);
        if (dom === 1 || (i === 0 && !monthEndsSoon)) {
            const year = date.slice(0, 4) !== fromDay(today).slice(0, 4) ? ` ${date.slice(0, 4)}` : '';
            marks.push(<span key={`m${i}`} className="pg-scale__month" style={{ left: i * dayW + 3 }}>{MONTHS[Number(date.slice(5, 7)) - 1]}{year}</span>);
        }
        if (weekday(day) === 1 && zoom !== 'months') marks.push(<span key={`w${i}`} className="pg-scale__week" style={{ left: i * dayW + 3 }}>{dom}</span>);
        if (holidayMarks.has(day)) {
            marks.push(<span key={`h${i}`} className="pg-scale__holiday" title={`${holidayMarks.get(day)} (${shortDate(date)})`} style={{ left: i * dayW, width: Math.max(dayW, 4) }} />);
        }
    }

    // Shading for weekends and holidays, and a line at each Monday (in
    // Months: no shading, and a line at each 1st).
    const holidayOn = holidayMarks;
    const backdrop = [];
    for (let i = 0; i < range.count; i += 1) {
        const wd = weekday(range.first + i);
        if (zoom === 'months') {
            if (i > 0 && fromDay(range.first + i).endsWith('-01')) backdrop.push(<div key={`gl${i}`} className="pg-gridline pg-gridline--month" style={{ left: i * dayW }} />);
            continue;
        }
        if (wd === 6) backdrop.push(<div key={`we${i}`} className="pg-weekend" style={{ left: i * dayW, width: dayW * 2 }} />);
        if (holidayOn.has(range.first + i) && wd !== 0 && wd !== 6) {
            backdrop.push(<div key={`ho${i}`} className="pg-weekend pg-holiday" title={`${holidayOn.get(range.first + i)} (${shortDate(fromDay(range.first + i))})`}
                style={{ left: i * dayW, width: dayW }} />);
        }
        if (wd === 1 && i > 0) backdrop.push(<div key={`gl${i}`} className="pg-gridline" style={{ left: i * dayW }} />);
    }

    // Arrows: from the end of each task to the start of each task waiting
    // for it, when both rows are showing. Down to the waiting task's row,
    // with a jog back left when it starts right after (it usually does).
    const rowOf = new Map();
    rows.forEach((r, i) => { if (r.kind === 'task') rowOf.set(r.task.id, i); });
    // A folded group's tasks aren't shown: their arrows join the group's row.
    rows.forEach((r, i) => {
        if (r.kind === 'group' && r.folded) (r.members || []).forEach((id) => { if (!rowOf.has(id)) rowOf.set(id, i); });
    });
    const taskById = new Map();
    rows.forEach((r) => { if (r.kind === 'task') taskById.set(r.task.id, r.task); });
    rows.forEach((r) => { if (r.kind === 'group') (r.memberTasks || []).forEach((t) => taskById.set(t.id, t)); });
    const arrows = [];
    const drawn = new Set();
    taskById.forEach((task) => {
        const i = rowOf.get(task.id);
        if (i === undefined) return;
        (task.after || []).forEach((beforeId) => {
            const j = rowOf.get(beforeId);
            const a = placed.get(beforeId);
            const b = placed.get(task.id);
            if (j === undefined || j === i || !a || !b) return;
            // Several hidden tasks can make the same arrow between two rows: once is enough.
            const key = `${j}>${i}`;
            if (drawn.has(key)) return;
            drawn.add(key);
            const beforeTask = taskById.get(beforeId);
            // A folded group's row has only its line: no diamonds to stop at.
            const xe = rows[j].kind === 'task' && beforeTask ? edges(beforeTask, a).to : x(a.end) + dayW;
            const xs = rows[i].kind === 'task' ? edges(task, b).from : x(b.start);
            const y1 = tops[j] + heights[j] / 2;
            const y2 = tops[i] + heights[i] / 2;
            // The jog back left runs along the edge of the waiting task's row.
            const d = xs >= xe + 14
                ? `M${xe} ${y1} H${xe + 7} V${y2} H${xs - 1}`
                : `M${xe} ${y1} H${xe + 7} V${y2 + (y2 > y1 ? -heights[i] / 2 : heights[i] / 2)} H${xs - 8} V${y2} H${xs - 1}`;
            arrows.push(<path key={key} d={d} />);
        });
    });

    const todayX = (today - range.first) * dayW;

    // Where the chart is scrolled to.
    // - A chart just opened: today, with 2 days before it on the left.
    // - Zoomed: today again if it was showing, else the same day in the middle.
    // - Its first day changed (a task was moved earlier, say): the same days
    //   stay where they are.
    // Not on every resize, and not after the user has scrolled.
    const shownAt = useRef(null);       // { chartId, zoom, first, dayW, scroll } as last drawn
    const viewW = Math.max(0, boxWidth - tableW);
    useLayoutEffect(() => {
        const box = boxRef.current;
        if (!box || !boxWidth || barDrag) return;
        const was = shownAt.current;
        const atToday = Math.max(0, (today - range.first - 2) * dayW);
        if (!was || was.chartId !== chartId) box.scrollLeft = atToday;
        else if (was.zoom !== zoom) {
            const todayWas = (today - was.first) * was.dayW - was.scroll;
            const middle = was.first + (was.scroll + viewW / 2) / was.dayW;
            box.scrollLeft = todayWas >= 0 && todayWas <= viewW ? atToday : (middle - range.first) * dayW - viewW / 2;
        } else if (was.first !== range.first) box.scrollLeft = was.scroll + (was.first - range.first) * dayW;
        shownAt.current = { chartId, zoom, first: range.first, dayW, scroll: box.scrollLeft };
    }, [chartId, zoom, range.first, today, dayW, boxWidth, viewW, barDrag]);
    // How far it's scrolled, kept as it happens (a narrower chart loses its place before the effect above runs).
    const keepScroll = () => { if (shownAt.current && boxRef.current) shownAt.current.scroll = boxRef.current.scrollLeft; };

    /** A group's whole span; worked out again while a bar is dragged. */
    const spanOf = (r) => (barDrag ? span(placed, r.members || []) : r.span);

    /** What a group's row shows under Progress and Slip. */
    const groupCell = (key, r) => {
        if (key === 'progress') {
            const percent = percentDone(r.memberTasks || []);
            return percent == null ? null : <span title="Worked out from its tasks; longer tasks count more">{percent}%</span>;
        }
        if (key === 'slip' && plan) {
            const days = groupSlip(plan, r.members || [], spanOf(r), holidays);
            return days == null ? null : <SlipDays days={days} title="How far the end of its last task has moved" />;
        }
        return null;
    };

    /** While linking: a dashed line from the bar's circle to the pointer, and what dropping it would do. */
    const linkLine = () => {
        const i = rowOf.get(barDrag.id);
        const task = taskById.get(barDrag.id);
        const body = bodyRef.current.getBoundingClientRect();
        const from = { x: tableW + edges(task, placedNow.get(task.id)).to + 8, y: tops[i] + heights[i] / 2 };
        const to = { x: barDrag.pointer.x - body.left, y: barDrag.pointer.y - body.top };
        const { target, problem } = barDrag;
        const words = !target ? 'Drop it on the task that should wait' : problem || `${target.name} will wait for this`;
        return (
            <>
                <svg className="pg-linkline" width={tableW + timelineW} height={bodyH} aria-hidden="true">
                    <line x1={from.x} y1={from.y} x2={to.x} y2={to.y} />
                    <circle cx={to.x} cy={to.y} r="4" />
                </svg>
                <span className={`pg-dragtip${target && problem ? ' pg-dragtip--no' : ''}`} style={{ left: to.x + 14, top: to.y + 12 }}>{words}</span>
            </>
        );
    };

    return (
        <div className={`pg-wrap${drag ? ' pg-wrap--dragging' : ''}${sizing ? ' pg-wrap--sizing' : ''}${barDrag ? ` pg-wrap--bar pg-wrap--bar-${barDrag.kind}` : ''}`}>
        <div className="pg" ref={boxRef} onScroll={keepScroll}>
            <div className="pg__inner" style={{ width: tableW + timelineW }}>
                <div className="pg__head" style={{ height: HEAD_H }}>
                    <div className="pg__cells pg__cells--head" style={{ width: tableW }}>
                        {selecting && <div className="pg__th" style={{ width: TICK_W }} />}
                        {cols.map((c) => (c.folded ? (
                            <button key={c.key} type="button" className="pg__th pg__th--folded" style={{ width: c.w }}
                                title={`Show ${c.label}`} aria-label={`Show the ${c.label} column`} onClick={() => unfold(c.key)}>
                                <span>{c.label}</span>
                            </button>
                        ) : (
                            <div key={c.key} className="pg__th" style={{ width: c.w }}>
                                <span className="pg__thlabel" data-col={c.key}>{c.label}</span>
                                {c.key !== 'name' && (
                                    <button type="button" className="pg__fold" title={`Fold ${c.label}`}
                                        aria-label={`Fold the ${c.label} column`} onClick={() => fold(c.key)}>«</button>
                                )}
                                <span className="pg__grip" role="separator" aria-orientation="vertical"
                                    aria-label={`Resize ${c.label}`} title="Drag to resize · double-click to fit"
                                    onPointerDown={startResize(c.key)} onDoubleClick={fit(c.key)} />
                            </div>
                        )))}
                    </div>
                    <div className="pg-scale" style={{ width: timelineW }}>{marks}</div>
                </div>

                <div className="pg__body" ref={bodyRef}>
                    {rows.map((r, i) => (r.kind === 'group' ? (
                        <div key={`g${r.key}`}
                            className={`pg__row pg__row--group pg__row--level${r.level}${moving && moving.into === r.key ? ' pg__row--dropinto' : ''}${moving && moving.item.type === 'group' && moving.item.id === r.key ? ' pg__row--moving' : ''}`}
                            style={{ height: ROW_H }}>
                            {/* With its menu open, above the rows below (each row's cells stack on their own). */}
                            <div className={`pg__cells${menuFor === r.key ? ' pg__cells--menu' : ''}`} style={{ width: tableW }}>
                                {r.editable && canDrag && (
                                    <span className="pg__drag" role="button" aria-label={`Move ${r.name}`} title="Drag to move"
                                        style={{ left: (selecting ? TICK_W : 0) + indentOf(r.level) - 22 }}
                                        onPointerDown={startMove({ type: 'group', id: r.key })}>
                                        <GripIcon size={14} />
                                    </span>
                                )}
                                <button type="button" className="pg__groupname" aria-expanded={!r.folded}
                                    style={{ width: groupNameW, paddingLeft: indentOf(r.level) + (selecting ? TICK_W : 0) }}
                                    onClick={() => onToggleGroup && onToggleGroup(r.key)}>
                                    <i className={`${r.folded ? 'caret right' : 'caret down'} icon`} aria-hidden="true"></i>
                                    <span className="pg__groupname-text"><Marked text={r.name} words={findWords} /></span>
                                    <GroupCount tasks={r.memberTasks} count={r.count} />
                                    <TrackChips {...countTracked(tracking, r.members || [])} />
                                </button>
                                {groupCols.map((c) => (
                                    <div key={c.key} className="pg__td pg__td--group" style={{ width: c.w }}>
                                        {!c.folded && groupCell(c.key, r)}
                                    </div>
                                ))}
                                {r.editable && onGroupAction && (
                                    <span className="pg__menuwrap">
                                        <button type="button" className="pg__dots" aria-label={`${r.name}: more`} aria-haspopup="menu"
                                            aria-expanded={menuFor === r.key} onClick={() => setMenuFor(menuFor === r.key ? null : r.key)}>⋯</button>
                                        {menuFor === r.key && (
                                            <span className="pg__menu" role="menu">
                                                <button type="button" role="menuitem" onClick={() => { setMenuFor(null); onGroupAction(r.key, 'rename'); }}>Rename</button>
                                                <button type="button" role="menuitem" onClick={() => { setMenuFor(null); onGroupAction(r.key, 'ungroup'); }}>
                                                    Ungroup <small>its tasks stay</small>
                                                </button>
                                                <span className="pg__menucolors">
                                                    <span className="pg__menucolors-k">Colour</span>
                                                    <ColorSwatches value={r.colorKey} auto={{ hex: r.autoColor, label: 'Same as project' }}
                                                        onChange={(key) => { setMenuFor(null); onGroupAction(r.key, 'color', key); }} />
                                                </span>
                                            </span>
                                        )}
                                    </span>
                                )}
                            </div>
                            <div className="pg__track" style={{ width: timelineW }}>
                                <GroupSpan name={r.name} dates={spanOf(r)} x={x} dayW={dayW} color={r.color} />
                            </div>
                        </div>
                    ) : (
                        <TaskRow key={r.task.id} row={r} cols={cols} tableW={tableW} dates={placed.get(r.task.id)} x={x} dayW={dayW}
                            timelineW={timelineW} selected={r.task.id === selectedId} onOpen={onOpenTask}
                            selection={selecting ? selection : null} indentOf={indentOf}
                            onGrip={canDrag ? startMove({ type: 'task', id: r.task.id }) : null}
                            moving={!!(moving && moving.item.type === 'task' && moving.item.id === r.task.id)}
                            pending={!!(pendingIds && pendingIds.has(r.task.id))}
                            height={heights[i]} lines={linesOf(r.task)} sizing={!!(sizing && sizing.id === r.task.id)}
                            onSize={canSize ? startSize(r.task) : null} onResetSize={canSize ? resetSize(r.task) : null}
                            onDone={onToggleDone ? (done) => onToggleDone(r.task, done) : null}
                            onProgress={onProgress && !selecting ? (percent) => onProgress(r.task, percent) : null}
                            tracking={tracking} plan={plan} holidays={holidays}
                            findWords={findWords} edges={edges} bars={canDragBars && r.task.id !== selectedId ? bars : null}
                            dragging={barDrag && barDrag.id === r.task.id ? barDrag : null}
                            linkTo={barDrag && barDrag.kind === 'link' && barDrag.target && barDrag.target.id === r.task.id && barDrag.target.id !== barDrag.id
                                ? (barDrag.problem ? 'no' : 'yes') : ''} />
                    )))}

                    {/* Where a dragged task or group will land. */}
                    {moving && !moving.into && (
                        <div className="pg-dropline" style={{ top: tops[moving.gap] - 1, left: indentOf(landing && landing.group ? 1 : 0) + (selecting ? TICK_W : 0) - 4, width: Math.max(120, tableW - 40) }} />
                    )}

                    {/* Weekends, week lines, today and the arrows, over the timeline part. */}
                    <div className="pg__overlay" style={{ left: tableW, width: timelineW, height: bodyH }}>
                        {backdrop}
                        {todayX >= 0 && todayX <= timelineW && (
                            <div className="pg-today" style={{ left: todayX + dayW / 2 }}><span>Today</span></div>
                        )}
                        <svg className="pg-arrows" width={timelineW} height={bodyH} aria-hidden="true">
                            <defs>
                                <marker id="pg-arrowhead" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto">
                                    <path d="M0 0 8 4 0 8z" />
                                </marker>
                            </defs>
                            {arrows}
                        </svg>
                    </div>
                    {barDrag && barDrag.kind === 'link' && linkLine()}
                </div>
            </div>
        </div>
            {timelineW > viewW && boxWidth > 0 && !barDrag && (
                <OffscreenDates boxRef={boxRef} tableW={tableW} viewW={viewW} top={HEAD_H + 1}
                    items={rows.flatMap((r, i) => {
                        const dates = r.kind === 'task' ? placed.get(r.task.id) : null;
                        if (!dates) return [];
                        const at = edges(r.task, dates);
                        // A late task's red stretch, up to today, counts as part of its bar.
                        const to = tracking.late.has(r.task.id) && !r.task.milestone ? Math.max(at.to, x(tracking.today) + dayW) : at.to;
                        return [{ id: r.task.id, name: r.task.name, from: at.from, to, dates, top: tops[i], height: heights[i] }];
                    })} />
            )}
            {/* The line between the table and the timeline. It's outside the
                part that scrolls, so it stays at the table's edge. */}
            <div className="pg-divider" style={{ left: tableW }}>
                <span className="pg-divider__grip" title="Drag to share the room · double-click to fit"
                    onPointerDown={startResize('name')} onDoubleClick={fit('name')} />
                <button type="button" className="pg-divider__btn" onClick={toggleTable}
                    title={saved.tableFolded ? 'Show all the columns' : 'Fold the table to task names'}
                    aria-label={saved.tableFolded ? 'Show all the columns' : 'Fold the table to task names'}>
                    {saved.tableFolded ? '»' : '«'}
                </button>
            </div>
        </div>
    );
}

/**
 * One task: its cells in the table, its bar on the timeline. Click either to
 * open it. `height` and `lines`: how tall it is (in pixels, and in lines of
 * its name); `onSize` / `onResetSize` handle its bottom edge, when it can be resized.
 * `bars` (useBarDrag): its bar can be dragged; `dragging`: it's being dragged
 * now; `linkTo`: a link is held over this row and can ("yes") or can't ("no") be dropped.
 */
function TaskRow({ row, cols, tableW, dates, x, dayW, timelineW, selected, onOpen, selection, onGrip, moving, indentOf, pending,
    height, lines, sizing, onSize, onResetSize, onDone, onProgress, tracking, plan, holidays,
    edges, bars, dragging, linkTo, findWords }) {
    const { task, color, level = 0, found } = row;
    const picked = !!(selection && selection.isPicked(task.id));
    // While selecting, a click ticks the task instead of opening it.
    const open = () => (selection ? selection.toggle(task.id) : onOpen(task));
    const done = !!task.done;
    const percent = percentOf(task);
    const lateDays = tracking.late.get(task.id);
    const risk = tracking.risk.has(task.id);
    const planned = plan ? plan.tasks[task.id] : null;
    const { milestone } = task;
    const doneWord = milestone ? 'reached' : 'done';
    const when = dates && (dates.start === dates.end ? shortDate(dates.start) : `${shortDate(dates.start)} – ${shortDate(dates.end)}`);
    const at = dates ? edges(task, dates) : null;
    // A click opens the task; letting go after a drag isn't one.
    const openBar = () => { if (!bars || !bars.wasDrag()) open(); };
    const grab = (kind) => (bars ? bars.start(kind, task) : undefined);
    const label = dates
        ? `${task.name}: ${when}, ${lengthLabel(task, { long: true })}${done ? `, ${doneWord} ${shortDate(task.done)}` : percent ? `, ${percent}% done` : ''}${lateDays ? `, ${lateLabel(lateDays)}` : risk ? ', at risk: it waits for a late task' : ''}`
        : task.name;
    // The name moves right to make room for the done circle.
    const nameIndent = indentOf(level) + (onDone ? DONE_W : 0);
    return (
        <div className={`pg__row${linkTo ? ` pg__row--link${linkTo}` : ''}${selected || picked ? ' pg__row--on' : ''}${moving ? ' pg__row--moving' : ''}${done ? ' pg__row--done' : ''}`} style={{ height }}>
            {/* While its edge is dragged, above the rows below (the blue line sits on the edge). */}
            <div className={`pg__cells${sizing ? ' pg__cells--menu' : ''}`} style={{ width: tableW }}>
                {selection && (
                    <button type="button" className="pg__tickcell" style={{ width: TICK_W }} onClick={open}
                        role="checkbox" aria-checked={picked} aria-label={`Select ${task.name}`}>
                        <span className={`nb-check${picked ? ' is-on' : ''}`} aria-hidden="true">{picked && <i className="check icon"></i>}</span>
                    </button>
                )}
                {onGrip && (
                    <span className="pg__drag" role="button" aria-label={`Move ${task.name}`} title="Drag to move"
                        style={{ left: (selection ? TICK_W : 0) + indentOf(level) - 22 }} onPointerDown={onGrip}>
                        <GripIcon size={14} />
                    </span>
                )}
                {onDone && !cols[0].folded && (
                    // While selecting, clicks tick tasks for selecting: the circle only shows.
                    <button type="button" className={`pg__done${done ? ' is-done' : percent ? ' is-partly' : ''}`} disabled={!!selection}
                        style={{ left: (selection ? TICK_W : 0) + indentOf(level) - 4, '--pct': `${percent}%` }}
                        onClick={() => onDone(!done)} aria-pressed={done}
                        aria-label={done ? `${task.name}: ${doneWord}. Mark not ${doneWord}` : `Mark ${task.name} ${doneWord}`}
                        title={done ? `${milestone ? 'Reached' : 'Done'} ${shortDate(task.done)} · click to undo` : percent ? `${percent}% · click to mark done` : `Mark ${doneWord}`}>
                        {done && <span aria-hidden="true">✓</span>}
                    </button>
                )}
                {cols.map((c) => {
                    if (c.folded) return <div key={c.key} className="pg__td pg__td--folded" style={{ width: c.w }} />;
                    switch (c.key) {
                        case 'name':
                            return (
                                <button key={c.key} type="button" className={`pg__td pg__taskname${lines > 1 ? ' pg__taskname--wrap' : ''}`} data-col="name"
                                    style={{ width: c.w, paddingLeft: nameIndent }} onClick={open} title={task.name}>
                                    {/* A taller row: the name wraps, up to its number of lines. */}
                                    {lines > 1
                                        ? <span className="pg__namewrap" style={{ WebkitLineClamp: lines }}><Marked text={task.name} words={findWords} /></span>
                                        : <span className="pg__nametext"><Marked text={task.name} words={findWords} /></span>}
                                    {/* Found in an update or a note's title, which aren't on the row. */}
                                    {found && <FoundHint hint={found.hint} words={findWords} />}
                                    {pending && <span className="pg__pending" title="Changed offline, waiting to be sent" aria-label="waiting to be sent" />}
                                    <TaskChip lateDays={lateDays} risk={risk} />
                                </button>
                            );
                        case 'start':
                            return <div key={c.key} className="pg__td pg__td--dim" data-col="start" style={{ width: c.w }}>{dates ? shortDate(dates.start) : ''}</div>;
                        case 'days':
                            return <div key={c.key} className="pg__td pg__td--dim" data-col="days" style={{ width: c.w }}>{lengthLabel(task)}</div>;
                        case 'progress':
                            return <div key={c.key} className="pg__td pg__td--dim" data-col="progress" style={{ width: c.w }}><ProgressCell task={task} onPick={onProgress} /></div>;
                        case 'slip':
                            return <div key={c.key} className="pg__td pg__td--dim" data-col="slip" style={{ width: c.w }}><SlipText planned={planned} dates={dates} holidays={holidays} /></div>;
                        case 'update':
                            return <div key={c.key} className="pg__td pg__td--dim" data-col="update" style={{ width: c.w }}><UpdateCell task={task} onOpen={open} /></div>;
                        case 'who':
                            return <div key={c.key} className="pg__td" data-col="who" style={{ width: c.w }}><Person name={task.who} /></div>;
                        default:
                            return (
                                <div key={c.key} className="pg__td" data-col="notes" style={{ width: c.w }}>
                                    {task.notes && task.notes.length > 0 && (
                                        <span className="pg__notes" title={`${task.notes.length} linked ${task.notes.length === 1 ? 'note' : 'notes'}`}>
                                            <i className="file alternate outline icon" aria-hidden="true"></i>{task.notes.length}
                                        </span>
                                    )}
                                </div>
                            );
                    }
                })}
                {onSize && (
                    <span className="pg__sizer" role="separator" aria-orientation="horizontal"
                        aria-label={`Row height of ${task.name}: ${lines} ${lines === 1 ? 'line' : 'lines'}`}
                        title="Drag to make the row taller or shorter · double-click for one line"
                        onPointerDown={onSize} onDoubleClick={onResetSize} />
                )}
                {sizing && (
                    <span className="pg__sizetip">
                        {lines} {lines === 1 ? 'line' : 'lines'}{lines > 1 ? ' · double-click edge for 1' : ''}
                    </span>
                )}
            </div>
            <div className="pg__track" style={{ width: timelineW }}>
                {dates && planned && (
                    <span className="pg-bar__plan" style={{ left: x(planned.start), width: x(planned.end) + dayW - x(planned.start) }} aria-hidden="true" />
                )}
                {dates && !milestone && (
                    <button type="button" className={`pg-bar${selected ? ' pg-bar--on' : ''}${done ? ' pg-bar--done' : ''}${risk ? ' pg-bar--risk' : ''}${bars ? ' pg-bar--grab' : ''}`}
                        onClick={openBar} onPointerDown={grab('move')} title={label} aria-label={label}
                        style={{ left: at.from, width: at.to - at.from, background: color }}>
                        {!done && percent > 0 && <span className="pg-bar__fill" style={{ width: `${percent}%` }} />}
                    </button>
                )}
                {dates && milestone && (
                    <>
                        <button type="button" className={`pg-ms${selected ? ' pg-ms--on' : ''}${done ? ' pg-ms--done' : lateDays ? ' pg-ms--late' : ''}${risk ? ' pg-ms--risk' : ''}${bars ? ' pg-bar--grab' : ''}`}
                            onClick={openBar} onPointerDown={grab('move')} title={label} aria-label={label}
                            style={{ left: at.from, width: at.to - at.from, color }}>
                            <i aria-hidden="true"></i>
                        </button>
                        <span className="pg-ms__date" style={{ left: at.to + (done ? 20 : MS_DATE_GAP) }} aria-hidden="true">{shortDate(dates.start)}</span>
                    </>
                )}
                {/* The bar's right end and the circle after it (useBarDrag). The end's
                    handle is inside a wide bar and just after a narrow one, which keeps
                    all of itself for moving. */}
                {dates && bars && (
                    <>
                        {!milestone && (
                            <span className="pg-bar__end" style={{ left: at.to - (at.to - at.from >= 18 ? 7 : 0) }} onPointerDown={grab('size')}
                                title="Drag to change how long it takes" />
                        )}
                        <span className="pg-bar__link" style={{ left: at.to + (done ? 20 : 8) }} onPointerDown={grab('link')}
                            title="Drag to a task that should wait for this one" />
                    </>
                )}
                {dragging && dragging.kind !== 'link' && (
                    <span className="pg-dragtip pg-dragtip--bar" style={{ left: at.from }}>
                        {when}{dragging.kind === 'size' ? ` · ${lengthLabel({ ...task, ...dragging.changes }, { long: true })}` : ''}
                    </span>
                )}
                {/* Late: from its end to today (a milestone turns red instead). */}
                {dates && !milestone && lateDays > 0 && (
                    <span className="pg-bar__late" style={{ left: x(dates.end) + dayW, width: x(tracking.today) - x(dates.end) }} aria-hidden="true" />
                )}
                {dates && done && <span className="pg-bar__done" style={{ left: at.to + 4 }} aria-hidden="true">✓</span>}
            </div>
        </div>
    );
}

/** The dark line of a group's (or project's) whole span. */
function GroupSpan({ name, dates, x, dayW, color }) {
    if (!dates) return null;
    return (
        <div className="pg-bar pg-bar--span" title={`${name}: ${shortDate(dates.start)} – ${shortDate(dates.end)}`}
            style={{ left: x(dates.start), width: x(dates.end) + dayW - x(dates.start), ...(color ? { background: color } : {}) }} />
    );
}

/**
 * Dates at the sides of the timeline, for tasks whose bar can't be seen:
 *
 *   │← Nov 16                                        Mar 5 →│
 *
 * It follows the scrolling by itself, so the whole chart isn't drawn again
 * for every pixel.
 *
 * @param {object} props
 * @param {Array<{id, name, from, to, dates, top, height}>} props.items each task's
 *   bar across the timeline, and its row
 * @param {number} props.viewW how much of the timeline shows
 */
function OffscreenDates({ boxRef, items, tableW, viewW, top }) {
    const [scroll, setScroll] = useState(0);
    useEffect(() => {
        const box = boxRef.current;
        const read = () => setScroll(box.scrollLeft);
        read();
        box.addEventListener('scroll', read, { passive: true });
        return () => box.removeEventListener('scroll', read);
    }, [boxRef]);
    const show = (item) => boxRef.current.scrollTo({ left: Math.max(0, item.from - 60), behavior: 'smooth' });
    return items.map((item) => {
        const before = item.to <= scroll + 2;
        if (!before && item.from < scroll + viewW - 2) return null;
        const date = shortDate(before ? item.dates.end : item.dates.start);
        return (
            <button key={item.id} type="button" className="pg-offscreen" onClick={() => show(item)}
                title={`Show ${item.name} on the timeline`} aria-label={`Show ${item.name} on the timeline, ${date}`}
                style={{ top: top + item.top + item.height / 2 - 9, ...(before ? { left: tableW } : { right: 4 }) }}>
                {before ? `← ${date}` : `${date} →`}
            </button>
        );
    });
}

/** A group's number of tasks; "2/3" once some of them are done. */
function GroupCount({ tasks, count }) {
    const done = (tasks || []).filter((t) => t && t.done).length;
    return (
        <span className={`pg__groupcount${done && done === count ? ' pg__groupcount--all' : ''}`}
            title={done ? `${done} of ${count} done` : undefined}>
            {done ? `${done}/${count}` : count}
        </span>
    );
}
