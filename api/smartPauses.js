// Smart pauses: an AI picks where a note, read aloud, needs a moment of
// silence — after a key fact, a rule, a question to think about, at the end
// of a section — and how long (1 or 2 seconds). The note's "Audio pauses" menu asks for
// them (web: components/AudioPausesButton.js) and puts the pauses into the
// note itself, as ordinary ⏸ pauses (utils/smartPauses.js there).
//
// The model never sees the note's HTML and can't change a word of it: the
// website sends the note's sentences, numbered, and the model answers only
// with sentence numbers and lengths: {"pauses":[{"after":3,"seconds":2}]}.
// Anything else in the answer (a number that isn't a sentence, one that
// already has a pause) is dropped here.
//
// One pause per change of topic (decided with the user 2026-12-11): it goes
// at the end of the section, BEFORE the heading, and the heading runs
// straight into its first sentence. A pause the model puts after a heading
// is moved there, so the listener never hears pause, title, pause
// (oneBeforeEachHeading). Headings include short all-bold label lines
// ("Own the data"); the website marks those.
//
// What it costs: the same model as the Stretch quiz (gpt-6-luna, see
// ./stretch.js): $0.10 per million tokens read, $0.50 per million written.
// A note of ~800 words is ~1,500 tokens in and ~100 out: about 1/40 of a
// cent. Admins only, with a daily limit per person (reserve, ./stretch.js).
const { askModel, reserve, StretchError } = require("./stretch");

const MODEL = () => process.env.OPENAI_PAUSES_MODEL || "gpt-6-luna";
const PER_DAY = 200;            // notes a day, per admin
const MAX_SENTENCES = 600;
const MAX_CHARS = 40000;        // ~10,000 tokens: a very long note
const MAX_SENTENCE_CHARS = 1000;

// The standing orders (decided with the user 2026-12-11: no fixed share of
// sentences; what deserves a pause decides how many).
const INSTRUCTIONS = `You are preparing a note to be read aloud by text-to-speech to someone who is learning it. Listeners need a moment to absorb important points. Choose where a short pause helps them focus and think.

The note is given as numbered sentences. Lines starting with "#" are headings or short labels; "•" are list items. Sentences already followed by a pause are marked [pause].

Add a pause AFTER a sentence when it:
- states a key fact, rule, definition, formula or number worth remembering (1s; 2s if it's the main point of its section)
- asks a question the listener should think about (2s)
- introduces a list or example, such as one ending in ":" (1s)
- is the last sentence before a heading, to mark the change of topic (1s)

Never pause after a heading: it should run straight into what it introduces. A change of topic gets one pause, before its heading, not one on each side. Don't pause after filler, transitions, or sentences that simply continue the previous thought. Don't pause after a sentence already marked [pause].

How many depends on the note: a dense note of rules or facts may need many pauses, and a chatty one only a few. Pause only where a listener would really benefit, so that each pause signals something worth thinking about. If every sentence seems to qualify, keep the 2s pauses for the most important ones and use 1s for the rest.

Reply with JSON only: {"pauses":[{"after":<sentence number>,"seconds":1|2}]}`;

// The reply's shape (OpenAI "structured outputs": it must be exactly this).
const SCHEMA = {
    type: "object",
    additionalProperties: false,
    required: ["pauses"],
    properties: {
        pauses: {
            type: "array",
            items: {
                type: "object",
                additionalProperties: false,
                required: ["after", "seconds"],
                properties: {
                    after: { type: "integer" },
                    seconds: { type: "integer", enum: [1, 2] },
                },
            },
        },
    },
};

const KINDS = { heading: "# ", item: "• ", text: "" };
const isHeading = (s) => s && s.kind === "heading";

/**
 * Check what the website sent: [{ text, kind, paused }], one per sentence.
 * @returns {Array<{text: string, kind: string, paused: boolean}>}
 * @throws {StretchError} 400 when it isn't usable
 */
function cleanSentences(body) {
    const list = body && body.sentences;
    if (!Array.isArray(list) || list.length === 0) throw new StretchError(400, "This note has nothing to read aloud.");
    if (list.length > MAX_SENTENCES) throw new StretchError(400, `This note is too long for smart pauses (over ${MAX_SENTENCES} sentences).`);
    const out = list.map((s) => ({
        text: String((s && s.text) || "").replace(/\s+/g, " ").trim().slice(0, MAX_SENTENCE_CHARS),
        kind: KINDS[s && s.kind] !== undefined ? s.kind : "text",
        paused: !!(s && s.paused),
    }));
    if (out.reduce((n, s) => n + s.text.length, 0) > MAX_CHARS) {
        throw new StretchError(400, "This note is too long for smart pauses.");
    }
    return out;
}

/** The model's input: "1. # Present value\n2. Money today… [pause]\n…". */
const numbered = (sentences) => sentences
    .map((s, i) => `${i + 1}. ${KINDS[s.kind]}${s.text}${s.paused ? " [pause]" : ""}`)
    .join("\n");

/**
 * Keep only usable pauses: after a real sentence (not the last one, which
 * has nothing after it to wait for), not one already paused, 1 or 2
 * seconds, one per sentence (the first answer wins), in order.
 *
 * @param {Array} pauses the model's [{ after, seconds }]
 * @param {Array} sentences what was asked about
 * @returns {Array<{after: number, seconds: number}>} `after` is 1-based
 */
function usablePauses(pauses, sentences) {
    const seen = new Set();
    const out = [];
    (Array.isArray(pauses) ? pauses : []).forEach((p) => {
        const after = Number(p && p.after);
        const seconds = Number(p && p.seconds);
        if (!Number.isInteger(after) || after < 1 || after >= sentences.length) return;
        if (seconds !== 1 && seconds !== 2) return;
        if (sentences[after - 1].paused || seen.has(after)) return;
        seen.add(after);
        out.push({ after, seconds });
    });
    return oneBeforeEachHeading(out, sentences);
}

/**
 * One pause per change of topic, before its heading. A pause after a
 * heading (or after a run of them: a title and its subtitle) moves to the
 * last sentence before the run, keeping the longer length if there's one
 * there already; with nothing before (the note's title) it's dropped. A
 * pause before headings is dropped when the note already has one among
 * them (put there by hand), so it still isn't heard on both sides.
 *
 * @param {Array<{after: number, seconds: number}>} pauses usable, 1-based
 * @param {Array<{kind: string, paused: boolean}>} sentences
 * @returns {Array<{after: number, seconds: number}>} in order
 */
function oneBeforeEachHeading(pauses, sentences) {
    const at = new Map(); // 0-based sentence -> seconds
    pauses.forEach(({ after, seconds }) => {
        let i = after - 1;
        while (i >= 0 && isHeading(sentences[i])) i -= 1; // back over the headings
        if (i < 0 || sentences[i].paused) return;
        at.set(i, Math.max(at.get(i) || 0, seconds));
    });
    const out = [];
    at.forEach((seconds, i) => {
        for (let k = i + 1; isHeading(sentences[k]); k += 1) {
            if (sentences[k].paused) return; // a pause by hand among the headings
        }
        out.push({ after: i + 1, seconds });
    });
    return out.sort((a, b) => a.after - b.after);
}

/**
 * Where a note's smart pauses go.
 *
 * @param {string} userName who's asking (for the daily limit)
 * @param {{sentences: Array<{text: string, kind: 'heading'|'item'|'text', paused: boolean}>}} body
 * @returns {Promise<{pauses: Array<{after: number, seconds: number}>}>}
 * @throws {StretchError}
 */
async function smartPauses(userName, body) {
    const sentences = cleanSentences(body);
    if (sentences.length < 2) return { pauses: [] };
    await reserve(userName, "pauses", PER_DAY);
    const reply = await askModel({
        model: MODEL(),
        instructions: INSTRUCTIONS,
        input: numbered(sentences),
        name: "smart_pauses",
        schema: SCHEMA,
        // ~12 tokens a pause, at most one per sentence.
        maxTokens: Math.min(6000, 200 + 12 * sentences.length),
    });
    return { pauses: usablePauses(reply && reply.pauses, sentences) };
}

module.exports = { smartPauses, cleanSentences, numbered, usablePauses, oneBeforeEachHeading, INSTRUCTIONS, SCHEMA };
