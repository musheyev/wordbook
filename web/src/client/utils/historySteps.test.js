// Tests for back buttons that step back like the browser (utils/historySteps.js).
// Run with:  npm test   (in web/)
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { samePlaceKey, notePlace, previousPlace, goBackTo } from './historySteps.js';

// Stand-ins for the browser: sessionStorage and window.history.state.idx.
beforeEach(() => {
    const store = new Map();
    globalThis.sessionStorage = {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => store.set(k, String(v)),
    };
    globalThis.window = { history: { state: { idx: 0 } } };
});
const at = (idx, address) => { window.history.state = { idx }; if (address) notePlace(address); };

test('samePlaceKey treats encoded and plain names as the same place', () => {
    assert.equal(samePlaceKey('/notebook/My%20notes'), samePlaceKey('/notebook/My notes'));
    assert.equal(samePlaceKey('/account?q=bond'), '/account?q=bond');
    assert.equal(samePlaceKey('/account/'), '/account');
    assert.equal(samePlaceKey('/'), '/');
    assert.notEqual(samePlaceKey('/account?q=bond'), samePlaceKey('/account'));
});

test('goBackTo steps back when the screen before is the one named', () => {
    at(3, '/account?q=bond');
    at(4, '/notebook/Finance/card/c2?q=bond&from=search');
    assert.equal(previousPlace(), '/account?q=bond');
    const calls = [];
    goBackTo((to) => calls.push(to), '/account?q=bond');
    assert.deepEqual(calls, [-1]);
});

test('goBackTo opens the screen as a new step when you came from elsewhere', () => {
    at(0, '/bookmarks');
    at(1, '/notebook/Finance/card/c2');
    const calls = [];
    goBackTo((to) => calls.push(to), '/notebook/Finance');
    assert.deepEqual(calls, ['/notebook/Finance']);
});

test('goBackTo on the first page of a visit opens the screen', () => {
    at(0, '/notebook/Finance/card/c2');
    const calls = [];
    goBackTo((to) => calls.push(to), '/notebook/Finance');
    assert.deepEqual(calls, ['/notebook/Finance']);
});
