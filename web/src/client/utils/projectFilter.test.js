// Tests for Find and Filter on the chart (projectFilter.js).
// Run with:  npm test   (in web/; uses Node's built-in test runner)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    NO_FILTER, wordsOf, isFiltering, filterCount, readFilter, filterParams, findIn, passes, filterRows, markWords,
} from './projectFilter.js';

const order = {
    id: 'o', name: 'Order cabinets', who: 'Sam',
    updates: [{ text: 'Waiting on the Café supplier' }], notes: [{ type: 'card', id: 'n1', title: 'Cabinet measurements' }],
};

test('Find: every word somewhere, capitals and accents ignored', () => {
    assert.deepEqual(findIn(order, wordsOf('sam CAB')), { hint: null });
    assert.equal(findIn(order, wordsOf('sam paint')), null);
    // Found only in an update: said under the name.
    assert.deepEqual(findIn(order, wordsOf('cafe')), { hint: { kind: 'update', text: 'Waiting on the Café supplier' } });
    // "cabinet" is in the name, but "measure" only in a linked note's title: that's said.
    assert.deepEqual(findIn(order, wordsOf('cabinet measure')).hint.kind, 'note');
    // Group and project names are on the rows above: found, nothing to say.
    assert.deepEqual(findIn(order, wordsOf('fitting'), { groupName: 'Fitting' }), { hint: null });
    assert.deepEqual(findIn(order, wordsOf('house'), { projectName: 'Whole house' }), { hint: null });
    assert.equal(findIn(order, wordsOf('house')), null);
    // A project file's notes are just titles.
    assert.ok(findIn({ name: 'x', notes: ['Fitting checklist'] }, wordsOf('checklist')));
});

test('Filter: one line is any, different lines are all', () => {
    const tracking = { late: new Map([['a', 2]]), risk: new Set(['b']) };
    const f = (more) => ({ ...NO_FILTER, ...more });
    const a = { id: 'a', name: 'A', who: 'Sam' };
    const b = { id: 'b', name: 'B', who: '' };
    const m = { id: 'm', name: 'M', milestone: true };
    assert.ok(passes(a, f({ who: ['Sam', 'Lee'] }), { tracking }));
    assert.ok(!passes(a, f({ who: ['Lee'] }), { tracking }));
    assert.ok(passes(b, f({ who: [''] }), { tracking }), 'Nobody');
    assert.ok(passes(a, f({ show: ['late', 'risk'] }), { tracking }));
    assert.ok(passes(b, f({ show: ['late', 'risk'] }), { tracking }));
    assert.ok(!passes(b, f({ show: ['late'] }), { tracking }));
    assert.ok(!passes(a, f({ who: ['Sam'], show: ['risk'] }), { tracking }), 'both lines must pass');
    assert.ok(passes(m, f({ type: ['milestones'] }), { tracking }));
    assert.ok(!passes(m, f({ type: ['tasks'] }), { tracking }));
});

test('Filter by when: this week is Monday to Sunday', () => {
    const tracking = { late: new Map(), risk: new Set() };
    const today = '2026-12-17';         // a Thursday
    const at = (start, end) => passes({ id: 't' }, { ...NO_FILTER, when: 'week' }, { tracking, today, dates: { start, end } });
    assert.ok(at('2026-12-01', '2026-12-14'), 'ends on Monday');
    assert.ok(at('2026-12-20', '2026-12-30'), 'starts on Sunday');
    assert.ok(!at('2026-12-21', '2026-12-22'));
    assert.ok(!at('2026-12-01', '2026-12-11'));
    assert.ok(passes({ id: 't' }, { ...NO_FILTER, when: 'two' }, { tracking, today, dates: { start: '2026-12-27', end: '2026-12-28' } }));
    assert.ok(!passes({ id: 't' }, { ...NO_FILTER, when: 'week' }, { tracking, today }), 'no dates');
});

test('the page address keeps Find and Filter', () => {
    const f = { find: 'cab', who: ['Sam', ''], show: ['late'], type: [], when: 'week' };
    const back = readFilter(new URLSearchParams(filterParams(f)));
    assert.deepEqual(back, f);
    assert.deepEqual(readFilter(new URLSearchParams('show=nope&when=later')), NO_FILTER);
    assert.deepEqual(filterParams(NO_FILTER), []);
    assert.ok(isFiltering(f));
    assert.ok(!isFiltering({ ...NO_FILTER, find: '   ' }));
    assert.equal(filterCount(f), 4);
});

test('rows: groups stay while they have a task that does', () => {
    const t = (id, level, extra) => ({ kind: 'task', task: { id, name: id, ...extra }, level });
    const g = (key, level, extra = {}) => ({ kind: 'group', key, level, ...extra });
    const rows = [
        g('p1', 0), g('fit', 1), t('a', 2), t('b', 2), g('empty', 1), t('c', 1),
        g('p2', 0), t('d', 1),
        g('folded', 0, { folded: true, memberTasks: [{ id: 'e', name: 'e' }] }),
    ];
    const ids = (out) => out.map((r) => r.key || r.task.id);
    const only = (keep) => (task) => (keep.includes(task.id) ? { hint: null } : null);
    assert.deepEqual(ids(filterRows(rows, only(['b']))), ['p1', 'fit', 'b']);
    assert.deepEqual(ids(filterRows(rows, only(['c', 'e']))), ['p1', 'c', 'folded']);
    // Hide done alone: an empty group stays.
    assert.deepEqual(ids(filterRows(rows, only(['a', 'd']), { keepEmpty: true })), ['p1', 'fit', 'a', 'empty', 'p2', 'd']);
    assert.deepEqual(filterRows(rows, only(['b']))[2].found, { hint: null });
});

test('marking the words found', () => {
    assert.deepEqual(markWords('Order cabinets', ['cab']), [{ text: 'Order ' }, { text: 'cab', hit: true }, { text: 'inets' }]);
    assert.deepEqual(markWords('Café', ['cafe']), [{ text: 'Café', hit: true }]);
    assert.deepEqual(markWords('aXa', ['a']), [{ text: 'a', hit: true }, { text: 'X' }, { text: 'a', hit: true }]);
    assert.deepEqual(markWords('Plain', []), [{ text: 'Plain' }]);
});
