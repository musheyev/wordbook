import React from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useDispatch } from 'react-redux';
import { fetchWordData } from '../actions';
import { notebookPath } from '../utils/notebookPaths';
import { site } from '../utils/site';
import { useSearchAll, resultPath, MIN_LETTERS } from '../utils/searchAll';

// The results of "Search all notes" (My Notebooks / My Wordbooks, while
// something is typed in the box), in groups:
//
//   NOTEBOOKS      notebooks whose name matches (as the box did before)
//   NOTES          notes whose title matches
//   INSIDE NOTES   notes with a match in their text, with the words around it
//   WORDS          saved words that match, or whose own note does
//   📖 Look up “…” in the dictionary ›
//
// Each note and word says which notebook it's in, and opens there with the
// matches lit (WordbookPage, FindInNote). Notebook names match as you type;
// the rest comes from the server once typing pauses (utils/searchAll.js).

function Snippet({ snippet }) {
    if (!snippet) return null;
    return <>{snippet.before}<mark>{snippet.match}</mark>{snippet.after}</>;
}

function ResultRow({ result, q, list }) {
    const isWord = result.type === 'word';
    const inTitle = result.where === 'title';
    return (
        <Link className="sa-row" to={resultPath(result, q, list)}>
            <span className={`sa-row__icon${isWord ? ' sa-row__icon--word' : ''}`} aria-hidden="true">
                {isWord ? 'Aa' : <i className="sticky note outline icon"></i>}
            </span>
            <span className="sa-row__text">
                <span className="sa-row__title">{inTitle ? <Snippet snippet={result.snippet} /> : result.title}</span>
                <span className="sa-row__where">
                    {result.notebooks.join(', ')}
                    {result.where === 'word-note' && ' · your note'}
                </span>
                {!inTitle && <span className="sa-row__snippet"><Snippet snippet={result.snippet} /></span>}
            </span>
        </Link>
    );
}

/**
 * @param {object} props
 * @param {string} props.q what's typed
 * @param {string[]} props.notebooks this page's notebooks whose name matches, in its sort
 * @param {'notebooks'|'wordbooks'} props.list which page this is
 * @param {string} props.many "notebooks" / "wordbooks", for the words shown
 * @param {Function} [props.onStatus] told the search's status as it changes ('done' once the
 *   results are drawn, so the page can scroll back to where you were)
 */
export default function SearchAllResults({ q, notebooks, list, many, onStatus }) {
    const navigate = useNavigate();
    const dispatch = useDispatch();
    const found = useSearchAll(q);
    const typed = q.trim();
    React.useEffect(() => { if (onStatus) onStatus(found.status); }, [found.status]); // eslint-disable-line react-hooks/exhaustive-deps

    const titles = found.results.filter((r) => r.type === 'card' && r.where === 'title');
    const inside = found.results.filter((r) => r.type === 'card' && r.where !== 'title');
    const words = found.results.filter((r) => r.type === 'word');
    const nothing = found.status === 'done' && found.results.length === 0 && notebooks.length === 0;

    const lookUp = () => { dispatch(fetchWordData(typed)); navigate(site.wordsPath); };
    const group = (title, rows) => rows.length > 0 && (
        <section className="sa-group" aria-label={title}>
            <h2 className="sa-group__title">{title}</h2>
            {rows.map((r) => <ResultRow key={`${r.type}:${r.id}`} result={r} q={typed} list={list} />)}
        </section>
    );

    return (
        <div className="sa-results">
            {notebooks.length > 0 && (
                <section className="sa-group" aria-label={many}>
                    <h2 className="sa-group__title">{many}</h2>
                    {notebooks.map((name) => (
                        <Link key={name} className="sa-row" to={notebookPath(name)}>
                            <span className="sa-row__icon" aria-hidden="true"><i className="clone outline icon"></i></span>
                            <span className="sa-row__text"><span className="sa-row__title">{name}</span></span>
                        </Link>
                    ))}
                </section>
            )}

            {found.status === 'short' && (
                <div className="sa-note">Type {MIN_LETTERS - typed.length === 1 ? 'one more letter' : `${MIN_LETTERS} letters`} to search inside your notes.</div>
            )}
            {found.status === 'searching' && <div className="sa-note" role="status">Searching your notes…</div>}
            {found.status === 'error' && <div className="sa-note sa-note--error" role="alert">{found.error}</div>}

            {group('Notes', titles)}
            {group('Inside notes', inside)}
            {group('Words', words)}

            {nothing && (
                <div className="sa-empty">
                    <strong>Nothing found for “{typed}”</strong>
                    Try fewer letters, or another word.
                </div>
            )}
            {found.more && <div className="sa-note">Showing the first {found.results.length}. Type more to narrow it down.</div>}

            {typed.length >= MIN_LETTERS && (
                <button type="button" className="sa-dict" onClick={lookUp}>
                    <i className="book icon" aria-hidden="true"></i>
                    <span>Look up “<b>{typed}</b>” in the dictionary</span>
                    <i className="chevron right icon" aria-hidden="true"></i>
                </button>
            )}
        </div>
    );
}
