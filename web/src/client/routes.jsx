import React, { Suspense, lazy, useEffect, useRef } from 'react';
import { useRoutes, Navigate } from 'react-router-dom';
import { useSelector } from 'react-redux';
import App from './App';
import HomePage from './pages/HomePage';
import AccountPage from './pages/AccountPage';
import WordbookPage from './pages/WordbookPage';
import InboxPage from './pages/InboxPage';
import TagsPage from './pages/TagsPage';
import TagViewPage from './pages/TagViewPage';
import QuizzesPage from './pages/QuizzesPage';
import NoteLinkPage from './pages/NoteLinkPage';
import BookmarksPage from './pages/BookmarksPage';
import ProjectsPage from './pages/ProjectsPage';
import ProjectFilePage from './pages/ProjectFilePage';
import MorePage from './pages/MorePage';
import ReadAloudPage from './pages/ReadAloudPage';
import PrivacyPage from './pages/PrivacyPage';
import SignupPage from './pages/SignupPage';
import SupportPage from './pages/SupportPage';
import NotFoundPage from './pages/NotFoundPage';
import Spinner from './components/Spinner';
import { COGNITO_LOGIN } from './utils/cognito';
import { isNativeApp } from './native/platform';
import { nativeSignIn } from './native/auth';
import { isRemembrancer, site } from './utils/site';
import { placeToRestore } from './utils/lastPlace';

// The original /login and /signup "routes" ran window.location during render,
// which is a render-time side effect. Do the redirect in an effect instead.
const ExternalRedirect = ({ to }) => {
  useEffect(() => {
    // The iPhone app signs in in its login sheet instead (native/auth.js).
    if (isNativeApp()) nativeSignIn(to.includes('/signup') ? 'signup' : 'login');
    else window.location.href = to;
  }, [to]);
  return <div>Redirecting…</div>;
};

// Admin pages download only when an admin opens one: most visitors never
// need that code.
const loadOnDemand = (load) => {
  const Page = lazy(load);
  return function OnDemandPage(props) {
    return (
      <Suspense fallback={<Spinner label="Loading…" />}>
        <Page {...props} />
      </Suspense>
    );
  };
};
const AdminPage = loadOnDemand(() => import('./pages/AdminPage'));
const AdminImagesPage = loadOnDemand(() => import('./pages/AdminImagesPage'));
const AdminImageCleanupPage = loadOnDemand(() => import('./pages/AdminImageCleanupPage'));
const AdminAudioCleanupPage = loadOnDemand(() => import('./pages/AdminAudioCleanupPage'));
const UsersListPage = loadOnDemand(() => import('./pages/UsersListPage'));
const AdminsListPage = loadOnDemand(() => import('./pages/AdminsListPage'));
const AdminTeachersPage = loadOnDemand(() => import('./pages/AdminTeachersPage'));
const TeacherPage = loadOnDemand(() => import('./pages/TeacherPage'));
const TeacherRulesPage = loadOnDemand(() => import('./pages/TeacherRulesPage'));
const MyClassroomsPage = loadOnDemand(() => import('./pages/MyClassroomsPage'));
const ClassroomPage = loadOnDemand(() => import('./pages/ClassroomPage'));
const ClassroomItemPage = loadOnDemand(() => import('./pages/ClassroomItemPage'));

// The site's home page (utils/site.js). Make Your Wordbook opens on the Words
// search; Remembrancer opens on My Notebooks once signed in (its Words search
// is at /words). Signed out, both show the Words page's intro (Landing).
// The iPhone app, signed in, opens where you were last time instead (once
// per launch: utils/lastPlace.js).
const SiteHome = () => {
  const auth = useSelector((state) => state.auth);
  // Asked once and kept, so a second render (the sign-in check's answer
  // arriving) goes to the same place.
  const place = useRef(undefined);
  if (!isRemembrancer) return <HomePage />;
  if (auth === null) return <Spinner label="Loading…" />;
  if (auth) {
    if (place.current === undefined) place.current = placeToRestore() || '/account';
    return <Navigate to={place.current} replace />;
  }
  return <HomePage />;
};

// My Wordbooks: My Notebooks' page, listing wordbooks (pages/AccountPage.js).
const WordbooksPage = () => <AccountPage kind="wordbook" />;

const LoginRedirect = () => <ExternalRedirect to={COGNITO_LOGIN} />;

export const routes = [
  {
    path: '/',
    Component: App,
    children: [
      { index: true, Component: SiteHome },
      { path: 'words', Component: HomePage },
      { path: 'account', Component: AccountPage },
      { path: 'wordbooks', Component: WordbooksPage },
      // A notebook or wordbook (utils/notebookPaths.js): notebooks live under
      // /notebook/, wordbooks under /wordbook/. Either opens either kind, and
      // the page moves to the right one.
      { path: 'notebook/:name', Component: WordbookPage },
      { path: 'notebook/:name/:type/:id', Component: WordbookPage },
      { path: 'wordbook/:name', Component: WordbookPage },
      { path: 'wordbook/:name/:type/:id', Component: WordbookPage },
      { path: 'inbox', Component: InboxPage },
      { path: 'inbox/:id', Component: InboxPage },
      { path: 'tags', Component: TagsPage },
      // One tag's notes and words, like a notebook (utils/tagPaths.js).
      { path: 'tag/:tag', Component: TagViewPage },
      { path: 'tag/:tag/:type/:id', Component: TagViewPage },
      { path: 'quizzes', Component: QuizzesPage },
      { path: 'bookmarks', Component: BookmarksPage },
      // My Projects is on myremembrancer.com only; elsewhere these
      // addresses fall through to "not found".
      ...(site.projects ? [
        { path: 'projects', Component: ProjectsPage },
        { path: 'projects/:projectId', Component: ProjectsPage },
        // A project file, opened read-only; works signed out (pages/ProjectFilePage.js).
        { path: 'open', Component: ProjectFilePage },
        { path: 'open/:fileId', Component: ProjectFilePage },
      ] : []),
      // A note link's address (utils/noteLinks.js): opens the note in a notebook.
      { path: 'note/:type/:id', Component: NoteLinkPage },
      { path: 'more', Component: MorePage },
      // This device's read-aloud settings (on a phone: More → Read-aloud).
      { path: 'read-aloud', Component: ReadAloudPage },
      // Open to everyone, signed in or not (App Store requirements).
      { path: 'privacy', Component: PrivacyPage },
      { path: 'support', Component: SupportPage },
      { path: 'admin', Component: AdminPage },
      { path: 'admin/images', Component: AdminImagesPage },
      { path: 'admin/teachers', Component: AdminTeachersPage },
      { path: 'teacher', Component: TeacherPage },
      { path: 'teacher/rules', Component: TeacherRulesPage },
      { path: 'classrooms', Component: MyClassroomsPage },
      { path: 'classroom/:id', Component: ClassroomPage },
      { path: 'classroom/:id/item/:item', Component: ClassroomItemPage },
      { path: 'admin/image-cleanup', Component: AdminImageCleanupPage },
      { path: 'admin/audio-cleanup', Component: AdminAudioCleanupPage },
      { path: 'users', Component: UsersListPage },
      { path: 'admins', Component: AdminsListPage },
      { path: 'login', Component: LoginRedirect },
      // Old /signup links: the home page with the access-code popup open
      // (pages/SignupPage.js, components/SignupDialog.js).
      { path: 'signup', Component: SignupPage },
      { path: '*', Component: NotFoundPage },
    ],
  },
];

export const AppRoutes = () => useRoutes(routes);
