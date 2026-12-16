// Tests for project files (projectFile.js): writing one, reading it back,
// and refusing files that are damaged or not ours.
// Run with:  npm test   (in web/; uses Node's built-in test runner)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    makeProjectFile, readProjectFile, projectFileName, fileForChart, isDate, FILE_FORMAT, FILE_VERSION,
} from './projectFile.js';

const tasks = [
    { id: 't1', projectId: 'p1', name: 'Measure', days: 5, after: [], start: '2026-11-16', who: 'Mike', notes: [{ type: 'card', id: 'c1', title: 'Kitchen sizes' }], order: 0, group: 'g1', color: null, unit: 'days', lines: 1, done: '2026-11-20' },
    { id: 't2', projectId: 'p1', name: 'Fit handles', days: 0.5, after: ['t1'], start: '2026-12-01', who: '', notes: [], order: 1, group: null, color: 'teal', unit: 'hours', lines: 2, done: null },
];
const groups = [{ id: 'g1', projectId: 'p1', name: 'Prep', order: 0, color: 'amber' }];
const placed = new Map([['t1', { start: '2026-11-16', end: '2026-11-20' }], ['t2', { start: '2026-12-01', end: '2026-12-01' }]]);
const now = new Date('2026-12-13T17:00:00Z');

const make = (extra = {}) => makeProjectFile({
    project: { id: 'p1', name: 'Kitchen remodel' }, color: 'green', tasks, groups, placed,
    holidays: [{ date: '2025-01-01', name: 'New Year' }, { date: '2026-12-25', name: 'Christmas' }], layout: { widths: { who: 120 }, folded: ['notes'], tableFolded: false }, now, ...extra,
});

test('a file says what it is, and keeps the dates as they were', () => {
    const file = make();
    assert.equal(file.format, FILE_FORMAT);
    assert.equal(file.version, FILE_VERSION);
    assert.equal(file.exportedAt, '2026-12-13T17:00:00.000Z');
    assert.deepEqual(file.project, { name: 'Kitchen remodel', color: 'green' });
    assert.equal(file.tasks[0].starts, '2026-11-16');
    assert.equal(file.tasks[0].ends, '2026-11-20');
});

test('linked notes go as titles only; a waiting task keeps its "not before"', () => {
    const file = make();
    assert.deepEqual(file.tasks[0].notes, ['Kitchen sizes']);
    assert.equal(file.tasks[0].notBefore, undefined);
    assert.equal(file.tasks[1].notBefore, '2026-12-01');
    assert.equal(JSON.stringify(file).includes('c1'), false, 'no note ids in the file');
});

test('only holidays near the project go in', () => {
    assert.deepEqual(make().holidays, [{ date: '2026-12-25', name: 'Christmas' }]);
});

test('a file reads back as it was written', () => {
    const file = make();
    const read = readProjectFile(JSON.stringify(file));
    assert.equal(read.project.name, 'Kitchen remodel');
    assert.deepEqual(read.tasks, file.tasks);
    assert.deepEqual(read.groups, file.groups);
    assert.deepEqual(read.layout, { widths: { who: 120 }, folded: ['notes'], tableFolded: false });
    assert.deepEqual(read.holidays, [{ date: '2026-12-25', name: 'Christmas' }]);
});

test('the chart gets the frozen dates and a project id', () => {
    const { tasks: t, groups: g, placed: p } = fileForChart(readProjectFile(JSON.stringify(make())));
    assert.equal(t[0].projectId, 'file');
    assert.equal(g[0].projectId, 'file');
    assert.deepEqual(p.get('t2'), { start: '2026-12-01', end: '2026-12-01' });
    assert.equal(t[1].start, '2026-12-01');
});

test('unknown fields are dropped and unknown colours forgotten', () => {
    const file = make();
    file.tasks[0].script = '<img onerror=alert(1)>';
    file.tasks[0].color = 'javascript:red';
    file.extra = { anything: true };
    const read = readProjectFile(JSON.stringify(file));
    assert.equal('script' in read.tasks[0], false);
    assert.equal(read.tasks[0].color, null);
    assert.equal('extra' in read, false);
});

test('files that are not ours, or damaged, are refused with a message', () => {
    assert.throws(() => readProjectFile('not json'), /couldn’t be read/);
    assert.throws(() => readProjectFile('{"format":"something-else"}'), /isn’t a project file/);
    assert.throws(() => readProjectFile(JSON.stringify({ ...make(), version: 99 })), /newer version/);
    const badDate = make();
    badDate.tasks[0].ends = '2026-02-30';
    assert.throws(() => readProjectFile(JSON.stringify(badDate)), /damaged \(the dates of “Measure”\)/);
    const badAfter = make();
    badAfter.tasks[1].after = ['nope'];
    assert.throws(() => readProjectFile(JSON.stringify(badAfter)), /what “Fit handles” waits for/);
    const twice = make();
    twice.tasks[1].id = 't1';
    assert.throws(() => readProjectFile(JSON.stringify(twice)), /own id/);
});

test('file names are safe on every computer', () => {
    assert.equal(projectFileName('Kitchen remodel'), 'Kitchen remodel.project.json');
    assert.equal(projectFileName('A/B: plan?'), 'A B plan.project.json');
    assert.equal(projectFileName('  '), 'Project.project.json');
});

test('real dates only', () => {
    assert.equal(isDate('2026-12-13'), true);
    assert.equal(isDate('2026-02-29'), false);
    assert.equal(isDate('2028-02-29'), true);
    assert.equal(isDate('13/12/2026'), false);
});

test('progress, updates (without their ids) and the saved plan go along', () => {
    const tracked = [
        { ...tasks[0], updates: [{ id: 'u-secret', date: '2026-11-18', at: '2026-11-18T10:00:00.000Z', text: 'Half measured' }] },
        { ...tasks[1], progress: 50 },
    ];
    const plan = { date: '2026-11-01', tasks: { t1: { start: '2026-11-09', end: '2026-11-13' }, gone: { start: '2026-11-16', end: '2026-11-17' } } };
    const text = JSON.stringify(make({ tasks: tracked, project: { id: 'p1', name: 'Kitchen remodel', plan } }));
    assert.equal(text.includes('u-secret'), false);
    const read = readProjectFile(text);
    assert.equal(read.tasks[1].progress, 50);
    assert.deepEqual(read.tasks[0].updates, [{ id: '0', date: '2026-11-18', text: 'Half measured' }]);
    assert.equal(read.plan.date, '2026-11-01');
    assert.deepEqual(Object.keys(read.plan.tasks), ['t1', 'gone']);
});

test('a file from before progress, updates and plans still opens; odd values are dropped', () => {
    const old = make();
    old.tasks.forEach((t) => { delete t.progress; delete t.updates; });
    const read = readProjectFile(JSON.stringify(old));
    assert.equal(read.plan, null);
    assert.equal(read.tasks[0].progress, 0);
    assert.deepEqual(read.tasks[0].updates, []);
    const odd = make();
    odd.tasks[0].progress = 1000;
    odd.tasks[0].updates = [{ date: 'soon', text: 'x' }, { date: '2026-11-18', text: 5 }, null];
    odd.plan = { date: '2026-11-01', tasks: { t1: { start: 'x', end: 'y' } } };
    const clean = readProjectFile(JSON.stringify(odd));
    assert.equal(clean.tasks[0].progress, 0);
    assert.deepEqual(clean.tasks[0].updates, []);
    assert.equal(clean.plan, null);
    assert.equal(readProjectFile(JSON.stringify({ ...old, plan: { date: '2026-11-01', tasks: { t1: { start: '2026-11-09', end: '2026-11-13' } } } })).plan.tasks.constructor, undefined);
});

test('milestones go along; a file from before them has only tasks', () => {
    const read = readProjectFile(JSON.stringify(make({ tasks: [tasks[0], { ...tasks[1], milestone: true }] })));
    assert.deepEqual(read.tasks.map((t) => t.milestone), [false, true]);
    assert.equal(fileForChart(read).tasks[1].milestone, true);
    const old = make();
    old.tasks.forEach((t) => { delete t.milestone; });
    old.tasks[0].milestone = 'yes';
    assert.deepEqual(readProjectFile(JSON.stringify(old)).tasks.map((t) => t.milestone), [false, false]);
});
