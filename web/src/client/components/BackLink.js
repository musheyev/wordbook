import React from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { goBackTo } from '../utils/historySteps';

// The app's one back button: "‹" and the name of the screen it goes to,
// top left, the same everywhere (a notebook, a note, a tag, the Inbox, a
// search result).
//
// It does what the browser's Back (or the iPhone's swipe from the left
// edge) does whenever that goes to the same screen: it steps back in
// history, so the screen comes back as you left it. Otherwise (you came
// from somewhere else) it opens that screen. See utils/historySteps.js.
//
// It's a real link to `to`, so a long-press or a Cmd-click (new tab) works
// like any link; only a plain click/tap is turned into the step back.

/**
 * @param {object} props
 * @param {string} props.to the screen it goes to
 * @param {React.ReactNode} props.children its name (shown), e.g. "Strategy"
 * @param {string} [props.label] for screen readers, when the name alone isn't clear
 * @param {string} [props.className] extra classes
 * @param {boolean} [props.iconOnly] show just the "‹" (the name stays for screen readers)
 */
export default function BackLink({ to, children, label, className = '', iconOnly = false }) {
    const navigate = useNavigate();
    const onClick = (e) => {
        if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        goBackTo(navigate, to);
    };
    return (
        <Link to={to} onClick={onClick} className={`back-link${iconOnly ? ' back-link--icon' : ''} ${className}`.trim()}
            aria-label={label || (typeof children === 'string' ? `Back to ${children}` : undefined)}>
            <i className="chevron left icon" aria-hidden="true"></i>
            <span className="back-link__name">{children}</span>
        </Link>
    );
}
