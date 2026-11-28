import React, { useEffect, useMemo, useState } from 'react';
import { useDispatch } from 'react-redux';
import {
    DndContext, DragOverlay, KeyboardSensor, PointerSensor, useDraggable, useDroppable, useSensor, useSensors,
} from '@dnd-kit/core';
import { fetchPropertyNames, saveCardProperties, SET_CARD_PROPERTIES } from '../actions';
import {
    NONE, notebookKeys, axisValues, placeItems, cellId, laneOf, movedProperties,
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
//
// Dragging (dnd-kit; `canDrag`, off while selecting): pick up a note and
// drop it in another cell or lane to give it that cell's values. The target
// is highlighted and a line under the note says what will change ("Status:
// In progress → Waiting · Client stays PERCH"). Dropping on No value
// removes that property; keys not in the grid are kept. The note moves at
// once (SET_CARD_PROPERTIES) and is saved; if saving fails it moves back and
// a message says so. A short drag (under 5px) is still a click that opens it.

const laneLabel = (v) => (v === NONE ? <span className="nb-grid__none">No value</span> : v);
const laneText = (v) => (v === NONE ? 'No value' : v);
const splitCell = (id) => { const [col, row] = String(id).split('\u0001'); return { col, row }; };

// A note that can be picked up. The wrapper takes the pointer (the tile
// inside is a link: a click still opens it; the browser's own link drag is
// turned off so it doesn't fight with this one).
function DraggableNote({ item, disabled, children }) {
    const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: item.id, data: { item }, disabled });
    return (
        <div ref={setNodeRef} {...(disabled ? {} : listeners)} {...(disabled ? {} : attributes)}
            className={`nb-grid__drag${isDragging ? ' is-dragging' : ''}`} onDragStart={(e) => e.preventDefault()}>
            {children}
        </div>
    );
}

// A cell or lane a note can be dropped in (id: cellId(col, row)).
function DropZone({ id, className, as: Tag = 'div', children }) {
    const { setNodeRef, isOver } = useDroppable({ id });
    return <Tag ref={setNodeRef} className={`${className}${isOver ? ' is-over' : ''}`}>{children}</Tag>;
}

/**
 * @param {object} props
 * @param {Array} props.items the items shown (search, type filter and sort applied)
 * @param {Object} props.setup the notebook's grid setup (useGridSetup)
 * @param {(change: Object|Function) => void} props.onSetup
 * @param {(item: Object) => React.ReactNode} props.renderTile one note
 * @param {boolean} [props.canDrag] notes can be dragged to other cells
 */
export default function NotebookGrid({ items, setup, onSetup, renderTile, canDrag = true }) {
    const dispatch = useDispatch();
    const [dragging, setDragging] = useState(null); // the note being dragged
    const [overId, setOverId] = useState(null); // the cell it's over
    const [moveError, setMoveError] = useState('');
    // A press that moves 5px starts a drag; less is a click. Keyboard too:
    // focus a note, Space to pick up, arrows to move, Space to drop.
    const sensors = useSensors(
        useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
        useSensor(KeyboardSensor),
    );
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
                                <DropZone key={c} id={cellId(c, r)} className="nb-grid__cell">
                                    {inCell(c, r).map((item) => <DraggableNote key={item.id} item={item} disabled={!canDrag}>{renderTile(item)}</DraggableNote>)}
                                </DropZone>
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
                        <DropZone as="section" key={c} id={cellId(c, NONE)} className={`nb-lane${c === NONE ? ' nb-lane--none' : ''}`}>
                            <h3 className="nb-lane__head">{laneLabel(c)} <span className="nb-grid__count">{countCol(c)}</span></h3>
                            {inCell(c, NONE).map((item) => <DraggableNote key={item.id} item={item} disabled={!canDrag}>{renderTile(item)}</DraggableNote>)}
                        </DropZone>
                    ))}
                </div>
            </div>
        );
    } else {
        body = (
            <div className="nb-rlanes">
                {rowValues.map((r) => (
                    <DropZone as="section" key={r} id={cellId(NONE, r)} className="nb-rlane">
                        <h3 className="nb-rlane__head">{laneLabel(r)} <span className="nb-grid__count">{countRow(r)}</span></h3>
                        <div className="nb-rlane__body">
                            {inCell(NONE, r).map((item) => (
                                <div key={item.id} className="nb-rlane__item">
                                    <DraggableNote item={item} disabled={!canDrag}>{renderTile(item)}</DraggableNote>
                                </div>
                            ))}
                        </div>
                    </DropZone>
                ))}
            </div>
        );
    }

    // What dropping the dragged note on `id` would change, in words.
    const changeText = (item, id) => {
        if (!item || !id) return '';
        const { col, row } = splitCell(id);
        const parts = [];
        const say = (key, from, to) => {
            if (!key) return;
            parts.push(from === to ? `${key} stays ${laneText(from)}` : `${key}: ${laneText(from)} → ${to === NONE ? 'No value (removed)' : to}`);
        };
        const from = splitCell(cellId(laneOf(item, cols), laneOf(item, rows)));
        say(cols, from.col, col);
        say(rows, from.row, row);
        return parts.join(' · ');
    };

    const onDragEnd = async ({ active, over }) => {
        setDragging(null);
        setOverId(null);
        const item = active && active.data.current && active.data.current.item;
        if (!item || !over) return;
        const { col, row } = splitCell(over.id);
        const before = item.properties || {};
        const next = movedProperties(before, cols, col, rows, row);
        if (JSON.stringify(next) === JSON.stringify(before)) return; // same cell
        setMoveError('');
        dispatch({ type: SET_CARD_PROPERTIES, payload: { cardId: item.id, properties: next } });
        try {
            await dispatch(saveCardProperties(item.id, next));
        } catch (e) {
            dispatch({ type: SET_CARD_PROPERTIES, payload: { cardId: item.id, properties: before } });
            setMoveError(`Couldn’t move “${item.title}”: it wasn’t saved. Check your connection and try again.`);
        }
    };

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
            {moveError && <div className="nb-grid__error" role="alert">{moveError}</div>}
            <DndContext sensors={sensors}
                onDragStart={({ active }) => { setMoveError(''); setDragging(active.data.current && active.data.current.item); }}
                onDragOver={({ over }) => setOverId(over ? over.id : null)}
                onDragCancel={() => { setDragging(null); setOverId(null); }}
                onDragEnd={onDragEnd}>
                {body}
                <DragOverlay dropAnimation={null}>
                    {dragging && (
                        <div className="nb-grid__overlay">
                            {renderTile(dragging)}
                            {overId && <div className="nb-grid__change">{changeText(dragging, overId)}</div>}
                        </div>
                    )}
                </DragOverlay>
            </DndContext>
            {words > 0 && (cols || rows) && (
                <div className="nb-grid__words">
                    {words === 1 ? '1 word isn’t' : `${words} words aren’t`} placed in the grid: only notes have properties.
                </div>
            )}
        </div>
    );
}
