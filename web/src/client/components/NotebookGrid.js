import React, { useEffect, useMemo, useState } from 'react';
import { useDispatch } from 'react-redux';
import { fetchPropertyNames } from '../actions';
import {
    NONE, notebookKeys, axisValues, placeItems, cellId,
} from '../utils/gridSetup';
import GridArrange from './GridArrange';

// The notebook's Grid view (desktop; picked in the View menu, ViewMenu.js):
// notes placed by their properties (NotePropertiesPopup).
//
//   Columns key and Rows key   a two-way grid, a cell per pair of values
//   Columns key only           lanes side by side, like a board (Jira)
//   Rows key only              lanes stacked, notes flowing left to right
//   neither                    a hint to pick one
//
// The bar on top picks the keys (the notebook's own keys first, then any
// other key on your notes), ⇄ swaps them, and Arrange (GridArrange) sets
// the order of the columns and rows, adds empty ones and hides "No value". Each lane's heading has its
// count; "No value" collects notes without that key. Inside a cell, notes
// follow the notebook's sort. The setup is per notebook (utils/gridSetup.js).
//
// Only notes have properties, so words aren't placed here (a line says so).

const laneLabel = (v) => (v === NONE ? <span className="nb-grid__none">No value</span> : v);

/**
 * @param {object} props
 * @param {Array} props.items the items shown (search, type filter and sort applied)
 * @param {Object} props.setup the notebook's grid setup (useGridSetup)
 * @param {(change: Object|Function) => void} props.onSetup
 * @param {(item: Object) => React.ReactNode} props.renderTile one note
 */
export default function NotebookGrid({ items, setup, onSetup, renderTile }) {
    const dispatch = useDispatch();
    // Your keys and values on all notes (for the key menus and Arrange's
    // suggestions): [{ key, count, values: [{ value, count }] }].
    const [accountNames, setAccountNames] = useState([]);
    useEffect(() => {
        let gone = false;
        dispatch(fetchPropertyNames()).then((keys) => { if (!gone) setAccountNames(keys); }).catch(() => {});
        return () => { gone = true; };
    }, [dispatch]);
    const accountKeys = useMemo(() => accountNames.map((k) => k.key), [accountNames]);
    const suggestionsFor = (key) => {
        const k = accountNames.find((n) => n.key.toLowerCase() === key.toLowerCase());
        return k ? k.values.map((v) => ({ label: v.value, count: v.count })) : [];
    };

    const notes = useMemo(() => items.filter((item) => item.type === 'card'), [items]);
    const words = items.length - notes.length;
    // The notebook's keys first, then your other keys (any case counts once).
    const keyOptions = useMemo(() => {
        const mine = notebookKeys(notes);
        const seen = new Set(mine.map((k) => k.toLowerCase()));
        return [...mine, ...accountKeys.filter((k) => !seen.has(k.toLowerCase()))];
    }, [notes, accountKeys]);

    const { cols, rows } = setup;
    const colValues = cols ? axisValues(notes, cols, setup.orders[cols], setup.hideNone[cols]) : [NONE];
    const rowValues = rows ? axisValues(notes, rows, setup.orders[rows], setup.hideNone[rows]) : [NONE];
    const cells = placeItems(notes, cols, rows);
    const inCell = (c, r) => cells.get(cellId(c, r)) || [];
    const countCol = (c) => rowValues.reduce((n, r) => n + inCell(c, r).length, 0);
    const countRow = (r) => colValues.reduce((n, c) => n + inCell(c, r).length, 0);

    const keySelect = (label, value, onChange) => (
        <label className="nb-grid__pick">
            <span className="nb-sort__label">{label}</span>
            <select aria-label={label} value={value || ''} onChange={(e) => onChange(e.target.value || null)}>
                <option value="">None</option>
                {keyOptions.map((k) => <option key={k} value={k}>{k}</option>)}
                {value && !keyOptions.some((k) => k.toLowerCase() === value.toLowerCase()) && <option value={value}>{value}</option>}
            </select>
        </label>
    );

    let body;
    if (!cols && !rows) {
        body = (
            <div className="nb-grid__empty">
                Pick a key for <strong>Columns</strong>, <strong>Rows</strong> or both.
                {keyOptions.length === 0 && (
                    <> Notes get keys from the <strong>Properties</strong> button on an open note, like Status: To do.</>
                )}
            </div>
        );
    } else if (cols && rows) {
        body = (
            <div className="nb-grid__scroll">
                <div className="nb-grid__table" style={{
                    gridTemplateColumns: `150px repeat(${colValues.length}, minmax(200px, 1fr))`,
                    minWidth: 150 + colValues.length * 200,
                }}>
                    <div className="nb-grid__corner" />
                    {colValues.map((c) => (
                        <div key={c} className="nb-grid__colhead">{laneLabel(c)} <span className="nb-grid__count">{countCol(c)}</span></div>
                    ))}
                    {rowValues.map((r) => (
                        <React.Fragment key={r}>
                            <div className="nb-grid__rowhead">{laneLabel(r)} <span className="nb-grid__count">{countRow(r)}</span></div>
                            {colValues.map((c) => (
                                <div key={c} className="nb-grid__cell">
                                    {inCell(c, r).map((item) => <div key={item.id}>{renderTile(item)}</div>)}
                                </div>
                            ))}
                        </React.Fragment>
                    ))}
                </div>
            </div>
        );
    } else if (cols) {
        body = (
            <div className="nb-grid__scroll">
                <div className="nb-lanes">
                    {colValues.map((c) => (
                        <section key={c} className={`nb-lane${c === NONE ? ' nb-lane--none' : ''}`}>
                            <h3 className="nb-lane__head">{laneLabel(c)} <span className="nb-grid__count">{countCol(c)}</span></h3>
                            {inCell(c, NONE).map((item) => <div key={item.id}>{renderTile(item)}</div>)}
                        </section>
                    ))}
                </div>
            </div>
        );
    } else {
        body = (
            <div className="nb-rlanes">
                {rowValues.map((r) => (
                    <section key={r} className="nb-rlane">
                        <h3 className="nb-rlane__head">{laneLabel(r)} <span className="nb-grid__count">{countRow(r)}</span></h3>
                        <div className="nb-rlane__body">
                            {inCell(NONE, r).map((item) => <div key={item.id} className="nb-rlane__item">{renderTile(item)}</div>)}
                        </div>
                    </section>
                ))}
            </div>
        );
    }

    return (
        <div className="nb-grid">
            <div className="nb-grid__bar">
                {keySelect('Columns', cols, (k) => onSetup({ cols: k }))}
                <button type="button" className="nb-grid__swap" title="Swap columns and rows" aria-label="Swap columns and rows"
                    onClick={() => onSetup((s) => ({ ...s, cols: s.rows, rows: s.cols }))}>
                    <i className="exchange icon" aria-hidden="true"></i>
                </button>
                {keySelect('Rows', rows, (k) => onSetup({ rows: k }))}
                <GridArrange setup={setup} onSetup={onSetup} colValues={colValues} rowValues={rowValues}
                    countCol={countCol} countRow={countRow} suggestionsFor={suggestionsFor} />
            </div>
            {body}
            {words > 0 && (cols || rows) && (
                <div className="nb-grid__words">
                    {words === 1 ? '1 word isn’t' : `${words} words aren’t`} placed in the grid: only notes have properties.
                </div>
            )}
        </div>
    );
}
