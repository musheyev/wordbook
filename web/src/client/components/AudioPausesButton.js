import React, { useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { TTS_PAUSES } from '../utils/tts';
import {
    setAllPauses, addForeignPauses, addLinePauses, removeForeignPauses, removeAllPauses, countPauses,
} from '../utils/pauseMarkup';
import { noteSentences, addSmartPauses, removeSmartPauses, countSmartPauses } from '../utils/smartPauses';
import { requestSmartPauses } from '../actions';
import useNoteChange from '../utils/useNoteChange';
import NoteChangeToast from './NoteChangeToast';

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
// Foreign = not English: Hebrew, and text marked as Spanish, French, Italian
// or German (see utils/pauseMarkup.js).
//
// Saved straight away, with Undo (utils/useNoteChange.js).
export default function AudioPausesButton({ card }) {
    const isAdmin = useSelector((state) => state.isAdmin);
    const dispatch = useDispatch();
    const [open, setOpen] = useState(false);
    const note = useNoteChange(card);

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

    return (
        <span className="es-markup">
            <button type="button" className="cb-btn cb-btn--ghost es-markup__btn" disabled={note.busy}
                aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((v) => !v)}
                title="Change this note's read-aloud pauses all at once">
                {note.busy ? <i className="spinner loading icon" aria-hidden="true"></i> : null}
                Audio pauses <i className="angle down icon" aria-hidden="true"></i>
            </button>
            {open && (
                <>
                    <div className="cb-menu__backdrop" onMouseDown={() => setOpen(false)} />
                    <div className="cb-menu__list pause-menu" role="menu">
                        <div className="pause-menu__row pause-menu__row--smart">
                            <span className="pause-menu__label">
                                <span>Smart pauses <span className="pause-menu__ai">AI</span></span>
                                <span className="pause-menu__hint">AI finds the moments worth a pause — a key fact, a rule, a question, before a list — and adds 1–2 s there</span>
                            </span>
                            <button type="button" className="pause-menu__add"
                                onClick={() => run(addSmart, smartDone, 'No new pauses needed here.')}>
                                Add
                            </button>
                        </div>
                        <div className="pause-menu__row">
                            <span className="pause-menu__label">
                                Set all pauses
                                <span className="pause-menu__hint">{total ? `${pauses(total)} now` : 'none yet'}</span>
                            </span>
                            {lengths((s) => run((h) => setAllPauses(h, s),
                                (n) => `Set ${pauses(n)} to ${s}s.`,
                                total ? `All pauses are already ${s}s.` : 'This note has no pauses.'))}
                        </div>
                        <div className="pause-menu__row">
                            <span className="pause-menu__label">
                                Add between foreign language lines
                                <span className="pause-menu__hint">after a line not in English, before the next — and around “—” after foreign words</span>
                            </span>
                            {lengths((s) => run((h) => addForeignPauses(h, s),
                                (n) => `Added ${pauses(n)} of ${s}s to foreign language lines.`,
                                'Foreign language lines already have their pauses.'))}
                        </div>
                        <div className="pause-menu__row">
                            <span className="pause-menu__label">
                                Add at the end of every line
                                <span className="pause-menu__hint">any language, English too</span>
                            </span>
                            {lengths((s) => run((h) => addLinePauses(h, s),
                                (n) => `Added ${pauses(n)} of ${s}s at the end of lines.`,
                                'Every line already ends with a pause.'))}
                        </div>
                        <div className="pause-menu__sep" role="separator" />
                        {smart > 0 && (
                            <button type="button" role="menuitem"
                                onClick={() => run(removeSmartPauses, (n) => `Removed ${pauses(n)} added by AI.`,
                                    'No smart pauses here.')}>
                                Remove smart pauses ({smart})
                            </button>
                        )}
                        <button type="button" role="menuitem"
                            onClick={() => run(removeForeignPauses, (n) => `Removed ${pauses(n)} from foreign language lines.`,
                                'No pauses on foreign language lines.')}>
                            Remove pauses between foreign language lines
                        </button>
                        <button type="button" role="menuitem" className="cb-menu__danger"
                            onClick={() => run(removeAllPauses, (n) => `Removed ${pauses(n)}.`, 'This note has no pauses.')}>
                            Remove all pauses
                        </button>
                    </div>
                </>
            )}
            <NoteChangeToast note={note} />
        </span>
    );
}
