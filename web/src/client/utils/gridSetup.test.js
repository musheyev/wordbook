// Tests for placing notes in the Grid view (gridSetup.js).
// Run with:  npm test   (in web/; uses Node's built-in test runner)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NONE, propertyValue, notebookKeys, axisValues, placeItems, cellId, laneOf } from './gridSetup.js';

const notes = [
    { id: 'a', properties: { Status: 'To do', Client: 'PERCH' } },
    { id: 'b', properties: { status: 'Done' } },
    { id: 'c', properties: { Status: 'To do' } },
    { id: 'd' },
];

test('a key matches whatever its case', () => {
    assert.equal(propertyValue(notes[1], 'Status'), 'Done');
    assert.equal(propertyValue(notes[0], 'client'), 'PERCH');
    assert.equal(propertyValue(notes[3], 'Status'), null);
    assert.equal(propertyValue(notes[0], null), null);
});

test('notebookKeys: most used first, spelled as most notes spell it', () => {
    assert.deepEqual(notebookKeys(notes), ['Status', 'Client']);
});

test('axisValues: arranged order, then the rest A–Z, then No value', () => {
    assert.deepEqual(axisValues(notes, 'Status'), ['Done', 'To do', NONE]);
    assert.deepEqual(axisValues(notes, 'Status', ['To do', 'Waiting']), ['To do', 'Waiting', 'Done', NONE]);
    assert.deepEqual(axisValues(notes, 'Status', [], true), ['Done', 'To do']);
});

test('placeItems puts each note in its cell, keeping the given order', () => {
    const cells = placeItems(notes, 'Status', 'Client');
    assert.deepEqual(cells.get(cellId('To do', 'PERCH')).map((n) => n.id), ['a']);
    assert.deepEqual(cells.get(cellId('To do', NONE)).map((n) => n.id), ['c']);
    assert.deepEqual(cells.get(cellId(NONE, NONE)).map((n) => n.id), ['d']);
});

test('one key: the other axis is all NONE (lanes)', () => {
    const cells = placeItems(notes, 'Status', null);
    assert.deepEqual(cells.get(cellId('To do', NONE)).map((n) => n.id), ['a', 'c']);
    assert.equal(laneOf(notes[0], null), NONE);
});

test('movedProperties sets the cell\'s values and keeps other keys', async () => {
    const { movedProperties } = await import('./gridSetup.js');
    const props = { status: 'To do', Client: 'PERCH', Owner: 'Mitch' };
    assert.deepEqual(movedProperties(props, 'Status', 'Done', 'Client', 'PERCH'), { Client: 'PERCH', Owner: 'Mitch', Status: 'Done' });
    assert.deepEqual(movedProperties(props, 'Status', NONE, null, NONE), { Client: 'PERCH', Owner: 'Mitch' });
    assert.deepEqual(movedProperties(undefined, null, NONE, 'Client', 'AltCredit'), { Client: 'AltCredit' });
});
