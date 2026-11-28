// Tests for note properties on the server (../card-properties.js), with no
// AWS: the DynamoDB client is swapped for a small in-memory one.
// Run with:  npm test   (in api/)
const { test, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const database = require("../dynamoDb");

// Notes by "user|card_id"; update() applies SET/REMOVE of `properties`, and
// query() pages through one user's notes two at a time (to test paging).
let notes;
const done = (value) => ({ promise: async () => value });
const fake = {
    update: (p) => {
        const id = `${p.Key.user_name}|${p.Key.card_id}`;
        const note = notes.get(id);
        if (p.ConditionExpression && !note) {
            return { promise: async () => { throw Object.assign(new Error("no"), { name: "ConditionalCheckFailedException" }); } };
        }
        if (p.UpdateExpression.startsWith("REMOVE")) delete note.properties;
        else note.properties = p.ExpressionAttributeValues[":props"];
        return done({});
    },
    query: (p) => {
        const mine = [...notes.values()].filter((n) => n.user_name === p.ExpressionAttributeValues[":u"]);
        const from = p.ExclusiveStartKey ? p.ExclusiveStartKey.i : 0;
        const page = mine.slice(from, from + 2).map((n) => ({ properties: n.properties }));
        return done({ Items: page, LastEvaluatedKey: from + 2 < mine.length ? { i: from + 2 } : undefined });
    },
};
database.dynamoDbClientInstance = () => fake;
const { cleanProperties, setCardProperties, listPropertyNames } = require("../card-properties");

beforeEach(() => {
    notes = new Map();
    const add = (user, id, properties) => notes.set(`${user}|${id}`, { user_name: user, card_id: id, title: id, properties });
    add("ann", "a", { Status: "To do", Client: "PERCH" });
    add("ann", "b", { Status: "Done" });
    add("ann", "c", { Status: "To do", Owner: "Mitch" });
    add("ann", "d", undefined);
    add("bob", "z", { Secret: "x" });
});

test("cleanProperties trims, drops empty values and caps lengths", () => {
    assert.deepEqual(cleanProperties({ "  Status ": " In  progress ", Empty: "  ", Client: null }), { Status: "In progress" });
    assert.equal(Object.keys(cleanProperties({ ["k".repeat(60)]: "v".repeat(200) }))[0].length, 40);
    assert.equal(Object.values(cleanProperties({ k: "v".repeat(200) }))[0].length, 100);
    assert.deepEqual(cleanProperties(["a"]), {});
    assert.deepEqual(cleanProperties("x"), {});
});

test("keys differing only in case count as one (the last wins)", () => {
    assert.deepEqual(cleanProperties({ status: "a", Status: "b" }), { Status: "b" });
});

test("at most 30 properties", () => {
    const many = Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`k${i}`, "v"]));
    assert.equal(Object.keys(cleanProperties(many)).length, 30);
});

test("setCardProperties saves, and {} removes them", async () => {
    assert.deepEqual(await setCardProperties("ann", "d", { Priority: "High" }), { Priority: "High" });
    assert.deepEqual(notes.get("ann|d").properties, { Priority: "High" });
    await setCardProperties("ann", "d", {});
    assert.equal(notes.get("ann|d").properties, undefined);
});

test("setCardProperties refuses a note that doesn't exist", async () => {
    await assert.rejects(setCardProperties("ann", "nope", { a: "b" }), { name: "ConditionalCheckFailedException" });
    assert.equal(notes.has("ann|nope"), false);
});

test("listPropertyNames counts keys and values over all pages, most used first", async () => {
    const keys = await listPropertyNames("ann");
    assert.deepEqual(keys.map((k) => [k.key, k.count]), [["Status", 3], ["Client", 1], ["Owner", 1]]);
    assert.deepEqual(keys[0].values, [{ value: "To do", count: 2 }, { value: "Done", count: 1 }]);
});

test("listPropertyNames only reads your own notes", async () => {
    const keys = await listPropertyNames("ann");
    assert.equal(keys.some((k) => k.key === "Secret"), false);
});

test("listPropertyNames counts a key once whatever its case, spelled as most notes spell it", async () => {
    notes.set("ann|e", { user_name: "ann", card_id: "e", properties: { status: "Done" } });
    const keys = await listPropertyNames("ann");
    const status = keys.filter((k) => k.key.toLowerCase() === "status");
    assert.equal(status.length, 1);
    assert.equal(status[0].key, "Status");
    assert.equal(status[0].count, 4);
});
