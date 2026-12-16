// Tests for dragging on the chart (projectDrag.js).
// Run with:  npm test   (in web/; uses Node's built-in test runner)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { moveTo, resizeTo, linkProblem, linkTo } from './projectDrag.js';
import { schedule, toDay } from './projectSchedule.js';

// December 2026: Mon 7, Wed 9, Fri 11, Sat 12, Mon 14, Wed 16.
const task = (id, start, days, extra = {}) => ({ id, name: id, projectId: 'p', start, days, unit: 'days', after: [], ...extra });
const d = (n) => toDay(`2026-12-${String(n).padStart(2, '0')}`);
const ends = (tasks, id, changes, options) => schedule(tasks.map((t) => (t.id === id ? { ...t, ...changes } : t)), options).get(id).end;

test('moving a task that waits for nothing: its start, on a workday', () => {
    const a = task('a', '2026-12-09', 3);
    assert.deepEqual(moveTo([a], a, d(10)), { start: '2026-12-10' });
    assert.deepEqual(moveTo([a], a, d(12)), { start: '2026-12-14' }, 'Saturday → Monday');
    assert.deepEqual(moveTo([a], a, d(10), { holidays: ['2026-12-10'] }), { start: '2026-12-11' }, 'a holiday is skipped');
});

test('moving a task that waits: “not before” when later, never before what it waits for', () => {
    const tasks = [task('a', '2026-12-09', 3), task('b', null, 2, { after: ['a'] })];      // a ends Fri 11, b starts Mon 14
    assert.deepEqual(moveTo(tasks, tasks[1], d(16)), { start: '2026-12-16' });
    assert.deepEqual(moveTo(tasks, tasks[1], d(14)), { start: null });
    assert.deepEqual(moveTo(tasks, tasks[1], d(8)), { start: null });
    // Dragged back: the date it had goes.
    assert.deepEqual(moveTo(tasks, { ...tasks[1], start: '2026-12-16' }, d(9)), { start: null });
});

test('moving a milestone that waits: the day the task ends is the earliest', () => {
    const tasks = [task('a', '2026-12-09', 3), task('m', null, 1, { after: ['a'], milestone: true })];
    assert.deepEqual(moveTo(tasks, tasks[1], d(11)), { start: null });
    assert.deepEqual(moveTo(tasks, tasks[1], d(14)), { start: '2026-12-14' });
});

test('resizing counts workdays, at least one', () => {
    const a = task('a', '2026-12-09', 3);
    assert.deepEqual(resizeTo([a], a, d(14)), { days: 4, unit: 'days' }, 'over a weekend');
    assert.deepEqual(resizeTo([a], a, d(13)), { days: 3, unit: 'days' }, 'onto a Sunday: ends on the Friday');
    assert.deepEqual(resizeTo([a], a, d(1)), { days: 1, unit: 'days' });
    assert.deepEqual(resizeTo([a], a, d(14), { holidays: ['2026-12-10'] }), { days: 3, unit: 'days' });
});

test('resizing a part-day task: kept as typed until it ends on another day', () => {
    const tasks = [task('a', '2026-12-09', 0.5, { unit: 'hours' }), task('b', null, 0.5, { unit: 'hours', after: ['a'] })];
    assert.deepEqual(resizeTo(tasks, tasks[1], d(9)), { days: 0.5, unit: 'hours' });
    // b starts mid-day on the 9th: two days would run into the 11th, so one.
    const longer = resizeTo(tasks, tasks[1], d(10));
    assert.deepEqual(longer, { days: 1, unit: 'days' });
    assert.equal(ends(tasks, 'b', longer), '2026-12-10');
});

test('linking: refused for itself, twice, a loop, or another project', () => {
    const tasks = [task('a', '2026-12-09', 1), task('b', null, 1, { after: ['a'] }), task('c', '2026-12-21', 1), task('x', '2026-12-09', 1, { projectId: 'q' })];
    const [a, b, c, x] = tasks;
    assert.ok(linkProblem(tasks, null, a));
    assert.ok(linkProblem(tasks, a, a));
    assert.ok(linkProblem(tasks, b, a), 'already');
    assert.ok(linkProblem(tasks, a, b), 'a loop');
    assert.ok(linkProblem(tasks, x, a), 'another project');
    assert.equal(linkProblem(tasks, c, b), '');
    assert.deepEqual(linkTo(c, b), { after: ['b'], start: null });
    assert.equal(ends(tasks, 'c', linkTo(c, b)), '2026-12-11');
    // One that waits already keeps its “not before” date.
    assert.deepEqual(linkTo({ ...b, start: '2026-12-21' }, c), { after: ['a', 'c'], start: '2026-12-21' });
});
