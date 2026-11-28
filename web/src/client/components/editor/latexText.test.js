// Tests for keeping formula brackets through Markdown parsing (latexText.js).
// Run with:  npm test   (in web/; uses Node's built-in test runner)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { protectLatexForMarkdown as protect, protectPriceDollars as prices } from './latexText.js';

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

// ---- Prices vs $…$ formulas (protectPriceDollars) ----

test('real $…$ formulas are left alone', () => {
    for (const f of ['$x^2$', '$\\frac{a}{b}$', '$x$ and $y$', 'solve $a+b=c$ now', '$5$']) {
        assert.equal(prices(f), f, f);
    }
});

test('two prices on a line stay prices', () => {
    assert.equal(prices('from $5 trillion to $32 trillion'), 'from \\$5 trillion to $32 trillion');
    assert.equal(prices('costs $5 and $10'), 'costs \\$5 and $10');
    assert.equal(prices('between $5 and $10 or $20'), 'between \\$5 and \\$10 or $20');
});

test('a digit right after the closing $ means prices', () => {
    assert.equal(prices('$5-$10'), '\\$5-$10');
    assert.equal(prices('US$5 and US$6'), 'US\\$5 and US$6');
});

test('a price before a real formula: the formula is kept', () => {
    assert.equal(prices('costs $5, solve $x$'), 'costs \\$5, solve $x$');
    assert.equal(prices('$x$ costs $5'), '$x$ costs $5');
});

test('spaces just inside the dollars: text, as in Pandoc', () => {
    assert.equal(prices('$ x^2 $'), '\\$ x^2 $');
});

test('$$ block formulas, escaped dollars and inline code are untouched', () => {
    assert.equal(prices('$$x^2$$'), '$$x^2$$');
    assert.equal(prices('\\$5 to \\$32'), '\\$5 to \\$32');
    assert.equal(prices('run `echo $5 and $6` here'), 'run `echo $5 and $6` here');
});

test('a lone $ in one paragraph does not pair with the next paragraph', () => {
    assert.equal(prices('It cost $5.\n\nThen $x$ appears'), 'It cost $5.\n\nThen $x$ appears');
});

test('the full Markdown pass handles brackets and prices together', () => {
    const md = '## 1. Grew from $5 trillion to $32 trillion\n\n\\\\[ \\text{yield}\\approx \\\\]\n\nInline \\(x^2\\) and $y$.';
    assert.equal(protect(md), '## 1. Grew from \\$5 trillion to $32 trillion\n\n\\\\[ \\text{yield}\\approx \\\\]\n\nInline \\\\(x^2\\\\) and $y$.');
});
