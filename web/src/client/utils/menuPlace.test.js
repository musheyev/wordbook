// Tests for where a wide menu goes (menuPlace.js). Run with:  npm test   (in web/)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { placeMenu } from './menuPlace.js';

const pane = { left: 300, right: 1300 };

test('with room, the menu starts at its button, full width', () => {
    assert.deepEqual(placeMenu({ left: 400 }, pane, 580), { width: 580, left: 0 });
});

test('near the right side it moves left, just enough to stay in the pane', () => {
    assert.deepEqual(placeMenu({ left: 1100 }, pane, 580), { width: 580, left: -392 });
});

test('in a narrow pane it is as wide as the pane allows', () => {
    assert.deepEqual(placeMenu({ left: 500 }, { left: 300, right: 700 }, 580), { width: 376, left: -188 });
});
