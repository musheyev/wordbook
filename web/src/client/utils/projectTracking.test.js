// Tests for late, at risk, per cent and slip (projectTracking.js).
// Run with:  npm test   (in web/; uses Node's built-in test runner)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    trackTasks, countTracked, percentDone, percentOf, slipDays, slipLabel, makePlan, plannedEnd, groupSlip, lateLabel, countKinds,
} from './projectTracking.js';
import { schedule } from './projectSchedule.js';

// December 2026: Mon 7, Fri 11, Mon 14, Tue 15, Fri 18.
const task = (id, start, days, extra = {}) => ({ id, name: id, start, days, after: [], done: null, progress: 0, ...extra });
const track = (tasks, today, holidays = []) => trackTasks(tasks, schedule(tasks, { holidays }), { today, holidays });

test('late counts workdays past the last day', () => {
    const tasks = [task('order', '2026-12-09', 3)];            // Wed–Fri 11
    assert.equal(track(tasks, '2026-12-11').late.size, 0, 'its last day: not late');
    assert.equal(track(tasks, '2026-12-13').late.size, 0, 'Sunday: not late yet');
    assert.equal(track(tasks, '2026-12-14').late.get('order'), 1);
    assert.equal(track(tasks, '2026-12-15').late.get('order'), 2);
    assert.equal(track(tasks, '2026-12-15', [{ date: '2026-12-14', name: 'Off' }]).late.get('order'), 1, 'a holiday does not count');
});

test('a done task is never late', () => {
    assert.equal(track([task('a', '2026-12-07', 1, { done: '2026-12-20' })], '2026-12-30').late.size, 0);
});

test('at risk: waits directly for a late task, and is neither done nor late itself', () => {
    const tasks = [
        task('order', '2026-12-09', 3),
        task('fit', null, 3, { after: ['order'] }),             // Mon 14 – Wed 16
        task('paint', null, 2, { after: ['fit'] }),             // waits for an at-risk one
        task('photo', null, 2, { after: ['order'], done: '2026-12-14' }),
    ];
    const t = track(tasks, '2026-12-15');
    assert.deepEqual([...t.risk], ['fit']);
    assert.deepEqual(countTracked(t, tasks.map((x) => x.id)), { late: 1, risk: 1 });
    // Later, fit is late too: late, not at risk; paint is now at risk.
    const later = track(tasks, '2026-12-17');
    assert.deepEqual([...later.late.keys()], ['order', 'fit']);
    assert.deepEqual([...later.risk], ['paint']);
});

test('per cent: longer tasks count more; 100 only when all are done', () => {
    const done = { done: '2026-12-08' };
    assert.equal(percentDone([task('a', '2026-12-07', 2, done), task('b', '2026-12-09', 3, { progress: 50 }), task('c', '2026-12-14', 3)]), 44);
    assert.equal(percentDone([task('a', '2026-12-07', 900, done), task('b', '2026-12-09', 1)]), 99);
    assert.equal(percentDone([task('a', '2026-12-07', 2, done)]), 100);
    assert.equal(percentDone([]), null);
    assert.equal(percentOf(task('a', '2026-12-07', 1, { progress: 50, ...done })), 100);
});

test('slip counts workdays either way; days off between the dates do not count', () => {
    assert.equal(slipDays('2026-12-11', '2026-12-14'), 1);
    assert.equal(slipDays('2026-12-14', '2026-12-11'), -1);
    assert.equal(slipDays('2026-12-11', '2026-12-13'), 0);
    assert.equal(slipDays('2026-12-11', '2026-12-18', [{ date: '2026-12-16' }]), 4);
    assert.deepEqual([slipLabel(1), slipLabel(-2), slipLabel(0)], ['+1 day', '−2 days', 'on plan']);
    assert.equal(lateLabel(1), '1 day late');
});

test('a plan keeps the dates as they were, and a group slips with its last task', () => {
    const before = [task('a', '2026-12-07', 2), task('b', null, 2, { after: ['a'] })];
    const plan = makePlan(before, schedule(before), '2026-12-01');
    assert.deepEqual(plan, { date: '2026-12-01', tasks: { a: { start: '2026-12-07', end: '2026-12-08' }, b: { start: '2026-12-09', end: '2026-12-10' } } });
    assert.equal(plannedEnd(plan), '2026-12-10');
    // a takes 2 days longer: b moves with it.
    const now = schedule([{ ...before[0], days: 4 }, before[1]]);
    assert.equal(slipDays(plan.tasks.b.end, now.get('b').end), 2);
    assert.equal(groupSlip(plan, ['a', 'b', 'new'], { start: '2026-12-07', end: now.get('b').end }), 2);
    assert.equal(groupSlip(plan, ['new'], { start: '2026-12-07', end: '2026-12-07' }), null);
});

test('milestones: late once their day has passed, reached or not, and not counted as work', () => {
    const handover = task('handover', '2026-12-11', 1, { milestone: true, progress: 50 });
    assert.equal(track([handover], '2026-12-11').late.size, 0);
    assert.equal(track([handover], '2026-12-14').late.get('handover'), 1);
    assert.equal(percentOf(handover), 0);
    assert.equal(percentOf({ ...handover, done: '2026-12-11' }), 100);
    assert.equal(percentDone([task('a', '2026-12-07', 2, { progress: 50 }), handover]), 50);
    assert.equal(percentDone([handover]), null);
    assert.deepEqual(countKinds([task('a', '2026-12-07', 2, { done: '2026-12-08' }), handover]), { tasks: 1, done: 1, milestones: 1, reached: 0 });
});
