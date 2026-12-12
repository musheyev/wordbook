// Where a wide dropdown menu goes on a computer (AudioPausesButton).
//
// A menu positioned inside its small button gets its width from the button,
// so without a set width it shrinks and its labels wrap a word or two at a
// time. And the note's pane scrolls, so it cuts off anything that sticks out
// of its sides. So when the menu opens, the space is measured and the menu
// is given a width and a place: under its button, moved left only as far as
// it takes to stay inside the pane.

const EDGE = 12; // space kept between the menu and the pane's sides

/**
 * @param {{left: number}} button the button's place on screen
 * @param {{left: number, right: number}} pane the space the menu can use
 * @param {number} want the menu's full width, when there's room
 * @returns {{width: number, left: number}} left is counted from the button
 */
export function placeMenu(button, pane, want) {
    const width = Math.max(0, Math.min(want, pane.right - pane.left - 2 * EDGE));
    const left = Math.max(pane.left + EDGE, Math.min(button.left, pane.right - EDGE - width));
    return { width, left: left - button.left };
}

/** The part of the window an element can be seen in: inside every pane that cuts off its sides. */
export function visibleSpace(el) {
    let left = 0;
    let right = document.documentElement.clientWidth;
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
        if (getComputedStyle(p).overflowX === 'visible') continue;
        const start = p.getBoundingClientRect().left + p.clientLeft;
        left = Math.max(left, start);
        right = Math.min(right, start + p.clientWidth); // without its scrollbar
    }
    return { left, right };
}
