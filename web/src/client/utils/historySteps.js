// Back buttons that work like the browser's Back.
//
// The app's back buttons (BackLink.js) name the screen they go to: "‹ Strategy"
// from a note, "‹ Results for “bond”" from a search result. Most of the time
// that screen is also the one you came from, and then the button should do
// exactly what the browser's (or the iPhone's swipe) Back does: step back in
// history, so the screen comes back as you left it (the same search, the same
// place in the list) and history doesn't grow a copy of it. Only when you got
// here some other way (a link, a bookmark, a refresh) does the button open
// the screen as a new step.
//
// How we know the screen before this one: React Router numbers each history
// entry (window.history.state.idx: 0 for the first page of the visit, +1 for
// each step forward). App.js calls notePlace() on every move, and we keep
// "entry number -> address" here (and in sessionStorage, so a refresh in the
// middle of a visit still knows). Then the entry before this one is simply
// places[idx - 1].
//
// The same numbers remember how far each screen was scrolled
// (useScrollRestore.js).

const KEY = 'history-places';

let places = null; // { [idx]: "/path?query" }

function load() {
    if (places) return places;
    try { places = JSON.parse(sessionStorage.getItem(KEY) || '{}') || {}; } catch (e) { places = {}; }
    return places;
}

function save() {
    try { sessionStorage.setItem(KEY, JSON.stringify(places)); } catch (e) { /* only a convenience */ }
}

/** This history entry's number (React Router's idx), or null. */
export function entryIndex() {
    const state = typeof window !== 'undefined' ? window.history.state : null;
    return state && typeof state.idx === 'number' ? state.idx : null;
}

/**
 * The same address written one way, so "/notebook/My%20notes" and
 * "/notebook/My notes" count as the same place. (Some links encode the
 * name, the address bar may not.)
 * @param {string} address a path with an optional ?query
 * @returns {string}
 */
export function samePlaceKey(address) {
    let a = String(address || '');
    try { a = decodeURIComponent(a); } catch (e) { /* keep as it is */ }
    // Drop a trailing "?" or "/" (but keep the root "/").
    a = a.replace(/\?$/, '');
    if (a.length > 1) a = a.replace(/\/(?=\?|$)/, '');
    return a;
}

/**
 * Remember where this history entry is (App.js, on every move).
 * @param {string} address pathname + search
 */
export function notePlace(address) {
    const idx = entryIndex();
    if (idx === null) return;
    load()[idx] = address;
    save();
}

/** The address of the entry before this one, or null if we don't know it. */
export function previousPlace() {
    const idx = entryIndex();
    if (idx === null || idx < 1) return null;
    const prev = load()[idx - 1];
    return prev === undefined ? null : prev;
}

/**
 * Go to `to` the way Back would when that's where Back goes, else as a new step.
 * @param {Function} navigate React Router's navigate
 * @param {string} to the address the button names
 */
export function goBackTo(navigate, to) {
    const prev = previousPlace();
    if (prev !== null && samePlaceKey(prev) === samePlaceKey(to)) navigate(-1);
    else navigate(to);
}
