// Tests for searching every notebook at once (../search-all.js), with no
// AWS: the DynamoDB client is swapped for a small in-memory one whose
// query() returns one page at a time, to test paging.
// Run with:  npm test   (in api/)
const { test } = require("node:test");
const assert = require("node:assert/strict");
const database = require("../dynamoDb");

const tables = {
    dictionary_wordbooks_words: [
        { user_name: "ann", wordbook_name: "Finance#c1", word: "c1", item_type: "card", card_id: "c1" },
        { user_name: "ann", wordbook_name: "Finance#c2", word: "c2", item_type: "card", card_id: "c2" },
        { user_name: "ann", wordbook_name: "A#B#c2", word: "c2", item_type: "card", card_id: "c2" },
        { user_name: "ann", wordbook_name: "Spanish#bono", word: "bono" },
        { user_name: "ann", wordbook_name: "Spanish#bondad", word: "bondad" },
        { user_name: "bob", wordbook_name: "Bob#c9", word: "c9", item_type: "card", card_id: "c9" },
    ],
    dictionary_wordbook: [
        { user_name: "ann", wordbook_name: "Finance", sort_order: 2 },
        { user_name: "ann", wordbook_name: "A#B", sort_order: 1 },
        { user_name: "ann", wordbook_name: "Spanish" },
    ],
    dictionary_cards: [
        { user_name: "ann", card_id: "c1", title: "Bond basics", content: "<p>x</p>", updated_datetime: "2026-01-01" },
        { user_name: "ann", card_id: "c2", title: "Interest rates", content: "<p>When rates rise, a <b>bond</b>&#39;s price falls.</p>", updated_datetime: "2026-02-01" },
        { user_name: "ann", card_id: "c3", title: "Bond nowhere", content: "", updated_datetime: "2026-03-01" },
        { user_name: "bob", card_id: "c9", title: "Bob's bond", content: "" },
    ],
    dictionary_word_notes: [
        { user_name: "ann", word: "bono", content: "<p>a bond, a voucher</p>" },
    ],
};
const fake = {
    query: (p) => {
        const mine = tables[p.TableName].filter((r) => r.user_name === p.ExpressionAttributeValues[":u"]);
        const from = p.ExclusiveStartKey ? p.ExclusiveStartKey.i : 0;
        return { promise: async () => ({ Items: mine.slice(from, from + 1), LastEvaluatedKey: from + 1 < mine.length ? { i: from + 1 } : undefined }) };
    },
};
database.dynamoDbClientInstance = () => fake;
const { searchAllForUser, notebooksByItem } = require("../search-all");
const { foldQuery } = require("../notebook-search");

test("finds titles first, then text, with each item's notebooks in My order", async () => {
    const { results, more } = await searchAllForUser("ann", foldQuery("BOND"));
    assert.equal(more, false);
    assert.deepEqual(results.map((r) => [r.type, r.id, r.where]), [
        ["card", "c1", "title"],
        ["word", "bondad", "title"],
        ["card", "c2", "note"],
        ["word", "bono", "word-note"],
    ]);
    // c2 is in two notebooks; "A#B" comes first in My order.
    assert.deepEqual(results[2].notebooks, ["A#B", "Finance"]);
    assert.equal(results[2].snippet.match, "bond");
    assert.match(results[2].snippet.after, /^'s price falls/);
});

test("leaves out notes in no notebook and other people's notes", async () => {
    const { results } = await searchAllForUser("ann", foldQuery("bond"));
    assert.ok(!results.some((r) => r.id === "c3" || r.id === "c9"));
});

test("ignores accents", async () => {
    const { results } = await searchAllForUser("ann", foldQuery("VOUCHÉR"));
    assert.deepEqual(results.map((r) => r.id), ["bono"]);
});

test("notebook names with # in them are kept whole", () => {
    const map = notebooksByItem([{ wordbook_name: "C# tips#k1", word: "k1", item_type: "card", card_id: "k1" }], []);
    assert.deepEqual(map.get("card:k1"), ["C# tips"]);
});
