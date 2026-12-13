import React, { useEffect, useState } from 'react';
import { findAllMatches, showMatches, clearMatches } from '../utils/highlightMatch';

// The find bar on a note opened from a search result (?q=… in its address):
//
//   [ 1 of 3 in this note        ‹   ›   × ]
//
// Every match in the note is lit, the one you're on more strongly, and it's
// scrolled into view; ‹ › step to the previous/next one, × turns it all off.
// Stepping isn't a move in history (the address doesn't change), so the
// browser's Back still goes straight back to the search results.
//
// The note's text arrives after the page, so it looks a few times. When the
// match isn't in the note's text (it was in a word's own note, say) there's
// no bar.

/**
 * @param {object} props
 * @param {string} props.query what was searched for
 * @param {string} props.itemKey "<type>:<id>" of the open item: a new item starts over
 */
export default function FindInNote({ query, itemKey }) {
    const [ranges, setRanges] = useState([]);
    const [current, setCurrent] = useState(0);
    const [closed, setClosed] = useState(false);

    useEffect(() => {
        setRanges([]); setCurrent(0); setClosed(false);
        let tries = 0;
        const timer = setInterval(() => {
            const found = findAllMatches(document.getElementById('worddefinition'), query);
            if (found.length || ++tries >= 25) {
                clearInterval(timer);
                setRanges(found);
                if (found.length) showMatches(found, 0);
            }
        }, 200);
        return () => { clearInterval(timer); clearMatches(); };
    }, [query, itemKey]);

    if (closed || ranges.length === 0) return null;

    const go = (i) => {
        const next = (i + ranges.length) % ranges.length;
        setCurrent(next);
        showMatches(ranges, next);
    };
    const close = () => { clearMatches(); setClosed(true); };

    return (
        <div className="find-bar" role="region" aria-label={`Matches for “${query}”`}>
            <span className="find-bar__count" aria-live="polite">
                {current + 1} of {ranges.length} <span className="find-bar__in">in this note</span>
            </span>
            <button type="button" className="find-bar__btn" aria-label="Previous match" onClick={() => go(current - 1)}
                disabled={ranges.length < 2}>
                <i className="chevron left icon" aria-hidden="true"></i>
            </button>
            <button type="button" className="find-bar__btn" aria-label="Next match" onClick={() => go(current + 1)}
                disabled={ranges.length < 2}>
                <i className="chevron right icon" aria-hidden="true"></i>
            </button>
            <button type="button" className="find-bar__btn" aria-label="Stop showing matches" onClick={close}>
                <i className="close icon" aria-hidden="true"></i>
            </button>
        </div>
    );
}
