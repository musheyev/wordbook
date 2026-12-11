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
    const out = await smartPauses("alice", { sentences: [S("Heading", "heading"), S("A fact.")] });
    assert.deepEqual(out, { pauses: [{ after: 1, seconds: 1 }] });
    assert.equal(counted, 1);
    assert.equal(asked.model, "gpt-6-luna");
    assert.match(asked.instructions, /How many depends on the note/);
    assert.doesNotMatch(asked.instructions, /one pause per 3 sentences/);
    assert.equal(asked.input, "1. # Heading\n2. A fact.");
    assert.equal(asked.store, false);
});

test("a one-sentence note needs no model at all", async () => {
    assert.deepEqual(await smartPauses("alice", { sentences: [S("Just this.")] }), { pauses: [] });
    assert.equal(asked, null);
    assert.equal(counted, 0);
});
