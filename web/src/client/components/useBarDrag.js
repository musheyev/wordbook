import { useEffect, useRef, useState } from 'react';
import { schedule, toDay } from '../utils/projectSchedule';
import { trackTasks } from '../utils/projectTracking';
import { moveTo, resizeTo, linkProblem, linkTo } from '../utils/projectDrag';

// Dragging bars on the Gantt chart (components/ProjectGantt.js; decided).
//
//        move: anywhere on the bar        size: its right end
//              ▼                               ▼
//        ██████████████████████████████████████▌ ○  ← link: this circle,
//                                                     dropped on another task
//
// - Move: the bar goes to the day it's dropped on (a workday).
// - Size: the bar's last day follows the pointer.
// - Link: the task it's dropped on then waits for this one.
//
// What a drag changes is worked out in utils/projectDrag.js. While dragging,
// the whole schedule is worked out again for every day the pointer passes, so
// the tasks that wait for this one move along before anything is saved. On
// letting go, `onDragTask` saves it; Escape puts everything back.
//
// A press that doesn't move STEADY pixels is a click, which opens the task.
const STEADY = 4;
const EDGE = 40;            // this close to the chart's side, it scrolls by itself
const EDGE_STEP = 14;       // pixels per tick
const TICK_MS = 30;

/** The changes that differ from the task as it is; null when none do. */
function realChanges(task, changes) {
    const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
    return changes && Object.keys(changes).some((k) => !same(task[k], changes[k])) ? changes : null;
}

/**
 * @param {object} p
 * @param {React.RefObject} p.boxRef the part of the chart that scrolls sideways
 * @param {React.RefObject} p.bodyRef the rows
 * @param {Array|null} p.tasks every task (folded ones too); null: nothing can be dragged
 * @param {Map} p.placed their dates now
 * @param {Array} p.holidays
 * @param {string|null} p.lockedId the task open in the task window: its bar stays put, as
 *   saving that window would undo the drag
 * @param {(changed: {task, changes, kind, before?, dates, moved: number}) => void} p.onDragTask
 * @returns {{drag: object|null, start: Function, wasDrag: () => boolean, chart: React.RefObject}}
 *   `drag` while dragging: { id, kind, placed, tracking, range, dayW, pointer, target, problem, changes }.
 *   `chart`: the chart puts { range, dayW, tableW, rowAt } here each time it's drawn.
 */
export default function useBarDrag({ boxRef, bodyRef, tasks, placed, holidays, lockedId, onDragTask }) {
    const [drag, setDrag] = useState(null);
    const chart = useRef(null);
    // True from the first move until just after letting go: the browser then
    // sends a click, which isn't one (wasDrag). Cleared right after that, so
    // the next click, or Enter on a bar, opens the task.
    const dragged = useRef(false);
    const forget = () => setTimeout(() => { dragged.current = false; }, 0);
    // Puts a drag back as it was; set while one is going on.
    const cancel = useRef(null);
    useEffect(() => () => { if (cancel.current) cancel.current(); }, []);

    const start = (kind, task) => (e) => {
        dragged.current = false;
        if (e.button !== 0 || !tasks || task.id === lockedId) return;
        e.preventDefault();         // no text selected on the way
        e.stopPropagation();
        const box = boxRef.current;
        const from = { x: e.clientX, y: e.clientY, scroll: box.scrollLeft };
        // The scale stays as it is until letting go, so the days stay under the pointer.
        const { range, dayW } = chart.current;
        const mine = tasks.filter((t) => t.projectId === task.projectId);
        const was = placed.get(task.id);
        let pointer = { x: e.clientX, y: e.clientY };
        let state = null;           // null until it has moved far enough

        const follow = () => {
            const days = Math.round((pointer.x - from.x + box.scrollLeft - from.scroll) / dayW);
            let changes = null;
            let target = null;
            let problem = '';
            if (kind === 'link') {
                const rows = bodyRef.current.getBoundingClientRect();
                target = chart.current.rowAt(pointer.y - rows.top);
                if (target) problem = target.id === lockedId ? 'Close its window first' : linkProblem(tasks, target, task);
                if (target && !problem) changes = linkTo(target, task);
            } else if (days) {
                changes = kind === 'move'
                    ? moveTo(mine, task, Math.max(range.first, toDay(was.start) + days), { holidays })
                    : resizeTo(mine, task, toDay(was.end) + days, { holidays });
            }
            const changed = kind === 'link' ? target : task;
            changes = realChanges(changed || task, changes);
            // Only when what would change is different from a moment ago: the sums are the slow part.
            const key = JSON.stringify([changed && changed.id, changes]);
            let live = state && state.key === key ? state : null;
            if (!live) {
                const next = changes ? mine.map((t) => (t.id === changed.id ? { ...t, ...changes } : t)) : mine;
                const dates = changes ? new Map([...placed, ...schedule(next, { holidays })]) : placed;
                live = { placed: dates, tracking: trackTasks(tasks, dates, { holidays }) };
            }
            state = { id: task.id, kind, key, changes, target, problem, pointer, range, dayW, placed: live.placed, tracking: live.tracking };
            setDrag(state);
        };
        const move = (ev) => {
            pointer = { x: ev.clientX, y: ev.clientY };
            if (!state && Math.hypot(pointer.x - from.x, pointer.y - from.y) < STEADY) return;
            dragged.current = true;
            follow();
        };
        // Held near the side it's being dragged towards: the chart scrolls on.
        const timer = setInterval(() => {
            if (!state) return;
            const { left, right } = box.getBoundingClientRect();
            const before = box.scrollLeft;
            if (pointer.x > from.x && pointer.x > right - EDGE) box.scrollLeft += EDGE_STEP;
            else if (pointer.x < from.x && pointer.x < left + chart.current.tableW + EDGE) box.scrollLeft -= EDGE_STEP;
            if (box.scrollLeft !== before) follow();
        }, TICK_MS);
        const end = () => {
            clearInterval(timer);
            window.removeEventListener('pointermove', move);
            window.removeEventListener('pointerup', up);
            window.removeEventListener('pointercancel', stop);
            window.removeEventListener('keydown', onKey, true);
            cancel.current = null;
            setDrag(null);
        };
        // The browser itself ended it (the window lost the pointer): nothing is saved.
        const stop = () => { end(); forget(); };
        const up = () => {
            const last = state;
            end();
            forget();
            if (!last || !last.changes) return;
            const changed = kind === 'link' ? last.target : task;
            const moved = mine.filter((t) => t.id !== changed.id
                && (placed.get(t.id).start !== last.placed.get(t.id).start || placed.get(t.id).end !== last.placed.get(t.id).end)).length;
            onDragTask({ task: changed, changes: last.changes, kind, before: kind === 'link' ? task : null, dates: last.placed.get(changed.id), moved });
        };
        // Caught on the way down, so it only stops the drag, not a window behind it too.
        const onKey = (ev) => { if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); end(); window.addEventListener('pointerup', forget, { once: true }); } };
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', up);
        window.addEventListener('pointercancel', stop);
        window.addEventListener('keydown', onKey, true);
        cancel.current = end;
    };

    return { drag, start, chart, wasDrag: () => dragged.current };
}
