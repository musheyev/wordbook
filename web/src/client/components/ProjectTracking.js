import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { PROGRESS_CHOICES, percentOf, progressLabel, lateLabel, slipDays, slipLabel } from '../utils/projectTracking';

// The small pieces that show how a project is going, used by the chart
// (ProjectGantt), the projects page, a project file and the task window:
//
//   TrackChips    "2 late" in red, "1 at risk" in amber (a group, a project)
//   TaskChip      the same for one task: "2 days late" or "at risk"
//   PercentBar    a short bar and "45%"
//   ProgressCell  a task's per cent in the table; click it to pick another
//   SlipText      "+1 day" in red, "−1 day" in green, "on plan", or "new"
//   UpdateCell    a task's latest update; point at it for the last three
//
// The sums are in utils/projectTracking.js.
//
// The per cent menu and the updates card open over the chart. The chart
// scrolls inside its own box, which would cut them off, so they're drawn
// into <body> (a React "portal") and placed next to what was clicked.

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** "2026-12-15" → "Dec 15" */
const dayLabel = (date) => `${MONTHS[Number(date.slice(5, 7)) - 1]} ${Number(date.slice(8))}`;

export function TrackChips({ late, risk }) {
    return (
        <>
            {late > 0 && <span className="ptrack ptrack--late" title={`${late} ${late === 1 ? 'task is' : 'tasks are'} past the last day and not done`}>{late} late</span>}
            {risk > 0 && <span className="ptrack ptrack--risk" title={`${risk} ${risk === 1 ? 'task waits' : 'tasks wait'} for a late task`}>{risk} at risk</span>}
        </>
    );
}

/** @param {{lateDays?: number, risk: boolean}} props `lateDays`: workdays late, or nothing */
export function TaskChip({ lateDays, risk }) {
    if (lateDays) return <span className="ptrack ptrack--late">{lateLabel(lateDays)}</span>;
    if (risk) return <span className="ptrack ptrack--risk" title="It waits for a late task">at risk</span>;
    return null;
}

export function PercentBar({ percent }) {
    if (percent == null) return null;
    return (
        <span className="ppercent" title={`${percent}% of the work is done (longer tasks count more)`}>
            <span className="ppercent__bar" aria-hidden="true"><span style={{ width: `${percent}%` }} /></span>
            {percent}%
        </span>
    );
}

/**
 * Where to draw a box of this size next to `anchor`: below it, or above when
 * there's no room below; never past the window's right edge.
 */
function placeNear(anchor, box) {
    const a = anchor.getBoundingClientRect();
    const below = a.bottom + 4 + box.offsetHeight <= window.innerHeight - 8;
    return {
        top: Math.max(8, below ? a.bottom + 4 : a.top - 4 - box.offsetHeight),
        left: Math.max(8, Math.min(a.left, window.innerWidth - box.offsetWidth - 8)),
    };
}

/** A box drawn over the page next to `anchor` (an element). `onClose`: the page scrolled or was resized. */
function Floating({ anchor, className, children, onClose, ...rest }) {
    const boxRef = useRef(null);
    const [at, setAt] = useState({ top: -9999, left: -9999 });
    // Measured once it's drawn, then put in place before anyone sees it.
    useLayoutEffect(() => { setAt(placeNear(anchor, boxRef.current)); }, [anchor]);
    useEffect(() => {
        // `true`: scrolling inside the chart's box counts too.
        window.addEventListener('scroll', onClose, true);
        window.addEventListener('resize', onClose);
        return () => { window.removeEventListener('scroll', onClose, true); window.removeEventListener('resize', onClose); };
    }, [onClose]);
    return createPortal(<div ref={boxRef} className={className} style={at} {...rest}>{children}</div>, document.body);
}

/**
 * A task's per cent. With `onPick`, it's a button that opens the choices:
 * Not started, 25%, 50%, 75%, Done (the same as ticking the task's circle).
 * A milestone's are Not reached and Reached.
 *
 * @param {{task: object, onPick?: (percent: number) => void}} props
 */
export function ProgressCell({ task, onPick }) {
    const [open, setOpen] = useState(false);
    const buttonRef = useRef(null);
    const percent = percentOf(task);
    const close = useRef(() => setOpen(false)).current;
    useEffect(() => {
        if (!open) return undefined;
        const onDown = (e) => { if (!e.target.closest || !e.target.closest('.ppick, .pg__pct')) setOpen(false); };
        // Caught on the way down, so Escape closes only this, not a task window behind it.
        const onKey = (e) => {
            if (e.key !== 'Escape') return;
            e.stopPropagation();
            setOpen(false);
            if (buttonRef.current) buttonRef.current.focus();
        };
        window.addEventListener('pointerdown', onDown);
        window.addEventListener('keydown', onKey, true);
        return () => { window.removeEventListener('pointerdown', onDown); window.removeEventListener('keydown', onKey, true); };
    }, [open]);
    // A milestone is reached or not: nothing in between.
    const words = (p) => (!task.milestone ? progressLabel(p) : p >= 100 ? 'Reached' : 'Not reached');
    const label = task.milestone ? (percent >= 100 ? 'Reached' : '–') : percent >= 100 ? 'Done' : `${percent}%`;
    if (!onPick) return <span className="pg__pcttext">{label}</span>;
    return (
        <>
            <button ref={buttonRef} type="button" className="pg__pct" aria-haspopup="menu" aria-expanded={open}
                aria-label={`Progress of ${task.name}: ${words(percent)}`} onClick={() => setOpen(!open)}>
                {label}<i className="caret down icon" aria-hidden="true"></i>
            </button>
            {open && (
                <Floating anchor={buttonRef.current} className="ppick" role="menu" aria-label={`Progress of ${task.name}`} onClose={close}>
                    {(task.milestone ? [0, 100] : [...PROGRESS_CHOICES, 100]).map((p) => (
                        <button key={p} type="button" role="menuitemradio" aria-checked={p === percent}
                            onClick={() => { setOpen(false); if (p !== percent) onPick(p); }}>
                            <ProgressPie percent={p} />{words(p)}
                        </button>
                    ))}
                </Floating>
            )}
        </>
    );
}

/** A small circle filled like a pie; green with a ✓ when done. */
export function ProgressPie({ percent }) {
    return (
        <span className={`ppie${percent >= 100 ? ' is-done' : ''}`} style={{ '--pct': `${percent}%` }} aria-hidden="true">
            {percent >= 100 ? '✓' : ''}
        </span>
    );
}

/**
 * @param {object} props
 * @param {{start, end}|undefined} props.planned the task's dates in the saved plan; none = added since
 * @param {{start, end}} props.dates its dates now
 */
export function SlipText({ planned, dates, holidays }) {
    if (!dates) return null;
    if (!planned) return <span className="ptrack ptrack--new" title="Added after the plan was saved">new</span>;
    const range = planned.start === planned.end ? dayLabel(planned.end) : `${dayLabel(planned.start)} – ${dayLabel(planned.end)}`;
    return <SlipDays days={slipDays(planned.end, dates.end, holidays)} title={`In the plan: ${range}`} />;
}

export function SlipDays({ days, title }) {
    return <span className={`pslip${days > 0 ? ' pslip--later' : days < 0 ? ' pslip--earlier' : ''}`} title={title}>{slipLabel(days)}</span>;
}

/** The last three updates, newest first. */
const SHOWN = 3;

/**
 * A task's latest update, cut to fit. Pointing at it (or reaching it with
 * Tab) shows the last three in full; clicking opens the task.
 */
export function UpdateCell({ task, onOpen }) {
    const updates = task.updates || [];
    const [open, setOpen] = useState(false);
    const buttonRef = useRef(null);
    // A moment's wait each way: the card doesn't flash up as the pointer
    // passes by, and there's time to move onto it.
    const timer = useRef(null);
    const later = (value, ms) => { clearTimeout(timer.current); timer.current = setTimeout(() => setOpen(value), ms); };
    const close = useRef(() => setOpen(false)).current;
    useEffect(() => () => clearTimeout(timer.current), []);
    if (!updates.length) return null;
    const hover = { onMouseEnter: () => later(true, 250), onMouseLeave: () => later(false, 200) };
    const more = updates.length - SHOWN;
    const show = () => { clearTimeout(timer.current); setOpen(false); onOpen(); };
    return (
        <>
            <button ref={buttonRef} type="button" className="pg__update" onClick={show}
                onFocus={() => later(true, 0)} onBlur={() => later(false, 100)} {...hover}>
                <span className="pg__updatedate">{dayLabel(updates[0].date)} ·</span> {updates[0].text}
            </button>
            {open && (
                <Floating anchor={buttonRef.current} className="pupcard" onClose={close} {...hover}>
                    <b className="pupcard__title">{task.name}</b>
                    {updates.slice(0, SHOWN).map((u) => (
                        <div key={u.id} className="pupcard__item"><small>{dayLabel(u.date)}</small>{u.text}</div>
                    ))}
                    {/* Out of the Tab order: Enter on the cell does the same. */}
                    <button type="button" className="projects-page__link" tabIndex={-1} onClick={show}>
                        Open task{more > 0 ? ` · ${more} earlier ${more === 1 ? 'update' : 'updates'}` : ''}
                    </button>
                </Floating>
            )}
        </>
    );
}
