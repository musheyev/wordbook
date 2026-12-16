import React, { useEffect, useRef, useState } from 'react';
import ConfirmDialog from './ConfirmDialog';
import { shortDate } from './ProjectGantt';

// A project's saved plan: every task's dates on the day it was saved, to see
// how far things have moved since (one plan per project, decided).
//
//   No plan yet:  [Save plan]
//   With one:     [Plan of Dec 1 ▾]
//                   ✓ Compare with this plan     (grey bars, the Slip column)
//                   Save today's dates as the plan   (asks first: it replaces this one)
//                   Delete saved plan                (asks first)
//
// Saving or deleting a plan never changes a task.

/**
 * @param {object} props
 * @param {{date: string, tasks: object}|null} props.plan
 * @param {boolean} props.comparing
 * @param {() => void} props.onCompare turn comparing on or off
 * @param {() => void} props.onSave
 * @param {() => void} props.onDelete
 */
export default function ProjectPlanMenu({ plan, comparing, onCompare, onSave, onDelete }) {
    const [open, setOpen] = useState(false);
    const [asking, setAsking] = useState(null);     // 'save' | 'delete' | null
    const wrapRef = useRef(null);
    useEffect(() => {
        if (!open) return undefined;
        const close = (e) => { if (wrapRef.current && !wrapRef.current.contains(e.target)) setOpen(false); };
        const onKey = (e) => { if (e.key === 'Escape') setOpen(false); };
        window.addEventListener('pointerdown', close);
        window.addEventListener('keydown', onKey);
        return () => { window.removeEventListener('pointerdown', close); window.removeEventListener('keydown', onKey); };
    }, [open]);

    if (!plan) {
        return (
            <button type="button" className="cb-btn cb-btn--ghost" onClick={onSave}
                title="Keep every task’s dates as they are today, to compare with later">
                <i className="history icon" aria-hidden="true"></i>Save plan
            </button>
        );
    }
    const day = shortDate(plan.date);
    const choose = (action) => () => { setOpen(false); action(); };
    return (
        <span className="pexport" ref={wrapRef}>
            <button type="button" className={`cb-btn cb-btn--ghost${comparing ? ' projects-page__on' : ''}`} aria-haspopup="menu" aria-expanded={open}
                onClick={() => setOpen(!open)}>
                <i className="history icon" aria-hidden="true"></i>Plan of {day}
                <i className="caret down icon pexport__caret" aria-hidden="true"></i>
            </button>
            {open && (
                <span className="pexport__menu" role="menu">
                    <button type="button" role="menuitemcheckbox" aria-checked={comparing} onClick={choose(onCompare)}>
                        <i className={`${comparing ? 'check square outline' : 'square outline'} icon`} aria-hidden="true"></i>
                        <span>Compare with this plan<small>Grey bars, and how far each task has slipped</small></span>
                    </button>
                    <button type="button" role="menuitem" onClick={choose(() => setAsking('save'))}>
                        <i className="save outline icon" aria-hidden="true"></i>
                        <span>Save today’s dates as the plan<small>Replaces the plan of {day}</small></span>
                    </button>
                    <button type="button" role="menuitem" onClick={choose(() => setAsking('delete'))}>
                        <i className="trash alternate outline icon" aria-hidden="true"></i>
                        <span>Delete saved plan</span>
                    </button>
                </span>
            )}
            <ConfirmDialog open={asking === 'save'} confirmLabel="Replace plan" title={`Replace the plan of ${day}?`}
                message="Today’s dates become the plan. The old plan’s dates can’t be brought back."
                onConfirm={() => { setAsking(null); onSave(); }} onCancel={() => setAsking(null)} />
            <ConfirmDialog open={asking === 'delete'} tone="danger" confirmLabel="Delete plan" title={`Delete the plan of ${day}?`}
                message="Your tasks and their dates stay as they are. The plan’s dates can’t be brought back."
                onConfirm={() => { setAsking(null); onDelete(); }} onCancel={() => setAsking(null)} />
        </span>
    );
}
