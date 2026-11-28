import React, { useState } from 'react';
import NotePropertiesPopup from './NotePropertiesPopup';

// "Properties · 3" in the open note's toolbar (SearchResult), on a computer
// only (hidden in the phone layout, styles.css): opens the Properties popup.
// The count is how many the note has; none shows just "Properties".

/**
 * @param {object} props
 * @param {{card_id: string, title: string, properties?: Object}} props.card
 * @param {boolean} [props.disabled]
 * @param {string} [props.disabledTitle]
 */
export default function NotePropertiesButton({ card, disabled, disabledTitle }) {
    const [open, setOpen] = useState(false);
    const count = Object.keys(card.properties || {}).length;
    return (
        <>
            <button type="button" className="card-tool card-props-btn" disabled={disabled}
                title={disabled ? disabledTitle : 'Properties: key/value pairs kept with this note, not shown in its text'}
                onClick={() => setOpen(true)}>
                <i className="list alternate outline icon" aria-hidden="true"></i>
                Properties{count > 0 && <span className="card-props-btn__count"> · {count}</span>}
            </button>
            {open && <NotePropertiesPopup card={card} onClose={() => setOpen(false)} />}
        </>
    );
}
