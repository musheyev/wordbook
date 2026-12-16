import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useDispatch } from 'react-redux';
import { useNavigate } from 'react-router-dom';
import { saveTask, deleteTask, addTaskUpdate, openNoteWindow } from '../actions';
import {
    schedule, movesWith, makesLoop, startsAfterDeleting, todayDate, amountOf, daysFrom, HOURS_A_DAY,
    toDay, fromDay, nextWorkday, holidaySet,
} from '../utils/projectSchedule';
import { noteLinkHref } from '../utils/noteLinks';
import { Person, personColor, shortDate } from './ProjectGantt';
import NoteLinkPicker from './NoteLinkPicker';
import ConfirmDialog from './ConfirmDialog';
import ColorSwatches from './ColorSwatches';
import ProjectTaskUpdates from './ProjectTaskUpdates';
import { PROGRESS_CHOICES, percentOf, progressLabel } from '../utils/projectTracking';

// A task's window in My Projects, opened by clicking a task or its bar, or
// by "+ Task". It looks like a note window and sits at the bottom right.
//
//   Order cabinets                       Kitchen remodel   ✕
//   ───────────────────────────────────────────────────────
//   Task       [Order cabinets              ]  ← a long name wraps; the box grows
//   Type       [Task|Milestone]
//   Who        [Mi|            ]  ← names used before are offered
//   Waits for  (Pick cabinets ×)  [+ Add ▾]
//   Starts     (●) When Pick cabinets ends · Nov 30
//              ( ) Not before [Dec 10]
//   Takes      [14] [days ▾]   ends Dec 17     ← or [4] [hours ▾]; 8 hours a day
//   Notes      (Cabinet quotes ×)  🔗 Add link
//   Colour     (● Same as group) ● ● ● ● ● ● ● ●
//   Progress   [Not started|25%|50%|75%|✓ Done]
//   Updates    [What's happening…      ] [Add]    ← saved at once (ProjectTaskUpdates)
//   If this changes, Install cabinets and Paint move with it.
//   [Delete task]                          [Cancel] [Save]
//
// A milestone (decided) is a moment, like "Handover": a date and no length.
// Its window has no Takes, "Starts" is called "Date", and Progress is only
// Not reached or Reached. Turned back into a task, it has the length it had.
//
// Nothing but the updates is saved until Save. "Starts" is a date for a task that waits for
// nothing. One that waits starts when the last thing it waits for ends
// (utils/projectSchedule.js), or, with "Not before", on the later of that
// and its own date. Removing the last "waits for" keeps the start it had.

/**
 * @param {object} props
 * @param {{projectId: string, task: object|null}} props.target the task to
 *   edit, or task null for a new one in that project
 * @param {Array<{id, name}>} props.projects for choosing the project of a new
 *   task (on "All projects")
 * @param {Array} props.allTasks every task (for the names offered under Who)
 * @param {Array<{date, name}>} [props.holidays] skipped like weekends in the dates shown
 * @param {boolean} [props.chooseProject] a new task can go in any project
 * @param {(projectId, task) => {hex: string, label: string}} [props.autoColor] what the
 *   task looks like with no colour of its own (its group's or its project's)
 *   (on "All projects"); on a project's own page it goes in that one
 * @param {() => void} props.onClose
 */
export default function ProjectTaskWindow({ target, projects, allTasks, chooseProject = false, holidays = [], autoColor, onClose }) {
    const dispatch = useDispatch();
    const navigate = useNavigate();
    const isNew = !target.task;
    const [projectId, setProjectId] = useState(target.projectId);
    const [draft, setDraft] = useState(() => (target.task
        ? {
            ...target.task, after: [...(target.task.after || [])], notes: [...(target.task.notes || [])],
            // "Takes" as typed: `amount` in `unit` (4 hours), turned into workdays on Save.
            unit: target.task.unit || 'days', amount: amountOf(target.task),
        }
        : { name: '', amount: 1, unit: 'days', after: [], start: todayDate(), who: '', notes: [], color: null, milestone: false }));
    const [error, setError] = useState('');
    const [saving, setSaving] = useState(false);
    const [picking, setPicking] = useState(false);
    const [confirmingDelete, setConfirmingDelete] = useState(false);
    const [askingUpdates, setAskingUpdates] = useState(false);      // "Delete all updates?" is open
    const [updateText, setUpdateText] = useState('');               // typed, not added yet
    // The task as the store has it now: its updates change while the window is open.
    const stored = isNew ? null : allTasks.find((t) => t.id === target.task.id) || target.task;
    const nameRef = useRef(null);

    useEffect(() => { if (isNew && nameRef.current) nameRef.current.focus(); }, [isNew]);

    // Escape closes, unless a picker or dialog on top is open (it closes first).
    useEffect(() => {
        const onKey = (e) => { if (e.key === 'Escape' && !picking && !confirmingDelete && !askingUpdates) onClose(); };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [onClose, picking, confirmingDelete, askingUpdates]);

    const project = projects.find((p) => p.id === projectId);
    const others = allTasks.filter((t) => t.projectId === projectId && t.id !== draft.id);
    const selfId = draft.id || '(new)';
    // The project as it would be with this draft saved: for the dates shown here.
    // Its length in workdays, while it's being typed (a blank box counts as 1 day for the dates).
    const typedDays = daysFrom(draft.amount, draft.unit);
    const draftDays = typedDays > 0 ? typedDays : 1;
    const withDraft = useMemo(() => [...others, { ...draft, days: draftDays, id: selfId }], [others, draft, draftDays, selfId]);
    const placed = useMemo(() => schedule(withDraft, { holidays }), [withDraft, holidays]);
    const mine = placed.get(selfId);
    // When it would start with no "not before" date: for the first choice under Starts.
    const plain = useMemo(
        () => (draft.after.length && draft.start ? schedule(withDraft.map((t) => (t.id === selfId ? { ...t, start: null } : t)), { holidays }).get(selfId) : mine),
        [withDraft, selfId, holidays, draft.after.length, draft.start, mine],
    );
    const nameOf = (id) => (others.find((t) => t.id === id) || {}).name || '';
    /** "Order cabinets ends" / "Handover is reached" */
    const endOf = (id) => {
        const t = others.find((o) => o.id === id);
        return t ? `${t.name} ${t.milestone ? 'is reached' : 'ends'}` : 'it ends';
    };
    const milestone = !!draft.milestone;
    const kind = milestone ? 'milestone' : 'task';
    const set = (fields) => setDraft((d) => ({ ...d, ...fields }));

    // "Waits for": tasks of this project not chosen yet that wouldn't make a loop.
    const canWaitFor = others.filter((t) => !draft.after.includes(t.id) && !makesLoop(withDraft, selfId, [...draft.after, t.id]));
    const addAfter = (id) => { if (id) set({ after: [...draft.after, id], start: null }); };
    const removeAfter = (id) => {
        const after = draft.after.filter((x) => x !== id);
        // Waiting for nothing now: it keeps the start it has.
        set(after.length ? { after } : { after, start: mine ? mine.start : todayDate() });
    };

    const lastBefore = draft.after.length && mine
        ? draft.after.map((id) => ({ id, end: (placed.get(id) || {}).end || '' })).sort((a, b) => b.end.localeCompare(a.end))[0]
        : null;
    // Why a "not before" date isn't the start: what it waits for ends later, or it's a day off.
    const starts = milestone ? 'is' : 'starts';
    const notBeforeNote = (() => {
        // (A task waiting for nothing says when it ends, under Takes; a milestone has no Takes.)
        if ((!draft.after.length && !milestone) || !draft.start || !mine) return '';
        const workday = fromDay(nextWorkday(toDay(draft.start), holidaySet(holidays)));
        if (mine.start > workday) return `${endOf(lastBefore.id)} later, so it ${starts} ${shortDate(mine.start)}.`;
        if (workday !== draft.start) return `That's not a workday, so it ${starts} ${shortDate(mine.start)}.`;
        return '';
    })();
    const moving = draft.id ? movesWith(allTasks.filter((t) => t.projectId === projectId), draft.id).map(nameOf) : [];

    const openNote = (n) => {
        if (n.type === 'card') dispatch(openNoteWindow({ id: n.id, title: n.title }));
        else navigate(noteLinkHref(n.type, n.id));
    };
    const addNote = (item) => {
        setPicking(false);
        if (!draft.notes.some((n) => n.type === item.type && n.id === item.id)) {
            set({ notes: [...draft.notes, { type: item.type, id: item.id, title: item.title }] });
        }
    };

    const save = async () => {
        if (saving) return;
        if (!draft.name.trim()) { setError(`Give the ${kind} a name.`); return; }
        // Half an hour up to 999 days, kept to the nearest half hour (the server does the same).
        let days = Math.round(daysFrom(draft.amount, draft.unit) * HOURS_A_DAY * 2) / (HOURS_A_DAY * 2);
        // A milestone's length isn't used: keep the one it had, for turning it back into a task.
        if (milestone && !(days > 0 && days <= 999)) days = (target.task && target.task.days) || 1;
        if ((draft.amount === '' && !milestone) || !Number.isFinite(days) || days <= 0 || days > 999) {
            setError('A task can take from half an hour to 999 days.');
            return;
        }
        setSaving(true);
        setError('');
        try {
            const { amount, ...task } = draft;
            await dispatch(saveTask(projectId, { ...task, name: draft.name.trim(), days, who: draft.who.trim() }));
            // An update typed but not added yet goes in too, rather than being lost.
            if (stored && updateText.trim()) await dispatch(addTaskUpdate(stored, updateText.trim()));
            onClose();
        } catch (err) {
            setError(err.message);
            setSaving(false);
        }
    };

    const remove = async () => {
        setConfirmingDelete(false);
        setSaving(true);
        try {
            const projectTasks = allTasks.filter((t) => t.projectId === projectId);
            await dispatch(deleteTask(projectId, draft.id, startsAfterDeleting(projectTasks, draft.id, { holidays })));
            onClose();
        } catch (err) {
            setError(err.message);
            setSaving(false);
        }
    };

    const updateCount = stored ? (stored.updates || []).length : 0;
    const updatesNote = updateCount ? `Its ${updateCount === 1 ? 'update is' : `${updateCount} updates are`} deleted too. ` : '';
    const waiting = allTasks.filter((t) => (t.after || []).includes(draft.id)).map((t) => t.name);

    return createPortal(
        <div className="ptw" role="dialog" aria-label={isNew ? `New ${kind}` : `${milestone ? 'Milestone' : 'Task'}: ${draft.name}`}>
            <div className="ptw__head">
                <b className="ptw__title">{isNew ? `New ${kind}` : (target.task.name || 'Task')}</b>
                <span className="ptw__from">{project ? project.name : ''}</span>
                <button type="button" className="ptw__close" aria-label="Close" title="Close" onClick={onClose}>
                    <i className="close icon" aria-hidden="true"></i>
                </button>
            </div>

            <form className="ptw__body" onSubmit={(e) => { e.preventDefault(); save(); }}>
                {isNew && chooseProject && projects.length > 1 && (
                    <label className="ptw__row">
                        <span className="ptw__k">Project</span>
                        <select className="ptw__input" value={projectId}
                            onChange={(e) => { setProjectId(e.target.value); set({ after: [], start: mine ? mine.start : todayDate() }); }}>
                            {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                        </select>
                    </label>
                )}

                <label className="ptw__row ptw__row--top">
                    <span className="ptw__k">Task</span>
                    <NameField inputRef={nameRef} value={draft.name} onChange={(name) => set({ name })} />
                </label>

                <div className="ptw__row">
                    <span className="ptw__k">Type</span>
                    <span className="ptw__progress" role="group" aria-label="Type">
                        <button type="button" aria-pressed={!milestone} onClick={() => set({ milestone: false })}>Task</button>
                        <button type="button" aria-pressed={milestone} onClick={() => set({ milestone: true })}
                            title="A moment with a date and no length, like “Handover”">
                            <i className="ptw__diamond" aria-hidden="true"></i>Milestone
                        </button>
                    </span>
                </div>

                <div className="ptw__row">
                    <span className="ptw__k">Who</span>
                    <WhoField value={draft.who} allTasks={allTasks} onChange={(who) => set({ who })} />
                </div>

                <div className="ptw__row ptw__row--wrap">
                    <span className="ptw__k">Waits for</span>
                    {draft.after.map((id) => (
                        <span key={id} className="ptw__chip">
                            {nameOf(id)}
                            <button type="button" className="ptw__x" aria-label={`Stop waiting for ${nameOf(id)}`} onClick={() => removeAfter(id)}>×</button>
                        </span>
                    ))}
                    {canWaitFor.length > 0 && (
                        <select className="ptw__addsel" value="" aria-label="Add a task this one waits for"
                            onChange={(e) => addAfter(e.target.value)}>
                            <option value="">+ Add</option>
                            {canWaitFor.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                        </select>
                    )}
                    {!draft.after.length && !canWaitFor.length && <span className="ptw__hint">Nothing else in this project yet</span>}
                </div>

                <div className={`ptw__row${draft.after.length ? ' ptw__row--top' : ''}`}>
                    <span className="ptw__k">{milestone ? 'Date' : 'Starts'}</span>
                    {draft.after.length ? (
                        <span className="ptw__starts" role="radiogroup" aria-label={milestone ? 'Date' : 'Starts'}>
                            <label className="ptw__choice">
                                <input type="radio" name="ptw-starts" checked={!draft.start} onChange={() => set({ start: null })}
                                    aria-label={`When ${lastBefore ? endOf(lastBefore.id) : 'it ends'}`} />
                                When {lastBefore ? endOf(lastBefore.id) : 'it ends'}{plain ? ` · ${shortDate(plain.start)}` : ''}
                            </label>
                            <label className="ptw__choice">
                                {/* Picking it starts from that same date, so nothing moves until the date is changed. */}
                                <input type="radio" name="ptw-starts" checked={!!draft.start} aria-label="Not before a date"
                                    onChange={() => set({ start: plain ? plain.start : todayDate() })} />
                                Not before
                                <input type="date" className="ptw__input" value={draft.start || ''} disabled={!draft.start}
                                    aria-label="Not before"
                                    onChange={(e) => { if (e.target.value) set({ start: e.target.value }); }} />
                            </label>
                            {notBeforeNote && <span className="ptw__hint">{notBeforeNote}</span>}
                        </span>
                    ) : (
                        <>
                            <input type="date" className="ptw__input" value={draft.start || ''} required
                                aria-label={milestone ? 'Date' : 'Starts'} onChange={(e) => set({ start: e.target.value })} />
                            {notBeforeNote && <span className="ptw__hint">{notBeforeNote}</span>}
                        </>
                    )}
                </div>

                {!milestone && <div className="ptw__row">
                    <span className="ptw__k">Takes</span>
                    <input type="number" min="0.5" step="any" className="ptw__input ptw__input--days" value={draft.amount}
                        aria-label={`Takes, in ${draft.unit}`}
                        onChange={(e) => set({ amount: e.target.value === '' ? '' : Number(e.target.value) })} />
                    {/* Changing the unit keeps the number: it says what the number means. */}
                    <select className="ptw__input ptw__unit" value={draft.unit} aria-label="Unit"
                        onChange={(e) => set({ unit: e.target.value })}>
                        <option value="days">days</option>
                        <option value="hours">hours</option>
                    </select>
                    <span className="ptw__hint">{mine ? `ends ${shortDate(mine.end)}` : ''}</span>
                </div>}

                <div className="ptw__row ptw__row--wrap">
                    <span className="ptw__k">Notes</span>
                    {draft.notes.map((n) => (
                        <span key={`${n.type}:${n.id}`} className="ptw__chip ptw__chip--note">
                            <button type="button" className="ptw__chiplink" onClick={() => openNote(n)} title="Open">{n.title || n.id}</button>
                            <button type="button" className="ptw__x" aria-label={`Unlink ${n.title || n.id}`}
                                onClick={() => set({ notes: draft.notes.filter((m) => m !== n) })}>×</button>
                        </span>
                    ))}
                    <button type="button" className="ptw__addlink" onClick={() => setPicking(true)}>
                        <i className="linkify icon" aria-hidden="true"></i>Add link
                    </button>
                </div>

                {autoColor && (
                    <div className="ptw__row ptw__row--wrap">
                        <span className="ptw__k">Colour</span>
                        <ColorSwatches value={draft.color || null} auto={autoColor(projectId, target.task)}
                            onChange={(color) => set({ color })} />
                    </div>
                )}

                {/* How far along. Done is kept as the day it was marked; dates don't change
                    (decided). Clicking Done again takes it off and shows the per cent it had. */}
                {!isNew && (
                    <div className="ptw__row ptw__row--wrap">
                        <span className="ptw__k">Progress</span>
                        <span className="ptw__progress" role="group" aria-label="Progress">
                            {milestone && (
                                <button type="button" aria-pressed={!draft.done} onClick={() => set({ done: null })}>Not reached</button>
                            )}
                            {!milestone && PROGRESS_CHOICES.map((p) => (
                                <button key={p} type="button" aria-pressed={percentOf(draft) === p}
                                    onClick={() => set({ progress: p, done: null })}>{progressLabel(p)}</button>
                            ))}
                            <button type="button" className="ptw__progressdone" aria-pressed={!!draft.done}
                                onClick={() => set({ done: draft.done ? null : todayDate() })}>✓ {milestone ? 'Reached' : 'Done'}</button>
                        </span>
                        {draft.done && <span className="ptw__hint">{shortDate(draft.done)}</span>}
                    </div>
                )}

                {stored && <ProjectTaskUpdates task={stored} text={updateText} onText={setUpdateText} onAsking={setAskingUpdates} />}

                {moving.length > 0 && (
                    <div className="ptw__ripple">If this changes, {listNames(moving)} {moving.length === 1 ? 'moves' : 'move'} with it.</div>
                )}
                {error && <div className="cb-sheet__error" role="alert">{error}</div>}

                <div className="ptw__actions">
                    {!isNew && (
                        <button type="button" className="cb-btn cb-btn--ghost ptw__delete" disabled={saving}
                            onClick={() => setConfirmingDelete(true)}>Delete {kind}</button>
                    )}
                    <span className="ptw__spacer" />
                    <button type="button" className="cb-btn cb-btn--ghost" onClick={onClose}>Cancel</button>
                    <button type="submit" className="cb-btn cb-btn--accent" disabled={saving}>{saving ? 'Saving…' : 'Save'}</button>
                </div>
            </form>

            <NoteLinkPicker open={picking} onClose={() => setPicking(false)} onPick={addNote} />
            <ConfirmDialog open={confirmingDelete} tone="danger" confirmLabel="Delete"
                title={`Delete “${draft.name}”?`}
                message={waiting.length === 1
                    ? `${updatesNote}${waiting[0]} will stop waiting for it and keep the date it has now. Linked notes stay as they are.`
                    : waiting.length
                        ? `${updatesNote}${listNames(waiting)} will stop waiting for it and keep the dates they have now. Linked notes stay as they are.`
                        : `${updatesNote}Linked notes stay as they are.`}
                onConfirm={remove} onCancel={() => setConfirmingDelete(false)} />
        </div>,
        document.body,
    );
}

/** "A", "A and B", "A, B and C". */
function listNames(names) {
    if (names.length <= 1) return names.join('');
    return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/**
 * The task's name: one line of text that wraps, so a long one is all visible.
 *
 * An <input> never wraps, so this is a <textarea> made to behave like one:
 * Enter saves, and line breaks in pasted text become spaces (the table, Excel
 * and "Waits for" expect a name with no line breaks of its own).
 *
 * A textarea doesn't grow by itself. After each change its height is cleared,
 * so the browser can measure the text (scrollHeight), then set to that. It's
 * a layout effect, which runs before the screen is painted: no flicker.
 */
function NameField({ inputRef, value, onChange }) {
    useLayoutEffect(() => {
        const fit = () => {
            const box = inputRef.current;
            if (!box) return;
            box.style.height = 'auto';
            // scrollHeight leaves out the border, which the height includes.
            box.style.height = `${box.scrollHeight + box.offsetHeight - box.clientHeight}px`;
        };
        fit();
        window.addEventListener('resize', fit);     // a narrower window wraps sooner
        return () => window.removeEventListener('resize', fit);
    }, [value, inputRef]);

    return (
        <textarea ref={inputRef} className="ptw__input ptw__input--wide ptw__name" rows={1} value={value} maxLength={200}
            placeholder="What needs doing"
            onChange={(e) => onChange(e.target.value.replace(/\s*[\r\n]+\s*/g, ' '))}
            onKeyDown={(e) => {
                // isComposing: Enter is choosing a suggestion (Japanese, Chinese…), not saving.
                if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); e.currentTarget.form.requestSubmit(); }
            }} />
    );
}

/**
 * Who does the task: one name, typed. While typing, names used on other
 * tasks that match are offered; if it's new, "+ Add “…” as a new name". What's
 * typed is kept either way (people are just names, not accounts).
 */
function WhoField({ value, allTasks, onChange }) {
    const [open, setOpen] = useState(false);
    const known = useMemo(() => [...new Set(allTasks.map((t) => (t.who || '').trim()).filter(Boolean))]
        .sort((a, b) => a.localeCompare(b)), [allTasks]);
    const typed = value.trim();
    const matches = typed ? known.filter((n) => n.toLowerCase().includes(typed.toLowerCase())) : known;
    const exact = known.some((n) => n.toLowerCase() === typed.toLowerCase());
    const pick = (name) => { onChange(name); setOpen(false); };

    return (
        <span className="ptw__who">
            {value && exact && <i className="pg-who__dot" style={{ background: personColor(typed) }} aria-hidden="true">{Array.from(typed)[0].toUpperCase()}</i>}
            <input className="ptw__input" value={value} maxLength={80} placeholder="Nobody"
                aria-label="Who does it" autoComplete="off"
                onChange={(e) => { onChange(e.target.value); setOpen(true); }}
                onFocus={() => setOpen(true)}
                onBlur={() => setTimeout(() => setOpen(false), 150)}
                onKeyDown={(e) => { if (e.key === 'Escape' && open) { e.stopPropagation(); setOpen(false); } }} />
            {open && (matches.length > 0 || (typed && !exact)) && (
                <span className="ptw__menu" role="listbox">
                    {matches.filter((n) => n !== typed).slice(0, 8).map((n) => (
                        <button key={n} type="button" role="option" aria-selected="false" className="ptw__menuitem"
                            onMouseDown={(e) => e.preventDefault()} onClick={() => pick(n)}>
                            <Person name={n} />
                        </button>
                    ))}
                    {typed && !exact && (
                        <button type="button" className="ptw__menuitem ptw__menuitem--add"
                            onMouseDown={(e) => e.preventDefault()} onClick={() => pick(typed)}>
                            + Add “{typed}” as a new name
                        </button>
                    )}
                </span>
            )}
        </span>
    );
}
