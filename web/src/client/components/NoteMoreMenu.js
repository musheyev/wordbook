import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

// "⋯" on an open note's toolbar, on phones (SearchResult.js).
//
// A phone has room for one row of buttons, so the toolbar keeps the ones used
// all the time (Edit, Read aloud, Bookmark) and everything else is in here: a
// sheet from the bottom of the screen where each action has its name next to
// its icon, and Delete is last, on its own.
//
// The rows are the toolbar's own button components (CopyNoteButton,
// ItemColorButton…), not copies of them, so an action works the same here and
// on a computer. styles.css (.note-more) draws each as a full-width row and
// shows its name (.card-tool__name, hidden on the toolbar).
//
// Two things follow from that:
//   - The rows stay in the page while the sheet is closed, only hidden: a
//     button may still have work going on (smart pauses take seconds). What
//     it shows then — a message, the History window — is drawn on the page
//     itself with createPortal, or it would be hidden with the sheet.
//   - Tapping a row closes the sheet, except a row that opens a list of its
//     own (aria-haspopup: Color, Audio pauses…), which unfolds in place, and
//     anything inside `data-stay` (Download, which shows its progress).

/**
 * @param {object} props
 * @param {string} props.title the note's title, at the top of the sheet
 * @param {React.ReactNode} props.children the rows
 */
export default function NoteMoreMenu({ title, children }) {
    const [open, setOpen] = useState(false);
    const button = useRef(null);
    const sheet = useRef(null);

    // Closed without picking anything: back to the ⋯ button, for keyboards
    // and screen readers. (After a pick, focus belongs to what it opened.)
    const dismiss = () => { setOpen(false); if (button.current) button.current.focus(); };

    useEffect(() => {
        if (!open) return undefined;
        if (sheet.current) sheet.current.focus();
        const onKey = (e) => { if (e.key === 'Escape') dismiss(); };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [open]);

    const onClick = (e) => {
        const tapped = e.target.closest('button');
        // React passes on clicks from the rows' own windows too, although
        // they're elsewhere in the page: those aren't ours.
        if (!tapped || !sheet.current.contains(tapped)) return;
        if (tapped.hasAttribute('aria-haspopup') || tapped.closest('[data-stay]')) return;
        setOpen(false);
    };

    return (
        <>
            <button type="button" className="card-tool note-more__btn" ref={button} title="More actions"
                aria-label="More actions" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)}>
                <i className="ellipsis horizontal icon" aria-hidden="true"></i>
            </button>
            {createPortal(
                <div className={`cb-sheet__overlay note-more${open ? ' note-more--open' : ''}`}
                    onMouseDown={(e) => { if (e.target === e.currentTarget) dismiss(); }}>
                    <div className="cb-sheet note-more__sheet" role="dialog" aria-modal="true" aria-label="Note actions"
                        tabIndex={-1} ref={sheet} onClick={onClick}>
                        <div className="cb-sheet__grab" aria-hidden="true"></div>
                        <div className="cb-sheet__head">
                            <div className="cb-sheet__title">{title}</div>
                            <button type="button" className="note-more__close" aria-label="Close">
                                <i className="times icon" aria-hidden="true"></i>
                            </button>
                        </div>
                        <div className="note-more__rows">{children}</div>
                    </div>
                </div>,
                document.body
            )}
        </>
    );
}
