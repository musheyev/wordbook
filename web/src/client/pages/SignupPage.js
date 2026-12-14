import React, { useEffect, useRef, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { Link, Navigate } from 'react-router-dom';
import { checkSignupCode } from '../actions';
import { COGNITO_SIGNUP } from '../utils/cognito';
import { isNativeApp } from '../native/platform';
import { nativeSignIn } from '../native/auth';
import { site } from '../utils/site';

// /signup — sign-up is closed to the public for now (decided 2026-12-14,
// temporary). Every "Sign up" button on the site and in the iPhone app comes
// here first:
//
//   Create your account
//   Sign-up needs an access code from the administrator.
//   [ Access code ]  [Continue]
//   Already have an account? Log in
//
// The server checks the code (POST /auth/signup-code; it isn't in this
// page's code). Only the right one goes on to Cognito's sign-up form: in the
// iPhone app its sign-in sheet (native/auth.js), on the website the page
// itself. To open sign-up to everyone again, point the Sign up buttons back
// at COGNITO_SIGNUP (Header.js, Landing.js, routes.jsx) and delete this page.
export default function SignupPage() {
    const dispatch = useDispatch();
    const auth = useSelector((state) => state.auth);
    const [code, setCode] = useState('');
    const [message, setMessage] = useState('');
    const [checking, setChecking] = useState(false);
    const inputRef = useRef(null);
    useEffect(() => { if (inputRef.current) inputRef.current.focus(); }, []);

    // Signed in already: nothing to sign up for.
    if (auth) return <Navigate to="/" replace />;

    const submit = async (e) => {
        e.preventDefault();
        if (!code.trim()) { setMessage('Enter the access code first.'); return; }
        setChecking(true);
        setMessage('');
        try {
            await dispatch(checkSignupCode(code.trim()));
            if (isNativeApp()) {
                nativeSignIn('signup');
                setChecking(false);
            } else {
                window.location.href = COGNITO_SIGNUP;
            }
        } catch (err) {
            setMessage(err.message);
            setChecking(false);
        }
    };

    return (
        <div className="signup-page">
            <form className="signup-page__card" onSubmit={submit}>
                <h1 className="cb-page-title">Create your {site.name} account</h1>
                <p className="signup-page__lead">Sign-up needs an access code from the administrator.</p>
                <label className="signup-page__label" htmlFor="signup-code">Access code</label>
                <div className="signup-page__row">
                    <input id="signup-code" ref={inputRef} className="signup-page__input" value={code}
                        inputMode="numeric" autoComplete="one-time-code" maxLength={40}
                        aria-invalid={message ? true : undefined} aria-describedby={message ? 'signup-code-msg' : undefined}
                        onChange={(e) => { setCode(e.target.value); setMessage(''); }} />
                    <button type="submit" className="cb-btn cb-btn--accent" disabled={checking}>
                        {checking ? 'Checking…' : 'Continue'}
                    </button>
                </div>
                {message && <div id="signup-code-msg" className="cb-sheet__error" role="alert">{message}</div>}
                <p className="signup-page__foot">
                    Already have an account? <Link to="/login">Log in</Link>
                </p>
            </form>
        </div>
    );
}
