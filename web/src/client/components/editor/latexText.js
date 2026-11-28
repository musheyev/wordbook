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
// Prices, not formulas
// --------------------
// The note's Markdown reader also takes $…$ as a formula (that's how you
// can type $x^2$). So "from $5 trillion to $32 trillion" became a formula
// "5 trillion to", with both dollar signs gone. ChatGPT never writes
// formulas that way (it uses \( … \) and \[ … \]), so its dollar signs are
// prices.
//
// protectPriceDollars() uses the rule Pandoc and most Markdown tools use to
// tell them apart. A $…$ pair is a formula only when
//   - the opening $ has a non-space right after it,
//   - the closing $ has a non-space right before it, and
//   - the closing $ has no digit right after it.
// A pair that breaks the rule is a price: its opening $ gets a backslash
// (\$, Markdown for "a plain dollar sign"), and the search goes on from the
// next $, which may still open a real formula ("costs $5, solve $x$").
// Untouched: $$…$$ (block formulas), \$ (already plain), dollars inside
// `inline code`, and anything inside fenced code blocks.
//
//   $x^2$                       formula        $x$ and $y$     two formulas
//   from $5 trillion to $32     prices         $5-$10          prices
//   costs $5 and $10            prices         US$5 and US$6   prices
//   $ x^2 $   stays text (spaces just inside the dollar signs; as in Pandoc)
//
// No imports, so Node's test runner can load it (latexText.test.js).

// "\[" … "\]" whose backslashes are single: not preceded by another "\".
const DISPLAY = /(^|[^\\])\\\[([\s\S]*?[^\\])\\\]/g;
// "\(" … "\)" on one line, same rule.
const INLINE = /(^|[^\\])\\\(([^\n]*?[^\\])\\\)/g;
// A fenced code block, opening fence to closing fence.
const FENCE = /^(```|~~~)[\s\S]*?^\1[ \t]*$/gm;

const isSpace = (ch) => ch === undefined || /\s/.test(ch);
const isDigit = (ch) => ch !== undefined && ch >= '0' && ch <= '9';

/**
 * Whether the "$" at `i` is a single one (not part of "$$") that isn't
 * already escaped with a backslash.
 * @param {string} text
 * @param {number} i
 */
function isSingleDollar(text, i) {
    if (text[i] !== '$' || text[i - 1] === '$' || text[i + 1] === '$') return false;
    let slashes = 0;
    for (let k = i - 1; k >= 0 && text[k] === '\\'; k--) slashes++;
    return slashes % 2 === 0; // an odd number of backslashes escapes it
}

/**
 * Mark dollar signs that are prices (not the edges of a $…$ formula) as
 * plain, "\$", so Markdown doesn't make a formula of the text between two
 * prices. See "Prices, not formulas" above for the rule.
 * @param {string} text Markdown, outside code fences
 * @returns {string}
 */
export function protectPriceDollars(text) {
    if (!text || text.indexOf('$') === -1) return text;
    const escapeAt = new Set(); // positions of opening dollars that are prices
    let open = -1; // the $ waiting for its partner
    let i = 0;
    while (i < text.length) {
        const ch = text[i];
        // `inline code`: skip to the matching run of backticks.
        if (ch === '`') {
            let run = 1;
            while (text[i + run] === '`') run++;
            const fence = '`'.repeat(run);
            const end = text.indexOf(fence, i + run);
            if (end !== -1) { i = end + run; continue; }
            i += run;
            continue;
        }
        // A blank line ends the paragraph: a lone $ there has no partner.
        if (ch === '\n' && text[i + 1] === '\n') { open = -1; i += 2; continue; }
        if (isSingleDollar(text, i)) {
            if (open === -1) {
                open = i;
            } else {
                const formula = !isSpace(text[open + 1]) && !isSpace(text[i - 1]) && !isDigit(text[i + 1]);
                if (formula) {
                    open = -1;
                } else {
                    escapeAt.add(open);
                    open = i; // this one may still open a formula
                }
            }
        }
        i++;
    }
    if (!escapeAt.size) return text;
    let out = '';
    for (let k = 0; k < text.length; k++) out += (escapeAt.has(k) ? '\\' : '') + text[k];
    return out;
}

/**
 * Double the single backslashes of \[ … \] and \( … \) formula brackets, so
 * Markdown parsing leaves one backslash instead of none.
 * @param {string} text pasted plain text, about to be parsed as Markdown
 * @returns {string}
 */
export function protectLatexForMarkdown(text) {
    if (!text || (text.indexOf('\\') === -1 && text.indexOf('$') === -1)) return text;
    const fix = (part) => protectPriceDollars(part)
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
