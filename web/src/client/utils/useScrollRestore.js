import { useEffect, useRef } from 'react';
import { useNavigationType } from 'react-router-dom';
import { entryIndex } from './historySteps';

// Coming back to a screen with Back (or a back button that steps back,
// utils/historySteps.js) puts it where you left it: the same place in the
// search results or the list, not the top.
//
// While the screen is open, how far it's scrolled is kept for this history
// entry (sessionStorage "history-scroll": { [entry number]: pixels }). When
// the screen opens again by going back (a "POP"), and its content is there
// (`ready`), it's scrolled back to that spot. Opened as a new step, it
// starts at the top as usual.

const KEY = 'history-scroll';

function readAll() {
    try { return JSON.parse(sessionStorage.getItem(KEY) || '{}') || {}; } catch (e) { return {}; }
}

/**
 * @param {boolean} ready true once the content to scroll to has been drawn
 */
export default function useScrollRestore(ready) {
    const navigationType = useNavigationType();
    const restored = useRef(false);

    // Keep this entry's scroll position while the screen is open.
    useEffect(() => {
        const idx = entryIndex();
        if (idx === null) return undefined;
        let frame = 0;
        const onScroll = () => {
            if (frame) return;
            frame = requestAnimationFrame(() => {
                frame = 0;
                const all = readAll();
                all[idx] = Math.round(window.scrollY);
                try { sessionStorage.setItem(KEY, JSON.stringify(all)); } catch (e) { /* only a convenience */ }
            });
        };
        window.addEventListener('scroll', onScroll, { passive: true });
        return () => { window.removeEventListener('scroll', onScroll); cancelAnimationFrame(frame); };
    }, []);

    // Back here: return to the kept spot once the content is drawn.
    useEffect(() => {
        if (!ready || restored.current || navigationType !== 'POP') return;
        restored.current = true;
        const y = readAll()[entryIndex()];
        if (!y) return;
        // Twice: once now, and once after the next paint, in case images or
        // late rows made the page taller.
        window.scrollTo(0, y);
        requestAnimationFrame(() => window.scrollTo(0, y));
    }, [ready, navigationType]);
}
