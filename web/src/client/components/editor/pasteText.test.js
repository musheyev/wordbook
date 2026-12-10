// Tests for pasteText.js. Run with: npm test (in web/)
import test from 'node:test';
import assert from 'node:assert/strict';
import { containsCodeFence, decodeEntities, decodeEntitiesInDoc } from './pasteText.js';

test('containsCodeFence finds a fenced block anywhere in the text', () => {
    assert.equal(containsCodeFence('Run this:\n\n```\ncurl -v https://x.y\n```\n\nDone.'), true);
    assert.equal(containsCodeFence('```bash\naz account show\n```'), true);
    assert.equal(containsCodeFence('~~~\ncode\n~~~'), true);
    assert.equal(containsCodeFence('  ```\nindented fence\n  ```'), true);
});

test('containsCodeFence ignores text without a full fenced block', () => {
    assert.equal(containsCodeFence('curl -v https://x.y'), false);
    assert.equal(containsCodeFence('Use ``` to start a code block.'), false);
    assert.equal(containsCodeFence('```\nopened but never closed'), false);
    assert.equal(containsCodeFence('```\nmixed fences\n~~~'), false);
    assert.equal(containsCodeFence(''), false);
    assert.equal(containsCodeFence(undefined), false);
});

test('decodeEntities turns character codes into characters', () => {
    assert.equal(decodeEntities('with&#x20;'), 'with ');
    assert.equal(decodeEntities('a &amp; b &lt;c&gt; &quot;q&quot; &#39;s'), 'a & b <c> "q" \'s');
    assert.equal(decodeEntities('&#8212; and &#X2014;'), '— and —');
    assert.equal(decodeEntities('no&nbsp;break'), 'no break');
});

test('decodeEntities leaves unknown or broken codes alone', () => {
    assert.equal(decodeEntities('&copy; &foo; & bar &#0; &#x110000;'), '&copy; &foo; & bar &#0; &#x110000;');
    assert.equal(decodeEntities('AT&T'), 'AT&T');
});

test('decodeEntitiesInDoc decodes text but not code', () => {
    const doc = {
        type: 'doc',
        content: [
            { type: 'heading', attrs: { level: 3 }, content: [
                { type: 'text', text: 'Testing an API with&#x20;', marks: [{ type: 'bold' }] },
                { type: 'text', text: '&amp;', marks: [{ type: 'code' }] },
            ] },
            { type: 'codeBlock', content: [{ type: 'text', text: 'if (a &amp;&amp; b)' }] },
        ],
    };
    const out = decodeEntitiesInDoc(doc);
    assert.equal(out.content[0].content[0].text, 'Testing an API with ');
    assert.equal(out.content[0].content[1].text, '&amp;');
    assert.equal(out.content[1].content[0].text, 'if (a &amp;&amp; b)');
    // The input is not changed.
    assert.equal(doc.content[0].content[0].text, 'Testing an API with&#x20;');
});
