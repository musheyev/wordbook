import { useCallback, useEffect, useState } from 'react';

// How a notebook's items are shown on the desktop overview
// (NotebookOverview), one choice per notebook, picked from the View menu
// next to Sort (ViewMenu.js). Phones always show their own list
// (NotebookItemList), so this is desktop only.
//
//   cards  a box per note or word, with its first lines (the default)
//   list   one row per note or word: colour, title, first line, tags, date
//   grid   notes placed in columns and/or rows by their properties
//          (NotebookGrid, utils/gridSetup.js)
//
// More views can be added here later; the menu lists whatever is in
// NOTEBOOK_VIEWS, each with its one-line description.
//
// Kept on this computer (localStorage "notebook-views":
// { "<notebook>": "list", … }), like the note width, since it only matters
// on a computer's screen. A notebook with nothing saved shows Cards.

export const NOTEBOOK_VIEWS = [
    { key: 'cards', label: 'Cards', description: 'A box per note, with its first lines', icon: 'th large' },
    { key: 'list', label: 'List', description: 'One row per note: title, first line, tags, date', icon: 'list' },
    { key: 'grid', label: 'Grid', description: 'Notes in columns and rows by their properties', icon: 'columns' },
];
export const DEFAULT_NOTEBOOK_VIEW = 'cards';

const KEY = 'notebook-views';
const isView = (v) => NOTEBOOK_VIEWS.some((view) => view.key === v);

const readAll = () => {
    try {
        const all = JSON.parse(localStorage.getItem(KEY) || '{}');
        return all && typeof all === 'object' ? all : {};
    } catch (e) { return {}; }
};

/** The view saved for a notebook, or the default. */
export function readNotebookView(name) {
    const v = readAll()[name];
    return isView(v) ? v : DEFAULT_NOTEBOOK_VIEW;
}

/** Remember a notebook's view (the default is stored as "nothing saved"). */
export function saveNotebookView(name, view) {
    const all = readAll();
    if (view === DEFAULT_NOTEBOOK_VIEW) delete all[name]; else all[name] = view;
    try { localStorage.setItem(KEY, JSON.stringify(all)); } catch (e) { /* not kept */ }
}

/**
 * A notebook's view and a setter that also remembers it.
 * @param {string} name the notebook
 * @returns {[string, (view: string) => void]}
 */
export function useNotebookView(name) {
    const [view, setView] = useState(() => readNotebookView(name));
    // Another notebook opened: show its own choice.
    useEffect(() => { setView(readNotebookView(name)); }, [name]);
    const choose = useCallback((next) => {
        if (!isView(next)) return;
        saveNotebookView(name, next);
        setView(next);
    }, [name]);
    return [view, choose];
}

/**
 * A short date for a row: "Nov 21" this year, "Nov 21, 2025" otherwise.
 * @param {string|null} iso
 * @returns {string}
 */
export function shortDate(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    const sameYear = d.getFullYear() === new Date().getFullYear();
    return d.toLocaleDateString(undefined, sameYear
        ? { month: 'short', day: 'numeric' }
        : { month: 'short', day: 'numeric', year: 'numeric' });
}
