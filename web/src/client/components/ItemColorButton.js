import React, { useEffect, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { fetchItemColors, saveItemColors } from '../actions';
import { ITEM_COLORS, colorOf } from '../utils/itemColors';
import NoteChangeToast from './NoteChangeToast';

// "● Color": give notes/words one of five pale colours, or none
// (utils/itemColors.js). On a note's or word's toolbar (`items` = that one
// item; the dot shows its colour) and in Select mode for the ticked items.
// Saved straight away, the same in every notebook.
// `say`: a failure is said in a message too, for phones, where the button is
// in a note's ⋯ sheet, closed by then (NoteMoreMenu.js).
export default function ItemColorButton({ items, label = 'Color', className = 'cb-btn cb-btn--ghost', say = false }) {
    const dispatch = useDispatch();
    const colors = useSelector((state) => state.itemColors);
    const [open, setOpen] = useState(false);
    const [failed, setFailed] = useState(false);

    useEffect(() => { if (colors == null) dispatch(fetchItemColors()); }, []);

    const current = items.length === 1 ? colorOf(colors, items[0]) : null;
    const pick = (key) => {
        setOpen(false);
        setFailed(false);
        dispatch(saveItemColors(items, key)).catch(() => {
            setFailed(true);
            if (say) setTimeout(() => setFailed(false), 4000);
        });
    };

    return (
        <span className="item-color">
            <button type="button" className={`${className} item-color__btn`} disabled={!items.length}
                aria-haspopup="menu" aria-expanded={open} title="Give a colour"
                onClick={() => setOpen((v) => !v)}>
                <span className={`item-color__dot${current ? '' : ' item-color__dot--none'}`} aria-hidden="true"
                    style={current ? { background: current.ink } : undefined} />
                {failed ? 'Couldn’t save' : label}
                <i className="angle down icon card-tool__icon" aria-hidden="true"></i>
            </button>
            {say && failed && <NoteChangeToast note={{ toast: { text: 'Couldn’t save the color. Check your connection.' } }} />}
            {open && (
                <>
                    <div className="cb-menu__backdrop" onMouseDown={() => setOpen(false)} />
                    <div className="cb-menu__list item-color__menu" role="menu">
                        <button type="button" role="menuitemradio" aria-checked={!current} onClick={() => pick(null)}>
                            <span className="item-color__swatch item-color__swatch--none" aria-hidden="true" />
                            No color
                            {items.length === 1 && !current && <span className="item-color__check">✓</span>}
                        </button>
                        {ITEM_COLORS.map((c) => (
                            <button type="button" key={c.key} role="menuitemradio"
                                aria-checked={!!current && current.key === c.key} onClick={() => pick(c.key)}>
                                <span className="item-color__swatch" aria-hidden="true"
                                    style={{ background: c.tint, borderColor: c.ink }} />
                                {c.label}
                                {current && current.key === c.key && <span className="item-color__check">✓</span>}
                            </button>
                        ))}
                    </div>
                </>
            )}
        </span>
    );
}
