import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useDispatch } from 'react-redux';
import { Link } from 'react-router-dom';
import { checkSignupCode } from '../actions';
import { COGNITO_SIGNUP } from '../utils/cognito';
import { isNativeApp } from '../native/platform';
import { nativeSignIn } from '../native/auth';
import { closeSignupDialog, useSignupDialogOpen } from '../utils/signupDialog';

// The Sign up popup. Sign-up is closed to the public for now (decided
// 2026-12-14, temporary): every "Sign up" button opens this over the page
// the visitor is on (utils/signupDialog.js), and asks for the access code
// from the administrator first:
//
//   Sign up                                   ×
//   Sign-up needs an access code from the administrator.
//   Access code
//   [            ]  [Continue]
//   Already have an account? Log in
//
// The server checks the code (POST /auth/signup-code; it isn't in this
// file). Only the right one goes on to Cognito's sign-up form: in the iPhone
// app its sign-in sheet (native/auth.js), on the website the page itself.
// ×, Escape, or a click on the dimmed page closes it and leaves the visitor
// where they were.
//
// To open sign-up to everyone again, point the Sign up buttons back at
// COGNITO_SIGNUP (Header.js, Landing.js, routes.jsx) and delete this popup,
// utils/signupDialog.js and pages/SignupPage.js.
//
// Drawn into <body> (a React "portal", like ConfirmDialog) so nothing on the
// page can be drawn over it. App.js draws it only while signed out.
export default function SignupDialog() {
    const open = useSignupDialogOpen();
    // The form is its own component so each opening starts empty: closing
    // removes it, and with it what was typed and any red message.
    return open ? createPortal(<SignupForm />, document.body) : null;
}

function SignupForm() {
    const dispatch = useDispatch();
    const [code, setCode] = useState('');
    const [message, setMessage] = useState('');
    const [checking, setChecking] = useState(false);
    const inputRef = useRef(null);

    // The cursor starts in the code box, so the visitor can type straight away.
    useEffect(() => { if (inputRef.current) inputRef.current.focus(); }, []);

    // Escape closes, like the app's other popups.
    useEffect(() => {
        const onKey = (e) => { if (e.key === 'Escape') closeSignupDialog(); };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, []);

    const submit = async (e) => {
        e.preventDefault();
        if (!code.trim()) { setMessage('Enter the access code first.'); return; }
        setChecking(true);
        setMessage('');
        try {
            await dispatch(checkSignupCode(code.trim()));
            if (isNativeApp()) {
                // The app's sign-in sheet opens over the app; the popup's job is done.
                closeSignupDialog();
                nativeSignIn('signup');
            } else {
                // The page is about to change to Cognito's form; keep "Checking…" till then.
                window.location.href = COGNITO_SIGNUP;
            }
        } catch (err) {
            setMessage(err.message);
            setChecking(false);
        }
    };

    return (
        // onMouseDown (not onClick) on the dimmed page: a drag that starts in
        // the code box and ends outside it doesn't close the popup.
        <div className="cb-dialog__overlay" onMouseDown={closeSignupDialog}>
            <form className="cb-dialog signup-dialog" role="dialog" aria-modal="true"
                aria-labelledby="signup-dialog-title" onSubmit={submit}
                onMouseDown={(e) => e.stopPropagation()}>
                <div className="signup-dialog__head">
                    <h3 id="signup-dialog-title" className="cb-dialog__title">Sign up</h3>
                    <button type="button" className="signup-dialog__close" onClick={closeSignupDialog}
                        aria-label="Close" title="Close">
                        <i className="close icon" aria-hidden="true"></i>
                    </button>
                </div>
                <p className="cb-dialog__msg signup-dialog__lead">Sign-up needs an access code from the administrator.</p>
                <label className="signup-dialog__label" htmlFor="signup-code">Access code</label>
                <div className="signup-dialog__row">
                    <input id="signup-code" ref={inputRef} className="signup-dialog__input" value={code}
                        inputMode="numeric" autoComplete="one-time-code" maxLength={40}
                        aria-invalid={message ? true : undefined} aria-describedby={message ? 'signup-code-msg' : undefined}
                        onChange={(e) => { setCode(e.target.value); setMessage(''); }} />
                    <button type="submit" className="cb-btn cb-btn--accent" disabled={checking}>
                        {checking ? 'Checking…' : 'Continue'}
                    </button>
                </div>
                {message && <div id="signup-code-msg" className="cb-sheet__error" role="alert">{message}</div>}
                <p className="signup-dialog__foot">
                    Already have an account? <Link to="/login" onClick={closeSignupDialog}>Log in</Link>
                </p>
            </form>
        </div>
    );
}
