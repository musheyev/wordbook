// Tests for the My Projects date math (projectSchedule.js).
// Run with:  npm test   (in web/; uses Node's built-in test runner)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    toDay, fromDay, weekday, nextWorkday, endDay, schedule, movesWith, startsAfterDeleting, makesLoop, span, holidaySet, lengthLabel,
} from './projectSchedule.js';

// 16 Nov 2026 is a Monday.
const MON = '2026-11-16';

test('day numbers go both ways and know the weekday', () => {
    assert.equal(fromDay(toDay(MON)), MON);
    assert.equal(weekday(toDay(MON)), 1);
    assert.equal(weekday(toDay('2026-11-22')), 0); // Sunday
    assert.equal(fromDay(toDay('2027-01-01')), '2027-01-01');
});

test('a weekend start moves to Monday', () => {
    assert.equal(fromDay(nextWorkday(toDay('2026-11-21'))), '2026-11-23'); // Sat → Mon
    assert.equal(fromDay(nextWorkday(toDay('2026-11-22'))), '2026-11-23'); // Sun → Mon
    assert.equal(fromDay(nextWorkday(toDay(MON))), MON);
});

test('days count only workdays', () => {
    assert.equal(fromDay(endDay(toDay(MON), 1)), MON);
    assert.equal(fromDay(endDay(toDay(MON), 5)), '2026-11-20');           // Mon–Fri
    assert.equal(fromDay(endDay(toDay('2026-11-19'), 5)), '2026-11-25');  // Thu → next Wed
    assert.equal(fromDay(endDay(toDay(MON), 10)), '2026-11-27');          // two weeks
});

test('a task starts the workday after what it waits for ends', () => {
    const placed = schedule([
        { id: 'plan', days: 5, after: [], start: MON },
        { id: 'pick', days: 3, after: ['plan'] },
    ]);
    assert.deepEqual(placed.get('plan'), { start: MON, end: '2026-11-20' });
    assert.deepEqual(placed.get('pick'), { start: '2026-11-23', end: '2026-11-25' });
});

test('waiting for two tasks: starts after the later one', () => {
    const placed = schedule([
        { id: 'a', days: 2, after: [], start: MON },
        { id: 'b', days: 8, after: [], start: MON },
        { id: 'c', days: 1, after: ['a', 'b'] },
    ]);
    assert.equal(placed.get('b').end, '2026-11-25');
    assert.equal(placed.get('c').start, '2026-11-26');
});

test('order in the list does not matter', () => {
    const placed = schedule([
        { id: 'c', days: 1, after: ['b'] },
        { id: 'b', days: 1, after: ['a'] },
        { id: 'a', days: 1, after: [], start: MON },
    ]);
    assert.equal(placed.get('c').start, '2026-11-18');
});

test('a longer task moves everything after it', () => {
    const tasks = [
        { id: 'a', days: 5, after: [], start: MON },
        { id: 'b', days: 2, after: ['a'] },
        { id: 'c', days: 2, after: ['b'] },
    ];
    const before = schedule(tasks).get('c').start;
    tasks[0].days = 7;
    const after = schedule(tasks).get('c').start;
    assert.equal(before, '2026-11-25');
    assert.equal(after, '2026-11-27');
});

test('a missing "waits for" task is skipped; a loop does not hang', () => {
    const placed = schedule([
        { id: 'a', days: 1, after: ['gone'], start: MON },
        { id: 'x', days: 1, after: ['y'] },
        { id: 'y', days: 1, after: ['x'] },
    ], { today: MON });
    assert.equal(placed.get('a').start, MON);
    assert.ok(placed.get('x') && placed.get('y'));
});

test('movesWith finds every task after, directly or not', () => {
    const tasks = [
        { id: 'plan', after: [] },
        { id: 'demo', after: ['plan'] },
        { id: 'pick', after: ['plan'] },
        { id: 'order', after: ['pick'] },
        { id: 'plumb', after: ['demo'] },
        { id: 'install', after: ['order', 'plumb'] },
        { id: 'paint', after: ['install'] },
    ];
    assert.deepEqual(movesWith(tasks, 'order'), ['install', 'paint']);
    assert.deepEqual(movesWith(tasks, 'paint'), []);
    assert.equal(movesWith(tasks, 'plan').length, 6);
});

test('deleting a task: those that waited only for it keep their start', () => {
    const tasks = [
        { id: 'a', days: 5, after: [], start: MON },
        { id: 'b', days: 2, after: ['a'] },
        { id: 'c', days: 1, after: [], start: MON },
        { id: 'd', days: 1, after: ['a', 'c'] },
    ];
    // b waits only for a; d still has c after a is gone.
    assert.deepEqual(startsAfterDeleting(tasks, 'a'), { b: '2026-11-23' });
});

test('makesLoop spots a task waiting for itself, directly or not', () => {
    const tasks = [
        { id: 'a', after: [] },
        { id: 'b', after: ['a'] },
        { id: 'c', after: ['b'] },
    ];
    assert.equal(makesLoop(tasks, 'a', ['c']), true);
    assert.equal(makesLoop(tasks, 'a', ['a']), true);
    assert.equal(makesLoop(tasks, 'c', ['a']), false);
});

test('span is the first start and last end', () => {
    const placed = schedule([
        { id: 'a', days: 5, after: [], start: MON },
        { id: 'b', days: 2, after: ['a'] },
    ]);
    assert.deepEqual(span(placed, ['a', 'b']), { start: MON, end: '2026-11-24' });
    assert.equal(span(placed, []), null);
});

test('holidays are skipped like weekends', () => {
    const off = holidaySet(['2026-11-26', { date: '2026-11-27', name: 'Day after' }]);   // Thu, Fri
    assert.equal(fromDay(nextWorkday(toDay('2026-11-26'), off)), '2026-11-30');           // Thu → Mon
    assert.equal(fromDay(endDay(toDay('2026-11-24'), 3, off)), '2026-11-30');             // Tue, Wed, Mon
});

test('schedule takes the holidays: later tasks move past them', () => {
    const tasks = [
        { id: 'a', days: 3, after: [], start: '2026-11-23' },   // Mon
        { id: 'b', days: 2, after: ['a'] },
    ];
    assert.deepEqual(schedule(tasks).get('b'), { start: '2026-11-26', end: '2026-11-27' });
    const withThanksgiving = schedule(tasks, { holidays: [{ date: '2026-11-26', name: 'Thanksgiving' }] });
    assert.deepEqual(withThanksgiving.get('b'), { start: '2026-11-27', end: '2026-11-30' });
});

test('part of a day: 1.5 days touches two days, half an hour still one', () => {
    assert.equal(fromDay(endDay(toDay(MON), 1.5)), '2026-11-17');
    assert.equal(fromDay(endDay(toDay(MON), 0.0625)), MON);
    assert.equal(fromDay(endDay(toDay('2026-11-20'), 1.5)), '2026-11-23');  // Fri + half of Mon
});

test('two 4-hour tasks, one after the other, share one day', () => {
    const placed = schedule([
        { id: 'a', days: 0.5, after: [], start: MON },
        { id: 'b', days: 0.5, after: ['a'] },
        { id: 'c', days: 0.5, after: ['b'] },
    ]);
    assert.deepEqual(placed.get('a'), { start: MON, end: MON });
    assert.deepEqual(placed.get('b'), { start: MON, end: MON });
    assert.deepEqual(placed.get('c'), { start: '2026-11-17', end: '2026-11-17' });  // the day was full
});

test('a task after a mid-day end starts that same day and runs on', () => {
    const placed = schedule([
        { id: 'a', days: 1.5, after: [], start: MON },            // Mon + half of Tue
        { id: 'b', days: 1, after: ['a'] },                       // other half of Tue + half of Wed
        { id: 'c', days: 0.25, after: [], start: MON },           // 2 hours on Mon
        { id: 'd', days: 1, after: ['b', 'c'] },                  // after the later one: from mid-Wed
    ]);
    assert.deepEqual(placed.get('b'), { start: '2026-11-17', end: '2026-11-18' });
    assert.deepEqual(placed.get('d'), { start: '2026-11-18', end: '2026-11-19' });
});

test('mid-day ends skip weekends and holidays too', () => {
    const placed = schedule([
        { id: 'a', days: 0.75, after: [], start: '2026-11-20' },  // Fri, 6 hours
        { id: 'b', days: 0.5, after: ['a'] },                     // 2 hours Fri, 2 hours next workday
    ], { holidays: ['2026-11-23'] });
    assert.deepEqual(placed.get('b'), { start: '2026-11-20', end: '2026-11-24' });  // Mon is a holiday → Tue
});

test('a length shows the way it was typed', async () => {
    const { lengthLabel, amountOf, daysFrom } = await import('./projectSchedule.js');
    assert.equal(lengthLabel({ days: 0.5, unit: 'hours' }), '4h');
    assert.equal(lengthLabel({ days: 0.5, unit: 'hours' }, { long: true }), '4 hours');
    assert.equal(lengthLabel({ days: 0.125, unit: 'hours' }, { long: true }), '1 hour');
    assert.equal(lengthLabel({ days: 0.0625, unit: 'hours' }), '0.5h');
    assert.equal(lengthLabel({ days: 1.5 }), '1.5');
    assert.equal(lengthLabel({ days: 1, unit: 'days' }, { long: true }), '1 day');
    assert.equal(amountOf({ days: 1.5, unit: 'hours' }), 12);
    assert.equal(daysFrom(12, 'hours'), 1.5);
    assert.equal(daysFrom(2, 'days'), 2);
});

test('"not before": a waiting task starts on the later of its date and what it waits for', () => {
    const placed = schedule([
        { id: 'a', days: 3, after: [], start: MON },                       // Mon–Wed
        { id: 'late', days: 2, after: ['a'], start: '2026-11-23' },        // not before next Mon
        { id: 'early', days: 2, after: ['a'], start: '2026-11-17' },       // date already passed: Thu
        { id: 'next', days: 1, after: ['late'] },                          // follows the moved task
        { id: 'wkend', days: 1, after: ['a'], start: '2026-11-21' },       // a Saturday: the Monday
    ]);
    assert.deepEqual(placed.get('late'), { start: '2026-11-23', end: '2026-11-24' });
    assert.deepEqual(placed.get('early'), { start: '2026-11-19', end: '2026-11-20' });
    assert.deepEqual(placed.get('next'), { start: '2026-11-25', end: '2026-11-25' });
    assert.deepEqual(placed.get('wkend'), { start: '2026-11-23', end: '2026-11-23' });
});

test('"not before" the same day as a mid-day end keeps the mid-day start', () => {
    const placed = schedule([
        { id: 'a', days: 0.5, after: [], start: MON },
        { id: 'b', days: 0.5, after: ['a'], start: MON },
        { id: 'c', days: 0.5, after: ['b'] },
    ]);
    assert.deepEqual(placed.get('b'), { start: MON, end: MON });
    assert.deepEqual(placed.get('c'), { start: '2026-11-17', end: '2026-11-17' });
});

test('chartRange: starts 2 days before today or the first task; ends on a Sunday', async () => {
    const { chartRange } = await import('./projectSchedule.js');
    const today = toDay('2026-12-02');                                            // a Wednesday
    const r = chartRange([{ start: '2026-12-07', end: '2026-12-18' }], today);
    assert.equal(fromDay(r.first), '2026-11-30');
    assert.equal(fromDay(r.last), '2027-01-03');                                 // Dec 18 + 10 → Mon Dec 28 → that Sunday
    const early = chartRange([{ start: '2026-11-16', end: '2026-11-20' }], today, { after: 3 });
    assert.equal(fromDay(early.first), '2026-11-14');
    assert.equal(chartRange([], today).first, today - 2);
});

test('a milestone has a date and no length', () => {
    const at = (tasks, options) => schedule(tasks, options).get('m');
    const order = { id: 'order', days: 3, after: [], start: MON };                             // Mon–Wed 18
    assert.deepEqual(at([{ id: 'm', days: 5, milestone: true, after: [], start: MON }]), { start: MON, end: MON }, 'its days are not used');
    assert.deepEqual(at([order, { id: 'm', days: 1, milestone: true, after: ['order'] }]), { start: '2026-11-18', end: '2026-11-18' }, 'the day what it waits for ends');
    assert.equal(at([order, { id: 'm', days: 1, milestone: true, after: ['order'], start: '2026-11-21' }]).start, '2026-11-23', 'not before, on a workday');
    assert.equal(at([order, { id: 'm', days: 1, milestone: true, after: ['order'], start: MON }]).start, '2026-11-18', 'never before what it waits for');
    assert.equal(lengthLabel({ days: 5, milestone: true }), '');
});

test('a task after a milestone goes on from it', () => {
    const next = { id: 'next', days: 1, after: ['m'] };
    // On a date: the next workday, like after a task that ends that day.
    assert.equal(schedule([{ id: 'm', days: 1, milestone: true, after: [], start: '2026-11-20' }, next]).get('next').start, '2026-11-23');
    // Reached when a half-day task ends: the same day, as if it weren't there.
    const half = [{ id: 'half', days: 0.5, after: [], start: MON }, { id: 'm', days: 1, milestone: true, after: ['half'] }, next];
    assert.equal(schedule(half).get('m').end, MON);
    assert.equal(schedule(half).get('next').start, MON);
});
