/**
 * Search everything you have, in every notebook at once (GET /wordbook/search-all).
 *
 * The phone's My Notebooks page asks this as you type ("Search all notes").
 * Where notebook-search.js looks inside one notebook, this looks at:
 *   notes   their titles and their whole text
 *   words   the word itself, and your own note on it ("Your note")
 * in every notebook and wordbook, and returns each match once, with the
 * notebooks it's in (a note can be in several), so the app can open it there.
 *
 * Why three queries and not one read per note: a notebook search reads each
 * note on its own, which is fine for one notebook but would be hundreds of
 * reads for all of them. Here each table is read once for this user
 * (a DynamoDB Query on the user's own partition, page by page):
 *   dictionary_wordbooks_words  which notes and words are in which notebook
 *   dictionary_cards            every note: title and text
 *   dictionary_word_notes       your notes on words
 * plus dictionary_wordbook for the notebooks' order (My order), so a note
 * that's in several notebooks lists them in that order.
 *
 * Matching is the same as inside a notebook (notebook-search.js): capitals,
 * accents and Hebrew vowel marks are ignored, and each result carries the
 * passage around the match, cut from the original text.
 */
const database = require("./dynamoDb");
const getCurentUserFromToken = require("./auth").getCurentUserFromToken;
const { SearchError, findIn, foldQuery, htmlToText } = require("./notebook-search");

// At most this many results; the app says "more than …" when there were more.
const MAX_RESULTS = 80;
const MAX_QUERY = 100;

/**
 * Every row of a Query, following LastEvaluatedKey from page to page.
 * @param {object} params DynamoDB DocumentClient query parameters
 * @returns {Promise<object[]>}
 */
async function queryAll(params) {
    const client = database.dynamoDbClientInstance();
    const rows = [];
    let start;
    do {
        const data = await client.query({ ...params, ...(start ? { ExclusiveStartKey: start } : {}) }).promise();
        rows.push(...(data.Items || []));
        start = data.LastEvaluatedKey;
    } while (start);
    return rows;
}

const forUser = (TableName, userName, ProjectionExpression, ExpressionAttributeNames) => queryAll({
    TableName,
    KeyConditionExpression: "user_name = :u",
    ExpressionAttributeValues: { ":u": userName },
    ProjectionExpression,
    ...(ExpressionAttributeNames ? { ExpressionAttributeNames } : {}),
});

/**
 * Which notebooks each note and word is in.
 * A membership row's key is "<notebook>#<id>" (wordbook.js _addItemForUser),
 * and the row also keeps the id (`word`), so the notebook is the key with
 * "#<id>" cut off the end. (Cutting at the first "#" would break notebook
 * names that contain one.)
 *
 * @param {object[]} rows dictionary_wordbooks_words rows
 * @param {string[]} order notebook names in the user's order
 * @returns {Map<string, string[]>} "card:<id>" / "word:<word>" -> notebooks
 */
function notebooksByItem(rows, order) {
    const rank = new Map(order.map((name, i) => [name, i]));
    const map = new Map();
    for (const row of rows) {
        const id = row.item_type === "card" ? row.card_id : row.word;
        const key = String(row.wordbook_name || "");
        if (!id || !key.endsWith(`#${row.word}`)) continue;
        const notebook = key.slice(0, key.length - String(row.word).length - 1);
        const itemKey = `${row.item_type === "card" ? "card" : "word"}:${id}`;
        const list = map.get(itemKey) || [];
        if (!list.includes(notebook)) list.push(notebook);
        map.set(itemKey, list);
    }
    const at = (name) => (rank.has(name) ? rank.get(name) : Infinity);
    for (const list of map.values()) list.sort((a, b) => at(a) - at(b));
    return map;
}

// The user's notebooks in My order (as wordbook.js _queryWordbooks sorts them).
function notebookOrder(rows) {
    const has = (r) => typeof r.sort_order === "number";
    return rows.slice().sort((a, b) => {
        if (has(a) && has(b)) return a.sort_order - b.sort_order;
        if (has(a) !== has(b)) return has(a) ? -1 : 1;
        return 0;
    }).map((r) => r.wordbook_name);
}

/**
 * @param {string} userIdToken
 * @param {string} q what to look for (at least 2 letters)
 * @returns {Promise<{results: Array<{type: 'card'|'word', id: string, title: string,
 *   where: 'title'|'note'|'word-note', snippet: {before, match, after},
 *   notebooks: string[]}>, more: boolean}>}
 *   Matches in titles (and words themselves) first, then matches inside
 *   notes; notes most recently changed first, words A–Z.
 */
async function searchAll(userIdToken, q) {
    const query = foldQuery(q);
    if (query.length < 2) throw new SearchError(400, "Type at least 2 letters.");
    if (query.length > MAX_QUERY) throw new SearchError(400, "That search is too long.");
    const userName = await getCurentUserFromToken(userIdToken);
    return searchAllForUser(userName, query);
}

/**
 * The search itself, for a user already known (tests call this directly).
 * @param {string} userName
 * @param {string} query already folded (foldQuery)
 */
async function searchAllForUser(userName, query) {
    const [members, books, cards, wordNotes] = await Promise.all([
        forUser("dictionary_wordbooks_words", userName, "wordbook_name, word, item_type, card_id"),
        forUser("dictionary_wordbook", userName, "wordbook_name, sort_order"),
        forUser("dictionary_cards", userName, "card_id, #t, #c, updated_datetime", { "#t": "title", "#c": "content" }),
        forUser("dictionary_word_notes", userName, "word, #c", { "#c": "content" }),
    ]);
    const where = notebooksByItem(members, notebookOrder(books));

    const titleHits = [];
    const textHits = [];

    // Notes: only those in a notebook (a note in none can't be opened).
    const newestFirst = cards.slice().sort((a, b) => String(b.updated_datetime || "").localeCompare(String(a.updated_datetime || "")));
    for (const card of newestFirst) {
        const notebooks = where.get(`card:${card.card_id}`);
        if (!notebooks) continue;
        const title = card.title || "(untitled card)";
        const hit = (kind, snippet) => ({ type: "card", id: card.card_id, title, where: kind, snippet, notebooks });
        const inTitle = findIn(card.title || "", query);
        if (inTitle) { titleHits.push(hit("title", inTitle)); continue; }
        const inText = findIn(htmlToText(card.content), query);
        if (inText) textHits.push(hit("note", inText));
    }

    // Words: every word in a notebook, by itself, then the user's note on it.
    const notesByWord = new Map(wordNotes.map((n) => [String(n.word || "").trim().toLowerCase(), n.content]));
    const words = [...where.keys()].filter((k) => k.startsWith("word:")).map((k) => k.slice(5))
        .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));
    for (const word of words) {
        const notebooks = where.get(`word:${word}`);
        const hit = (kind, snippet) => ({ type: "word", id: word, title: word, where: kind, snippet, notebooks });
        const inWord = findIn(word, query);
        if (inWord) { titleHits.push(hit("title", inWord)); continue; }
        const note = notesByWord.get(word.trim().toLowerCase());
        const inNote = note && findIn(htmlToText(note), query);
        if (inNote) textHits.push(hit("word-note", inNote));
    }

    const all = [...titleHits, ...textHits];
    return { results: all.slice(0, MAX_RESULTS), more: all.length > MAX_RESULTS };
}

module.exports = { searchAll, searchAllForUser, notebooksByItem, MAX_RESULTS };
