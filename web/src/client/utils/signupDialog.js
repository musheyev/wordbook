// Opens the Sign up popup (components/SignupDialog.js) from anywhere.
//
// The popup is drawn once, at the app's root (App.js), not inside a page, so
// every "Sign up" button (side panel, welcome page) opens the same one over
// whatever page is showing, and the visitor stays on that page.
//
// It's a tiny "store": one value (open or not) plus the list of components
// that want to hear when it changes. Unlike a one-off event, the value stays
// put, so /signup can say "open" before the popup has been drawn and the
// popup still sees it when it appears (pages/SignupPage.js).
import { useSyncExternalStore } from 'react';

let open = false;
const listeners = new Set();

function set(value) {
    if (open === value) return;
    open = value;
    listeners.forEach((fn) => fn());
}

/** Show the Sign up popup. */
export const openSignupDialog = () => set(true);

/** Hide the Sign up popup. */
export const closeSignupDialog = () => set(false);

function subscribe(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
}

/**
 * Whether the Sign up popup is open. A React hook: the component that calls
 * it redraws when the popup opens or closes. useSyncExternalStore is React's
 * way to read a value kept outside React (here, the `open` above).
 *
 * @returns {boolean}
 */
export const useSignupDialogOpen = () => useSyncExternalStore(subscribe, () => open);

/**
 * Click handler for a "Sign up" link: open the popup instead of moving to
 * /signup. A plain click only; a click that opens a new tab (Ctrl/⌘, middle
 * button) is left alone and opens /signup there, which shows the popup too.
 *
 * @param {MouseEvent} e
 */
export function onSignupClick(e) {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    openSignupDialog();
}
