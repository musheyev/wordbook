import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useDispatch } from 'react-redux';
import { fetchPropertyNames, saveCardProperties } from '../actions';
import SuggestBox from './SuggestBox';

// The Properties popup (desktop only): a note's hidden key/value pairs, like
// Status: In progress or Client: PERCH (api/card-properties.js). They don't
// show in the note's text; the notebook's Grid view places notes by them.
//
// One row per property: a key box and a value box, each suggesting what
// you've used before on any note (with how many notes use it; fetched when
// the popup opens), or taking something new. × removes a row; "+ Add
// property" adds one. Save replaces the note's properties; Cancel, Escape
// or a click outside leaves them as they were.
//
// A row with a key but no value is dropped on Save (the server's rule too);
// the same key twice is pointed out and Save waits until it's fixed.

const toRows = (properties) => {
    const rows = Object.entries(properties || {}).map(([key, value]) => ({ key, value }));
    return rows.length ? rows : [{ key: '', value: '' }];
};

/**
 * @param {object} props
 * @param {{card_id: string, title: string, properties?: Object}} props.card
 * @param {() => void} props.onClose
 */
export default function NotePropertiesPopup({ card, onClose }) {
    const dispatch = useDispatch();
    const [rows, setRows] = useState(() => toRows(card.properties));
    const [names, setNames] = useState([]); // [{ key, count, values }]
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState('');

    useEffect(() => {
        let gone = false;
        dispatch(fetchPropertyNames()).then((keys) => { if (!gone) setNames(keys); }).catch(() => { /* no suggestions */ });
        return () => { gone = true; };
    }, [dispatch]);
    useEffect(() => {
        const onKey = (e) => { if (e.key === 'Escape' && !saving) onClose(); };
        document.addEventListener('keydown', onKey);
        return () => document.removeEventListener('keydown', onKey);
    }, [onClose, saving]);

    const keyOptions = useMemo(() => names.map((k) => ({ label: k.key, count: k.count })), [names]);
    const valueOptions = (key) => {
        const k = names.find((n) => n.key.toLowerCase() === key.trim().toLowerCase());
        return k ? k.values.map((v) => ({ label: v.value, count: v.count })) : [];
    };
    // Keys used on more than one row (case doesn't matter).
    const lower = rows.map((r) => r.key.trim().toLowerCase());
    const twice = (i) => lower[i] && lower.indexOf(lower[i]) !== i;
    const hasTwice = rows.some((r, i) => twice(i));

    const change = (i, field, text) => setRows((prev) => prev.map((r, j) => (j === i ? { ...r, [field]: text } : r)));
    const remove = (i) => setRows((prev) => (prev.length === 1 ? [{ key: '', value: '' }] : prev.filter((r, j) => j !== i)));
    const add = () => setRows((prev) => [...prev, { key: '', value: '' }]);

    const save = async () => {
        if (hasTwice) return;
        const properties = {};
        rows.forEach(({ key, value }) => { if (key.trim() && value.trim()) properties[key.trim()] = value.trim(); });
        setSaving(true);
        setError('');
        try {
            await dispatch(saveCardProperties(card.card_id, properties));
            onClose();
        } catch (e) {
            setError("Couldn't save. Check your connection and try again.");
            setSaving(false);
        }
    };

    return createPortal(
        <div className="props-pop__overlay" onMouseDown={(e) => { if (e.target === e.currentTarget && !saving) onClose(); }}>
            <div className="props-pop" role="dialog" aria-modal="true" aria-labelledby="props-pop-title">
                <h2 id="props-pop-title" className="props-pop__title">Properties</h2>
                <div className="props-pop__note">{card.title}</div>
                <div className="props-pop__grid">
                    <span className="props-pop__head">Key</span>
                    <span className="props-pop__head">Value</span>
                    <span />
                    {rows.map((row, i) => (
                        <React.Fragment key={i}>
                            <SuggestBox value={row.key} onChange={(t) => change(i, 'key', t)} options={keyOptions}
                                placeholder="Key" newLabel="key" ariaLabel={`Key ${i + 1}`} invalid={twice(i)}
                                autoFocus={i === rows.length - 1 && !row.key} />
                            <SuggestBox value={row.value} onChange={(t) => change(i, 'value', t)} options={valueOptions(row.key)}
                                placeholder="Value" newLabel="value" ariaLabel={`Value ${i + 1}`} />
                            <button type="button" className="props-pop__remove" aria-label={`Remove ${row.key || 'this property'}`}
                                title="Remove" onClick={() => remove(i)}>×</button>
                            {twice(i) && <span className="props-pop__warn">“{row.key.trim()}” is used twice: one value per key.</span>}
                        </React.Fragment>
                    ))}
                </div>
                <button type="button" className="props-pop__add" onClick={add}>＋ Add property</button>
                {error && <div className="props-pop__error" role="alert">{error}</div>}
                <div className="props-pop__actions">
                    <button type="button" className="cb-btn cb-btn--ghost" onClick={onClose} disabled={saving}>Cancel</button>
                    <button type="button" className="cb-btn cb-btn--accent" onClick={save} disabled={saving || hasTwice}>
                        {saving ? 'Saving…' : 'Save'}
                    </button>
                </div>
            </div>
        </div>,
        document.body,
    );
}
