// Tests for Smart pauses on the server (../smartPauses.js), with no AWS and
// no OpenAI: the daily counter's DynamoDB call and fetch() are stand-ins.
// Run with:  npm test   (in api/)
const { test, beforeEach, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const database = require("../dynamoDb");
const { smartPauses, cleanSentences, numbered, usablePauses } = require("../smartPauses");

const S = (text, kind = "text", paused = false) => ({ text, kind, paused });

test("the model gets numbered sentences, with headings, list items and existing pauses marked", () => {
    const input = numbered(cleanSentences({ sentences: [
        S("Present value", "heading"), S("Money today is worth more.", "text", true), S("the rate", "item"),
    ] }));
    assert.equal(input, "1. # Present value\n2. Money today is worth more. [pause]\n3. • the rate");
});

test("what the website sends is checked and tidied", () => {
    assert.throws(() => cleanSentences({}), /nothing to read/);
    assert.throws(() => cleanSentences({ sentences: Array(601).fill(S("a")) }), /too long/);
    assert.throws(() => cleanSentences({ sentences: Array(50).fill(S("x".repeat(1000))) }), /too long/);
    const [one] = cleanSentences({ sentences: [{ text: "  two\n words ", kind: "weird" }] });
    assert.deepEqual(one, { text: "two words", kind: "text", paused: false });
});

test("only usable pauses are kept: real sentences, not the last, not already paused, 1 or 2 s, once each", () => {
    const sentences = [S("a"), S("b", "text", true), S("c"), S("d")];
    const kept = usablePauses([
        { after: 3, seconds: 2 },
        { after: 1, seconds: 1 },
        { after: 2, seconds: 1 },   // already paused
        { after: 4, seconds: 1 },   // the last sentence
        { after: 0, seconds: 1 },   // not a sentence
        { after: 1, seconds: 2 },   // second answer for 1
        { after: 3.5, seconds: 1 }, // not a whole number
        { after: 3, seconds: 5 },   // not 1 or 2
    ], sentences);
    assert.deepEqual(kept, [{ after: 1, seconds: 1 }, { after: 3, seconds: 2 }]);
    assert.deepEqual(usablePauses(null, sentences), []);
});

test("one pause per change of topic: before its heading, never right after it", () => {
    // The note the user showed (2026-12-11): pause, heading, pause.
    const sentences = [
        S("1. The fundamental shift", "heading"),          // 1
        S("Historically, teams were capacity-constrained."), // 2
        S("Our discussion challenges that assumption."),    // 3
        S("2. Three foundational principles", "heading"),   // 4
        S("Own the data", "heading"),                       // 5 (a bold label)
        S("Invest in clean data."),                         // 6
        S("Build the harness", "heading"),                  // 7
        S("Make delivery safe."),                           // 8
    ];
    const kept = usablePauses([
        { after: 1, seconds: 1 }, // after the note's title: nothing before it, dropped
        { after: 3, seconds: 1 }, // end of section 1: kept
        { after: 4, seconds: 2 }, // after the heading: moves to 3, the longer one wins
        { after: 5, seconds: 1 }, // after the label: moves to 3 too
        { after: 6, seconds: 1 }, // end of a principle: kept
        { after: 7, seconds: 1 }, // after the label: moves to 6
    ], sentences);
    assert.deepEqual(kept, [{ after: 3, seconds: 2 }, { after: 6, seconds: 1 }]);
});

test("no pause before a heading that already has one by hand", () => {
    const sentences = [S("A fact."), S("Next topic", "heading", true), S("More."), S("Done.")];
    assert.deepEqual(usablePauses([{ after: 1, seconds: 1 }, { after: 3, seconds: 1 }], sentences), [{ after: 3, seconds: 1 }]);
    // …and none moved onto a sentence that already has one.
    const paused = [S("A fact.", "text", true), S("Next topic", "heading"), S("More.")];
    assert.deepEqual(usablePauses([{ after: 2, seconds: 1 }], paused), []);
});

// ---- The whole request, with fetch() and the counter faked ----
let realFetch;
let asked;
let counted;
beforeEach(() => {
    process.env.OPENAI_API_KEY = "test-key";
    realFetch = global.fetch;
    asked = null;
    counted = 0;
    database.dynamoDbClientInstance = () => ({
        update: () => ({ promise: async () => { counted += 1; return {}; } }),
    });
    global.fetch = async (url, options) => {
        asked = JSON.parse(options.body);
        return {
            ok: true, status: 200,
            json: async () => ({ status: "completed", output_text: JSON.stringify({ pauses: [{ after: 1, seconds: 1 }, { after: 9, seconds: 2 }] }) }),
        };
    };
});
afterEach(() => { global.fetch = realFetch; });

test("asks the model once, counts it, and returns the usable pauses", async () => {
    const out = await smartPauses("alice", { sentences: [S("A fact."), S("Heading", "heading"), S("More.")] });
    assert.deepEqual(out, { pauses: [{ after: 1, seconds: 1 }] });
    assert.equal(counted, 1);
    assert.equal(asked.model, "gpt-6-luna");
    assert.match(asked.instructions, /How many depends on the note/);
    assert.doesNotMatch(asked.instructions, /one pause per 3 sentences/);
    assert.match(asked.instructions, /Never pause after a heading/);
    assert.equal(asked.input, "1. A fact.\n2. # Heading\n3. More.");
    assert.equal(asked.store, false);
});

test("a one-sentence note needs no model at all", async () => {
    assert.deepEqual(await smartPauses("alice", { sentences: [S("Just this.")] }), { pauses: [] });
    assert.equal(asked, null);
    assert.equal(counted, 0);
});
