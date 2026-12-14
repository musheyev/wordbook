import React, { useEffect } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { connect } from 'react-redux';
import Header from './components/Header';
import NoteWindows from './components/NoteWindows';
import NotebookQuiz from './components/NotebookQuiz';
import NoteLinks from './components/NoteLinks';
import OfflineBar from './components/OfflineBar';
import { PendingDeletion, DeletionScheduledNotice } from './components/PendingDeletion';
import PlayerPanel from './components/PlayerPanel';
import SignupDialog from './components/SignupDialog';
import { closeSignupDialog } from './utils/signupDialog';
import { fetchCurrentUser, fetchInbox } from './actions';
import { preloadRichTextEditor } from './components/LazyRichTextEditor';
import { applyShowTtsMarks } from './utils/ttsMarks';
import { rememberPlace } from './utils/lastPlace';
import { notePlace } from './utils/historySteps';

// Notes show read-aloud marks if this device chose so (utils/ttsMarks.js).
applyShowTtsMarks();

// The card editor is now rendered in place inside the detail pane (see
// CardEditorInline), not as a global modal.
const App = ({ auth, accountDeletion, fetchCurrentUser, fetchInbox }) => {
    // Previously loaded on the server via react-router-config's loadData.
    // As a client-side SPA we fetch the current user once on mount.
    useEffect(() => {
        fetchCurrentUser();
    }, [fetchCurrentUser]);

    // In the iPhone app, remember each screen, so the app opens there again
    // next time (utils/lastPlace.js). Nothing on the website.
    const location = useLocation();
    useEffect(() => {
        rememberPlace(location.pathname, location.search);
    }, [location.pathname, location.search]);

    // Which address each history entry is, so back buttons can step back
    // like the browser's Back when that's where they go (utils/historySteps.js).
    useEffect(() => {
        notePlace(location.pathname + location.search);
    }, [location.key]); // eslint-disable-line react-hooks/exhaustive-deps

    // Stop mobile keyboards from auto-capitalizing the first letter in any text
    // box. Applied globally (once, plus a MutationObserver for fields mounted
    // later) so every input, textarea and rich-text editor is covered without
    // annotating each one. A field can still opt in by setting its own
    // autocapitalize attribute.
    useEffect(() => {
        const SELECTOR = 'input, textarea, [contenteditable="true"]';
        const set = (el) => {
            if (el.matches && el.matches(SELECTOR) && !el.hasAttribute('autocapitalize')) {
                el.setAttribute('autocapitalize', 'none');
            }
        };
        const scan = (root) => {
            set(root);
            if (root.querySelectorAll) root.querySelectorAll(SELECTOR).forEach(set);
        };
        scan(document.body);
        const observer = new MutationObserver((mutations) => {
            for (const m of mutations) {
                m.addedNodes.forEach((node) => {
                    if (node.nodeType === 1) scan(node);
                });
            }
        });
        observer.observe(document.body, { childList: true, subtree: true });
        return () => observer.disconnect();
    }, []);

    // Logged out has no nav rail / bottom tab bar (see Header), so the shell
    // runs full-width.
    const loggedIn = auth != null && auth !== '' && auth !== false;

    // Signed in: fetch the note editor in the background once the page is
    // idle, so the first Edit doesn't wait for it (LazyRichTextEditor).
    useEffect(() => {
        if (loggedIn) preloadRichTextEditor();
    }, [loggedIn]);

    // Signed in: there's nothing to sign up for. Close the Sign up popup in
    // case /signup opened it before we knew who this is.
    useEffect(() => {
        if (loggedIn) closeSignupDialog();
    }, [loggedIn]);

    // Keep the Inbox badge current without a live connection: load the inbox
    // once after login, and again whenever the user comes back to this tab
    // (the browser fires "visibilitychange" when a tab is shown or hidden).
    // New shares therefore appear the next time the app is looked at.
    useEffect(() => {
        if (!loggedIn) return undefined;
        fetchInbox();
        const onVisible = () => {
            if (document.visibilityState === 'visible') fetchInbox();
        };
        document.addEventListener('visibilitychange', onVisible);
        return () => document.removeEventListener('visibilitychange', onVisible);
    }, [loggedIn, fetchInbox]);

    const pendingDeletion = !!(loggedIn && accountDeletion);

    return (
        <div className={`app-shell${loggedIn && !pendingDeletion ? '' : ' app-shell--norail'}`}>
            {/* An account waiting to be deleted sees only the choice to keep
                it or not (components/PendingDeletion.js). */}
            {!pendingDeletion && <Header />}
            <main className="app-main">
                <OfflineBar />
                {!loggedIn && <DeletionScheduledNotice />}
                <PendingDeletion />
                {!pendingDeletion && <Outlet />}
            </main>
            {/* Floating note windows (desktop) render above everything. */}
            <NoteWindows />
            <PlayerPanel />
            {/* The quiz, opened from a notebook or My Quizzes (utils/quizLauncher.js). */}
            {loggedIn && <NotebookQuiz />}
            {/* Following links between notes, and "Back to …" (utils/noteLinks.js). */}
            {loggedIn && <NoteLinks />}
            {/* Signed out: the Sign up popup, opened by every Sign up button
                (components/SignupDialog.js). */}
            {!loggedIn && <SignupDialog />}
        </div>
    );
};

function mapStateToProps({ auth, accountDeletion }) {
    return { auth, accountDeletion };
}

export default connect(mapStateToProps, { fetchCurrentUser, fetchInbox })(App);
