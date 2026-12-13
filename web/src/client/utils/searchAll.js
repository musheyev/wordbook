import { useEffect, useState } from 'react';
import { useDispatch } from 'react-redux';
import { searchAllNotes } from '../actions';
import { itemPath } from './notebookPaths';

// "Search all notes" on My Notebooks (and My Wordbooks): one search across
// every notebook (api/search-all.js).
//
// What's searched is in the page's address (/account?q=bond), so Back,
// Forward and a refresh all bring the same results back, and a result
// opens its note with ?q=bond&from=search, whose back bar returns here
// (WordbookPage, BackLink).
//
// Results are kept in memory by what was searched, so coming back to them
// shows them at once, at the same place (useScrollRestore), while they're
// asked for again in the background in case a note changed.

const DELAY_MS = 300;
export const MIN_LETTERS = 2;
const cache = new Map(); // folded query -> { results, more }

const keyOf = (q) => q.trim().replace(/\s+/g, ' ').toLowerCase();

/** The results page's address. @param {'notebooks'|'wordbooks'} [list] */
export const resultsPath = (q, list = 'notebooks') =>
    `${list === 'wordbooks' ? '/wordbooks' : '/account'}?q=${encodeURIComponent(q)}`;

/**
 * Where a result opens: the note in its first notebook, saying what was
 * searched (to light the matches) and where to go back to.
 * @param {{type: string, id: string, notebooks: string[]}} result
 * @param {string} q
 * @param {'notebooks'|'wordbooks'} list the page the search was made on
 */
export const resultPath = (result, q, list = 'notebooks') =>
    `${itemPath(result.notebooks[0], result)}?q=${encodeURIComponent(q.trim())}&from=search${list === 'wordbooks' ? '&list=wordbooks' : ''}`;

/**
 * Ask the server once typing pauses.
 * @param {string} q what's typed
 * @returns {{status: 'idle'|'short'|'searching'|'done'|'error', results: Array, more: boolean, error: string}}
 */
export function useSearchAll(q) {
    const dispatch = useDispatch();
    const key = keyOf(q || '');
    const cached = cache.get(key);
    const [state, setState] = useState(() => ({ key, error: '', loading: !cached }));

    useEffect(() => {
        if (key.length < MIN_LETTERS) return undefined;
        let stale = false;
        setState({ key, error: '', loading: !cache.has(key) });
        const timer = setTimeout(async () => {
            try {
                const found = await dispatch(searchAllNotes(key));
                cache.set(key, found);
                if (!stale) setState({ key, error: '', loading: false });
            } catch (err) {
                if (!stale) setState({ key, error: err.message, loading: false });
            }
        }, cache.has(key) ? 0 : DELAY_MS);
        return () => { stale = true; clearTimeout(timer); };
    }, [key, dispatch]);

    if (!key) return { status: 'idle', results: [], more: false, error: '' };
    if (key.length < MIN_LETTERS) return { status: 'short', results: [], more: false, error: '' };
    const found = cache.get(key);
    if (found) return { status: 'done', results: found.results, more: found.more, error: '' };
    if (state.key === key && state.error) return { status: 'error', results: [], more: false, error: state.error };
    return { status: 'searching', results: [], more: false, error: '' };
}
