import React from 'react';
import { createPortal } from 'react-dom';

// What a toolbar change to a note did, with Undo (utils/useNoteChange.js).
//
// Drawn on the page itself (createPortal), not next to its button: on phones
// the button can be in the note's ⋯ sheet (NoteMoreMenu.js), which is hidden
// again by the time there's something to say.

/**
 * @param {object} props
 * @param {{toast: {text: string, before?: string}|null, busy?: boolean, undo?: Function}} props.note
 * @param {string} [props.working] said while the change is being made, where
 *   the button's own spinner can't be seen (that same sheet)
 */
export default function NoteChangeToast({ note, working = '' }) {
    if (working && note.busy) {
        return createPortal(<div className="undo-toast" role="status">{working}</div>, document.body);
    }
    if (!note.toast) return null;
    return createPortal(
        <div className="undo-toast" role="status">
            {note.toast.text}
            {note.toast.before !== undefined && <button type="button" onClick={note.undo}>Undo</button>}
        </div>,
        document.body
    );
}
