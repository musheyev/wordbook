import React, { useLayoutEffect, useRef, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { TTS_PAUSES } from '../utils/tts';
import {
    setAllPauses, addForeignPauses, addLinePauses, removeForeignPauses, removeAllPauses, countPauses,
} from '../utils/pauseMarkup';
import { noteSentences, addSmartPauses, removeSmartPauses, countSmartPauses } from '../utils/smartPauses';
import { requestSmartPauses } from '../actions';
import useNoteChange from '../utils/useNoteChange';
import { placeMenu, visibleSpace } from '../utils/menuPlace';
import { isPhoneLayout } from '../utils/phoneLayout';
import usePhoneLayout from '../utils/usePhoneLayout';
import NoteChangeToast from './NoteChangeToast';

// On a computer: the menu's width, and the least the grouped layout needs
// for each row to stay on one line.
const FULL_WIDTH = 580;
const GROUPED_FROM = 440;

// "Audio pauses" on a note's toolbar (admins, next to Markup Spanish):
// change the note's read-aloud pauses all at once, without opening the
// editor (utils/pauseMarkup.js):
//
//   Smart pauses  AI                                   [Add]
//     an AI picks the moments worth a pause and adds 1–2 s there
//     (utils/smartPauses.js, api/smartPauses.js; a few seconds)
//   Set all pauses (12)                    [1s] [2s] [3s] [5s]
//   Add between foreign language lines     [1s] [2s] [3s] [5s]
//     (and, on a line with foreign words before its "—", a pause before
//     the "—" and one at the line's end)
//   Add at the end of every line           [1s] [2s] [3s] [5s]
//   Remove smart pauses (the AI's only; shown when there are some)
//   Remove pauses between foreign language lines
//   Remove all pauses
//
// That's the list on phones and in a narrow window. On a computer with room
// (design/audio-pauses-menu) the same actions are grouped under Add, Change
// and Remove, with the three removes side by side; where the menu goes is
// worked out when it opens (utils/menuPlace.js).
//
// Foreign = not English: Hebrew, and text marked as Spanish, French, Italian
// or German (see utils/pauseMarkup.js).
//
// Saved straight away, with Undo (utils/useNoteChange.js).
export default function AudioPausesButton({ card }) {
    const isAdmin = useSelector((state) => state.isAdmin);
    const dispatch = useDispatch();
    const [open, setOpen] = useState(false);
    const note = useNoteChange(card);
    const phone = usePhoneLayout(); // there it's a row in the ⋯ sheet (NoteMoreMenu.js)
    const anchor = useRef(null);
    const [place, setPlace] = useState(null); // { width, left }, or null on phones (styles.css places it)

    // Measured before the menu is painted, so it never jumps; again if the
    // window changes size while it's open.
    useLayoutEffect(() => {
        if (!open) return undefined;
        const measure = () => setPlace(isPhoneLayout() ? null
            : placeMenu(anchor.current.getBoundingClientRect(), visibleSpace(anchor.current), FULL_WIDTH));
        measure();
        window.addEventListener('resize', measure);
        return () => window.removeEventListener('resize', measure);
    }, [open]);

    if (!isAdmin) return null;

    const total = countPauses(card.content);
    const smart = countSmartPauses(card.content);
    // Ask the AI where to pause, then put the pauses in this same html.
    const addSmart = async (html) => {
        const sentences = noteSentences(html);
        if (sentences.length < 2) return { html, count: 0 };
        return addSmartPauses(html, await dispatch(requestSmartPauses(sentences)));
    };
    const smartDone = (n, r) => `Added ${pauses(n)}${r.ones && r.twos ? ` (1s ×${r.ones}, 2s ×${r.twos})` : ` of ${r.twos ? 2 : 1}s`}.`;
    const pauses = (n) => `${n} ${n === 1 ? 'pause' : 'pauses'}`;
    const run = (...args) => { setOpen(false); note.run(...args); };

    const lengths = (onPick) => (
        <span className="pause-menu__lengths">
            {TTS_PAUSES.map((s) => (
                <button type="button" key={s} className="pause-menu__len" onClick={() => onPick(s)}>{s}s</button>
            ))}
        </span>
    );

    // The actions, the same in both layouts.
    const onSmart = () => run(addSmart, smartDone, 'No new pauses needed here.');
    const onSetAll = (s) => run((h) => setAllPauses(h, s),
        (n) => `Set ${pauses(n)} to ${s}s.`,
        total ? `All pauses are already ${s}s.` : 'This note has no pauses.');
    const onForeign = (s) => run((h) => addForeignPauses(h, s),
        (n) => `Added ${pauses(n)} of ${s}s to foreign language lines.`,
        'Foreign language lines already have their pauses.');
    const onLines = (s) => run((h) => addLinePauses(h, s),
        (n) => `Added ${pauses(n)} of ${s}s at the end of lines.`,
        'Every line already ends with a pause.');
    const onRemoveSmart = () => run(removeSmartPauses, (n) => `Removed ${pauses(n)} added by AI.`, 'No smart pauses here.');
    const onRemoveForeign = () => run(removeForeignPauses, (n) => `Removed ${pauses(n)} from foreign language lines.`,
        'No pauses on foreign language lines.');
    const onRemoveAll = () => run(removeAllPauses, (n) => `Removed ${pauses(n)}.`, 'This note has no pauses.');

    const row = (label, hint, control, extra = '') => (
        <div className={`pause-menu__row ${extra}`}>
            <span className="pause-menu__label">
                <span>{label}</span>
                {hint && <span className="pause-menu__hint">{hint}</span>}
            </span>
            {control}
        </div>
    );
    const smartRow = (hint) => row(<>Smart pauses <span className="pause-menu__ai">AI</span></>, hint,
        <button type="button" className="pause-menu__add" onClick={onSmart}>Add</button>, 'pause-menu__row--smart');

    const list = () => (
        <>
            {smartRow('AI finds the moments worth a pause — a key fact, a rule, a question, before a new topic — and adds 1–2 s there')}
            {row('Set all pauses', total ? `${pauses(total)} now` : 'none yet', lengths(onSetAll))}
            {row('Add between foreign language lines',
                'after a line not in English, before the next — and around “—” after foreign words', lengths(onForeign))}
            {row('Add at the end of every line', 'any language, English too', lengths(onLines))}
            <div className="pause-menu__sep" role="separator" />
            {smart > 0 && <button type="button" role="menuitem" onClick={onRemoveSmart}>Remove smart pauses ({smart})</button>}
            <button type="button" role="menuitem" onClick={onRemoveForeign}>Remove pauses between foreign language lines</button>
            <button type="button" role="menuitem" className="cb-menu__danger" onClick={onRemoveAll}>Remove all pauses</button>
        </>
    );

    const grouped = () => (
        <>
            {smartRow('After a key fact, a rule or a question, and before a new topic: 1–2 s')}
            <div role="group" aria-label="Add">
                <div className="pause-menu__group">Add</div>
                {row('Between foreign language lines', 'After a line not in English, and around “—”', lengths(onForeign))}
                {row('At the end of every line', 'Any language, English too', lengths(onLines))}
            </div>
            <div className="pause-menu__sep" role="separator" />
            <div role="group" aria-label="Change">
                <div className="pause-menu__group">Change</div>
                {row(total ? `Set ${total > 1 ? 'all ' : ''}${pauses(total)} to` : 'Set all pauses to',
                    total ? null : 'None yet', lengths(onSetAll))}
            </div>
            <div className="pause-menu__sep" role="separator" />
            <div role="group" aria-label="Remove">
                <div className="pause-menu__group">Remove</div>
                <div className="pause-menu__removes">
                    {smart > 0 && <button type="button" role="menuitem" onClick={onRemoveSmart}>Smart pauses ({smart})</button>}
                    <button type="button" role="menuitem" onClick={onRemoveForeign}>Between foreign language lines</button>
                    <button type="button" role="menuitem" className="pause-menu__remove-all" onClick={onRemoveAll}>
                        All pauses{total ? ` (${total})` : ''}
                    </button>
                </div>
            </div>
        </>
    );
    const isGrouped = !!place && place.width >= GROUPED_FROM;

    return (
        <span className="es-markup" ref={anchor}>
            <button type="button" className="cb-btn cb-btn--ghost es-markup__btn" disabled={note.busy}
                aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((v) => !v)}
                title="Change this note's read-aloud pauses all at once">
                {note.busy ? <i className="spinner loading icon" aria-hidden="true"></i> : null}
                <i className="pause circle outline icon card-tool__icon" aria-hidden="true"></i>
                Audio pauses <i className="angle down icon" aria-hidden="true"></i>
            </button>
            {open && (
                <>
                    <div className="cb-menu__backdrop" onMouseDown={() => setOpen(false)} />
                    <div className={`cb-menu__list pause-menu${isGrouped ? ' pause-menu--grouped' : ''}`} role="menu"
                        style={place ? { width: place.width, minWidth: 0, left: place.left, right: 'auto' } : undefined}>
                        {isGrouped ? grouped() : list()}
                    </div>
                </>
            )}
            <NoteChangeToast note={note} working={phone ? 'Working on the pauses…' : ''} />
        </span>
    );
}
