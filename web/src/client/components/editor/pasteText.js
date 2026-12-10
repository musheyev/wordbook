// Small text helpers for pasting Markdown (used by markdownPaste.js).
// They are plain functions with no editor or browser parts, so they can be
// tested with node --test (pasteText.test.js).
//
// Two jobs:
//   containsCodeFence  — spot a fenced code block (``` … ```) in plain text,
//                        so such a paste becomes a real code block
//   decodeEntities…    — turn HTML character codes like "&#x20;" or "&amp;"
//                        back into the characters they stand for
//
// Why the second one is needed: copied Markdown sometimes contains HTML
// character codes ("&#x20;" is a space, "&amp;" is "&"). A Markdown parser
// (marked, under @tiptap/markdown) keeps them as they are and leaves the
// decoding to the HTML step that normally follows. The editor skips that
// step — it builds the note straight from the parsed pieces — so the codes
// showed up literally, e.g. a heading ending in "with&#x20;".

/**
 * A fenced code block: a line starting with ``` (or ~~~), maybe followed by
 * a language name, then the code, then a closing line with the same fence.
 * Up to three spaces may come before a fence, as Markdown allows.
 * The `m` flag lets ^ and $ match at every line break, so the block can be
 * anywhere in a longer paste; \2 means "the same fence that opened it".
 */
const CODE_FENCE = /^([ \t]{0,3})(`{3,}|~{3,})[^\n]*\n[\s\S]*?^[ \t]{0,3}\2[ \t]*$/m;

/**
 * True when `text` contains a fenced code block (``` … ```).
 * @param {string} text
 */
export function containsCodeFence(text) {
    return CODE_FENCE.test(text || '');
}

/** The named character codes that turn up in copied text. */
const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

/**
 * Replace HTML character codes in a string with their characters:
 * "&#x20;" (hex), "&#32;" (decimal) and the few names in NAMED.
 * Anything else that merely looks like a code ("&copy;", "&foo") is left as is.
 * @param {string} s
 * @returns {string}
 */
export function decodeEntities(s) {
    return s.replace(/&(#x[0-9a-f]{1,6}|#[0-9]{1,7}|[a-z]+);/gi, (whole, code) => {
        if (code[0] === '#') {
            const n = code[1] === 'x' || code[1] === 'X' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
            // 0 and numbers past the last Unicode character are not real characters.
            return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : whole;
        }
        const ch = NAMED[code.toLowerCase()];
        return ch === undefined ? whole : ch;
    });
}

/**
 * Decode character codes in every text piece of a parsed document (editor
 * JSON: { type, content: [...], text, marks }), except code. Inside code
 * "&amp;" is meant literally — the parser already gives code its exact
 * characters — so text inside a code block, or marked as inline code, is
 * left alone. Returns a new object; the input is not changed.
 * @param {object} node  editor JSON, e.g. from editor.markdown.parse(...)
 * @returns {object}
 */
export function decodeEntitiesInDoc(node) {
    if (!node || typeof node !== 'object') return node;
    if (node.type === 'codeBlock') return node;
    const out = { ...node };
    if (typeof out.text === 'string' && !(out.marks || []).some((m) => m.type === 'code')) {
        out.text = decodeEntities(out.text);
    }
    if (Array.isArray(out.content)) out.content = out.content.map(decodeEntitiesInDoc);
    return out;
}
