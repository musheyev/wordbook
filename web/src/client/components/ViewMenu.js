import React, { useEffect, useState } from 'react';
import { NOTEBOOK_VIEWS } from '../utils/notebookViews';

// "View: Cards ⌄" next to Sort on the desktop overview (NotebookOverview):
// a button showing the current view that opens a menu of every view
// (utils/notebookViews.js NOTEBOOK_VIEWS), each with a one-line
// description and a ✓ on the current one. New views only need adding to
// NOTEBOOK_VIEWS; this menu just grows.
//
// It's a menu rather than a two-way switch so it has room for more views.

/**
 * @param {object} props
 * @param {string} props.view the current view's key
 * @param {(view: string) => void} props.onChange
 */
export default function ViewMenu({ view, onChange }) {
    const [open, setOpen] = useState(false);
    const current = NOTEBOOK_VIEWS.find((v) => v.key === view) || NOTEBOOK_VIEWS[0];

    useEffect(() => {
        if (!open) return undefined;
        const onKey = (e) => { if (e.key === 'Escape') setOpen(false); };
        document.addEventListener('keydown', onKey);
        return () => document.removeEventListener('keydown', onKey);
    }, [open]);

    return (
        <div className="nb-view">
            <span className="nb-sort__label" id="nb-view-label">View</span>
            <button type="button" className="nb-view__btn" aria-haspopup="menu" aria-expanded={open}
                aria-labelledby="nb-view-label nb-view-current" onClick={() => setOpen((o) => !o)}>
                <i className={`${current.icon} icon`} aria-hidden="true"></i>
                <span id="nb-view-current">{current.label}</span>
                <i className="chevron down icon nb-view__chev" aria-hidden="true"></i>
            </button>
            {open && (
                <>
                    <div className="cb-menu__backdrop" onMouseDown={() => setOpen(false)} />
                    <div className="cb-menu__list nb-view__menu" role="menu" aria-label="View">
                        <div className="nb-view__head">View</div>
                        {NOTEBOOK_VIEWS.map((v) => (
                            <button key={v.key} type="button" role="menuitemradio" aria-checked={v.key === view}
                                className={`nb-view__item${v.key === view ? ' is-on' : ''}`}
                                onClick={() => { onChange(v.key); setOpen(false); }}>
                                <span className="nb-view__icon" aria-hidden="true"><i className={`${v.icon} icon`}></i></span>
                                <span className="nb-view__text">
                                    <span className="nb-view__name">{v.label}</span>
                                    <span className="nb-view__desc">{v.description}</span>
                                </span>
                                <span className="nb-view__check" aria-hidden="true">
                                    {v.key === view && <i className="check icon"></i>}
                                </span>
                            </button>
                        ))}
                    </div>
                </>
            )}
        </div>
    );
}
