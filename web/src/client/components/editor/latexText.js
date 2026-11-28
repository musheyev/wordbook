// Keeping LaTeX formula brackets alive through the Markdown parser.
//
// In Markdown a backslash before punctuation is an "escape": it means "show
// this character literally", and the backslash itself disappears. So when
// pasted text is read as Markdown (markdownPaste.js), a formula written
//
//   \[ x^2 \]        comes out as   [ x^2 ]     (the formula is lost)
//
// Text copied from ChatGPT already doubles them ("\\[ x^2 \\]"): an escaped
// backslash, which Markdown turns back into a single one, "\[ x^2 \]", that
// latexPaste.js then makes a formula. Text from elsewhere often doesn't. This
// doubles the backslashes of formula brackets that aren't doubled yet, so
// both kinds arrive as \[ … \] / \( … \) after parsing.
//
// Only real pairs are touched: \[ … \] (it may span lines) and \( … \)
// (within one line). Fenced code blocks (``` … ```) are left alone, since a
// backslash there is code and Markdown keeps it as is.
//
// No imports, so Node's test runner can load it (latexText.test.js).

// "\[" … "\]" whose backslashes are single: not preceded by another "\".
const DISPLAY = /(^|[^\\])\\\[([\s\S]*?[^\\])\\\]/g;
// "\(" … "\)" on one line, same rule.
const INLINE = /(^|[^\\])\\\(([^\n]*?[^\\])\\\)/g;
// A fenced code block, opening fence to closing fence.
const FENCE = /^(```|~~~)[\s\S]*?^\1[ \t]*$/gm;

/**
 * Double the single backslashes of \[ … \] and \( … \) formula brackets, so
 * Markdown parsing leaves one backslash instead of none.
 * @param {string} text pasted plain text, about to be parsed as Markdown
 * @returns {string}
 */
export function protectLatexForMarkdown(text) {
    if (!text || text.indexOf('\\') === -1) return text;
    const fix = (part) => part
        .replace(DISPLAY, (m, before, latex) => `${before}\\\\[${latex}\\\\]`)
        .replace(INLINE, (m, before, latex) => `${before}\\\\(${latex}\\\\)`);
    // Fix the text between code fences, keep the fences' contents.
    let out = '';
    let last = 0;
    FENCE.lastIndex = 0;
    let m;
    while ((m = FENCE.exec(text))) {
        out += fix(text.slice(last, m.index)) + m[0];
        last = m.index + m[0].length;
    }
    return out + fix(text.slice(last));
}
