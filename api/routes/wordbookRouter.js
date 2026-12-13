const express = require("express");
const wordbook = require("../wordbook.js");
const cards = require("../cards.js");
const userSettings = require("../user-settings.js");
const ttsRefs = require("../tts-refs.js");
const notebookSearch = require("../notebook-search.js");
const searchAll = require("../search-all.js");
const noteLinks = require("../note-links.js");
const versions = require("../card-versions.js");
const cardProperties = require("../card-properties.js");
const { getCurentUserFromToken } = require("../auth");

let wordbookRouter = express.Router();

wordbookRouter.post("/add", function (req, res) {

    let wordbookName = req.body.name;
    // "wordbook" (from My Wordbooks' New) or a regular notebook.
    const kind = req.body.kind === "wordbook" ? "wordbook" : "notebook";

    let returnListWithPreview = false;

    if (req.body.preview) {
        returnListWithPreview = true;
    }

    console.log(`Recieved a post to ${req.url}`);
    console.log(`name=${wordbookName}`);
    console.log(`preview=${returnListWithPreview}`);

    //
    const { id_token: token } = req.cookies;
    wordbook.addWordbook(token, wordbookName, returnListWithPreview, kind).then((data) => {
        //console.log(data);
        res.send(data);
    })
        .catch(err => {
            //console.log(`addWordbook error: ${err.code}`);
            console.log(err);

            let errorMessage = err.message;
            // AWS SDK v3 reports the error type in `name` (v2 used `code`).
            if (err.name == "ConditionalCheckFailedException" || err.code == "ConditionalCheckFailedException") {
                errorMessage = `A notebook named "${wordbookName}" already exists`;
            }
            res.status(400).end(errorMessage);
        })


});

wordbookRouter.post("/delete", function (req, res) {

    let wordbookName = req.body.name;

    let returnListWithPreview = false;

    if (req.body.preview) {
        returnListWithPreview = true;
    }

    console.log(`Recieved a post to ${req.url}`);
    console.log(`name=${wordbookName}`);
    console.log(`preview=${returnListWithPreview}`);

    //console.log("headers: " + JSON.stringify(req.headers));

    //
    const { id_token: token } = req.cookies;
    wordbook.deleteWordbook(token, wordbookName, true, returnListWithPreview).then((data) => {
        console.log("Sending");
        console.log(JSON.stringify(data, 2));
        res.send(data);
    })
        .catch(err => {
            //console.log(`addWordbook error: ${err.code}`);
            console.log(err);

            let errorMessage = err.message;

            res.status(400).end(errorMessage);
        })


});

wordbookRouter.get("/list", function (req, res) {
    console.log("received request on wordbook/list");
    const { id_token: token } = req.cookies;

    let withPreview = req.query.preview;

    let promiseWordbooks;
    if (withPreview === 'y') {
        promiseWordbooks = wordbook.listWordbooksWithWords(token);
    } else if (req.query.meta === 'y') {
        // [{ name, updated, kind }]: for sorting, and for which list
        // (My Wordbooks or My Notebooks) shows each one.
        promiseWordbooks = wordbook.listWordbooksMeta(token);
    } else {
        promiseWordbooks = wordbook.listWordbooks(token);
    }

    promiseWordbooks
        .then((data) => {
            console.log("wordbooks");
            console.log(data);
            res.send(data);
        })
        .catch(err => {
            console.log(`listWordbooksWithIdTokenCheck error: ${err.name}`);

            if (err.name === "TokenExpiredError") {
                res.status(401).end("Your login session expired.  Please login again.");
            } else {
                res.status(400).end(err.message);
            }

        })
});

// Full-text search inside one notebook (see notebook-search.js).
// GET /wordbook/search?wordbook=…&q=…&definitions=1 -> [{ type, id, title, where, snippet }]
wordbookRouter.get("/search", function (req, res) {
    if (!req.cookies.id_token) return res.status(401).end("Please log in.");
    notebookSearch.searchNotebook(req.cookies.id_token, req.query.wordbook, req.query.q,
        { definitions: req.query.definitions === "1" })
        .then((results) => res.json(results))
        .catch((err) => {
            if (err instanceof notebookSearch.SearchError) return res.status(err.status).end(err.message);
            console.log(`notebook search error: ${err.name}`);
            if (err.name === "TokenExpiredError") {
                res.status(401).end("Your login session expired.  Please login again.");
            } else {
                res.status(500).end("Couldn't search this notebook.");
            }
        });
});

// Search every notebook at once (see search-all.js): My Notebooks' "Search all notes".
// GET /wordbook/search-all?q=… -> { results: [{ type, id, title, where, snippet, notebooks }], more }
wordbookRouter.get("/search-all", function (req, res) {
    if (!req.cookies.id_token) return res.status(401).end("Please log in.");
    searchAll.searchAll(req.cookies.id_token, req.query.q)
        .then((found) => res.json(found))
        .catch((err) => {
            if (err instanceof notebookSearch.SearchError) return res.status(err.status).end(err.message);
            console.log(`search-all error: ${err.name}`);
            if (err.name === "TokenExpiredError") {
                res.status(401).end("Your login session expired.  Please login again.");
            } else {
                res.status(500).end("Couldn't search your notes.");
            }
        });
});

// How My Notebooks is sorted, saved on the account (see user-settings.js).
// GET  -> { sort }
// POST { sort: "az" | "updated" | "custom" } -> { sort }
wordbookRouter.get("/sort", function (req, res) {
    userSettings.getNotebookSort(req.cookies.id_token)
        .then((sort) => res.json({ sort }));
});

wordbookRouter.post("/sort", function (req, res) {
    userSettings.setNotebookSort(req.cookies.id_token, req.body.sort)
        .then((sort) => res.json({ sort }))
        .catch((err) => {
            console.log(`notebook sort save error: ${err.name}`);
            if (err.name === "TokenExpiredError") {
                res.status(401).end("Your login session expired.  Please login again.");
            } else {
                res.status(400).end(err.message);
            }
        });
});

wordbookRouter.post("/word/add", function (req, res) {

    let wordbookName = req.body.wordbook;
    let word = req.body.word;

    console.log(`POST to /word/add:  wordbookName=${wordbookName}, word=${word}`);

    //
    const { id_token: token } = req.cookies;
    wordbook.addWordToWordbook(token, wordbookName, word).then((data) => {
        //console.log(data);
        res.send(data);
    })
        .catch(err => {
            //console.log(`addWordbook error: ${err.code}`);
            console.log(err);

            let errorMessage = err.message;
            if (err.code == "ConditionalCheckFailedException") {
                errorMessage = `Word "${word}" already exists`;
            }
            res.status(400).end(errorMessage);
        })


});

wordbookRouter.post("/word/delete", function (req, res) {

    let wordbookName = req.body.wordbook;
    let word = req.body.word;

    console.log(`POST to /word/delete:  wordbookName=${wordbookName}, word=${word}`);

    //
    const { id_token: token } = req.cookies;
    wordbook.deleteWordFromWordbook(token, wordbookName, word).then((data) => {
        //console.log(data);
        res.send(data);
    })
        .catch(err => {
            //console.log(`addWordbook error: ${err.code}`);
            console.log(err);

            let errorMessage = err.message;
            // if (err.code == "ConditionalCheckFailedException") {
            //     errorMessage = `Word "${word}" already exists`;
            // }
            res.status(400).end(errorMessage);
        })


});

wordbookRouter.post("/word/wordbooks", function (req, res) {
    console.log("received request on wordbook/word/wordbooks");
    let word = req.body.word;
    const { id_token: token } = req.cookies;
    wordbook.listOfWordbooksForWord(token, word).then((data) => {
        console.log("list of wordbooks");
        console.log(data);
        res.send(data);
    })
        .catch(err => {
            //console.log(`listWordbooksWithIdTokenCheck error: ${err.code}`);
            console.log(err);
            res.status(400).end(err.message);
        })
});

// How each notebook's items are sorted, saved on the account (see
// user-settings.js).
// GET  -> { sorts: { [notebook]: sort } }
// POST { wordbook, sort: "custom" | "newest" | "oldest" | "az" | "tag" } -> { sort }
wordbookRouter.get("/item-sorts", function (req, res) {
    userSettings.getItemSorts(req.cookies.id_token)
        .then((sorts) => res.json({ sorts }));
});

wordbookRouter.post("/item-sort", function (req, res) {
    userSettings.setItemSort(req.cookies.id_token, req.body.wordbook, req.body.sort)
        .then((sort) => res.json({ sort }))
        .catch((err) => {
            console.log(`item sort save error: ${err.name}`);
            if (err.name === "TokenExpiredError") {
                res.status(401).end("Your login session expired.  Please login again.");
            } else {
                res.status(400).end(err.message);
            }
        });
});

// Colours given to notes and words (see user-settings.js item_colors).
// GET  -> { colors: { "<type>#<id>": colour } }
// POST { items: [{ type, id }], color: "yellow" | … | null } -> { changed }
wordbookRouter.get("/item-colors", function (req, res) {
    userSettings.getItemColors(req.cookies.id_token)
        .then((colors) => res.json({ colors }));
});

wordbookRouter.post("/item-colors", function (req, res) {
    const color = req.body.color === undefined ? null : req.body.color;
    userSettings.setItemColors(req.cookies.id_token, req.body.items, color)
        .then((changed) => res.json({ changed }))
        .catch((err) => {
            console.log(`item colour save error: ${err.name}`);
            if (err.name === "TokenExpiredError") {
                res.status(401).end("Your login session expired.  Please login again.");
            } else {
                res.status(400).end(err.message);
            }
        });
});

wordbookRouter.post("/words", function (req, res) {

    let wordbookName = req.body.wordbook;

    console.log(`POST to wordbook/words:  wordbookName=${wordbookName}`);

    //
    const { id_token: token } = req.cookies;
    wordbook.listofWords(token, wordbookName).then((data) => {
        console.log(data);
        res.send(data);
    })
        .catch(err => {
            //console.log(`addWordbook error: ${err.code}`);
            console.log(err);

            let errorMessage = err.message;

            res.status(500).end(errorMessage);
        })


});

wordbookRouter.post("/reorder", function (req, res) {

    let wordbooks = req.body.wordbooks;
    let returnResultWithPreview = req.body.preview === 'y';
    let needWordbookList = req.body.needWordbookList === 'y'

    console.log(`POST to ${req.url}:  wordbooks=${wordbooks}`);

    //
    const { id_token: token } = req.cookies;
    wordbook.reorder(token, wordbooks, needWordbookList, returnResultWithPreview)
        .then((data) => {
            //console.log(data);
            if (needWordbookList) {
                res.send(data);
            } else {
                res.status(200).end("reorder done");
            }

        })
        .catch(err => {
            //console.log(`addWordbook error: ${err.code}`);
            console.log(`reorder error: ${err.name}`);

            if (err.name === "TokenExpiredError") {
                res.status(401).end("Your login session expired.  Please login again.");
            } else {
                res.status(400).end(err.message);
            }
        })


});

// Save a new order for a wordbook's items.
// Body: { wordbook, items: [id, id, …] in the new order, needWordList: 'y' }.
// `items` is an array; the older `words` comma-joined string is still accepted,
// though it breaks for any item containing a comma.
wordbookRouter.post("/words/reorder", function (req, res) {

    let wordbookName = req.body.wordbook;
    let words = Array.isArray(req.body.items)
        ? req.body.items.filter((id) => typeof id === "string")
        : String(req.body.words || "").split(",").filter(Boolean);
    let needWordList = req.body.needWordList === 'y'

    console.log(`received post request on ${req.url}`);
    console.log(`wordbook=${wordbookName}; words=${words}`);

    //
    const { id_token: token } = req.cookies;
    wordbook.reorderWords(token, wordbookName, words, needWordList)
        .then((data) => {
            //console.log(data);
            if (needWordList) {
                res.send(data);
            } else {
                res.status(200).end("reorder done");
            }

        })
        .catch(err => {
            //console.log(`addWordbook error: ${err.code}`);
            console.log(`reorder error: ${err.name}`);

            if (err.name === "TokenExpiredError") {
                res.status(401).end("Your login session expired.  Please login again.");
            } else {
                res.status(400).end(err.message);
            }
        })


});

wordbookRouter.post("/rename", function (req, res) {

    let wordbookName = req.body.wordbook;
    let newName = req.body.name;

    console.log(`POST to ${req.url}:  wordbook=${wordbookName} and name=${newName}`);

    //
    const { id_token: token } = req.cookies;
    wordbook.rename(token, wordbookName, newName)
        .then((data) => {
            console.log(data);
            res.status(200).end("rename done");

        })
        .catch(err => {
            //console.log(`addWordbook error: ${err.code}`);
            console.log(`rename error: ${err.name}`);

            if (err.name === "TokenExpiredError") {
                res.status(401).end("Your login session expired.  Please login again.");
            } else {
                res.status(400).end(err.message);
            }
        })


});


// ---------------------------------------------------------------------------
// Cards: user-authored rich-text entries (see cards.js). A card is stored once
// and referenced from any number of wordbooks.
// ---------------------------------------------------------------------------

// Create a new card and (optionally) add it to one or more wordbooks in the
// same request. Body: { title, content, wordbooks?: [name, ...] }
wordbookRouter.post("/card/create", function (req, res) {
    const { title, content } = req.body;
    const wordbooks = Array.isArray(req.body.wordbooks) ? req.body.wordbooks : [];

    const { id_token: token } = req.cookies;

    cards.createCard(token, title, content)
        // Its links to other notes, for their "Linked from" (note-links.js).
        .then((card) => noteLinks.recordLinksForToken(token, { type: "card", id: card.card_id, title: card.title }, content)
            .then(() => card))
        .then((card) => {
            if (wordbooks.length === 0) {
                return res.send(card);
            }
            // add the new card to each requested wordbook, then return the card
            const adds = wordbooks.map((wb) =>
                wordbook.addCardToWordbook(token, wb, card.card_id)
            );
            Promise.all(adds)
                .then(() => res.send(card))
                .catch((err) => {
                    console.log(err);
                    res.status(400).end(err.message);
                });
        })
        .catch((err) => {
            console.log(`card/create error: ${err.name}`);
            if (err.name === "TokenExpiredError") {
                res.status(401).end("Your login session expired.  Please login again.");
            } else {
                res.status(400).end(err.message);
            }
        });
});

// Update a card's title/content. Body: { card_id, title, content }
wordbookRouter.post("/card/update", function (req, res) {
    const { card_id, title, content } = req.body;
    const { id_token: token } = req.cookies;

    cards.updateCard(token, card_id, title, content)
        // Its links to other notes, for their "Linked from" (note-links.js).
        // Never fails the save.
        .then((card) => noteLinks.recordLinksForToken(token, { type: "card", id: card_id, title }, content)
            .then(() => card))
        // Editing a note updates every notebook it's in ("Recently updated"
        // sort). That bookkeeping never fails the save.
        .then((card) => wordbook.touchWordbooksForCard(token, card_id)
            .catch((err) => console.log(`touchWordbooksForCard error: ${err.name}`))
            .then(() => res.send(card)))
        .catch((err) => {
            console.log(`card/update error: ${err.name}`);
            if (err.name === "TokenExpiredError") {
                res.status(401).end("Your login session expired.  Please login again.");
            } else {
                res.status(400).end(err.message);
            }
        });
});

// Fetch a single card's content (lazy load on click). Body: { card_id }
// ---------------------------------------------------------------------------
// Note history (card-versions.js): a note's earlier versions, 30 days.
//   GET  /card/versions?card_id=…          -> { versions: [{ key, title, saved_at, kept_at, reason, words }]
//                                             newest first, now_words } (now_words: the note as it
//                                             is now, counted the same way, to compare lengths)
//   GET  /card/version?card_id=…&key=…     -> { key, title, content, saved_at, reason }
//   POST /card/restore { card_id, key }    -> { card, before } (before: the key of
//        the version kept from the note as it was, for Undo)
// ---------------------------------------------------------------------------
const historyError = (res, err, what) => {
    console.log(`${what} error: ${err.name || err}`);
    if (err.name === "TokenExpiredError" || err.name === "JsonWebTokenError" || err.message === "Invalid token") {
        return res.status(401).end("You're signed out. Sign in again.");
    }
    if (err.status) return res.status(err.status).end(err.message);
    res.status(500).end("Couldn't read this note's history.");
};

// ---------------------------------------------------------------------------
// Note properties (card-properties.js): hidden key/value pairs on a note.
//   GET  /card-property-names               -> { keys: [{ key, count, values: [{ value, count }] }] }
//        every key on your notes, most used first (the popup's suggestions)
//   POST /card/properties { card_id, properties: { key: value } } -> { properties }
//        replaces the note's properties (empty value or {} removes them)
// ---------------------------------------------------------------------------
const signedOut = (err) => err && (err.name === "TokenExpiredError" || err.name === "JsonWebTokenError"
    || err.message === "Invalid token");

wordbookRouter.get("/card-property-names", async function (req, res) {
    try {
        const userName = await getCurentUserFromToken(req.cookies.id_token);
        res.json({ keys: await cardProperties.listPropertyNames(userName) });
    } catch (err) {
        console.log(`card-property-names error: ${err.name || err}`);
        // Signed out: no sign-in cookie at all ("Invalid token" from auth.js),
        // or one that's expired or damaged.
        if (signedOut(err)) {
            return res.status(401).end("You're signed out. Sign in again.");
        }
        res.status(500).end("Couldn't read your property names.");
    }
});

wordbookRouter.post("/card/properties", async function (req, res) {
    const { card_id, properties } = req.body || {};
    try {
        const userName = await getCurentUserFromToken(req.cookies.id_token);
        const saved = await cardProperties.setCardProperties(userName, card_id, properties);
        res.json({ properties: saved });
    } catch (err) {
        console.log(`card/properties error: ${err.name || err}`);
        if (signedOut(err)) {
            return res.status(401).end("You're signed out. Sign in again.");
        }
        if (err.name === "ConditionalCheckFailedException") return res.status(404).end("That note isn't there any more.");
        res.status(500).end("Couldn't save the properties.");
    }
});

wordbookRouter.get("/card/versions", async function (req, res) {
    try {
        const userName = await getCurentUserFromToken(req.cookies.id_token);
        const cardId = String(req.query.card_id || "");
        const [list, current] = await Promise.all([
            versions.listVersions(userName, cardId),
            cards.getCard(req.cookies.id_token, cardId).catch(() => null),
        ]);
        res.json({ versions: list, now_words: versions.wordCount(current && current.content) });
    } catch (err) {
        historyError(res, err, "card/versions");
    }
});

wordbookRouter.get("/card/version", async function (req, res) {
    try {
        const userName = await getCurentUserFromToken(req.cookies.id_token);
        const version = await versions.getVersion(userName, String(req.query.card_id || ""), String(req.query.key || ""));
        if (!version) return res.status(404).end("That version isn't there any more.");
        res.json(version);
    } catch (err) {
        historyError(res, err, "card/version");
    }
});

wordbookRouter.post("/card/restore", async function (req, res) {
    const { card_id, key } = req.body || {};
    const token = req.cookies.id_token;
    try {
        const result = await cards.restoreCardVersion(token, card_id, key);
        // As after any save: its links, and the notebooks' "updated" time.
        await noteLinks.recordLinksForToken(token, { type: "card", id: card_id, title: result.card.title },
            result.card.content);
        await wordbook.touchWordbooksForCard(token, card_id).catch(() => {});
        res.json(result);
    } catch (err) {
        historyError(res, err, "card/restore");
    }
});

wordbookRouter.post("/card/get", function (req, res) {
    const { card_id } = req.body;
    const { id_token: token } = req.cookies;

    cards.getCard(token, card_id)
        .then((card) => res.send(card))
        .catch((err) => {
            console.log(`card/get error: ${err.name}`);
            if (err.name === "TokenExpiredError") {
                res.status(401).end("Your login session expired.  Please login again.");
            } else {
                res.status(400).end(err.message);
            }
        });
});

// Delete a card everywhere (card row + all its wordbook memberships).
// Body: { card_id }
wordbookRouter.post("/card/delete", function (req, res) {
    const { card_id } = req.body;
    const { id_token: token } = req.cookies;

    cards.deleteCard(token, card_id)
        // The note's read-aloud audio is no longer used (cleaned up by an
        // admin later; see tts-refs.js). Never fails the delete.
        .then(() => ttsRefs.removeItem(`card:${card_id}`)
            .catch((err) => console.log(`tts refs cleanup error: ${err.name}`)))
        // Its links are gone too, added ones included (note-links.js; never fails).
        .then(() => noteLinks.recordLinksForToken(token, { type: "card", id: card_id }, "", { deleted: true }))
        .then(() => res.status(200).send("Done"))
        .catch((err) => {
            console.log(`card/delete error: ${err.name}`);
            if (err.name === "TokenExpiredError") {
                res.status(401).end("Your login session expired.  Please login again.");
            } else {
                res.status(400).end(err.message);
            }
        });
});

// Add an existing card to a wordbook. Body: { wordbook, card_id }
// Returns the wordbook's updated (typed) item list.
wordbookRouter.post("/card/add", function (req, res) {
    const wordbookName = req.body.wordbook;
    const cardId = req.body.card_id;
    const { id_token: token } = req.cookies;

    wordbook.addCardToWordbook(token, wordbookName, cardId)
        .then((data) => res.send(data))
        .catch((err) => {
            console.log(err);
            res.status(400).end(err.message);
        });
});

// Remove a card from a single wordbook (membership only).
// Body: { wordbook, card_id }. Returns the wordbook's updated item list.
wordbookRouter.post("/card/remove", function (req, res) {
    const wordbookName = req.body.wordbook;
    const cardId = req.body.card_id;
    const { id_token: token } = req.cookies;

    wordbook.removeCardFromWordbook(token, wordbookName, cardId)
        .then((data) => res.send(data))
        .catch((err) => {
            console.log(err);
            res.status(400).end(err.message);
        });
});

module.exports = wordbookRouter;