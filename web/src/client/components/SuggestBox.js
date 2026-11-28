import React, { useState } from 'react';

// A text box that suggests earlier entries as you type (the Properties
// popup's key and value boxes, NotePropertiesPopup). You can pick one of
// them or keep what you typed: the list ends with "+ New …" when what you
// typed isn't one of them.
//
// Keyboard: ↓/↑ move through the list, Enter picks, Escape closes the list
// (a second Escape is left to the popup, which closes).

/**
 * @param {object} props
 * @param {string} props.value
 * @param {(text: string) => void} props.onChange
 * @param {Array<{label: string, count: number}>} props.options earlier
 *   entries, most used first
 * @param {string} props.placeholder
 * @param {string} props.newLabel what a new entry is called ("key", "value")
 * @param {boolean} [props.autoFocus]
 * @param {string} [props.ariaLabel]
 * @param {boolean} [props.invalid]
 */
export default function SuggestBox({ value, onChange, options, placeholder, newLabel, autoFocus, ariaLabel, invalid }) {
    const [open, setOpen] = useState(false);
    const [active, setActive] = useState(0);
    const typed = value.trim().toLowerCase();
    const shown = options
        .filter((o) => !typed || o.label.toLowerCase().includes(typed))
        .slice(0, 8);
    const exact = options.some((o) => o.label.toLowerCase() === typed);
    const rows = [...shown.map((o) => ({ ...o, kind: 'pick' })),
        ...(typed && !exact ? [{ label: value.trim(), kind: 'new' }] : [])];

    const pick = (row) => { onChange(row.label); setOpen(false); };
    const onKeyDown = (e) => {
        if (!open && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) { setOpen(true); setActive(0); e.preventDefault(); return; }
        if (!open) return;
        if (e.key === 'ArrowDown') { setActive((i) => Math.min(i + 1, rows.length - 1)); e.preventDefault(); }
        else if (e.key === 'ArrowUp') { setActive((i) => Math.max(i - 1, 0)); e.preventDefault(); }
        else if (e.key === 'Enter' && rows[active]) { pick(rows[active]); e.preventDefault(); }
        else if (e.key === 'Escape') { setOpen(false); e.stopPropagation(); e.nativeEvent.stopImmediatePropagation(); }
    };

    return (
        <div className="suggest">
            <input type="text" className={`suggest__input${invalid ? ' is-invalid' : ''}`} value={value} placeholder={placeholder}
                aria-label={ariaLabel || placeholder} autoFocus={autoFocus} autoComplete="off" spellCheck={false}
                role="combobox" aria-expanded={open && rows.length > 0} aria-autocomplete="list"
                onChange={(e) => { onChange(e.target.value); setOpen(true); setActive(0); }}
                onFocus={() => { setOpen(true); setActive(0); }}
                onBlur={() => setOpen(false)}
                onKeyDown={onKeyDown} />
            {open && rows.length > 0 && (
                <div className="suggest__list" role="listbox">
                    {rows.map((row, i) => (
                        <div key={`${row.kind}:${row.label}`} role="option" aria-selected={i === active}
                            className={`suggest__item${i === active ? ' is-active' : ''}${row.kind === 'new' ? ' suggest__item--new' : ''}`}
                            // mousedown, not click: picks before the box loses focus
                            onMouseDown={(e) => { e.preventDefault(); pick(row); }}
                            onMouseEnter={() => setActive(i)}>
                            {row.kind === 'new' ? <span>＋ New {newLabel} “{row.label}”</span> : (
                                <>
                                    <span className="suggest__label">{row.label}</span>
                                    <span className="suggest__count">{row.count} {row.count === 1 ? 'note' : 'notes'}</span>
                                </>
                            )}
                        </div>
                    ))}
                </div>
            )}
        </div>
    );
}
