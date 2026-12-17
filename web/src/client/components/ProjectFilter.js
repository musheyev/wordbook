import React, { useEffect, useRef, useState } from 'react';
import { SHOW_CHOICES, TYPE_CHOICES, WHEN_CHOICES, NOBODY, NO_FILTER, filterCount, markWords } from '../utils/projectFilter';

// The Find box, the Filter menu and the chips for the filters that are on,
// on the line under a project's title (pages/ProjectsPage.js, and a project
// file opened read-only). What they do is in utils/projectFilter.js.
//
//   [🔍 Find tasks      ✕] [Filter (2) ▾]  Sam ✕  Late ✕   3 of 12 shown
//
//   Filter ▾
//     ☑ Hide done                (remembered for this project)
//     Who    [Rudy] [Sam] [Nobody]
//     Show   [Late] [At risk]
//     Type   [Tasks] [Milestones]
//     When   [Any time] [This week] [Next 2 weeks]
//     Several on one line: any of them…               Clear all

/** The Find box. Escape (or ✕) empties it. */
export function ProjectFind({ value, onChange }) {
    return (
        <span className="pfind">
            <i className="search icon" aria-hidden="true"></i>
            <input type="search" placeholder="Find tasks" aria-label="Find tasks" value={value}
                onChange={(e) => onChange(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Escape' && value) { e.preventDefault(); onChange(''); } }} />
            {value && (
                <button type="button" className="pfind__clear" aria-label="Clear the search" onClick={() => onChange('')}>
                    <i className="close icon" aria-hidden="true"></i>
                </button>
            )}
        </span>
    );
}

const whoLabel = (who) => (who === NOBODY ? 'Nobody' : who);

/**
 * The Filter button and its menu.
 *
 * @param {object} props
 * @param {object} props.filter the filters (utils/projectFilter.js)
 * @param {(next: object) => void} props.onChange
 * @param {string[]} props.people the names on this page's tasks, for Who
 * @param {boolean} props.hideDone
 * @param {(on: boolean) => void} props.onHideDone
 * @param {boolean} [props.remembered] Hide done is kept for next time (not for an opened file)
 */
export function ProjectFilterMenu({ filter, onChange, people, hideDone, onHideDone, remembered = true }) {
    const [open, setOpen] = useState(false);
    const wrapRef = useRef(null);
    useEffect(() => {
        if (!open) return undefined;
        const close = (e) => { if (wrapRef.current && !wrapRef.current.contains(e.target)) setOpen(false); };
        const onKey = (e) => { if (e.key === 'Escape') setOpen(false); };
        window.addEventListener('pointerdown', close);
        window.addEventListener('keydown', onKey);
        return () => { window.removeEventListener('pointerdown', close); window.removeEventListener('keydown', onKey); };
    }, [open]);

    const count = filterCount(filter) + (hideDone ? 1 : 0);
    const flip = (key, value) => onChange({
        ...filter, [key]: filter[key].includes(value) ? filter[key].filter((v) => v !== value) : [...filter[key], value],
    });
    const line = (label, key, choices) => (
        <>
            <span className="pfilter__label">{label}</span>
            <span className="pfilter__opts">
                {choices.map((c) => (
                    <button key={c.key} type="button" className="pfilter__opt" aria-pressed={filter[key].includes(c.key)}
                        onClick={() => flip(key, c.key)}>{c.label}</button>
                ))}
            </span>
        </>
    );
    return (
        <span className="pexport" ref={wrapRef}>
            <button type="button" className={`cb-btn cb-btn--ghost${count ? ' projects-page__on' : ''}`} aria-haspopup="dialog" aria-expanded={open}
                onClick={() => setOpen(!open)}>
                <i className="filter icon" aria-hidden="true"></i>Filter{count ? ` (${count})` : ''}
                <i className="caret down icon pexport__caret" aria-hidden="true"></i>
            </button>
            {open && (
                <span className="pexport__menu pfilter" role="dialog" aria-label="Filter tasks">
                    <label className="pfilter__hide">
                        <input type="checkbox" checked={hideDone} onChange={(e) => onHideDone(e.target.checked)} />
                        <span>Hide done<small>Done tasks and reached milestones.{remembered ? ' Remembered for this page.' : ''}</small></span>
                    </label>
                    <span className="pfilter__grid">
                        {line('Who', 'who', [...people.map((p) => ({ key: p, label: p })), { key: NOBODY, label: 'Nobody' }])}
                        {line('Show', 'show', SHOW_CHOICES)}
                        {line('Type', 'type', TYPE_CHOICES)}
                        <span className="pfilter__label">When</span>
                        <span className="pfilter__opts">
                            {WHEN_CHOICES.map((c) => (
                                <button key={c.key} type="button" className="pfilter__opt" aria-pressed={filter.when === c.key}
                                    onClick={() => onChange({ ...filter, when: c.key })}>{c.label}</button>
                            ))}
                        </span>
                    </span>
                    <span className="pfilter__foot">
                        <span>Several on one line: any of them. Different lines: all.</span>
                        {filterCount(filter) > 0 && (
                            <button type="button" className="projects-page__link" onClick={() => onChange({ ...NO_FILTER, find: filter.find })}>Clear all</button>
                        )}
                    </span>
                </span>
            )}
        </span>
    );
}

/** A chip for each filter that's on; ✕ turns that one off. */
export function FilterChips({ filter, onChange }) {
    const chips = [
        ...filter.who.map((v) => ({ key: 'who', value: v, label: whoLabel(v) })),
        ...filter.show.map((v) => ({ key: 'show', value: v, label: SHOW_CHOICES.find((c) => c.key === v).label })),
        ...filter.type.map((v) => ({ key: 'type', value: v, label: TYPE_CHOICES.find((c) => c.key === v).label })),
    ];
    if (filter.when !== 'any') chips.push({ key: 'when', label: WHEN_CHOICES.find((c) => c.key === filter.when).label });
    if (!chips.length) return null;
    const drop = (chip) => onChange(chip.key === 'when'
        ? { ...filter, when: 'any' }
        : { ...filter, [chip.key]: filter[chip.key].filter((v) => v !== chip.value) });
    return chips.map((chip) => (
        <button key={`${chip.key}:${chip.value}`} type="button" className="pfilter__chip" onClick={() => drop(chip)}
            aria-label={`Stop filtering by ${chip.label}`}>
            {chip.label}<i className="close icon" aria-hidden="true"></i>
        </button>
    ));
}

/** Text with the words found marked (the task's name on the chart). */
export function Marked({ text, words }) {
    if (!words || !words.length) return text;
    return markWords(text, words).map((p, i) => (p.hit ? <mark key={i} className="pfind__mark">{p.text}</mark> : p.text));
}

const HINT_WORDS = { group: 'group', project: 'project', update: 'update', note: 'note' };

/** Where a match is when it isn't on the row: "update: waiting on the supplier". */
export function FoundHint({ hint, words }) {
    if (!hint) return null;
    return (
        <span className="pfind__hint" title={`${HINT_WORDS[hint.kind]}: ${hint.text}`}>
            {HINT_WORDS[hint.kind]}: “<Marked text={hint.text} words={words} />”
        </span>
    );
}
