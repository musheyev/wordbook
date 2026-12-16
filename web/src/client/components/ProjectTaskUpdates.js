import React, { useState } from 'react';
import { useDispatch } from 'react-redux';
import { addTaskUpdate, editTaskUpdate, deleteTaskUpdates } from '../actions';
import { shortDate } from './ProjectGantt';
import ConfirmDialog from './ConfirmDialog';

// The Updates part of a task's window: short dated lines about how the task
// is going, newest first. They're a history of "what's happening"; longer
// write-ups stay in linked notes.
//
//   Updates                                    Delete all
//   [What's happening with this task?    ]  [Add]
//   Dec 15   Supplier says delivery slips to Thursday.   ⋯
//   Dec 11   Order placed, waiting for confirmation.     ⋯
//
// Unlike the rest of the window, these save at once, without Save: each line
// is its own small record, and saving the task never touches them
// (api/projects.js). "⋯" offers Edit and Delete for one line; "Delete all"
// (this task's only, decided) asks first. Words typed but not added yet are
// added with Save (ProjectTaskWindow), so they aren't lost: `text` is kept there.

/**
 * @param {object} props
 * @param {object} props.task the task as the store has it now
 * @param {string} props.text what's typed in the box
 * @param {(text: string) => void} props.onText
 * @param {(open: boolean) => void} props.onAsking the "Delete all" question opened or
 *   closed (the window leaves Escape to it meanwhile)
 */
export default function ProjectTaskUpdates({ task, text, onText, onAsking }) {
    const dispatch = useDispatch();
    const updates = task.updates || [];
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const [more, setMore] = useState(null);         // the update whose Edit / Delete show
    const [editing, setEditing] = useState(null);   // { id, text }
    const [asking, setAsking] = useState(false);
    const ask = (open) => { setAsking(open); onAsking(open); };

    /** Save one change; true when it worked. */
    const run = async (action) => {
        if (busy) return false;
        setBusy(true);
        setError('');
        try {
            await dispatch(action);
            return true;
        } catch (err) {
            setError(err.message);
            return false;
        } finally {
            setBusy(false);
        }
    };
    const add = async () => { if (text.trim() && await run(addTaskUpdate(task, text.trim()))) onText(''); };
    const saveEdit = async () => {
        if (editing.text.trim() && await run(editTaskUpdate(task, editing.id, editing.text.trim()))) setEditing(null);
    };
    const removeOne = async (id) => { if (await run(deleteTaskUpdates(task, [id]))) setMore(null); };
    const removeAll = () => { ask(false); run(deleteTaskUpdates(task, updates.map((u) => u.id))); };
    // This sits inside the window's form: Enter here adds the line instead of saving the task.
    const onEnter = (action) => (e) => { if (e.key === 'Enter') { e.preventDefault(); action(); } };

    return (
        <div className="pup">
            <div className="pup__head">
                <span className="pup__title">Updates</span>
                {updates.length > 1 && (
                    <button type="button" className="pup__link" disabled={busy} onClick={() => ask(true)}>Delete all</button>
                )}
            </div>
            <div className="pup__add">
                <input className="ptw__input ptw__input--wide" value={text} maxLength={500} aria-label="New update"
                    placeholder="What’s happening with this task?" onChange={(e) => onText(e.target.value)} onKeyDown={onEnter(add)} />
                <button type="button" className="cb-btn cb-btn--ghost" disabled={busy || !text.trim()} onClick={add}>Add</button>
            </div>
            {error && <div className="cb-sheet__error" role="alert">{error}</div>}
            {updates.length > 0 && (
                <ul className="pup__list">
                    {updates.map((u) => (
                        <li key={u.id} className="pup__item">
                            <span className="pup__date">{shortDate(u.date)}</span>
                            {editing && editing.id === u.id ? (
                                <>
                                    <input autoFocus className="ptw__input ptw__input--wide" value={editing.text} maxLength={500} aria-label="Edit update"
                                        onChange={(e) => setEditing({ id: u.id, text: e.target.value })}
                                        onKeyDown={(e) => {
                                            if (e.key === 'Escape') { e.stopPropagation(); setEditing(null); } else onEnter(saveEdit)(e);
                                        }} />
                                    <button type="button" className="pup__link pup__link--go" disabled={busy || !editing.text.trim()} onClick={saveEdit}>Save</button>
                                    <button type="button" className="pup__link" onClick={() => setEditing(null)}>Cancel</button>
                                </>
                            ) : (
                                <>
                                    <span className="pup__text">{u.text}</span>
                                    {more === u.id ? (
                                        <>
                                            <button type="button" className="pup__link pup__link--go" onClick={() => { setMore(null); setEditing({ id: u.id, text: u.text }); }}>Edit</button>
                                            <button type="button" className="pup__link pup__link--danger" disabled={busy} onClick={() => removeOne(u.id)}>Delete</button>
                                        </>
                                    ) : (
                                        <button type="button" className="pup__dots" aria-label={`Edit or delete the update of ${shortDate(u.date)}`}
                                            onClick={() => setMore(u.id)}>⋯</button>
                                    )}
                                </>
                            )}
                        </li>
                    ))}
                </ul>
            )}
            <ConfirmDialog open={asking} tone="danger" confirmLabel="Delete all"
                title={`Delete all ${updates.length} updates on “${task.name}”?`} message="This can’t be undone."
                onConfirm={removeAll} onCancel={() => ask(false)} />
        </div>
    );
}
