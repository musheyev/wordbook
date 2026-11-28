// Tests for keeping formula brackets through Markdown parsing (latexText.js).
// Run with:  npm test   (in web/; uses Node's built-in test runner)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { protectLatexForMarkdown as protect } from './latexText.js';

test('single-backslash display and inline formulas get doubled', () => {
    assert.equal(protect('\\[ x^2 \\]'), '\\\\[ x^2 \\\\]');
    assert.equal(protect('so \\( a+b \\) here'), 'so \\\\( a+b \\\\) here');
});

test('a display formula may span lines', () => {
    assert.equal(protect('\\[\nx = 1\n\\]'), '\\\\[\nx = 1\n\\\\]');
});

test('already doubled brackets (as ChatGPT copies them) are left alone', () => {
    const chatgpt = '\\\\[ \\text{10-year yield}\\approx \\\\]';
    assert.equal(protect(chatgpt), chatgpt);
});

test('commands inside the formula keep their single backslash', () => {
    assert.equal(protect('\\[ \\frac{a}{b} \\]'), '\\\\[ \\frac{a}{b} \\\\]');
});

test('code fences are left alone', () => {
    const md = 'before \\(x\\)\n```\n\\[ code \\]\n```\nafter';
    assert.equal(protect(md), 'before \\\\(x\\\\)\n```\n\\[ code \\]\n```\nafter');
});

test('no pair, no change', () => {
    assert.equal(protect('a \\[ alone'), 'a \\[ alone');
    assert.equal(protect('plain text'), 'plain text');
});
