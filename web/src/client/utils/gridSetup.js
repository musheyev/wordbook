import { useCallback, useEffect, useState } from 'react';

// The notebook's Grid view (NotebookGrid): notes placed in columns and/or
// rows by their properties (key/value pairs, NotePropertiesPopup).
//
// Setup, one per notebook, kept on this computer like the View choice
// (localStorage "notebook-grids"):
//   { cols: "Status" | null,     the key whose values are the columns
//     rows: "Client" | null,     the key whose values are the rows
//     orders: { Status: ["To do", "In progress", …] },  column/row order by key
//                                (Arrange; values not listed follow, A–Z)
//     hideNone: { Status: true } } keys whose "No value" lane is hidden
// One key only gives lanes: just columns (a board) or just rows.
//
// Keys match whatever their case ("status" = "Status"); values match as
// typed. Only notes have properties, so words aren't placed in the grid.
//
// The pure functions here (no React, no storage) are tested in
// gridSetup.test.js.

/** The "No value" lane's id (can't clash with a real value: those are trimmed text). */
export const NONE = '\u0000none';

/**
 * A note's value for `key` (any case), or null.
 * @param {{properties?: Object<string,string>}} item
 * @param {string|null} key
 * @returns {string|null}
 */
export function propertyValue(item, key) {
    if (!key || !item || !item.properties) return null;
    const k = key.toLowerCase();
    for (const [name, value] of Object.entries(item.properties)) {
        if (name.toLowerCase() === k) return value;
    }
    return null;
}

/**
 * The keys used on these notes, most used first (then A–Z), each spelled as
 * most notes spell it.
 * @param {Array} items
 * @returns {string[]}
 */
export function notebookKeys(items) {
    const counts = new Map(); // lower -> { count, spellings: Map }
    (items || []).forEach((item) => Object.keys(item.properties || {}).forEach((name) => {
        const k = name.toLowerCase();
        if (!counts.has(k)) counts.set(k, { count: 0, spellings: new Map() });
        const c = counts.get(k);
        c.count += 1;
        c.spellings.set(name, (c.spellings.get(name) || 0) + 1);
    }));
    return [...counts.values()]
        .map((c) => ({ count: c.count, name: [...c.spellings.entries()].sort((a, b) => b[1] - a[1])[0][0] }))
        .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
        .map((c) => c.name);
}

const collator = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });

/**
 * The lanes for one key: the arranged order first (including values added
 * with "Add column" that no note has yet), then any other values the notes
 * have, A–Z, then "No value" (NONE) unless hidden.
 *
 * @param {Array} items the notes shown
 * @param {string} key
 * @param {string[]} [order] the arranged order for this key
 * @param {boolean} [hideNone]
 * @returns {string[]}
 */
export function axisValues(items, key, order = [], hideNone = false) {
    const present = new Set();
    (items || []).forEach((item) => {
        const v = propertyValue(item, key);
        if (v != null) present.add(v);
    });
    const listed = (order || []).filter((v, i, all) => v !== NONE && all.indexOf(v) === i);
    const rest = [...present].filter((v) => !listed.includes(v)).sort(collator.compare);
    return [...listed, ...rest, ...(hideNone ? [] : [NONE])];
}

/**
 * Which lane a note is in for `key`: its value, or NONE.
 * @param {Object} item
 * @param {string|null} key
 */
export const laneOf = (item, key) => (key ? (propertyValue(item, key) ?? NONE) : NONE);

/**
 * The notes in each cell, in the order given (the notebook's sort):
 * Map "<col>\u0001<row>" -> items. With only one key the other is NONE.
 * @param {Array} items
 * @param {string|null} colKey
 * @param {string|null} rowKey
 * @returns {Map<string, Array>}
 */
export function placeItems(items, colKey, rowKey) {
    const cells = new Map();
    (items || []).forEach((item) => {
        const id = cellId(laneOf(item, colKey), laneOf(item, rowKey));
        if (!cells.has(id)) cells.set(id, []);
        cells.get(id).push(item);
    });
    return cells;
}

/** A cell's id from its column and row values. */
export const cellId = (col, row) => `${col}\u0001${row}`;

/**
 * A note's properties after moving it to the cell (col, row): the grid's
 * keys set to the cell's values (NONE removes the key, any spelling),
 * everything else kept.
 * @param {Object<string,string>|undefined} properties
 * @param {string|null} colKey
 * @param {string} col
 * @param {string|null} rowKey
 * @param {string} row
 * @returns {Object<string,string>}
 */
export function movedProperties(properties, colKey, col, rowKey, row) {
    const next = { ...(properties || {}) };
    const setKey = (key, value) => {
        if (!key) return;
        Object.keys(next).forEach((k) => { if (k.toLowerCase() === key.toLowerCase()) delete next[k]; });
        if (value !== NONE) next[key] = value;
    };
    setKey(colKey, col);
    setKey(rowKey, row);
    return next;
}

// ---- Saved setup (this computer) ----
const KEY = 'notebook-grids';
const EMPTY = { cols: null, rows: null, orders: {}, hideNone: {} };

const readAll = () => {
    try {
        const all = JSON.parse(localStorage.getItem(KEY) || '{}');
        return all && typeof all === 'object' ? all : {};
    } catch (e) { return {}; }
};

/** A notebook's grid setup (an empty one if none saved). */
export function readGridSetup(name) {
    const saved = readAll()[name];
    return saved && typeof saved === 'object'
        ? { ...EMPTY, ...saved, orders: { ...(saved.orders || {}) }, hideNone: { ...(saved.hideNone || {}) } }
        : { ...EMPTY, orders: {}, hideNone: {} };
}

/** Keep a notebook's grid setup. */
export function saveGridSetup(name, setup) {
    const all = readAll();
    all[name] = setup;
    try { localStorage.setItem(KEY, JSON.stringify(all)); } catch (e) { /* not kept */ }
}

/**
 * A notebook's grid setup and a function to change part of it (also saved).
 * @param {string} name
 * @returns {[Object, (change: Object|((setup: Object) => Object)) => void]}
 */
export function useGridSetup(name) {
    const [setup, setSetup] = useState(() => readGridSetup(name));
    useEffect(() => { setSetup(readGridSetup(name)); }, [name]);
    const update = useCallback((change) => {
        setSetup((prev) => {
            const next = typeof change === 'function' ? change(prev) : { ...prev, ...change };
            saveGridSetup(name, next);
            return next;
        });
    }, [name]);
    return [setup, update];
}
