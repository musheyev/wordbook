// Tests for read-aloud's device settings and the pause after each sentence
// (utils/readAloudSettings.js, withSentenceGaps and sentence ends in
// utils/tts.js). Run with:  npm test   (in web/)
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import {
    SENTENCE_GAPS, gapLabel, getSentenceGap, setSentenceGap, getOpenControlsWithNote, setOpenControlsWithNote,
} from './readAloudSettings.js';
import { textToChunks, withSentenceGaps } from './tts.js';

// A stand-in for the browser's localStorage.
beforeEach(() => {
    const store = new Map();
    globalThis.localStorage = {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => store.set(k, String(v)),
    };
});

test('labels for the sentence pause', () => {
    assert.deepEqual(SENTENCE_GAPS.map(gapLabel), ['Off', '½ s', '1 s', '1½ s']);
});

test('settings are remembered, with the old behaviour as the default', () => {
    assert.equal(getOpenControlsWithNote(), true);
    assert.equal(getSentenceGap(), 0);
    setOpenControlsWithNote(false);
    setSentenceGap(1.5);
    assert.equal(getOpenControlsWithNote(), false);
    assert.equal(getSentenceGap(), 1.5);
    setSentenceGap(7); // not a choice: off
    assert.equal(getSentenceGap(), 0);
});

test('sentence ends are marked, including at a line end, but not mid-sentence', () => {
    const chunks = textToChunks('Hello there. How are you?\nשלום friend\nno end');
    assert.deepEqual(chunks.map((c) => [c.text, !!c.end]), [
        ['Hello there.', true], ['How are you?', true], ['שלום', false], ['friend', true], ['no end', false],
    ]);
});

test('a pause goes after each sentence, but not before a pause or after the last', () => {
    const a = { text: 'One.', end: true };
    const b = { text: 'Two', end: false };
    const c = { text: 'three.', end: true };
    const own = { pause: 2 };
    const d = { text: 'Four.', end: true };
    const out = withSentenceGaps([a, b, c, own, d], 0.5);
    assert.deepEqual(out, [a, { pause: 0.5, gap: true }, b, c, own, d]);
    assert.equal(withSentenceGaps([a, d], 0)[1], d);
});
