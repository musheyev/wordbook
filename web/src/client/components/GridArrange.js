import React, { useEffect, useState } from 'react';
import SortableList from './SortableList';
import GripIcon from './GripIcon';
import SuggestBox from './SuggestBox';
import { NONE } from '../utils/gridSetup';

// "⇅ Arrange columns and rows" in the Grid view's bar (NotebookGrid): a
// panel with one list per key in use (Columns, Rows). In each:
//   - drag a value by its grip to change the order of the columns or rows
//     (saved as setup.orders[key]; utils/gridSetup.js);
//   - "+ Add column" / "+ Add row" adds a value no note has yet, as an empty
//     lane to drop notes into (it suggests the key's values from your other
//     notes); × takes an empty one away again;
//   - "Show “No value”" shows or hides the lane for notes without the key.
// "No value" always comes last.

/**
 * One key's list.
 * @param {object} props
 * @param {string} props.title "Column order" / "Row order"
 * @param {string} props.keyName the key
 * @param {string[]} props.values the lanes now (from axisValues; may end in NONE)
 * @param {(v: string) => number} props.count notes in a lane
 * @param {string[]} props.suggestions the key's values on your other notes
 * @param {boolean} props.hideNone
 * @param {string} props.addLabel "column" / "row"
 * @param {(order: string[]) => void} props.onOrder
 * @param {(hide: boolean) => void} props.onHideNone
 */
function KeyOrder({ title, keyName, values, count, suggestions, hideNone, addLabel, onOrder, onHideNone }) {
    const [adding, setAdding] = useState(false);
    const [text, setText] = useState('');
    const real = values.filter((v) => v !== NONE);
    const add = () => {
        const v = text.trim();
        if (v && !real.some((x) => x.toLowerCase() === v.toLowerCase())) onOrder([...real, v]);
        setText('');
        setAdding(false);
    };
    return (
        <div className="grid-arrange__col">
            <h4 className="grid-arrange__title">{title} · {keyName}</h4>
            <SortableList
                className="grid-arrange__list"
                items={real}
                getKey={(v) => v}
                onReorder={onOrder}
                renderItem={(v, handleProps) => (
                    <div className="grid-arrange__row">
                        <button type="button" className="grid-arrange__grip" aria-label={`Move ${v}`} title="Drag to reorder" {...handleProps}>
                            <GripIcon size={13} />
                        </button>
                        <span className="grid-arrange__name">{v}</span>
                        <span className="grid-arrange__count">{count(v)}</span>
                        {count(v) === 0 && (
                            <button type="button" className="grid-arrange__remove" aria-label={`Remove ${v}`} title="Remove this empty one"
                                onClick={() => onOrder(real.filter((x) => x !== v))}>×</button>
                        )}
                    </div>
                )}
            />
            {!hideNone && (
                <div className="grid-arrange__row grid-arrange__row--none">
                    <span className="grid-arrange__name"><i>No value</i></span>
                    <span className="grid-arrange__count">{count(NONE)}</span>
                </div>
            )}
            {adding ? (
                <div className="grid-arrange__add" onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } }}>
                    <SuggestBox value={text} onChange={setText} newLabel="value" placeholder={`New ${addLabel}`} autoFocus
                        options={suggestions.filter((s) => !real.includes(s.label))} />
                    <button type="button" className="cb-btn cb-btn--ghost" onClick={add}>Add</button>
                </div>
            ) : (
                <button type="button" className="grid-arrange__link" onClick={() => setAdding(true)}>＋ Add {addLabel}</button>
            )}
            <label className="grid-arrange__check">
                <input type="checkbox" checked={!hideNone} onChange={(e) => onHideNone(!e.target.checked)} /> Show “No value”
            </label>
        </div>
    );
}

/**
 * @param {object} props
 * @param {Object} props.setup the notebook's grid setup
 * @param {(change: Object|Function) => void} props.onSetup
 * @param {string[]} props.colValues
 * @param {string[]} props.rowValues
 * @param {(v: string) => number} props.countCol
 * @param {(v: string) => number} props.countRow
 * @param {(key: string) => Array<{label: string, count: number}>} props.suggestionsFor
 */
export default function GridArrange({ setup, onSetup, colValues, rowValues, countCol, countRow, suggestionsFor }) {
    const [open, setOpen] = useState(false);
    useEffect(() => {
        if (!open) return undefined;
        const onKey = (e) => { if (e.key === 'Escape') setOpen(false); };
        document.addEventListener('keydown', onKey);
        return () => document.removeEventListener('keydown', onKey);
    }, [open]);
    const { cols, rows } = setup;
    if (!cols && !rows) return null;
    const setOrder = (key) => (order) => onSetup((s) => ({ ...s, orders: { ...s.orders, [key]: order } }));
    const setHide = (key) => (hide) => onSetup((s) => ({ ...s, hideNone: { ...s.hideNone, [key]: hide } }));
    return (
        <div className="grid-arrange">
            <button type="button" className="cb-btn cb-btn--ghost grid-arrange__btn" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
                <i className="sort icon" aria-hidden="true"></i>Arrange {cols && rows ? 'columns and rows' : (cols ? 'columns' : 'rows')}
            </button>
            {open && (
                <>
                    <div className="cb-menu__backdrop" onMouseDown={() => setOpen(false)} />
                    <div className={`grid-arrange__panel${cols && rows ? ' is-two' : ''}`} role="dialog" aria-label="Arrange columns and rows">
                        {cols && (
                            <KeyOrder title="Column order" keyName={cols} values={colValues} count={countCol}
                                suggestions={suggestionsFor(cols)} hideNone={!!setup.hideNone[cols]} addLabel="column"
                                onOrder={setOrder(cols)} onHideNone={setHide(cols)} />
                        )}
                        {rows && (
                            <KeyOrder title="Row order" keyName={rows} values={rowValues} count={countRow}
                                suggestions={suggestionsFor(rows)} hideNone={!!setup.hideNone[rows]} addLabel="row"
                                onOrder={setOrder(rows)} onHideNone={setHide(rows)} />
                        )}
                    </div>
                </>
            )}
        </div>
    );
}
