// Turn a note's sanitized HTML (or plain text) into ordered chunks for
// text-to-speech: split into sentences, then into contiguous language runs so
// each part is read by the right voice. Math is skipped (reading KaTeX markup
// would be gibberish), and so is text marked "don't read aloud" (.tts-skip).
//
// Which language:
//   - text marked with a language (.tts-lang, the editor's language button)
//     is read in that language, e.g. a Spanish phrase in an English note;
//   - anything else: Hebrew letters are read in Hebrew, the rest in English.

const HEBREW = /[֐-׿]/;
const langOfChar = (ch) => (HEBREW.test(ch) ? 'he-IL' : 'en-US');

// Languages read-aloud speaks. The first two are recognised automatically;
// the rest are written in the same letters as English, so their text has to
// be marked in the editor (MARKABLE_LANGUAGES, in the toolbar's menu order).
export const TTS_LANGUAGES = [
    { code: 'en-US', label: 'English' },
    { code: 'he-IL', label: 'Hebrew' },
    { code: 'es-ES', label: 'Spanish' },
    { code: 'es-US', label: 'Spanish (LA)' },
    { code: 'fr-FR', label: 'French' },
    { code: 'it-IT', label: 'Italian' },
    { code: 'de-DE', label: 'German' },
];
export const MARKABLE_LANGUAGES = TTS_LANGUAGES.slice(2);
const ALL_CODES = TTS_LANGUAGES.map((l) => l.code);
export const languageLabel = (code) => (TTS_LANGUAGES.find((l) => l.code === code) || {}).label || code;

// A voice's name for people: "es-US-Chirp3-HD-Achernar" -> "Achernar",
// "es-US-Neural2-A" -> "Neural2-A".
export const voiceLabel = (name) => String(name || '')
    .replace(/^[a-z]{2,3}-[A-Z]{2}-/, '')
    .replace(/^Chirp3-HD-/, '');

// Parse note HTML, minus everything that isn't read, with a newline after
// each block so sentences don't run together.
function readableDoc(html) {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    doc.querySelectorAll('.tts-skip, .katex, [data-type="block-math"], [data-type="inline-math"], script, style')
        .forEach((n) => n.remove());
    doc.querySelectorAll('p, div, li, h1, h2, h3, h4, br, tr').forEach((n) => {
        n.appendChild(doc.createTextNode('\n'));
    });
    return doc;
}

const tidy = (s) => s.replace(/[ \t]+/g, ' ');

export function htmlToPlainText(html) {
    if (!html) return '';
    return tidy(readableDoc(html).body.textContent || '').replace(/\n{2,}/g, '\n').trim();
}

// Contiguous runs of the same language (letters decide; spaces/punctuation stick
// to the current run).
function splitByLanguage(s) {
    const runs = [];
    let cur = '';
    let curLang = null;
    for (const ch of s) {
        if (/\p{L}/u.test(ch)) {
            const lang = langOfChar(ch);
            if (curLang && lang !== curLang) { runs.push({ text: cur, lang: curLang }); cur = ''; }
            curLang = lang;
        }
        cur += ch;
    }
    if (cur.trim()) runs.push({ text: cur, lang: curLang || 'en-US' });
    return runs;
}

// A number or letter that numbers a line ("1.", "b.", "iv."): it ends with a
// full stop, but it isn't a sentence — "1. The fundamental shift" is one.
export const LIST_NUMBER = /^(?:\d{1,3}|[a-z]|[ivxlcdm]{1,6})\.$/i;

// Text -> its sentences, cut after . ! ? … and at line breaks; a list number
// stays with the words after it.
const sentencesOf = (text) => String(text || '')
    .split(/(?<=[.!?׃…])\s+|\n+/)
    .map((s) => s.trim())
    .filter(Boolean)
    .reduce((out, s) => {
        const last = out.length - 1;
        if (last >= 0 && LIST_NUMBER.test(out[last])) out[last] = `${out[last]} ${s}`;
        else out.push(s);
        return out;
    }, []);

// Something to say: a chunk of only punctuation (a lone "—") is dropped.
const speakable = (t) => /[\p{L}\p{N}]/u.test(t);

// Chunks for text in no particular language: sentences, each split where it
// switches between Hebrew and English. `lang` forces one language instead.
//
// The last chunk of a sentence that ends here gets `end: true`, so the
// player can add a pause after it ("Pause after each sentence",
// withSentenceGaps). A sentence ends at . ! ? … and at a line's end; the
// text's last sentence ends here only if the text does (a Spanish phrase
// marked inside a line, "Yo estoy — I am", goes on in the next stretch).
const ENDS_SENTENCE = /([.!?׃…]["'”’)\]]*|\n)\s*$/;
function chunksOf(text, lang) {
    const chunks = [];
    const sentences = sentencesOf(text);
    sentences.forEach((sentence, i) => {
        const from = chunks.length;
        if (lang) {
            if (speakable(sentence)) chunks.push({ text: sentence, lang });
        } else {
            for (const run of splitByLanguage(sentence)) {
                const t = run.text.trim();
                if (speakable(t)) chunks.push({ text: t, lang: run.lang });
            }
        }
        const ends = i < sentences.length - 1 || ENDS_SENTENCE.test(text);
        if (ends && chunks.length > from) chunks[chunks.length - 1].end = true;
    });
    return chunks;
}

/**
 * "Pause after each sentence" (utils/readAloudSettings.js): a pause of
 * `seconds` after each chunk that ends a sentence (`end`), unless a pause
 * (the note's own) comes next anyway, or it's the last chunk. These pauses
 * are marked `gap`. With 0 seconds the chunks are returned as they are.
 *
 * @param {Array} chunks
 * @param {number} seconds
 * @returns {Array}
 */
export function withSentenceGaps(chunks, seconds) {
    if (!seconds || !Array.isArray(chunks)) return chunks;
    const out = [];
    chunks.forEach((c, i) => {
        out.push(c);
        const next = chunks[i + 1];
        if (c.end && !c.pause && next && !next.pause) out.push({ pause: seconds, gap: true });
    });
    return out;
}

export function textToChunks(text) {
    return chunksOf(text, null);
}

// How a text node is marked to be read (its nearest .tts-lang): { lang,
// voice?, speed? }, or null. A mark can set a language (Spanish…), a
// specific voice (needs a language), and a speed. Without a language
// (lang null) the text is read automatically, English or Hebrew by its
// letters, just at the marked speed.
function markedReading(node) {
    const el = node.parentElement && node.parentElement.closest('.tts-lang');
    if (!el) return null;
    const lang = ALL_CODES.includes(el.getAttribute('lang')) ? el.getAttribute('lang') : null;
    const speed = Number(el.getAttribute('data-speed'));
    const validSpeed = TTS_SPEEDS.includes(speed) ? speed : undefined;
    if (!lang && !validSpeed) return null;
    return { lang, voice: lang ? el.getAttribute('data-voice') || undefined : undefined, speed: validSpeed };
}
const sameReading = (a, b) => (a && b
    ? a.lang === b.lang && a.voice === b.voice && a.speed === b.speed
    : a === b);

// Pauses a note can have (the editor's ⏸ button, editor/ttsPause.js), in
// seconds. validPause: the number if it's one of these, else null.
export const TTS_PAUSES = [1, 2, 3, 5];
// The length a new pause gets when none is chosen.
export const DEFAULT_PAUSE = 2;
export const validPause = (s) => (TTS_PAUSES.includes(Number(s)) ? Number(s) : null);

// Note HTML -> chunks. The text is cut into stretches marked the same way
// (bold, links etc. don't cut it), and each stretch is chunked on its own:
// marked stretches in their language (and voice, if one was chosen), the
// rest automatically. A pause (<span class="tts-pause" data-seconds="3">)
// cuts the text too and becomes a chunk of its own: { pause: 3 }, which
// ttsPlayer plays as that many seconds of silence.
//
// Bookmarks (the player's 🔖 ⏭ / ⏮ 🔖 buttons jump between them): a 🔖 in
// the note (<span class="tts-bookmark">) and the start of a heading —
// except a heading straight after another heading (a title and its
// subtitle are one stop). The first chunk after one gets `bookmark: true`.
export function htmlToChunks(html) {
    if (!html) return [];
    const doc = readableDoc(html);
    const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, {
        acceptNode: (n) => (n.nodeType === Node.TEXT_NODE || n.classList.contains('tts-pause')
            || n.classList.contains('tts-bookmark')
            ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP),
    });
    const stretches = []; // { text, reading }, { pause } or { bookmark }
    let heading = null;
    let lastTextInHeading = false; // the last words read were in a heading
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (node.nodeType !== Node.TEXT_NODE) {
            if (node.classList.contains('tts-bookmark')) { stretches.push({ bookmark: true }); continue; }
            const seconds = validPause(node.getAttribute('data-seconds'));
            if (seconds) stretches.push({ pause: seconds });
            continue;
        }
        const h = node.parentElement && node.parentElement.closest('h1, h2, h3, h4');
        if (h && h !== heading && !lastTextInHeading) stretches.push({ bookmark: true });
        heading = h;
        if (node.textContent.trim()) lastTextInHeading = !!h;
        const reading = markedReading(node);
        const last = stretches[stretches.length - 1];
        if (last && last.text !== undefined && sameReading(last.reading, reading)) last.text += node.textContent;
        else stretches.push({ text: node.textContent, reading });
    }
    const out = [];
    let marked = false;
    stretches.forEach((st) => {
        if (st.bookmark) { marked = true; return; }
        chunksOfStretch(st).forEach((c) => {
            out.push(marked ? { ...c, bookmark: true } : c);
            marked = false;
        });
    });
    return out;
}

/**
 * A note's lines (a paragraph, heading or list item, or each part of one
 * split with line breaks), each as its stretches of text marked the same
 * way: [[{ text, reading }, …], …], the way htmlToChunks cuts them. Text
 * that isn't read (don't-read, math) is left out; empty lines are dropped.
 * Pass a stretch to chunksOfStretch for the chunks Play all reads for it —
 * the same audio, so what a download saved plays offline (the quiz).
 *
 * @param {string} html a note's content
 * @returns {Array<Array<{text: string, reading: object|null}>>}
 */
export function htmlToLines(html) {
    if (!html) return [];
    const doc = readableDoc(html);
    const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
    const lines = [];
    let line = [];
    const add = (text, reading) => {
        if (!text) return;
        const last = line[line.length - 1];
        if (last && sameReading(last.reading, reading)) last.text += text;
        else line.push({ text, reading });
    };
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const reading = markedReading(node);
        node.textContent.split('\n').forEach((part, i) => {
            if (i > 0) { lines.push(line); line = []; }
            add(part, reading);
        });
    }
    lines.push(line);
    return lines.filter((l) => l.some((s) => speakable(s.text)));
}

// One stretch's chunks: a pause, or its text read as marked.
export function chunksOfStretch(s) {
    if (s.pause) return [{ pause: s.pause }];
    const r = s.reading;
    const chunks = chunksOf(tidy(s.text), r ? r.lang : null);
    if (!r || (!r.voice && !r.speed)) return chunks;
    return chunks.map((c) => ({
        ...c,
        ...(r.voice ? { voice: r.voice } : {}),
        ...(r.speed ? { speed: r.speed } : {}),
    }));
}

// The voice a language is read in when nothing else chooses one (a voice
// marked on the text, or this device's choice): the app's "Default". Other
// languages use Google's default voice for the language.
export const DEFAULT_VOICES = { 'en-US': 'en-US-Chirp3-HD-Achernar' };

// Chosen voices per language, persisted per viewer. { 'en-US': name, 'he-IL': name }
const VOICE_KEY = 'tts-voices';
export function getChosenVoices() {
    try { return JSON.parse(localStorage.getItem(VOICE_KEY)) || {}; } catch (e) { return {}; }
}
export function setChosenVoice(lang, name) {
    const v = getChosenVoices();
    if (name) v[lang] = name; else delete v[lang];
    try { localStorage.setItem(VOICE_KEY, JSON.stringify(v)); } catch (e) { /* ignore */ }
}

// Reading speed per language, persisted per viewer: { 'es-US': 0.75, ... }.
// A language with no entry plays at normal speed (1). Applied by slowing the
// audio in the browser (pitch kept natural), so it works with every voice and
// with audio already generated, at no extra cost.
export const TTS_SPEEDS = [0.6, 0.75, 0.9, 1, 1.25];
const SPEED_KEY = 'tts-speeds';
export function getChosenSpeeds() {
    try { return JSON.parse(localStorage.getItem(SPEED_KEY)) || {}; } catch (e) { return {}; }
}
export function setChosenSpeed(lang, speed) {
    const v = getChosenSpeeds();
    if (speed && speed !== 1) v[lang] = speed; else delete v[lang];
    try { localStorage.setItem(SPEED_KEY, JSON.stringify(v)); } catch (e) { /* ignore */ }
}

// Play all / Play selected: read only the first sentence of each note,
// persisted per viewer (the ⌄ menu next to Play all, ReadAloud.js).
const FIRST_SENTENCE_KEY = 'tts-first-sentence';
export function getFirstSentenceOnly() {
    try { return localStorage.getItem(FIRST_SENTENCE_KEY) === '1'; } catch (e) { return false; }
}
export function setFirstSentenceOnly(on) {
    try { localStorage.setItem(FIRST_SENTENCE_KEY, on ? '1' : '0'); } catch (e) { /* this visit only */ }
}

// Letters and digits only, to compare text however it was cut and spaced.
const bare = (s) => (String(s).match(/[\p{L}\p{N}]/gu) || []).join('');

/**
 * The chunks that read a note's first sentence: its text up to the first
 * . ! ? or line break, so a title line counts as the first sentence. A
 * sentence can be several chunks (English and Hebrew, a Spanish phrase in
 * it): chunks are taken while their text still matches the sentence. Pauses
 * inside it are left out.
 *
 * The chunks are marked `partial`, so the server isn't told they're all the
 * audio the note uses (ttsPlayer's reportItems skips them) — otherwise the
 * rest of the note's audio would be released for cleanup.
 *
 * @param {Array} chunks the note's chunks (cardChunks)
 * @param {string} html the note's content
 * @returns {Array}
 */
export function firstSentenceChunks(chunks, html) {
    const sentence = bare(sentencesOf(htmlToPlainText(html)).find(speakable) || '');
    const out = [];
    let read = '';
    for (const c of chunks) {
        if (c.pause) continue;
        const next = read + bare(c.text);
        if (out.length && !sentence.startsWith(next)) break;
        out.push({ ...c, partial: true });
        read = next;
        if (read.length >= sentence.length) break;
    }
    return out;
}

// Which item a chunk belongs to, so the server can track the audio each item
// uses and an admin can clean up audio no item uses any more (api/tts-refs.js).
//   card:<card_id>   a note              wordnote:<word>   your note on a word
//   worddefs:<word>  a word's page       wordtitle:<word>  just the word
export const tagItem = (chunks, item) => chunks.map((c) => ({ ...c, item }));

// A note read aloud: the same chunks wherever it's read (its page, a note
// window, a notebook's "Play all"), so its audio list doesn't flip-flop.
export const cardChunks = (card) => tagItem(htmlToChunks(card.content), `card:${card.card_id}`);

// A word in a notebook's "Play all": just the word, read on its own.
export const wordTitleChunk = (item) => ({
    text: item.title, lang: HEBREW.test(item.title) ? 'he-IL' : 'en-US', title: item.title,
    item: `wordtitle:${item.id}`,
});

// What the server is asked for to read a chunk (POST /api/tts): its text,
// language, and voice — a voice chosen for that text in the note
// (chunk.voice), else this device's choice for its language, else the app's
// default (DEFAULT_VOICES: Achernar for English), else Google's default for
// the language (undefined). The same request always gets the same audio, so
// it's also the key audio is saved under on the phone (offline/audio.js).
export const chunkRequest = (chunk) => ({
    text: chunk.text,
    languageCode: chunk.lang,
    voiceName: chunk.voice || getChosenVoices()[chunk.lang] || DEFAULT_VOICES[chunk.lang] || undefined,
});
