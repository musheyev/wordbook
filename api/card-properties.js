/**
 * Note properties: key/value pairs kept on a note but not shown in its text,
 * e.g. { Status: "In progress", Client: "PERCH" }. Set in the desktop
 * Properties popup (web: NotePropertiesPopup) and used by the notebook's
 * Grid view, which places notes in columns/rows by their values.
 *
 * Where they live
 * ---------------
 * On the note's own row in `dictionary_cards`, as a map attribute
 * `properties`. Saving the note's text only SETs title/content/updated
 * (cards.js updateCard), so it never touches properties; the History
 * restore does the same. Changing properties doesn't change the note's
 * "last changed" date either: it isn't an edit of the text.
 *
 * Rules (cleanProperties): one value per key, text only, trimmed; keys up to
 * 40 characters, values up to 100, at most 30 properties on a note. A key
 * with an empty value is dropped (that's how a property is removed).
 *
 * The pick lists
 * --------------
 * listPropertyNames() reads every note's properties (one query over the
 * user's own notes, only that attribute) and counts how many notes use each
 * key and each value, so the popup can suggest "Owner · 12 notes". Keys and
 * values are shared across all notebooks.
 */
const database = require("./dynamoDb");

const CARDS_TABLE = "dictionary_cards";
const MAX_KEY = 40;
const MAX_VALUE = 100;
const MAX_PROPERTIES = 30;

/**
 * A note's properties made safe to store: strings, trimmed, within limits,
 * empty values dropped. Keys are kept as typed (case matters on screen), but
 * two keys differing only in case count as one: the last wins.
 *
 * @param {*} input whatever the browser sent
 * @returns {Object<string, string>}
 */
function cleanProperties(input) {
    const out = {};
    const seen = new Map(); // lower-case key -> key as kept
    if (!input || typeof input !== "object" || Array.isArray(input)) return out;
    for (const [rawKey, rawValue] of Object.entries(input)) {
        const key = String(rawKey).replace(/\s+/g, " ").trim().slice(0, MAX_KEY);
        const value = rawValue == null ? "" : String(rawValue).replace(/\s+/g, " ").trim().slice(0, MAX_VALUE);
        if (!key || !value) continue;
        const lower = key.toLowerCase();
        if (seen.has(lower)) delete out[seen.get(lower)];
        seen.set(lower, key);
        out[key] = value;
        if (Object.keys(out).length >= MAX_PROPERTIES) break;
    }
    return out;
}

/**
 * Replace a note's properties. No properties: the attribute is removed.
 * Fails (ConditionalCheckFailedException) if the note doesn't exist, so a
 * stale screen can't create an empty note.
 *
 * @param {string} userName
 * @param {string} cardId
 * @param {*} properties
 * @returns {Promise<Object<string, string>>} what was saved
 */
async function setCardProperties(userName, cardId, properties) {
    const clean = cleanProperties(properties);
    const empty = Object.keys(clean).length === 0;
    const params = {
        TableName: CARDS_TABLE,
        Key: { user_name: userName, card_id: String(cardId || "") },
        ConditionExpression: "attribute_exists(card_id)",
        UpdateExpression: empty ? "REMOVE #props" : "SET #props = :props",
        ExpressionAttributeNames: { "#props": "properties" },
    };
    if (!empty) params.ExpressionAttributeValues = { ":props": clean };
    await database.dynamoDbClientInstance().update(params).promise();
    return clean;
}

/**
 * Every key used on the user's notes, with how many notes use it and its
 * values (with counts), most used first.
 *
 * @param {string} userName
 * @returns {Promise<Array<{key: string, count: number,
 *   values: Array<{value: string, count: number}>}>>}
 */
async function listPropertyNames(userName) {
    // By key in lower case, so "status" and "Status" are one key (as in
    // the Grid view), shown as most notes spell it.
    const keys = new Map(); // lower key -> { count, spellings: Map, values: Map(value -> count) }
    let start;
    do {
        const page = await database.dynamoDbClientInstance().query({
            TableName: CARDS_TABLE,
            KeyConditionExpression: "user_name = :u",
            ExpressionAttributeValues: { ":u": userName },
            ProjectionExpression: "#props",
            ExpressionAttributeNames: { "#props": "properties" },
            ExclusiveStartKey: start,
        }).promise();
        (page.Items || []).forEach((item) => {
            Object.entries(item.properties || {}).forEach(([key, value]) => {
                const lower = key.toLowerCase();
                if (!keys.has(lower)) keys.set(lower, { count: 0, spellings: new Map(), values: new Map() });
                const k = keys.get(lower);
                k.count += 1;
                k.spellings.set(key, (k.spellings.get(key) || 0) + 1);
                k.values.set(value, (k.values.get(value) || 0) + 1);
            });
        });
        start = page.LastEvaluatedKey;
    } while (start);
    const byCount = (a, b) => b.count - a.count || a.name.localeCompare(b.name);
    const mostUsed = (counts) => [...counts.entries()].sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0]))[0][0];
    return [...keys.values()]
        .map((k) => ({ name: mostUsed(k.spellings), count: k.count, values: k.values }))
        .sort(byCount)
        .map(({ name, count, values }) => ({
            key: name,
            count,
            values: [...values.entries()].map(([v, c]) => ({ name: v, count: c })).sort(byCount)
                .map(({ name: value, count: c }) => ({ value, count: c })),
        }));
}

module.exports = { cleanProperties, setCardProperties, listPropertyNames, MAX_KEY, MAX_VALUE, MAX_PROPERTIES };
