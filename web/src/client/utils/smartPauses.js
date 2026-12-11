// Smart pauses (the "Audio pauses" menu, AudioPausesButton): an AI picks the
// moments in a note worth a pause when it's read aloud — after a key fact,
// a rule, a question, a heading — and they're put in the note as ordinary
// ⏸ pauses of 1 or 2 seconds, marked data-smart="1" so "Remove smart
// pauses" can find them (and only them) again.
//
// The AI never gets the note's HTML and can't change a word of it:
//   1. noteSentences(html): the note's sentences, in order, as plain text —
//      what's sent (api/smartPauses.js numbers them for the model):
//        [{ text: "Present value", kind: "heading", paused: false },
//         { text: "Money today is worth more…", kind: "text", paused: true }, …]
//   2. the server answers with sentence numbers: [{ after: 2, seconds: 1 }]
//   3. addSmartPauses(html, pauses) finds the same sentences again (the same
//      html, the same rules) and puts a pause right after each one chosen.
//
// A sentence ends at . ! ? … (and closing quotes or brackets) followed by a
// space, the way read-aloud cuts them (utils/tts.js), and at the end of a
// line — but a list number ("1.", "b.") stays with the words after it.
// Lines are paragraphs, headings and list items, or each part of one split
// with line breaks (linesOf, utils/pauseMarkup.js). Text that isn't read
// (don't-read, math) isn't sent.
//
// A short line that's all bold ("Own the data") is a label: it's sent as a
// heading, because it's heard like one. The server puts a topic's pause
// before its heading, never right after it (api/smartPauses.js).
import { validPause, LIST_NUMBER } from './tts';
import { parse, linesOf, isBlank, isPauseOnly, pauseLineAfter } from './pauseMarkup';

const SKIP = '.tts-skip, .katex, [data-type="inline-math"], [data-type="block-math"]';
const SMART = 'span.tts-pause[data-smart]';
// Where a sentence ends inside a line: its last mark, before the space.
const SENTENCE_END = /[.!?׃…]["'”’)\]]*(?=\s)/g;
const speakable = (t) => /[\p{L}\p{N}]/u.test(t);
const BOLD = 'strong, b';
const LABEL_WORDS = 8; // a label is a short line: at most this many words

/**
 * A line's sentences: { text, kind, paused, end } where `end` is where a
 * pause after it would go — { node, at } inside a text node, or null for
 * the line's end.
 */
function sentencesOfLine(line, lines, i) {
    // The line's readable text, and for each of its characters which text
    // node (and where in it) it comes from; and where pause chips sit.
    let text = '';
    const from = [];
    const chipsAt = [];
    let allBold = true;
    line.parts.forEach((part) => {
        if (part.nodeType !== Node.TEXT_NODE) { chipsAt.push(text.length); return; }
        if (part.parentElement && part.parentElement.closest(SKIP)) return;
        if (part.nodeValue.trim() && !(part.parentElement && part.parentElement.closest(BOLD))) allBold = false;
        for (let k = 0; k < part.nodeValue.length; k++) from.push({ node: part, at: k });
        text += part.nodeValue;
    });
    if (!speakable(text)) return [];

    const block = line.block;
    const kind = /^H\d$/.test(block.tagName) ? 'heading' : block.closest('li') ? 'item' : 'text';
    const out = [];
    let start = 0;
    const add = (endIdx, end, paused) => {
        const t = text.slice(start, endIdx).replace(/\s+/g, ' ').trim();
        if (speakable(t)) out.push({ text: t, kind: out.length ? 'text' : kind, paused, end });
        start = endIdx;
    };
    for (const m of text.matchAll(SENTENCE_END)) {
        const endIdx = m.index + m[0].length;
        if (!speakable(text.slice(endIdx))) break; // the rest is the line's end
        if (LIST_NUMBER.test(text.slice(start, endIdx).trim())) continue; // "1." isn't a sentence
        // A chip already there: between the sentence's end and the next words.
        const nextWord = endIdx + text.slice(endIdx).search(/\S/);
        const paused = chipsAt.some((c) => c >= endIdx && c <= nextWord);
        const last = from[endIdx - 1];
        add(endIdx, { node: last.node, at: last.at + 1 }, paused);
    }
    add(text.length, null, line.trailing.length > 0 || pauseLineAfter(lines, i));
    // A label: a short line, all bold, with no punctuation at its end — a
    // bold sentence ("… is judgment-constrained.") is a key point, and a line
    // ending in ":" introduces a list; a pause after either helps.
    if (out.length === 1 && out[0].kind === 'text' && allBold && !/[.!?׃…:;,]["'”’)\]]*$/.test(out[0].text)
        && out[0].text.split(' ').length <= LABEL_WORDS) out[0].kind = 'heading';
    return out;
}

// Every sentence of a parsed note, in order, with where a pause would go.
function sentencesOfDoc(doc) {
    const lines = linesOf(doc);
    const out = [];
    lines.forEach((line, i) => {
        if (isBlank(line) || isPauseOnly(line)) return;
        sentencesOfLine(line, lines, i).forEach((s) => out.push({ ...s, line }));
    });
    return out;
}

/**
 * What's sent to the server: the note's sentences as plain text.
 * @param {string} html a note's content
 * @returns {Array<{text: string, kind: 'heading'|'item'|'text', paused: boolean}>}
 */
export function noteSentences(html) {
    return sentencesOfDoc(parse(html)).map(({ text, kind, paused }) => ({ text, kind, paused }));
}

// A smart pause chip of `s` seconds.
function chip(doc, s) {
    const pause = doc.createElement('span');
    pause.className = 'tts-pause';
    pause.setAttribute('data-seconds', String(s));
    pause.setAttribute('data-smart', '1');
    return pause;
}

/**
 * Put the server's pauses into the note.
 *
 * @param {string} html the note's content — the same html noteSentences was given
 * @param {Array<{after: number, seconds: number}>} pauses after: 1-based sentence number
 * @returns {{html: string, count: number, ones: number, twos: number}}
 */
export function addSmartPauses(html, pauses) {
    const doc = parse(html);
    const sentences = sentencesOfDoc(doc);
    const chosen = new Map();
    (pauses || []).forEach((p) => {
        const s = sentences[Number(p.after) - 1];
        const seconds = validPause(p.seconds);
        if (s && seconds && !s.paused && !chosen.has(s)) chosen.set(s, seconds);
    });
    // Last first: splitting a text node keeps its start where it was, so the
    // spots before it in the same node stay right.
    const todo = sentences.filter((s) => chosen.has(s)).reverse();
    let ones = 0;
    let twos = 0;
    todo.forEach((s) => {
        const seconds = chosen.get(s);
        const pause = chip(doc, seconds);
        if (s.end) {
            const rest = s.end.node.splitText(s.end.at);
            rest.parentNode.insertBefore(pause, rest);
        } else if (s.line.br) {
            s.line.br.parentNode.insertBefore(pause, s.line.br);
        } else {
            s.line.block.appendChild(pause);
        }
        if (seconds === 1) ones += 1; else twos += 1;
    });
    return { html: doc.body.innerHTML, count: todo.length, ones, twos };
}

/** The note's smart pauses, if any. */
export const countSmartPauses = (html) => parse(html).querySelectorAll(SMART).length;

/** Take out the smart pauses (the AI's), leaving every other pause. count = removed. */
export function removeSmartPauses(html) {
    const doc = parse(html);
    const found = doc.querySelectorAll(SMART);
    found.forEach((p) => p.remove());
    return { html: doc.body.innerHTML, count: found.length };
}
