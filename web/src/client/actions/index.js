import shrinkImage from '../utils/shrinkImage';
import { quizCardsOf, oneNoteCards } from '../utils/quizCards';
import { materialOf } from '../utils/stretch';
import axios from 'axios';
import { isNativeApp } from '../native/platform';
import { nativeSignOut } from '../native/auth';
import { rememberScheduledNotice } from '../utils/deletionDate';
import { clearOfflineData, itemDeleted, notebookDeleted, notebookRenamed } from '../offline/downloads';
// What the first screen needs is asked with requestSavedFirst: in the iPhone
// app, just after it opens, the phone's saved copy shows at once and the
// server's answer follows (offline/apiCache.js). Elsewhere it's a plain request.
import { requestSavedFirst } from '../offline/apiCache';
import { applyPlaces, arrangement, toPlaces } from '../utils/projectArrange';
import { todayDate } from '../utils/projectSchedule';
import {
  projectsOfflineWanted, isProjectsOffline, hasPendingProjectChanges, goneOffline, savedProjectsCopy,
  queueProjectChange, syncProjects, forgetProjectsOffline,
} from '../offline/projectsOffline';
import { rememberSignedIn, signedInOffline, forgetSignedIn } from '../utils/offlineSignIn';
import {
  isQueueing, queueCardCreate, queueCardUpdate, queueItemColors, queueItemTags, queueQuizSave, queueQuizDelete,
  queueBookmark, queueBookmarksClear,
} from '../offline/outbox';

export const FETCH_USERS = 'fetch_users';
export const fetchUsers = () => async (dispatch, getState, api) => {
  try {
    const res = await api.get('/users');
    dispatch({ type: FETCH_USERS, payload: res });
  } catch (err) {
    // 401/403 (not admin) or 500 — show an empty list rather than crashing.
    dispatch({ type: FETCH_USERS, payload: { data: [] } });
  }
};

export const FETCH_CURRENT_USER = 'fetch_current_user';
// Who's signed in, asked at start-up. On myremembrancer.com (computers) the
// answer is also remembered, so the site can start with no connection
// (utils/offlineSignIn.js): then the remembered answer is used, and the
// question is asked again when the connection comes back.
export const fetchCurrentUser = () => async (dispatch, getState, api) => {
  try {
    await requestSavedFirst(api, { method: 'get', url: '/auth/current_user' },
      (res) => { rememberSignedIn(res.data); dispatch({ type: FETCH_CURRENT_USER, payload: res }); });
  } catch (err) {
    const remembered = !err.response && signedInOffline();
    if (!remembered) throw err;
    dispatch({ type: FETCH_CURRENT_USER, payload: { data: remembered } });
    window.addEventListener('online', () => { dispatch(fetchCurrentUser()).catch(() => {}); }, { once: true });
  }
};

// Sign-up needs an access code from the administrator for now
// (pages/SignupPage.js). The server checks it (POST /auth/signup-code), so
// the code isn't in the website's code. Resolves true, or rejects with the
// message to show.
export const checkSignupCode = (code) => async (dispatch, getState, api) => {
  let res;
  try {
    res = await api.post('/auth/signup-code', { code }, JSON_HEADERS);
  } catch (err) {
    throw new Error('Couldn’t check the code. Check your connection and try again.');
  }
  // Only a clear yes counts: anything else (a wrong code, or a page instead
  // of an answer) stops here.
  const data = res && res.data;
  if (data && data.ok === true) return true;
  throw new Error((data && typeof data.message === 'string' && data.message)
    || 'That code isn’t right. Ask the administrator for the access code.');
};

export const SET_CURRENT_WORD = "set_current_word";
export const SET_CURRENT_WORD_TYPE = "set_current_word_type";
export const SET_CURRENT_WORDBOOK = "set_current_wordbook";

// Shared JSON headers for POST bodies.
const JSON_HEADERS = { headers: { 'content-type': 'application/json' } };

// Clear the current word/card selection (e.g. when landing on the Words page,
// so a card viewed inside a cardbook doesn't linger there).
export const clearCurrentSelection = () => (dispatch) => {
  dispatch({ type: SET_CURRENT_WORD, payload: '' });
  dispatch({ type: SET_CURRENT_WORD_TYPE, payload: 'word' });
  dispatch({ type: FETCH_CARD_DATA, payload: null });
};

// What to tell the user when a request fails: the server's own message when
// it sent one, else whether it timed out or the connection dropped.
/**
 * A save the server answered without confirming it (no note in its reply).
 * Thrown so the editor treats it as failed: it stays open, keeps the text
 * and its copy on this device (useDraft), and offers Try again. (A signed-out
 * save used to come back like this and was taken as saved: 2026-11-21.)
 */
const notConfirmed = () => Object.assign(
  new Error("The server didn't confirm the save. Your text is kept; try again."), { notConfirmed: true });

/** Whether a request failed because the user is signed out (401). */
export const isSignedOutError = (err) => Boolean(err && err.response && err.response.status === 401);

export const requestErrorMessage = (err, fallback = "Something went wrong. Try again.") => {
  if (err && err.notConfirmed) return err.message;
  // No connection, and nothing downloaded for it (offline/apiCache.js).
  if (err && err.isOffline) return "You're offline, and this wasn't downloaded.";
  if (err && (err.code === 'ECONNABORTED' || err.code === 'ETIMEDOUT')) {
    return "The server is taking too long to answer. Check your connection and try again.";
  }
  if (err && !err.response) {
    return "Couldn't reach the server. Check your connection and try again.";
  }
  const data = err.response.data;
  if (typeof data === 'string' && data && data.length < 300 && !data.startsWith('<')) return data;
  if (data && typeof data.error === 'string') return data.error;
  return fallback;
};

export const FETCH_WORD_DATA = 'fetch_word_data';
export const PROMOTE_HISTORY_WORD = 'promote_history_word';

// Counts word/card selections. A word lookup that answers after a newer
// selection was made is ignored, so a slow answer for an earlier word never
// replaces the current one.
let latestSelection = 0;

// The word data in the store records which word it is for (`word`), so the
// word page can tell its own data from a previous word's still-loading one.
export const fetchWordData = (word) => async (dispatch, getState, api) => {
  const selection = ++latestSelection;

  dispatch({
    type: SET_CURRENT_WORD,
    payload: word
  });

  // The current selection is a dictionary word, not a card.
  dispatch({ type: SET_CURRENT_WORD_TYPE, payload: 'word' });
  dispatch({ type: FETCH_CARD_DATA, payload: null });

  // Optimistically move the searched word to the top of the recently-searched
  // list right away (the backend also persists this order). Normalized to match
  // how history is stored (trimmed + lowercased).
  const normalized = (word || '').trim().toLowerCase();
  if (getState().auth && normalized) {
    dispatch({ type: PROMOTE_HISTORY_WORD, payload: normalized });
  }

  let data;
  try {
    data = (await api.get(`/dictionary?search=${encodeURIComponent(word)}&json=y`)).data;
  } catch (err) {
    // Shown where the definitions go (the server reports "not found" the
    // same way, in `Error`), so the page never waits forever.
    data = { definitions: {}, images: [], Error: requestErrorMessage(err, "Couldn't look up this word. Try again."), retryable: true };
  }
  if (selection !== latestSelection) return;

  dispatch({
    type: FETCH_WORD_DATA,
    payload: { data: { ...data, word } }
  });

  // Signed in: the lookup also brought the user's own things for this word
  // (one request instead of five on a slow connection): their note, own
  // images, and which notebooks hold it. Source thumbs are read from the
  // word data by SearchResult. Anything missing (an older server, or a part
  // that failed there) is fetched on its own as before.
  if (!getState().auth || data.Error) return;
  const personal = data.personal || {};
  if ('note' in personal) {
    dispatch({ type: SET_WORD_NOTE, payload: { word, content: personal.note || null } });
  } else {
    dispatch(fetchWordNote(word));
  }
  if (Array.isArray(personal.myImages)) {
    dispatch({ type: SET_MY_WORD_IMAGES, payload: { word, images: personal.myImages } });
  } else {
    dispatch(fetchMyWordImages(word));
  }
  if (Array.isArray(personal.notebooks)) {
    dispatch({ type: FETCH_WORD_WORDBOOKS, payload: { data: personal.notebooks } });
  } else {
    dispatch(fetchWordWordbooks(word));
  }
};

// ---------------------------------------------------------------------------
// Per-word notes: a personal note attached to a dictionary word.
// ---------------------------------------------------------------------------
export const SET_WORD_NOTE = 'set_word_note';

export const fetchWordNote = (word) => async (dispatch, getState, api) => {
  // Clear any prior word's note first so a stale one never shows.
  dispatch({ type: SET_WORD_NOTE, payload: { word, content: null } });
  try {
    const res = await api.get(`/dictionary/note?word=${encodeURIComponent(word)}`);
    dispatch({ type: SET_WORD_NOTE, payload: { word, content: (res.data && res.data.content) || null } });
  } catch (err) {
    // leave it empty
  }
};

export const saveWordNote = (word, content) => async (dispatch, getState, api) => {
  const res = await api.post('/dictionary/note', { word, content }, JSON_HEADERS);
  dispatch({ type: SET_WORD_NOTE, payload: { word, content: (res.data && res.data.content) || null } });
};

export const deleteWordNote = (word) => async (dispatch, getState, api) => {
  await api.post('/dictionary/note/delete', { word }, JSON_HEADERS);
  dispatch({ type: SET_WORD_NOTE, payload: { word, content: null } });
};

// Per-user, per-word dictionary-source thumbs. Return the { source: 1|-1 } map;
// SearchResult keeps it in local state so voting never re-sorts the live view.
export const fetchSourceVotes = (word) => async (dispatch, getState, api) => {
  try {
    const res = await api.get(`/dictionary/source-votes?word=${encodeURIComponent(word)}`);
    return (res.data && res.data.votes) || {};
  } catch (err) {
    return {};
  }
};
export const setSourceVote = (word, source, vote) => async (dispatch, getState, api) => {
  try {
    const res = await api.post('/dictionary/source-vote', { word, source, vote }, JSON_HEADERS);
    return (res.data && res.data.votes) || {};
  } catch (err) {
    return null;
  }
};

// Look a word up without selecting it or touching search history. Used by the
// notebook's "Add" sheet to preview a word before adding it.
export const lookupWord = (word) => async (dispatch, getState, api) => {
  const res = await api.get(`/dictionary?search=${encodeURIComponent(word)}&json=y`);
  return res.data;
};

// ---------------------------------------------------------------------------
// Cards
// ---------------------------------------------------------------------------

export const FETCH_CARD_DATA = 'fetch_card_data';
export const OPEN_CARD_EDITOR = 'open_card_editor';
export const CLOSE_CARD_EDITOR = 'close_card_editor';

export const openCardEditor = (payload = {}) => ({ type: OPEN_CARD_EDITOR, payload });
export const closeCardEditor = () => ({ type: CLOSE_CARD_EDITOR });

// Floating note windows (desktop). `mode` on = clicking a note opens it in a
// draggable/resizable window instead of the main pane; several can be open.
export const TOGGLE_NOTE_WINDOW_MODE = 'toggle_note_window_mode';
export const OPEN_NOTE_WINDOW = 'open_note_window';
export const CLOSE_NOTE_WINDOW = 'close_note_window';
export const FOCUS_NOTE_WINDOW = 'focus_note_window';

export const toggleNoteWindowMode = () => ({ type: TOGGLE_NOTE_WINDOW_MODE });
// `notebook`: the notebook it was opened from (the window's "Open on page"
// opens it there; NoteWindow.js finds one when it isn't known).
export const openNoteWindow = (item, notebook = '') => ({ type: OPEN_NOTE_WINDOW, payload: { cardId: item.id, title: item.title, notebook } });
export const closeNoteWindow = (id) => ({ type: CLOSE_NOTE_WINDOW, payload: id });
export const focusNoteWindow = (id) => ({ type: FOCUS_NOTE_WINDOW, payload: id });

// Fetch a card's content without selecting it (used to build a notebook's
// read-aloud queue).
export const getCardContent = (cardId) => async (dispatch, getState, api) => {
  const res = await api.post('/wordbook/card/get', { card_id: cardId }, JSON_HEADERS);
  return res.data ? (res.data.content || '') : '';
};

// Load a card's content (lazy, on click) and make it the current selection.
// ---- Note properties (hidden key/value pairs; api/card-properties.js) ----
// SET_CARD_PROPERTIES updates the open note and the notebook's list copy.
export const SET_CARD_PROPERTIES = 'set_card_properties';

/**
 * Every property key on your notes with its values and counts, most used
 * first: [{ key, count, values: [{ value, count }] }] (the popup's
 * suggestions). Not kept in the store: asked for each time the popup opens,
 * so it's current.
 */
export const fetchPropertyNames = () => async (dispatch, getState, api) => {
  const res = await api.get('/wordbook/card-property-names');
  return (res.data && res.data.keys) || [];
};

/**
 * Replace a note's properties ({ key: value }; {} removes them all).
 * Resolves to what the server kept (trimmed, empty values dropped) and shows
 * it everywhere; rejects if it wasn't saved (the caller says so).
 */
export const saveCardProperties = (cardId, properties) => async (dispatch, getState, api) => {
  const res = await api.post('/wordbook/card/properties', { card_id: cardId, properties }, JSON_HEADERS);
  const saved = (res.data && res.data.properties) || null;
  if (!saved) throw new Error("Couldn't save the properties.");
  dispatch({ type: SET_CARD_PROPERTIES, payload: { cardId, properties: saved } });
  return saved;
};

export const fetchCardData = (cardId) => async (dispatch, getState, api) => {
  latestSelection++; // a word lookup still loading is now out of date
  dispatch({ type: SET_CURRENT_WORD, payload: cardId });
  dispatch({ type: SET_CURRENT_WORD_TYPE, payload: 'card' });
  // Clear any dictionary result so a prior word's images/definitions don't linger.
  dispatch({ type: FETCH_WORD_DATA, payload: { data: { word: cardId, definitions: {}, images: [] } } });

  const selection = latestSelection;
  // Shown once, or twice in the iPhone app (the phone's copy, then the
  // server's). `noteOpened` puts it among the recent notes, whose copies are
  // kept (offline/recent.js).
  const show = (card) => {
    if (selection !== latestSelection) return; // a newer word or note was picked
    dispatch({ type: FETCH_CARD_DATA, payload: card });
  };
  try {
    await requestSavedFirst(api, {
      method: 'post', url: '/wordbook/card/get', data: { card_id: cardId }, ...JSON_HEADERS, noteOpened: true,
    }, (res) => show(res.data));
  } catch (err) {
    // The note view shows this with "Try again" instead of a spinner forever.
    show({ card_id: cardId, loadError: requestErrorMessage(err, "Couldn't load this note. Try again.") });
  }
  if (selection !== latestSelection) return;

  // Which wordbooks currently contain this card (drives the selection popup).
  dispatch(fetchWordWordbooks(cardId));
};

// Create a new card and add it to the given wordbooks in one request.
// Resolves to the new card ({ card_id, title, content }) so the caller can open it.
//
// The editor stays open ("Saving…") until the caller has opened the new note
// and closes it (CardEditorInline.js). Closing it here, before the note was
// open, showed the notebook for a moment in between. The new note is made
// the open one right away, from what the save returned, so it's there the
// moment the editor closes (the notebook page then loads it again by its
// address, as for any note).
// `open: false` (the side panel's New note popup, NewNotePopup.js) leaves
// the note you're reading on screen instead of showing the new one.
export const createCard = (title, content, wordbooks = [], { open = true } = {}) => async (dispatch, getState, api) => {
  // Offline in the iPhone app: kept on the phone and sent later (offline/outbox.js).
  const res = isQueueing()
    ? { data: await queueCardCreate(title, content, wordbooks) }
    : await api.post('/wordbook/card/create', { title, content, wordbooks }, JSON_HEADERS);
  const card = res.data;
  if (!card || !card.card_id) throw notConfirmed();
  if (open) {
    latestSelection++; // a word or note still loading is now out of date
    dispatch({ type: SET_CURRENT_WORD, payload: card.card_id });
    dispatch({ type: SET_CURRENT_WORD_TYPE, payload: 'card' });
    dispatch({ type: FETCH_CARD_DATA, payload: card });
  }

  // The notebook's list, with the new note in it, before the note opens:
  // otherwise the notebook would think the open note isn't in it and go
  // back to the list (WordbookPage.js).
  const currentWordbook = getState().currentWordbook;
  if (currentWordbook) {
    await dispatch(fetchWordbookWords(currentWordbook));
  }
  return card;
};

// Edit an existing card. Because a card is stored once, this updates it in
// every wordbook it belongs to.
// `open: false` (editing in a note window, NoteWindow.js) leaves the page
// as it is: the note shown there is refreshed only if it's this same note,
// and the page's own editor isn't closed. `closeEditor: false` (the editor's
// own Save, CardEditorInline) keeps the page's editor open after saving:
// you leave it with ✕. Returns the saved card.
export const updateCard = (cardId, title, content, { open = true, closeEditor: close = true } = {}) => async (dispatch, getState, api) => {
  // Offline in the iPhone app: kept on the phone and sent later (offline/outbox.js).
  const res = isQueueing()
    ? { data: await queueCardUpdate(cardId, title, content) }
    : await api.post('/wordbook/card/update', { card_id: cardId, title, content }, JSON_HEADERS);
  if (!res.data || res.data.card_id !== cardId) throw notConfirmed();

  // Refresh the open card viewer with the new content.
  if (open || getState().currentWord === cardId) dispatch({ type: FETCH_CARD_DATA, payload: res.data });
  if (open && close) dispatch(closeCardEditor());

  // Refresh the list so the (possibly renamed) title updates in the chip list.
  const currentWordbook = getState().currentWordbook;
  if (currentWordbook) {
    dispatch(fetchWordbookWords(currentWordbook));
  }
  return res.data;
};

// Delete a card everywhere (from every wordbook).
export const deleteCard = (cardId) => async (dispatch, getState, api) => {
  await api.post('/wordbook/card/delete', { card_id: cardId }, JSON_HEADERS);
  itemDeleted(`card:${cardId}`); // no download of it to keep (offline/downloads.js)
  // Its tags go too: they're kept apart from the note (dictionary_item_tags),
  // and a deleted note would otherwise still show on Tags and in tag views.
  try {
    await api.post('/tags', { type: 'card', id: cardId, tags: [] }, JSON_HEADERS);
  } catch (err) { /* the note is gone either way */ }

  dispatch(closeCardEditor());
  dispatch({ type: FETCH_CARD_DATA, payload: null });
  dispatch({ type: SET_CURRENT_WORD, payload: '' });
  dispatch({ type: SET_CURRENT_WORD_TYPE, payload: 'word' });

  const currentWordbook = getState().currentWordbook;
  if (currentWordbook) {
    dispatch(fetchWordbookWords(currentWordbook));
  }
};

// Add/remove the *current item* (word or card) to/from a wordbook. Used by the
// wordbook-selection popup so one checkbox works for both kinds.
export const addItemToWordbook = (wordbook) => async (dispatch, getState, api) => {
  const state = getState();
  if (state.currentWordType === 'card') {
    const res = await api.post('/wordbook/card/add',
      { wordbook, card_id: state.currentWord }, JSON_HEADERS);
    if (wordbook === state.currentWordbook) {
      dispatch({ type: FETCH_WORDBOOK_WORDS, payload: res });
    }
    dispatch(fetchWordWordbooks(state.currentWord));
  } else {
    dispatch(addWordbookWord(wordbook, state.currentWord));
  }
};

export const removeItemFromWordbook = (wordbook) => async (dispatch, getState, api) => {
  const state = getState();
  if (state.currentWordType === 'card') {
    const res = await api.post('/wordbook/card/remove',
      { wordbook, card_id: state.currentWord }, JSON_HEADERS);
    if (wordbook === state.currentWordbook) {
      dispatch({ type: FETCH_WORDBOOK_WORDS, payload: res });
    }
    dispatch(fetchWordWordbooks(state.currentWord));
  } else {
    dispatch(deleteWordbookWord(wordbook, state.currentWord));
  }
};

// Remove a specific card (by id) from a specific wordbook. Used by the chip's
// × button, which must target that chip regardless of the current selection.
export const deleteWordbookCard = (wordbook, cardId) => async (dispatch, getState, api) => {
  const res = await api.post('/wordbook/card/remove',
    { wordbook, card_id: cardId }, JSON_HEADERS);
  dispatch({ type: FETCH_WORDBOOK_WORDS, payload: res });

  // If the removed card was the current selection, refresh its wordbook list.
  if (getState().currentWord === cardId) {
    dispatch(fetchWordWordbooks(cardId));
  }
};

export const FETCH_USER_HISTORY = 'fetch_user_history';
export const fetchUserHistory = (word) => async (dispatch, getState, api) => {

  const res = await api.get(`/dictionary/history`);

  //console.log("user history result:");
  //console.log(res.data);

  dispatch({
    type: FETCH_USER_HISTORY,
    payload: res
  });
};

// Remove a single word from the user's search history, then reload the list.
export const deleteHistoryWord = (word) => async (dispatch, getState, api) => {
  await api.get(`/dictionary/history/delete?word=${encodeURIComponent(word)}`);
  dispatch(fetchUserHistory());
};

// Clear the whole history. There is no bulk-delete endpoint, so delete each
// distinct word (the list is deduped) and then reload.
export const clearUserHistory = () => async (dispatch, getState, api) => {
  const words = getState().userHistory || [];
  await Promise.all(
    words.map((w) => api.get(`/dictionary/history/delete?word=${encodeURIComponent(w)}`))
  );
  dispatch(fetchUserHistory());
};

export const LOGOUT_CURRENT_USER = 'logout_current_user';
export const logoutCurrentUser = () => async (dispatch, getState, api) => {

  dispatch({
    type: SET_CURRENT_WORD,
    payload: ""
  });

  // My Projects changes made offline and still waiting: send them while
  // still signed in (if there's a connection), before the copy is cleared.
  if (hasPendingProjectChanges() && !isProjectsOffline()) await syncProjects().catch(() => {});

  // The iPhone app keeps its own tokens (native/auth.js); the website's
  // are cookies the server clears.
  if (isNativeApp()) await nativeSignOut();
  else await api.get('auth/logout');
  // Downloads belong to the account: none stay on the device after log out.
  await clearOfflineData();
  forgetSignedIn();
  await forgetProjectsOffline();

  dispatch({
    type: LOGOUT_CURRENT_USER,
  });

};

// Ask for the signed-in account to be deleted, 7 days from now
// (api/account.js: marked, and signed out on every device), then sign out
// here: the iPhone app forgets its tokens and its downloads. `username` must
// be the signed-in user's name, and `proof` the fresh sign-in that confirms it
// ({ code, code_verifier?, via: 'app' | 'web' }; components/DeleteAccount.js);
// the server checks both. Returns when it will be deleted (ISO time); throws
// with a message to show if the server refused or couldn't do it.
export const deleteAccount = (username, proof) => async (dispatch, getState, api) => {
  let dueAt;
  try {
    dueAt = (await api.post('/auth/delete-account', { username, ...proof }, JSON_HEADERS)).data.deletion_due_at;
  } catch (err) {
    throw new Error(requestErrorMessage(err, "Your account couldn't be scheduled for deletion. Please try again."));
  }
  rememberScheduledNotice(dueAt); // the start page says when (before it's shown)
  forgetSignedIn();
  await forgetProjectsOffline();
  if (isNativeApp()) await nativeSignOut();
  await clearOfflineData({ send: false });
  dispatch({ type: SET_CURRENT_WORD, payload: '' });
  dispatch({ type: LOGOUT_CURRENT_USER });
  return dueAt;
};

// Keep the account: it was waiting to be deleted, and the user signed in
// again and chose to keep it (components/PendingDeletion.js).
export const ACCOUNT_KEPT = 'account_kept';
export const keepAccount = () => async (dispatch, getState, api) => {
  try {
    await api.post('/auth/keep-account', {}, JSON_HEADERS);
  } catch (err) {
    throw new Error(requestErrorMessage(err, "Couldn't keep your account. Please try again."));
  }
  dispatch({ type: ACCOUNT_KEPT });
};

export const FETCH_ADMINS = 'fetch_admins';
export const fetchAdmins = () => async (dispatch, getState, api) => {
  try {
    const res = await api.get('/admins');
    dispatch({ type: FETCH_ADMINS, payload: res });
  } catch (err) {
    // 401/403 (not admin) or 500 — show an empty list rather than crashing.
    dispatch({ type: FETCH_ADMINS, payload: { data: [] } });
  }
};

export const ADD_WORDBOOK = 'add_wordbook';
export const ADD_WORDBOOK_ERROR_MESSAGE = 'add_wordbook_error_message';
export const ADD_WORDBOOK_CLEAR_ERROR_MESSAGE = 'add_wordbook_clear_error_message';

// kind: "wordbook" (My Wordbooks' New) or "notebook" (everywhere else).
export const addWordbook = (name, kind = 'notebook') => async (dispatch, getState, api) => {
  try {
    console.log("addWordbook called 1");

    const res = await api.post('/wordbook/add',
      { name, ...(kind === 'wordbook' ? { kind } : {}) },
      {
        headers: {
          'content-type': 'application/json'
        }
      }
    );

    console.log("addWordbook called 2");
    console.log(JSON.stringify(res.data));

    dispatch({
      type: ADD_WORDBOOK,
      payload: res
    });
    // Known at once, so the new one opens with the right list to go back to.
    dispatch({ type: SET_WORDBOOK_KIND, payload: { name: name.trim(), kind } });
    return true;

  }
  catch (err) {
    //#region error handle
    let errorMessage;
    if (!err.response || !err.response.data) {
      errorMessage = "Something went wrong."
    }
    else {
      errorMessage = err.response.data;
    }

    console.log(errorMessage);

    dispatch({
      type: ADD_WORDBOOK_ERROR_MESSAGE,
      payload: {
        action_type: ADD_WORDBOOK_ERROR_MESSAGE,
        message: errorMessage
      }
    });
    return false;

    //#endregion error handle

  }

};

// start
export const DELETE_WORDBOOK = 'delete_wordbook';
export const DELETE_WORDBOOK_ERROR_MESSAGE = 'delete_wordbook_error_message';
export const DELETE_WORDBOOK_CLEAR_ERROR_MESSAGE = 'delete_wordbook_clear_error_message';

export const deleteWordbook = (name) => async (dispatch, getState, api) => {
  try {

    console.log("deleteWordbook called 1");


    const res = await api.post('/wordbook/delete',
      { name },
      {
        headers: {
          'content-type': 'application/json'
        }
      }
    );
    console.log("deleteWordbook called");
    console.log(JSON.stringify(res.data));

    dispatch({
      type: DELETE_WORDBOOK,
      payload: res
    });
    notebookDeleted(name); // nor of the notebook (offline/downloads.js)

  }
  catch (err) {
    //#region error handle
    let errorMessage;
    if (!err.response || !err.response.data) {
      errorMessage = "Something went wrong."
    }
    else {
      errorMessage = err.response.data;
    }

    console.log(errorMessage);

    dispatch({
      type: DELETE_WORDBOOK_ERROR_MESSAGE,
      payload: {
        action_type: DELETE_WORDBOOK_ERROR_MESSAGE,
        message: errorMessage
      }
    });

    //#endregion error handle

  }

};
// finish

export const FETCH_WORDBOOKS = 'fetch_wordbooks';
export const fetchWordbooks = () => async (dispatch, getState, api) => {
  await requestSavedFirst(api, { method: 'get', url: '/wordbook/list' },
    (res) => dispatch({ type: FETCH_WORDBOOKS, payload: res }));
};

// Preview = wordbook name -> comma-joined first few words. Stored separately so
// the plain `wordbooks` name array (used elsewhere) keeps its shape.
export const FETCH_WORDBOOK_PREVIEWS = 'fetch_wordbook_previews';
export const fetchWordbookPreviews = () => async (dispatch, getState, api) => {
  await requestSavedFirst(api, { method: 'get', url: '/wordbook/list?preview=y' },
    (res) => dispatch({ type: FETCH_WORDBOOK_PREVIEWS, payload: res }));
};

// ---------------------------------------------------------------------------
// Sorting My Notebooks
// ---------------------------------------------------------------------------

// When each notebook was last updated (a note added or edited), for the
// "Recently updated" sort: { [name]: ISO time | null }. The same answer says
// each one's kind, which decides whether My Wordbooks or My Notebooks lists
// it: { [name]: "wordbook" | "notebook" }.
export const FETCH_WORDBOOK_UPDATED = 'fetch_wordbook_updated';
export const FETCH_WORDBOOK_KINDS = 'fetch_wordbook_kinds';
export const SET_WORDBOOK_KIND = 'set_wordbook_kind';
export const WORDBOOK_KIND_RENAMED = 'wordbook_kind_renamed';
export const fetchWordbookUpdated = () => async (dispatch, getState, api) => {
  const show = (rows) => {
    const updated = {};
    const kinds = {};
    (Array.isArray(rows) ? rows : []).forEach(({ name, updated: time, kind }) => {
      updated[name] = time;
      kinds[name] = kind === 'wordbook' ? 'wordbook' : 'notebook';
    });
    dispatch({ type: FETCH_WORDBOOK_UPDATED, payload: updated });
    dispatch({ type: FETCH_WORDBOOK_KINDS, payload: kinds });
  };
  try {
    await requestSavedFirst(api, { method: 'get', url: '/wordbook/list?meta=y' }, (res) => show(res.data));
  } catch (err) {
    // Without kinds, everything counts as a notebook, so My Notebooks still
    // shows rather than waiting forever.
    if (getState().wordbookKinds === null) dispatch({ type: FETCH_WORDBOOK_KINDS, payload: {} });
  }
};

// How My Notebooks is sorted ("az" | "updated" | "custom"), saved on the
// account so every device opens with the last one used.
export const SET_NOTEBOOK_SORT = 'set_notebook_sort';
export const fetchNotebookSort = () => async (dispatch, getState, api) => {
  const show = (data) => dispatch({ type: SET_NOTEBOOK_SORT, payload: (data && data.sort) || 'az' });
  try {
    await requestSavedFirst(api, { method: 'get', url: '/wordbook/sort' }, (res) => show(res.data));
  } catch (err) { show(null); /* the default; a preference never breaks the page */ }
};

export const saveNotebookSort = (sort) => async (dispatch, getState, api) => {
  dispatch({ type: SET_NOTEBOOK_SORT, payload: sort });
  try {
    await api.post('/wordbook/sort', { sort }, JSON_HEADERS);
  } catch (err) { /* the list is already re-sorted; it just won't be remembered */ }
};

// How each notebook's items are sorted (utils/itemSort.js), saved on the
// account: { [notebook]: sort }. Loaded once; null until then.
export const SET_ITEM_SORTS = 'set_item_sorts';
export const fetchItemSorts = () => async (dispatch, getState, api) => {
  const show = (data) => dispatch({ type: SET_ITEM_SORTS, payload: (data && data.sorts) || {} });
  try {
    await requestSavedFirst(api, { method: 'get', url: '/wordbook/item-sorts' }, (res) => show(res.data));
  } catch (err) { show(null); /* My order everywhere; a preference never breaks the page */ }
};

export const saveItemSort = (wordbook, sort) => async (dispatch, getState, api) => {
  dispatch({ type: SET_ITEM_SORTS, payload: { ...(getState().itemSorts || {}), [wordbook]: sort } });
  try {
    await api.post('/wordbook/item-sort', { wordbook, sort }, JSON_HEADERS);
  } catch (err) { /* re-sorted on screen; it just won't be remembered */ }
};

// Colours given to notes and words (utils/itemColors.js), saved on the
// account: { "<type>#<id>": colour }. Loaded once; null until then.
export const SET_ITEM_COLORS = 'set_item_colors';
export const fetchItemColors = () => async (dispatch, getState, api) => {
  const show = (data) => dispatch({ type: SET_ITEM_COLORS, payload: (data && data.colors) || {} });
  try {
    await requestSavedFirst(api, { method: 'get', url: '/wordbook/item-colors' }, (res) => show(res.data));
  } catch (err) { show(null); /* no colours shown; never breaks the page */ }
};

// Colour items (color null = none). Shown at once; if saving fails, the
// saved colours are loaded back so the screen matches what's kept.
export const saveItemColors = (items, color) => async (dispatch, getState, api) => {
  const next = { ...(getState().itemColors || {}) };
  items.forEach((item) => {
    const k = `${item.type}#${item.id}`;
    if (color) next[k] = color; else delete next[k];
  });
  dispatch({ type: SET_ITEM_COLORS, payload: next });
  if (isQueueing()) { await queueItemColors(items, color, next); return; } // sent later (offline/outbox.js)
  try {
    await api.post('/wordbook/item-colors',
      { items: items.map(({ type, id }) => ({ type, id })), color: color || null }, JSON_HEADERS);
  } catch (err) {
    dispatch(fetchItemColors());
    throw err;
  }
};

// Save "My order" after a drag. The list moves at once; if saving fails, the
// saved order is fetched back so the screen doesn't show an order that wasn't
// kept.
export const reorderWordbooks = (names) => async (dispatch, getState, api) => {
  dispatch({ type: FETCH_WORDBOOKS, payload: { data: names } });
  try {
    await api.post('/wordbook/reorder', { wordbooks: names }, JSON_HEADERS);
  } catch (err) {
    dispatch(fetchWordbooks());
  }
};

// Rejects with an Error carrying the server's message (e.g. name already
// taken) so the rename form can show it.
export const renameWordbook = (wordbook, name) => async (dispatch, getState, api) => {
  try {
    // Time out rather than leave the rename sheet stuck on "Saving…".
    await api.post('/wordbook/rename', { wordbook, name }, { ...JSON_HEADERS, timeout: 20000 });
  } catch (err) {
    const message = err.response && typeof err.response.data === 'string' && err.response.data
      ? err.response.data
      : "Couldn't rename the notebook. Refresh the page to check whether it was renamed.";
    throw new Error(message);
  }

  notebookRenamed(wordbook, name.trim()); // its download follows (offline/downloads.js)
  dispatch({ type: WORDBOOK_KIND_RENAMED, payload: { from: wordbook, to: name.trim() } });
  if (getState().currentWordbook === wordbook) {
    dispatch({ type: SET_CURRENT_WORDBOOK, payload: name.trim() });
  }
  dispatch(fetchWordbooks());
  dispatch(fetchWordbookPreviews());
};

export const ADD_WORDBOOK_WORD = 'add_wordbook_word';
export const ADD_WORDBOOK_WORD_ERROR_MESSAGE = 'add_wordbook_word_error_message';
export const ADD_WORDBOOK_WORD_CLEAR_ERROR_MESSAGE = 'add_wordbook_word_clear_error_message';

export const addWordbookWord = (wordbook, word) => async (dispatch, getState, api) => {
  try {

    //console.log("addWordbookWord called");
    const res = await api.post('/wordbook/word/add',
      { wordbook, word },
      {
        headers: {
          'content-type': 'application/json'
        }
      }
    );

    // The response is the item list of `wordbook`; only show it when that is
    // the notebook on screen (bookmarking into another notebook must not
    // replace the current notebook's list).
    if (wordbook === getState().currentWordbook) {
      dispatch({
        type: ADD_WORDBOOK_WORD,
        payload: res
      });
    }

    //console.log('Calling fetchWordWordbooks');
    dispatch(fetchWordWordbooks(word));

  }
  catch (err) {
    //#region error handle
    let errorMessage;
    if (!err.response || !err.response.data) {
      errorMessage = "Something went wrong."
    }
    else {
      errorMessage = err.response.data;
    }

    console.log(errorMessage);

    dispatch({
      type: ADD_WORDBOOK_WORD_ERROR_MESSAGE,
      payload: { action_type: ADD_WORDBOOK_WORD, message: errorMessage }
    });

    //#endregion error handle

  }
};

export const DELETE_WORDBOOK_WORD = 'delete_wordbook_word';
export const DELETE_WORDBOOK_WORD_ERROR_MESSAGE = 'delete_wordbook_word_error_message';
export const DELETE_WORDBOOK_WORD_CLEAR_ERROR_MESSAGE = 'delete_wordbook_word_clear_error_message';

export const deleteWordbookWord = (wordbook, word) => async (dispatch, getState, api) => {
  try {
    console.log("deleteWordbookWord called");
    console.log(`wordbook=${wordbook}`);

    const res = await api.post('/wordbook/word/delete',
      { wordbook, word },
      {
        headers: {
          'content-type': 'application/json'
        }
      });

    if (wordbook === getState().currentWordbook) {
      dispatch({
        type: DELETE_WORDBOOK_WORD,
        payload: res
      });
    }

    //console.log(`Calling ${fetchWordWordbooks}`);
    dispatch(fetchWordWordbooks(word));

  }
  catch (err) {
    //#region error handle
    let errorMessage;
    if (!err.response || !err.response.data) {
      errorMessage = "Something went wrong."
    }
    else {
      errorMessage = err.response.data;
    }

    console.log(errorMessage);

    dispatch({
      type: DELETE_WORDBOOK_WORD_ERROR_MESSAGE,
      payload: { action_type: DELETE_WORDBOOK_WORD_ERROR_MESSAGE, message: errorMessage }
    });

    //#endregion error handle

  }
};

export const FETCH_WORDBOOK_WORDS = 'fetch_wordbook_words';
export const FETCH_WORDBOOK_WORDS_IN_PROGRESS = 'fetch_wordbook_words_in_progress';

// Load a notebook's items. The list in the store records which notebook it
// is for (wordbookWordsFor), so a screen can keep showing a list it already
// has while it refreshes, and show a spinner only when it has none. A failure
// is recorded (wordbookWordsError) so the screen can offer "Try again"
// instead of waiting forever. An answer for a notebook that's no longer the
// current one is dropped.
export const FETCH_WORDBOOK_WORDS_FAILED = 'fetch_wordbook_words_failed';
export const fetchWordbookWords = (wordbookName) => async (dispatch, getState, api) => {
  dispatch({ type: FETCH_WORDBOOK_WORDS_IN_PROGRESS, payload: true });

  // Items are typed objects: { type: 'word'|'card', id, title, preview? }.
  // Nothing is auto-selected: the notebook opens on its item list, and the
  // item in the URL (if any) is loaded by WordbookPage. Shown once, or twice
  // just after the iPhone app opens (the phone's copy, then the server's).
  // While the copy shows, the list still counts as loading, so the page
  // doesn't decide "the open note is gone" from an old list.
  const done = () => dispatch({ type: FETCH_WORDBOOK_WORDS_IN_PROGRESS, payload: false });
  const show = (res) => {
    dispatch({ type: FETCH_WORDBOOK_WORDS_IN_PROGRESS, payload: !!res.fromSavedCopy });
    if (getState().currentWordbook && getState().currentWordbook !== wordbookName) return;
    dispatch({ type: FETCH_WORDBOOK_WORDS, payload: res, wordbook: wordbookName });
  };
  try {
    await requestSavedFirst(api,
      { method: 'post', url: '/wordbook/words', data: { wordbook: wordbookName }, ...JSON_HEADERS }, show, done);
  } catch (err) {
    dispatch({ type: FETCH_WORDBOOK_WORDS_IN_PROGRESS, payload: false });
    dispatch({ type: FETCH_WORDBOOK_WORDS_FAILED, payload: { wordbook: wordbookName, message: requestErrorMessage(err) } });
  }
};

// ---------------------------------------------------------------------------
// Sharing and the Inbox (API: api/routes/inboxRouter.js)
//
// The inbox list lives in the store (reducers/inboxReducer.js) so the nav
// badge, My Notebooks and the Inbox page all show the same count. Single
// items and the share/move/remove calls return their results to the caller
// instead, since only the component that asked needs them.
// ---------------------------------------------------------------------------

export const FETCH_INBOX = 'fetch_inbox';

// Turn an API error into a message to show the user: the server's own text
// when it sent one (e.g. "You can share up to 20 items a day"), else a
// generic fallback.
const apiErrorMessage = (err, fallback) =>
  err.response && typeof err.response.data === 'string' && err.response.data
    ? err.response.data
    : fallback;

// Load the signed-in user's inbox (newest first) into the store. Failures are
// ignored: a missing badge count isn't worth an error message.
export const fetchInbox = () => async (dispatch, getState, api) => {
  try {
    const res = await api.get('/inbox');
    dispatch({ type: FETCH_INBOX, payload: res.data });
  } catch (err) {
    // logged out or offline — keep whatever we had
  }
};

// Share a word or note with another user. `item` is { type: 'word'|'card', id }.
// Resolves when sent; rejects with an Error whose message can be shown as-is.
export const shareItem = (to, item) => async (dispatch, getState, api) => {
  try {
    await api.post('/inbox/share', { to, item }, JSON_HEADERS);
  } catch (err) {
    throw new Error(apiErrorMessage(err, "Couldn't share it. Try again."));
  }
};

// One inbox item in full (a note includes its content).
export const fetchInboxItem = (id) => async (dispatch, getState, api) => {
  try {
    const res = await api.post('/inbox/get', { id }, JSON_HEADERS);
    return res.data;
  } catch (err) {
    throw new Error(apiErrorMessage(err, "Couldn't open that item."));
  }
};

// Move an inbox item into a notebook. Resolves to { type, id } of the item as
// it now appears in that notebook, so the caller can open it there.
export const moveInboxItem = (id, wordbook) => async (dispatch, getState, api) => {
  try {
    const res = await api.post('/inbox/move', { id, wordbook }, JSON_HEADERS);
    dispatch(fetchInbox());
    return res.data;
  } catch (err) {
    throw new Error(apiErrorMessage(err, "Couldn't move it. Try again."));
  }
};

// Delete an inbox item.
export const removeInboxItem = (id) => async (dispatch, getState, api) => {
  try {
    await api.post('/inbox/remove', { id }, JSON_HEADERS);
    dispatch(fetchInbox());
  } catch (err) {
    throw new Error(apiErrorMessage(err, "Couldn't remove it. Try again."));
  }
};

// Save a new order for a notebook's items after a drag. `items` is the full
// list ({ type, id, title, … }) in its new order.
//
// This is an *optimistic update*: the new order goes into the store straight
// away, so the dragged row stays where it was dropped instead of snapping
// back while the request runs. The server then saves it and returns the list
// as stored. If saving fails, reloading the list puts back the order the
// server actually has, so the screen never shows an order that wasn't saved.
export const reorderWordbookItems = (wordbook, items) => async (dispatch, getState, api) => {
  dispatch({ type: FETCH_WORDBOOK_WORDS, payload: { data: items } });
  try {
    const res = await api.post('/wordbook/words/reorder',
      { wordbook, items: items.map((item) => item.id), needWordList: 'y' }, JSON_HEADERS);
    if (getState().currentWordbook === wordbook && Array.isArray(res.data)) {
      dispatch({ type: FETCH_WORDBOOK_WORDS, payload: res });
    }
  } catch (err) {
    dispatch(fetchWordbookWords(wordbook));
  }
};

// ---------------------------------------------------------------------------
// Image curation (admins only; API: api/image-curation.js)
//
// Images are shared by every user, so these change what everyone sees. The
// server checks the user is an admin; the app only shows the controls to
// admins.
// ---------------------------------------------------------------------------

export const SET_WORD_IMAGES = 'set_word_images';

// Replace the current word's image list in the store (the word page reads it
// from state.word.images).
export const setWordImages = (images) => ({ type: SET_WORD_IMAGES, payload: images });

// Server message for a failed curation request. Admin checks answer with JSON
// ({ error }), curation errors with plain text; fall back to a generic line.
const curationErrorMessage = (err, fallback) => requestErrorMessage(err, fallback);

const postCuration = async (api, url, body, fallback, options = {}) => {
  try {
    const res = await api.post(url, body, { ...JSON_HEADERS, ...options });
    return res.data;
  } catch (err) {
    throw new Error(curationErrorMessage(err, fallback));
  }
};

// Delete one image from a word. Optimistic: it disappears at once; if the
// request fails, the previous list comes back and the error is re-thrown.
export const deleteWordImage = (word, url) => async (dispatch, getState, api) => {
  const before = (getState().word && getState().word.images) || [];
  dispatch(setWordImages(before.filter((image) => image !== url)));
  try {
    const data = await postCuration(api, '/dictionary/images/delete', { word, url }, "Couldn't delete the image.");
    dispatch(setWordImages(data.images));
  } catch (err) {
    dispatch(setWordImages(before));
    throw err;
  }
};

// Undo a delete.
export const restoreWordImage = (word, url) => async (dispatch, getState, api) => {
  const data = await postCuration(api, '/dictionary/images/restore', { word, url }, "Couldn't restore the image.");
  dispatch(setWordImages(data.images));
};

// Fetch new images: `options` is { count } or { replaceAll: true }.
// Resolves to { added, requested } so the dialog can say what happened.
export const refreshWordImages = (word, options) => async (dispatch, getState, api) => {
  const data = await postCuration(api, '/dictionary/images/refresh', { word, ...options }, "Couldn't get new images.");
  dispatch(setWordImages(data.images));
  return { added: data.added, requested: data.requested };
};

// ---------------------------------------------------------------------------
// The user's own images for a word (private to them; see
// api/user-word-images.js). Kept in the store as { word, images } so the word
// page can tell its own list from a previous word's still-loading one.
// ---------------------------------------------------------------------------
export const SET_MY_WORD_IMAGES = 'set_my_word_images';
const setMyWordImages = (word, images) => ({ type: SET_MY_WORD_IMAGES, payload: { word, images } });

export const fetchMyWordImages = (word) => async (dispatch, getState, api) => {
  dispatch(setMyWordImages(word, []));
  try {
    const res = await api.get(`/word-images/mine?word=${encodeURIComponent(word)}`);
    if (getState().currentWord === word) dispatch(setMyWordImages(word, res.data.images || []));
  } catch (err) { /* logged out, or a hiccup: no own images shown */ }
};

// After an add or share: the user's list, and (when the reply has them) the
// word's shared images.
const applyWordImageReply = (dispatch, getState, word, data) => {
  dispatch(setMyWordImages(word, data.images || []));
  if (Array.isArray(data.shared) && getState().currentWord === word) dispatch(setWordImages(data.shared));
};

// Add an image from the device. `shared` (admins): straight into the word's
// shared images. Rejects with the server's message.
export const uploadWordImage = (word, original, shared) => async (dispatch, getState, api) => {
  const file = await shrinkImage(original); // large photos get much smaller
  try {
    const res = await api.post(
      `/word-images/upload?word=${encodeURIComponent(word)}${shared ? '&shared=1' : ''}`,
      file, { headers: { 'content-type': file.type || 'application/octet-stream' }, timeout: 120000 });
    applyWordImageReply(dispatch, getState, word, res.data);
  } catch (err) {
    throw new Error(curationErrorMessage(err, "Couldn't add the image."));
  }
};

// Add an image from a web address: the server saves its own copy.
export const addWordImageFromLink = (word, url, shared) => async (dispatch, getState, api) => {
  // The server downloads the image itself (up to 20s), so allow longer.
  const data = await postCuration(api, '/word-images/link', { word, url, shared: Boolean(shared) },
    "Couldn't add the image from that address.", { timeout: 45000 });
  applyWordImageReply(dispatch, getState, word, data);
};

// Remove one of the user's own images. Optimistic, like deleteWordImage.
export const removeMyWordImage = (word, url) => async (dispatch, getState, api) => {
  const mine = getState().myWordImages;
  const before = mine && mine.word === word ? mine.images : [];
  dispatch(setMyWordImages(word, before.filter((image) => image !== url)));
  try {
    const data = await postCuration(api, '/word-images/remove', { word, url }, "Couldn't remove the image.");
    dispatch(setMyWordImages(word, data.images));
  } catch (err) {
    dispatch(setMyWordImages(word, before));
    throw err;
  }
};

// Undo a remove.
export const restoreMyWordImage = (word, url) => async (dispatch, getState, api) => {
  const data = await postCuration(api, '/word-images/restore', { word, url }, "Couldn't put the image back.");
  dispatch(setMyWordImages(word, data.images));
};

// Admin: make one of their own images available to everyone.
export const shareMyWordImage = (word, url) => async (dispatch, getState, api) => {
  const data = await postCuration(api, '/word-images/share', { word, url }, "Couldn't make the image available to everyone.");
  applyWordImageReply(dispatch, getState, word, data);
};

// Admin: Brave image search on or off for the whole app.
export const SET_IMAGE_SEARCH_ENABLED = 'set_image_search_enabled';
export const fetchImageSearchEnabled = () => async (dispatch, getState, api) => {
  try {
    const res = await api.get('/admin/image-search');
    dispatch({ type: SET_IMAGE_SEARCH_ENABLED, payload: res.data.enabled !== false });
  } catch (err) { /* not an admin, or a hiccup: leave it unknown */ }
};
export const saveImageSearchEnabled = (enabled) => async (dispatch, getState, api) => {
  const data = await postCuration(api, '/admin/image-search', { enabled }, "Couldn't change image search.");
  dispatch({ type: SET_IMAGE_SEARCH_ENABLED, payload: data.enabled });
};

// Admin Images page: one page of every image in the system.
// Resolves to { images: [{ word, url }], cursor, total? }.
export const fetchAdminImages = (cursor) => async (dispatch, getState, api) => {
  try {
    const res = await api.get(`/admin/images${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''}`);
    return res.data;
  } catch (err) {
    throw new Error(curationErrorMessage(err, "Couldn't load images."));
  }
};

// Admin Images page: delete the selected images ([{ word, url }]).
export const deleteAdminImages = (items) => async (dispatch, getState, api) =>
  postCuration(api, '/admin/images/delete', { items }, "Couldn't delete the images.");

// --- Note-image cleanup (admin): archive orphans / restore all / clear archive ---
const adminErr = (err, fallback) =>
  new Error((err.response && err.response.data && (err.response.data.error || err.response.data)) || fallback);

export const getImageArchive = () => async (dispatch, getState, api) => {
  try { return (await api.get('/admin/image-archive')).data; }
  catch (err) { throw adminErr(err, "Couldn't load the archive."); }
};
export const sweepImageArchive = () => async (dispatch, getState, api) => {
  try { return (await api.post('/admin/image-archive/sweep', {}, JSON_HEADERS)).data; }
  catch (err) { throw adminErr(err, "Couldn't archive images."); }
};
export const restoreImageArchive = () => async (dispatch, getState, api) => {
  try { return (await api.post('/admin/image-archive/restore', {}, JSON_HEADERS)).data; }
  catch (err) { throw adminErr(err, "Couldn't restore images."); }
};
export const clearImageArchive = () => async (dispatch, getState, api) => {
  try { return (await api.post('/admin/image-archive/clear', {}, JSON_HEADERS)).data; }
  catch (err) { throw adminErr(err, "Couldn't clear the archive."); }
};

// --- Read-aloud audio cleanup (admin): archive unused / restore all / clear archive ---
export const getAudioArchive = () => async (dispatch, getState, api) => {
  try { return (await api.get('/admin/audio-archive')).data; }
  catch (err) { throw adminErr(err, "Couldn't load the audio status."); }
};
export const sweepAudioArchive = () => async (dispatch, getState, api) => {
  try { return (await api.post('/admin/audio-archive/sweep', {}, { ...JSON_HEADERS, timeout: 120000 })).data; }
  catch (err) { throw adminErr(err, "Couldn't archive audio."); }
};
export const restoreAudioArchive = () => async (dispatch, getState, api) => {
  try { return (await api.post('/admin/audio-archive/restore', {}, { ...JSON_HEADERS, timeout: 120000 })).data; }
  catch (err) { throw adminErr(err, "Couldn't restore audio."); }
};
export const clearAudioArchive = () => async (dispatch, getState, api) => {
  try { return (await api.post('/admin/audio-archive/clear', {}, JSON_HEADERS)).data; }
  catch (err) { throw adminErr(err, "Couldn't clear the audio archive."); }
};

// Full-text search inside a notebook (api/notebook-search.js). Resolves to
// [{ type, id, title, where, snippet: { before, match, after } }]; rejects
// with a message fit for the user.
export const searchNotebook = (wordbook, q, definitions) => async (dispatch, getState, api) => {
  try {
    const res = await api.get('/wordbook/search', { params: { wordbook, q, definitions: definitions ? '1' : undefined } });
    return Array.isArray(res.data) ? res.data : [];
  } catch (err) {
    throw new Error(requestErrorMessage(err, "Couldn't search this notebook."));
  }
};

/**
 * Search every notebook at once (My Notebooks' "Search all notes";
 * api/search-all.js). Changes nothing in the store.
 * @param {string} q at least 2 letters
 * @returns {Promise<{results: Array, more: boolean}>}
 */
export const searchAllNotes = (q) => async (dispatch, getState, api) => {
  try {
    const res = await api.get('/wordbook/search-all', { params: { q } });
    const data = res.data || {};
    return { results: Array.isArray(data.results) ? data.results : [], more: !!data.more };
  } catch (err) {
    throw new Error(requestErrorMessage(err, "Couldn't search your notes."));
  }
};

export const FETCH_WORD_WORDBOOKS = 'fetch_word_wordbooks';
/** Which notebooks hold a note or word (names), without changing the store. */
export const getItemNotebooks = (id) => async (dispatch, getState, api) => {
  const res = await api.post('/wordbook/word/wordbooks', { word: id }, JSON_HEADERS);
  return Array.isArray(res.data) ? res.data : [];
};

/** A notebook's items ([{ type, id, title, preview? }]), without changing the
 * store: the side panel's list of another notebook (BrowseNotebookList.js). */
export const getNotebookItems = (wordbook) => async (dispatch, getState, api) => {
  const res = await api.post('/wordbook/words', { wordbook }, JSON_HEADERS);
  return Array.isArray(res.data) ? res.data : [];
};

export const fetchWordWordbooks = (word) => async (dispatch, getState, api) => {
  console.log("fetchWordWordbooks called");

  const res = await api.post('/wordbook/word/wordbooks',
    { word },
    {
      headers: {
        'content-type': 'application/json'
      }
    }
  );

  console.log(`in fetchWordWordbooks: ${res.data}`);

  dispatch({
    type: FETCH_WORD_WORDBOOKS,
    payload: res
  });
};

// ---------------------------------------------------------------------------
// Tags: labels on items (a word or a note), cutting across notebooks.
// ---------------------------------------------------------------------------
export const SET_ITEM_TAGS = 'set_item_tags';
export const SET_ALL_TAGS = 'set_all_tags';

// The tags of one item; clears first so a previous item's tags never linger.
export const fetchItemTags = (type, id) => async (dispatch, getState, api) => {
  dispatch({ type: SET_ITEM_TAGS, payload: { type, id, tags: [] } });
  try {
    const res = await api.get(`/tags?type=${encodeURIComponent(type)}&id=${encodeURIComponent(id)}`);
    dispatch({ type: SET_ITEM_TAGS, payload: { type, id, tags: (res.data && res.data.tags) || [] }, saved: true });
  } catch (err) {
    // leave empty
  }
};

// Replace an item's tags (title is stored so the tag browser can label it).
export const setItemTags = (type, id, tags, title) => async (dispatch, getState, api) => {
  if (isQueueing()) { // sent later (offline/outbox.js)
    await queueItemTags(type, id, tags, title);
    dispatch({ type: SET_ITEM_TAGS, payload: { type, id, tags, title }, saved: true });
    return;
  }
  const res = await api.post('/tags', { type, id, tags, title }, JSON_HEADERS);
  dispatch({ type: SET_ITEM_TAGS, payload: { type, id, tags: (res.data && res.data.tags) || [], title }, saved: true });
};

// Every tagged item (for the tag browser page).
export const fetchAllTags = () => async (dispatch, getState, api) => {
  try {
    const res = await api.get('/tags/all');
    dispatch({ type: SET_ALL_TAGS, payload: Array.isArray(res.data) ? res.data : [] });
  } catch (err) {
    dispatch({ type: SET_ALL_TAGS, payload: [] });
  }
};

// Notebooks that contain an item (word or card). Used to open a tagged note.
export const fetchItemNotebooks = (id) => async (dispatch, getState, api) => {
  const res = await api.post('/wordbook/word/wordbooks', { word: id }, JSON_HEADERS);
  return Array.isArray(res.data) ? res.data : [];
};

// ---------------------------------------------------------------------------
// Note links: links from one note to another (utils/noteLinks.js).
// ---------------------------------------------------------------------------

/**
 * Every note and word in every notebook, once each, with the notebooks it's
 * in: what the "Link to another note" picker searches. Made from the same
 * lists the notebooks load (/wordbook/list, then /wordbook/words for each),
 * which the iPhone app keeps, so it works offline too. A notebook that can't
 * be loaded is left out.
 *
 * @returns {Promise<Array<{type: 'card'|'word', id: string, title: string, notebooks: string[]}>>}
 */
export const fetchAllNotebookItems = () => async (dispatch, getState, api) => {
  const listRes = await api.get('/wordbook/list');
  const names = Array.isArray(listRes.data) ? listRes.data.filter((n) => typeof n === 'string') : [];
  const lists = await Promise.all(names.map((wordbook) =>
    api.post('/wordbook/words', { wordbook }, JSON_HEADERS)
      .then((res) => ({ wordbook, items: Array.isArray(res.data) ? res.data : [] }))
      .catch(() => ({ wordbook, items: [] }))));
  const byKey = new Map();
  lists.forEach(({ wordbook, items }) => items.forEach((item) => {
    if (!item || (item.type !== 'card' && item.type !== 'word') || !item.id) return;
    const key = `${item.type}:${item.id}`;
    const seen = byKey.get(key);
    if (seen) seen.notebooks.push(wordbook);
    else byKey.set(key, { type: item.type, id: item.id, title: item.title || item.id, notebooks: [wordbook] });
  }));
  return [...byKey.values()];
};

/**
 * One random definition of each word, for a notebook's word cards
 * (utils/useRandomDefinitions.js; API: POST /dictionary/random-definitions,
 * which reads the kept definitions and saves nothing). Asked in batches of
 * 500 so a big notebook stays under the server's limit.
 * @param {string[]} words
 * @returns {Promise<Object<string, string>>} word -> definition
 */
export const fetchRandomDefinitions = (words) => async (dispatch, getState, api) => {
  const batches = [];
  for (let i = 0; i < words.length; i += 500) batches.push(words.slice(i, i + 500));
  const answers = await Promise.all(batches.map((batch) =>
    api.post('/dictionary/random-definitions', { words: batch }, JSON_HEADERS)));
  return Object.assign({}, ...answers.map((res) => (res.data && typeof res.data === 'object' ? res.data : {})));
};

// ---------------------------------------------------------------------------
// Note history (API: api/card-versions.js; the History window, NoteHistory.js)
// ---------------------------------------------------------------------------

/**
 * A note's earlier versions, newest first, without their text, and the
 * note's length now, counted the same way (to say "40 more than now").
 * @returns {Promise<{versions: Array<{key, title, saved_at, kept_at, reason, words}>, nowWords: number}>}
 */
export const fetchNoteVersions = (cardId) => async (dispatch, getState, api) => {
  const res = await api.get(`/wordbook/card/versions?card_id=${encodeURIComponent(cardId)}`);
  const data = res.data || {};
  return { versions: Array.isArray(data.versions) ? data.versions : [], nowWords: data.now_words || 0 };
};

/** One earlier version with its text: { key, title, content, saved_at, reason }. */
export const fetchNoteVersion = (cardId, key) => async (dispatch, getState, api) => {
  const res = await api.get(`/wordbook/card/version?card_id=${encodeURIComponent(cardId)}&key=${encodeURIComponent(key)}`);
  return res.data;
};

/**
 * Make an earlier version the note again. The server keeps the note as it
 * was as a version first; `before` is that version's key, so restoring it
 * puts the note back (Undo). The open note and the notebook's list follow.
 * @returns {Promise<{card: {card_id, title, content}, before: string|null}>}
 */
export const restoreNoteVersion = (cardId, key) => async (dispatch, getState, api) => {
  const res = await api.post('/wordbook/card/restore', { card_id: cardId, key }, JSON_HEADERS);
  const { card, before } = res.data || {};
  if (!card || card.card_id !== cardId) throw new Error("The server didn't confirm the restore.");
  if (getState().currentWord === cardId) dispatch({ type: FETCH_CARD_DATA, payload: card });
  const currentWordbook = getState().currentWordbook;
  if (currentWordbook) dispatch(fetchWordbookWords(currentWordbook));
  return { card, before: before || null };
};

/** A word's note (its HTML, '' when it has none), without showing it. */
export const getWordNoteContent = (word) => async (dispatch, getState, api) => {
  const res = await api.get(`/dictionary/note?word=${encodeURIComponent(word)}`);
  return (res.data && res.data.content) || '';
};

/**
 * What a quiz on notes is made from, in the order given:
 *   - cards: the "foreign — English" lines as flash cards (utils/quizCards.js),
 *     for the quiz on your cards; each remembers its note (the quiz's "See
 *     note");
 *   - material: every line of the notes, for the quiz kinds the model writes
 *     (Remix, Conversation, Street: utils/stretch.js materialOf). Those read
 *     the lines only in Spanish too, which aren't cards.
 * Notes that can't be loaded (offline, not downloaded) are counted in
 * `missing` and left out; a word with no note just adds nothing.
 *
 * @param {Array<{type: 'card'|'word', id: string, title?: string}>} items
 * @returns {Promise<{cards: object[], missing: number, material: object}>}
 */
export const quizCardsForItems = (items) => async (dispatch) => {
  const cards = [];
  const notes = [];
  let missing = 0;
  for (const item of items) {
    try {
      const html = item.type === 'card'
        ? await dispatch(getCardContent(item.id))
        : await dispatch(getWordNoteContent(item.id));
      const source = { type: item.type, id: item.id, title: item.title || item.id };
      cards.push(...quizCardsOf(html).map((c) => ({ ...c, source })));
      notes.push({ source, html });
    } catch (e) { missing += 1; }
  }
  return { cards, missing, material: materialOf(notes) };
};

/**
 * A quiz on a note (or a word's note) and the notes and words it links to
 * (step 3 of note links; the Quiz button on a note).
 *
 * @param {{type: 'card'|'word', id: string, title: string}} item
 */
export const quizCardsForLinked = (item) => async (dispatch) => {
  let linked = [];
  try {
    linked = (await dispatch(fetchNoteLinks(item.type, item.id))).linksTo.filter((l) => !l.missing);
  } catch (e) { /* offline and not saved: just this note */ }
  const { cards, missing, material } = await dispatch(quizCardsForItems([item, ...linked]));
  // Each question once, sentences before single words (utils/quizCards.js).
  return { cards: oneNoteCards(cards), missing, material };
};

// ---- Written quizzes and second opinions (utils/stretch.js, api/stretch.js) ----

// The server's message for a refusal ("That's today's limit…"), or a
// general one when there's no answer at all (offline).
const stretchErrorOf = (err) => new Error(
  (err && err.response && err.response.data && err.response.data.error)
  || 'Couldn’t reach the server. Check your connection and try again.',
);

/**
 * Ask the server to write Stretch cards (api/stretch.js makeStretchCards).
 * @param {{notes, language, level, count, avoid}} body
 * @returns {Promise<Array>} the server's cards
 * @throws {Error} with a message for the user
 */
export const requestStretchCards = (body) => async (dispatch, getState, api) => {
  try {
    const res = await api.post('/quizzes/stretch', body, JSON_HEADERS);
    return Array.isArray(res.data && res.data.cards) ? res.data.cards : [];
  } catch (err) { throw stretchErrorOf(err); }
};

/**
 * Ask for a second opinion on a spoken answer (api/stretch.js secondOpinion).
 * @param {{asked, answer, also, language, scene, heard}} body
 * @returns {Promise<{correct: boolean, why: string}>}
 * @throws {Error} with a message for the user
 */
export const requestSecondOpinion = (body) => async (dispatch, getState, api) => {
  try {
    const res = await api.post('/quizzes/second-opinion', body, JSON_HEADERS);
    return { correct: !!(res.data && res.data.correct), why: (res.data && res.data.why) || '' };
  } catch (err) { throw stretchErrorOf(err); }
};

/**
 * Ask where an AI would pause a note's reading (api/smartPauses.js; the
 * Audio pauses menu, utils/smartPauses.js).
 * @param {Array<{text, kind, paused}>} sentences the note's, in order
 * @returns {Promise<Array<{after: number, seconds: number}>>} after: 1-based
 * @throws {Error} with a message for the user
 */
export const requestSmartPauses = (sentences) => async (dispatch, getState, api) => {
  try {
    const res = await api.post('/tts/smart-pauses', { sentences }, JSON_HEADERS);
    return Array.isArray(res.data && res.data.pauses) ? res.data.pauses : [];
  } catch (err) { throw stretchErrorOf(err); }
};

// The server's answer as { linksTo, linkedFrom }, each a list.
const noteLinksOf = (data) => ({
  linksTo: Array.isArray(data && data.linksTo) ? data.linksTo : [],
  linkedFrom: Array.isArray(data && data.linkedFrom) ? data.linkedFrom : [],
});

/**
 * A note's or word's links both ways: { linksTo, linkedFrom }, each
 * [{ type, id, title, added?, inText?, missing? }] (api/note-links.js):
 * `added` ones were added in the row beside its tags (NoteLinksRow.js),
 * `inText` ones are links in its text. Kept on the phone with the note when
 * it's downloaded (offline/apiCache.js).
 */
export const fetchNoteLinks = (type, id) => async (dispatch, getState, api) => {
  const res = await api.get(`/note-links?type=${encodeURIComponent(type)}&id=${encodeURIComponent(id)}`);
  return noteLinksOf(res.data);
};

/**
 * Save the links added in a note's row ("🔗 Add link"), replacing the ones
 * added before; the links in its text aren't touched. Returns its links
 * now, as fetchNoteLinks does. Throws if it couldn't be saved.
 *
 * @param {{type: 'card'|'word', id: string, title: string}} item the note (or word)
 * @param {Array<{type: 'card'|'word', id: string}>} links in the order shown
 */
export const saveAddedNoteLinks = (item, links) => async (dispatch, getState, api) => {
  const res = await api.post('/note-links/added', {
    type: item.type, id: item.id, title: item.title, links: links.map((l) => ({ type: l.type, id: l.id })),
  }, JSON_HEADERS);
  return noteLinksOf(res.data);
};

/**
 * The notebook to open a linked note or word in: the open notebook when it
 * has it, else the first one that does. null when none does (deleted, or
 * never in a notebook). Offline, where the server can't be asked, the saved
 * notebook lists are searched instead.
 *
 * @param {{type: 'card'|'word', id: string}} target
 * @returns {Promise<string|null>}
 */
export const findNoteLinkNotebook = ({ type, id }) => async (dispatch, getState) => {
  const { currentWordbook, wordbookWordsFor, wordbookWords } = getState();
  if (currentWordbook && wordbookWordsFor === currentWordbook && Array.isArray(wordbookWords)
    && wordbookWords.some((item) => item.type === type && item.id === id)) {
    return currentWordbook;
  }
  let notebooks;
  try {
    notebooks = await dispatch(fetchItemNotebooks(id));
  } catch (err) {
    const all = await dispatch(fetchAllNotebookItems());
    const found = all.find((item) => item.type === type && item.id === id);
    notebooks = found ? found.notebooks : [];
  }
  if (currentWordbook && notebooks.includes(currentWordbook)) return currentWordbook;
  return notebooks[0] || null;
};

// ---------------------------------------------------------------------------
// Saved quizzes (My Quizzes; api/quizzes.js). A quiz is a copy of its cards.
// No Redux state: the quiz and the My Quizzes page keep what they show.
// Offline on the iPhone, saving and deleting wait in the outbox, and the
// list comes from the saved copy of GET /quizzes (offline/apiCache.js).
// ---------------------------------------------------------------------------

/** Every saved quiz, cards included, newest change first. */
export const fetchQuizzes = () => async (dispatch, getState, api) => {
  const res = await api.get('/quizzes');
  return Array.isArray(res.data) ? res.data : [];
};

/**
 * Save a quiz (new, or all of it again after a change).
 * @param {{id: string, name: string, notebook: string, cards: object[], oneRound: boolean}} quiz
 *        oneRound: a quiz from one note, asked in one round wherever it's opened
 */
export const saveQuiz = (quiz) => async (dispatch, getState, api) => {
  if (isQueueing()) { await queueQuizSave(quiz); return; } // sent later (offline/outbox.js)
  await api.put(`/quizzes/${encodeURIComponent(quiz.id)}`,
    { name: quiz.name, notebook: quiz.notebook, cards: quiz.cards, oneRound: !!quiz.oneRound }, JSON_HEADERS);
  api.get('/quizzes').catch(() => {}); // keeps the phone's saved list current
};

export const deleteQuiz = (id) => async (dispatch, getState, api) => {
  if (isQueueing()) { await queueQuizDelete(id); return; }
  await api.delete(`/quizzes/${encodeURIComponent(id)}`);
  api.get('/quizzes').catch(() => {});
};


// export const fetchUsers = () => async dispatch => {
//   const res = await axios.get('http://react-ssr-api.herokuapp.com/users');

//   dispatch({
//       type: FETCH_USERS,
//       payload: res
//   });
// };

// ---------------------------------------------------------------------------
// Bookmarks (My Bookmarks; api/bookmarks.js): notes and words starred to find
// again, newest first. state.bookmarks is null until loaded, then
// [{ type, id, title, at }]. Changes show at once; offline (iPhone app)
// they're kept and sent later (offline/outbox.js).
// ---------------------------------------------------------------------------
export const SET_BOOKMARKS = 'set_bookmarks';

/** Load the bookmarks into the store (and return them). */
// ---------------------------------------------------------------------------
// Recent notes (api/recent-notes.js): the notes and words opened most
// recently, kept on the account so every device shares one list. The clock
// button above an open note shows them (components/RecentNotesButton.js).
// No store state: the list changes with every note opened, so the button
// asks for it fresh each time it opens.

/**
 * The most recently opened notes and words, newest first.
 * @returns {Promise<Array<{type: 'card'|'word', id: string, wordbook: string, title: string, at: string}>>}
 */
export const fetchRecentNotes = () => async (dispatch, getState, api) => {
  const res = await api.get('/recent-notes');
  return Array.isArray(res.data) ? res.data : [];
};

/**
 * Note that an item was opened in a notebook (WordbookPage calls this).
 * Never throws: a recent-notes list that's a step behind (offline, a dropped
 * connection) is better than an error while reading a note.
 * @param {{type: 'card'|'word', id: string, title: string}} item
 * @param {string} wordbook
 */
export const rememberRecentNote = (item, wordbook) => async (dispatch, getState, api) => {
  try {
    await api.put(`/recent-notes/${item.type}/${encodeURIComponent(item.id)}`,
      { wordbook, title: item.title || '' }, JSON_HEADERS);
  } catch (err) { /* only a convenience */ }
};

export const fetchBookmarks = () => async (dispatch, getState, api) => {
  const res = await api.get('/bookmarks');
  const list = Array.isArray(res.data) ? res.data : [];
  dispatch({ type: SET_BOOKMARKS, payload: list });
  return list;
};

/**
 * Bookmark a note or word (on), or take the bookmark off. If saving fails,
 * the list goes back to how it was and the error is thrown.
 *
 * @param {{type: 'card'|'word', id: string, title?: string, at?: string}} item
 *   `at`: when it was first bookmarked (Undo puts it back in its place)
 * @param {boolean} on
 */
export const setBookmark = (item, on) => async (dispatch, getState, api) => {
  const before = getState().bookmarks || [];
  const rest = before.filter((b) => !(b.type === item.type && b.id === item.id));
  if (on && rest.length < before.length) return; // already bookmarked
  const entry = { type: item.type, id: item.id, title: item.title || item.id, at: item.at || new Date().toISOString() };
  const next = on
    ? [...rest, entry].sort((a, b) => String(b.at).localeCompare(String(a.at)))
    : rest;
  dispatch({ type: SET_BOOKMARKS, payload: next });
  if (isQueueing()) { await queueBookmark(entry, on, next); return; }
  const path = `/bookmarks/${item.type}/${encodeURIComponent(item.id)}`;
  try {
    if (on) await api.put(path, { title: entry.title, at: item.at }, JSON_HEADERS);
    else await api.delete(path);
  } catch (err) {
    dispatch({ type: SET_BOOKMARKS, payload: before });
    throw err;
  }
  api.get('/bookmarks').catch(() => {}); // keeps the phone's saved copy current
};

/** Remove every bookmark (My Bookmarks' Clear all). The notes stay. */
export const clearBookmarks = () => async (dispatch, getState, api) => {
  const before = getState().bookmarks || [];
  dispatch({ type: SET_BOOKMARKS, payload: [] });
  if (isQueueing()) { await queueBookmarksClear(); return; }
  try {
    await api.delete('/bookmarks');
  } catch (err) {
    dispatch({ type: SET_BOOKMARKS, payload: before });
    throw err;
  }
  api.get('/bookmarks').catch(() => {});
};

// ---------------------------------------------------------------------------
// Teacher accounts (api/teachers.js). Teacher tools are used on a computer
// (utils/computerOnly.js). Each call resolves to the server's answer, or
// rejects with an Error carrying a message to show.
// ---------------------------------------------------------------------------
const teacherCall = async (request, fallback) => {
  try { return (await request()).data; }
  catch (err) { throw new Error(requestErrorMessage(err, fallback)); }
};

/** Your own teacher status: { status: "none" | "requested" | "active" | "declined" | "revoked", … }. */
export const fetchMyTeacherStatus = () => async (dispatch, getState, api) =>
  teacherCall(() => api.get('/teacher/me'), "Couldn't load your teacher status.");

/** Ask to become a teacher (the "Become a teacher" form). */
export const requestTeacherAccount = (form) => async (dispatch, getState, api) =>
  teacherCall(() => api.post('/teacher/request', form, JSON_HEADERS), "Couldn't send your request. Try again.");

/** Admin: teachers or applicants with a status ("requested", "active", …). */
export const fetchAdminTeachers = (status) => async (dispatch, getState, api) =>
  teacherCall(() => api.get(`/admin/teachers?status=${encodeURIComponent(status)}`), "Couldn't load the list.");

/** Admin: how many requests wait for review. Never rejects (0 on failure). */
export const fetchTeacherRequestCount = () => async (dispatch, getState, api) => {
  try { return (await api.get('/admin/teachers/count')).data.requests || 0; } catch (err) { return 0; }
};

/** Admin: approve, decline (with an optional reason) or revoke one user. */
export const decideTeacher = (userName, action, reason) => async (dispatch, getState, api) =>
  teacherCall(() => api.post(`/admin/teachers/${encodeURIComponent(userName)}/${action}`,
    action === 'decline' ? { reason } : {}, JSON_HEADERS), "Couldn't save that. Try again.");

/** Admin: make any user a teacher, free (no request needed). */
export const grantTeacher = (username, displayName) => async (dispatch, getState, api) =>
  teacherCall(() => api.post('/admin/teachers/grant', { username, displayName }, JSON_HEADERS),
    "Couldn't make them a teacher. Try again.");

// ---------------------------------------------------------------------------
// Classrooms (api/classrooms.js). Teachers run them on a computer; students
// use them anywhere. Each call resolves to the server's answer, or rejects
// with an Error carrying a message to show (teacherCall, above).
// ---------------------------------------------------------------------------
const cid = (id) => encodeURIComponent(id);

/** My Classrooms: { teaching, joined, invited }, kept in state.myClassrooms. */
export const SET_MY_CLASSROOMS = 'set_my_classrooms';
export const fetchMyClassrooms = () => async (dispatch, getState, api) => {
  try {
    const data = (await api.get('/classrooms')).data;
    dispatch({ type: SET_MY_CLASSROOMS, payload: data });
    return data;
  } catch (err) {
    return getState().myClassrooms;
  }
};

export const createClassroom = (title) => async (dispatch, getState, api) =>
  teacherCall(() => api.post('/classrooms', { title }, JSON_HEADERS), "Couldn't create the classroom.");

/** One classroom: { id, title, status, teacherName, role, items, members }. */
export const fetchClassroom = (id) => async (dispatch, getState, api) =>
  teacherCall(() => api.get(`/classrooms/${cid(id)}`), "Couldn't open the classroom.");

/** Rename ({ title }), close ({ status: "closed" }) or reopen ({ status: "open" }). */
export const updateClassroom = (id, changes) => async (dispatch, getState, api) =>
  teacherCall(() => api.patch(`/classrooms/${cid(id)}`, changes, JSON_HEADERS), "Couldn't save that.");

export const deleteClassroom = (id) => async (dispatch, getState, api) =>
  teacherCall(() => api.delete(`/classrooms/${cid(id)}`), "Couldn't delete the classroom.");

export const inviteToClassroom = (id, username) => async (dispatch, getState, api) =>
  teacherCall(() => api.post(`/classrooms/${cid(id)}/members`, { username }, JSON_HEADERS), "Couldn't invite them.");

export const removeClassroomMember = (id, userName) => async (dispatch, getState, api) =>
  teacherCall(() => api.delete(`/classrooms/${cid(id)}/members/${cid(userName)}`), "Couldn't remove them.");

/** answer: "join" or "decline". */
export const respondToClassroom = (id, answer) => async (dispatch, getState, api) =>
  teacherCall(() => api.post(`/classrooms/${cid(id)}/respond`, { answer }, JSON_HEADERS), "Couldn't answer the invitation.");

export const leaveClassroom = (id) => async (dispatch, getState, api) =>
  teacherCall(() => api.post(`/classrooms/${cid(id)}/leave`, {}, JSON_HEADERS), "Couldn't leave the classroom.");

/** Send a copy of { type: "card" | "word" | "notebook", id }. */
export const addClassroomItem = (id, item) => async (dispatch, getState, api) =>
  teacherCall(() => api.post(`/classrooms/${cid(id)}/items`, item, JSON_HEADERS), "Couldn't send it.");

export const removeClassroomItem = (id, itemId) => async (dispatch, getState, api) =>
  teacherCall(() => api.delete(`/classrooms/${cid(id)}/items/${cid(itemId)}`), "Couldn't take it out.");

/** One item with its content (a note's text; a notebook's words and notes). */
export const fetchClassroomItem = (id, itemId) => async (dispatch, getState, api) =>
  teacherCall(() => api.get(`/classrooms/${cid(id)}/items/${cid(itemId)}`), "Couldn't open it.");

/** Save a copy: { wordbook } for a note or word (or { note, wordbook }); { name } for a notebook. */
export const saveClassroomItem = (id, itemId, target) => async (dispatch, getState, api) =>
  teacherCall(() => api.post(`/classrooms/${cid(id)}/items/${cid(itemId)}/save`, target, JSON_HEADERS), "Couldn't save it.");

/** A notebook's items ([{ type, id, title }]) for the teacher's Add picker, without touching the open notebook. */
export const fetchNotebookItemsFor = (name) => async (dispatch, getState, api) =>
  teacherCall(() => api.post('/wordbook/words', { wordbook: name }, JSON_HEADERS), "Couldn't load that notebook.");

// ---- My Projects (api/projects.js; pages/ProjectsPage.js) ------------------
// The store keeps { projects, tasks, groups, holidays, layout } as the server
// sends them (null until loaded). Start and end dates aren't stored:
// utils/projectSchedule.js works them out from each task's days and "waits
// for" whenever the chart is drawn.
//
// Offline (myremembrancer.com on a computer; offline/projectsOffline.js):
// every change here first tries the server. With no connection (or while
// earlier offline changes are still waiting, so they keep their order) it's
// applied to the copy in the app at once and kept in the outbox, to be sent
// when the connection is back. New projects, tasks and groups get their id
// here, so nothing needs renaming when they reach the server. Deleting a
// whole project needs a connection (decided).
export const SET_PROJECTS = 'set_projects';
export const PROJECT_SAVED = 'project_saved';
export const PROJECT_DELETED = 'project_deleted';
export const TASKS_SAVED = 'tasks_saved';
export const TASK_DELETED = 'task_deleted';
export const PROJECTS_LAYOUT_SET = 'projects_layout_set';
// One project's tasks and groups, after a change to their order or groups.
export const PROJECT_STATE = 'project_state';
export const HOLIDAYS_SET = 'holidays_set';
// One task's updates, after adding, rewording or deleting some.
export const TASK_UPDATES_SET = 'task_updates_set';

// The server answers refusals as { error: "…" }; show its words when it sent
// some. With no answer at all (no connection), the error says so (`network`).
const projectsCall = async (call, fallback) => {
  try {
    return (await call()).data;
  } catch (err) {
    const said = err.response && err.response.data && err.response.data.error;
    const error = new Error(said || fallback);
    error.network = !err.response;
    throw error;
  }
};
const pid = (id) => encodeURIComponent(id);
const newProjectId = () => (typeof crypto !== 'undefined' && crypto.randomUUID
  ? crypto.randomUUID()
  : `id-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`);
const nowIso = () => new Date().toISOString();

/**
 * Online: `online()`. Offline (or while offline changes still wait), or if
 * the server can't be reached: `offline()`, which applies the change here
 * and queues it.
 */
async function onlineOrQueued(online, offline) {
  if (projectsOfflineWanted() && (isProjectsOffline() || hasPendingProjectChanges())) return offline();
  try {
    return await online();
  } catch (err) {
    if (projectsOfflineWanted() && err.network) {
      goneOffline();
      return offline();
    }
    throw err;
  }
}

/** The highest place in a project's own list (its groups and ungrouped tasks). */
const topLevelMax = (state, projectId) => {
  const groups = (state.groups || []).filter((g) => g.projectId === projectId);
  const ids = new Set(groups.map((g) => g.id));
  const loose = state.tasks.filter((t) => t.projectId === projectId && (!t.group || !ids.has(t.group)));
  return Math.max(0, ...groups.map((g) => g.order || 0), ...loose.map((t) => t.order || 0));
};

/**
 * Load every project and task. Offline: the copy saved in this browser.
 * While offline changes wait, the copy too (they're in it), and they're sent.
 */
export const fetchProjects = () => async (dispatch, getState, api) => {
  if (projectsOfflineWanted() && (isProjectsOffline() || hasPendingProjectChanges())) {
    const copy = await savedProjectsCopy();
    if (copy) {
      if (!getState().projects) dispatch({ type: SET_PROJECTS, payload: copy });
      if (!isProjectsOffline()) syncProjects().catch(() => {});
      return getState().projects;
    }
  }
  try {
    const data = await projectsCall(() => api.get('/projects'), "Couldn't load your projects.");
    dispatch({ type: SET_PROJECTS, payload: data });
    return data;
  } catch (err) {
    if (projectsOfflineWanted() && err.network) {
      goneOffline();
      const copy = await savedProjectsCopy();
      if (copy) {
        dispatch({ type: SET_PROJECTS, payload: copy });
        return copy;
      }
    }
    throw err;
  }
};

/** A new project, named. Resolves to the project ({ id, name, created_at }). */
export const createProject = (name) => async (dispatch, getState, api) => {
  const id = newProjectId();
  return onlineOrQueued(async () => {
    const project = await projectsCall(() => api.post('/projects', { id, name }, JSON_HEADERS), "Couldn't make the project.");
    dispatch({ type: PROJECT_SAVED, payload: project });
    return project;
  }, () => {
    const project = { id, name, created_at: nowIso() };
    dispatch({ type: PROJECT_SAVED, payload: project });
    queueProjectChange({ kind: 'createProject', projectId: id, body: { id, name }, label: name });
    return project;
  });
};

export const renameProject = (id, name) => async (dispatch, getState, api) => onlineOrQueued(async () => {
  const project = await projectsCall(() => api.put(`/projects/${pid(id)}`, { name }, JSON_HEADERS), "Couldn't rename the project.");
  dispatch({ type: PROJECT_SAVED, payload: project });
  return project;
}, () => {
  const old = getState().projects.projects.find((p) => p.id === id) || { id };
  dispatch({ type: PROJECT_SAVED, payload: { ...old, name } });
  queueProjectChange({ kind: 'renameProject', projectId: id, body: { name, changedAt: nowIso() }, label: old.name || name });
  return { ...old, name };
});

/** Deletes the project and its tasks (the page asks first). Needs a connection (decided). */
export const deleteProject = (id) => async (dispatch, getState, api) => {
  if (projectsOfflineWanted() && isProjectsOffline()) throw new Error('Deleting a project needs an internet connection.');
  await projectsCall(() => api.delete(`/projects/${pid(id)}`), "Couldn't delete the project.");
  dispatch({ type: PROJECT_DELETED, payload: id });
};

/**
 * Save a task: a new one (no `task.id`) or a change (the whole task is sent).
 * Linked notes go up as [{ type, id }]; their titles stay on the copy here.
 */
export const saveTask = (projectId, task) => async (dispatch, getState, api) => {
  const isNew = !task.id;
  const id = task.id || newProjectId();
  const body = {
    name: task.name, days: task.days, after: task.after || [], start: task.start || null,
    who: task.who || '', notes: (task.notes || []).map(({ type, id: noteId }) => ({ type, id: noteId })), order: task.order,
    color: task.color || null,
    unit: task.unit === 'hours' ? 'hours' : 'days',
    // Its row height on the chart. Sent only when known, so the server keeps the one it has otherwise.
    ...(task.lines ? { lines: task.lines } : {}),
    // Done ("YYYY-MM-DD" or null). Sent only when known, like the height.
    ...('done' in task ? { done: task.done || null } : {}),
    // How far along (0, 25, 50 or 75). Its updates have their own calls, below.
    ...('progress' in task ? { progress: task.progress || 0 } : {}),
    // A date with no length (a diamond on the chart).
    ...('milestone' in task ? { milestone: task.milestone === true } : {}),
  };
  const keepTitles = (saved) => ({ ...saved, notes: saved.notes.map((n) => (task.notes || []).find((m) => m.type === n.type && m.id === n.id) || n) });
  return onlineOrQueued(async () => {
    const saved = await projectsCall(
      () => (isNew
        ? api.post(`/projects/${pid(projectId)}/tasks`, { ...body, id }, JSON_HEADERS)
        : api.put(`/projects/${pid(projectId)}/tasks/${pid(id)}`, body, JSON_HEADERS)),
      "Couldn't save the task.",
    );
    // The server doesn't send titles back on a save: keep the ones we have.
    const withTitles = keepTitles(saved);
    dispatch({ type: TASKS_SAVED, payload: [withTitles] });
    return withTitles;
  }, () => {
    const state = getState().projects;
    const old = state.tasks.find((t) => t.id === id);
    const local = {
      ...(old || { group: null, order: topLevelMax(state, projectId) + 1 }),
      ...body, id, projectId, notes: task.notes || [],
      order: old ? old.order : topLevelMax(state, projectId) + 1,
      start: body.start,   // a waiting task's own date means "not before"
    };
    dispatch({ type: TASKS_SAVED, payload: [local] });
    queueProjectChange(isNew
      ? { kind: 'createTask', projectId, taskId: id, body: { ...body, id }, label: body.name }
      : { kind: 'updateTask', projectId, taskId: id, body: { ...body, changedAt: nowIso() }, label: body.name });
    return local;
  });
};

/**
 * A quick change to one task from the chart, e.g. { lines: 3 } (dragging its
 * row's bottom edge) or { done: '2026-12-10' } (ticking its circle). Shown at
 * once; if saving fails, the task goes back to how it was and the error is
 * passed on.
 */
export const changeTask = (task, changes) => async (dispatch) => {
  dispatch({ type: TASKS_SAVED, payload: [{ ...task, ...changes }] });
  try {
    await dispatch(saveTask(task.projectId, { ...task, ...changes }));
  } catch (err) {
    dispatch({ type: TASKS_SAVED, payload: [task] });
    throw err;
  }
};

/**
 * Dates changed by dragging on the chart, or put back by Undo: some of
 * { start, after, days, unit } (worked out in utils/projectDrag.js). Applied
 * to the task as it is now, so Undo only puts back what the drag changed.
 */
export const setTaskDates = (taskId, changes) => (dispatch, getState) => {
  const task = getState().projects.tasks.find((t) => t.id === taskId);
  if (!task) return Promise.reject(new Error("That task wasn't found."));
  return dispatch(changeTask(task, changes));
};

/** Make a task's row on the chart `lines` lines tall (components/ProjectGantt.js). */
export const setTaskLines = (task, lines) => changeTask(task, { lines });

/** Mark a task done today, or (`done` false) not done. Its dates don't change (decided). */
export const setTaskDone = (task, done) => changeTask(task, { done: done ? todayDate() : null });

/**
 * How far along a task is: 0, 25, 50 or 75 per cent, or 100 for done (the
 * same as ticking its circle: the per cent it had is kept for unticking).
 */
export const setTaskProgress = (task, percent) => (percent >= 100
  ? changeTask(task, { done: task.done || todayDate() })
  : changeTask(task, { progress: percent, done: null }));

/**
 * Change a task's updates (short dated lines, newest first). Online: `call`,
 * which answers { taskId, updates }. Offline: `local(list)` gives the list to
 * show now, and `op` is queued.
 */
const changeUpdates = (task, call, local, op) => async (dispatch, getState, api) => onlineOrQueued(async () => {
  const data = await projectsCall(() => call(api, `/projects/${pid(task.projectId)}/tasks/${pid(task.id)}/updates`), "Couldn't save the update.");
  dispatch({ type: TASK_UPDATES_SET, payload: data });
}, () => {
  const now = getState().projects.tasks.find((t) => t.id === task.id) || task;
  dispatch({ type: TASK_UPDATES_SET, payload: { taskId: task.id, updates: local(now.updates || []) } });
  queueProjectChange({ projectId: task.projectId, taskId: task.id, label: task.name, ...op });
});

/** Add an update, dated today on this computer's calendar. */
export const addTaskUpdate = (task, text) => {
  const body = { id: newProjectId(), text, date: todayDate(), at: nowIso() };
  return changeUpdates(task, (api, url) => api.post(url, body, JSON_HEADERS),
    (list) => [body, ...list], { kind: 'addUpdate', body });
};

/** Reword an update; its date stays. */
export const editTaskUpdate = (task, updateId, text) => changeUpdates(task,
  (api, url) => api.put(`${url}/${pid(updateId)}`, { text }, JSON_HEADERS),
  (list) => list.map((u) => (u.id === updateId ? { ...u, text } : u)), { kind: 'editUpdate', updateId, body: { text } });

/** Delete these updates: one, or all the ones shown (the task window asks first). */
export const deleteTaskUpdates = (task, ids) => changeUpdates(task,
  (api, url) => api.delete(url, { data: { ids }, ...JSON_HEADERS }),
  (list) => list.filter((u) => !ids.includes(u.id)), { kind: 'deleteUpdates', body: { ids } });

/**
 * Save the project's plan (utils/projectTracking.js makePlan), in place of
 * any saved before, or delete it (`plan` null). One plan per project (decided).
 */
export const saveProjectPlan = (project, plan) => async (dispatch, getState, api) => onlineOrQueued(async () => {
  const url = `/projects/${pid(project.id)}/plan`;
  const saved = await projectsCall(() => (plan ? api.put(url, plan, JSON_HEADERS) : api.delete(url)),
    plan ? "Couldn't save the plan." : "Couldn't delete the plan.");
  dispatch({ type: PROJECT_SAVED, payload: saved });
}, () => {
  dispatch({ type: PROJECT_SAVED, payload: { ...project, plan } });
  queueProjectChange({ kind: 'plan', projectId: project.id, body: plan, label: project.name });
});

/**
 * Delete a task. `starts`: for tasks that waited only for it, the start they
 * have now, so they stay put (projectSchedule.startsAfterDeleting).
 */
export const deleteTask = (projectId, taskId, starts) => async (dispatch, getState, api) => onlineOrQueued(async () => {
  const { changed } = await projectsCall(
    () => api.delete(`/projects/${pid(projectId)}/tasks/${pid(taskId)}`, { data: { starts }, ...JSON_HEADERS }),
    "Couldn't delete the task.",
  );
  dispatch({ type: TASK_DELETED, payload: taskId });
  const old = (getState().projects && getState().projects.tasks) || [];
  dispatch({ type: TASKS_SAVED, payload: changed.map((t) => ({ ...t, notes: (old.find((o) => o.id === t.id) || t).notes })) });
}, () => {
  // As the server would: tasks that waited for it stop waiting; one that then
  // waits for nothing keeps the start it had.
  const tasks = getState().projects.tasks;
  const gone = tasks.find((t) => t.id === taskId) || { name: 'A task' };
  const changed = tasks.filter((t) => t.id !== taskId && (t.after || []).includes(taskId)).map((t) => {
    const after = t.after.filter((x) => x !== taskId);
    return after.length ? { ...t, after } : { ...t, after, start: (starts && starts[t.id]) || gone.start || nowIso().slice(0, 10) };
  });
  dispatch({ type: TASK_DELETED, payload: taskId });
  if (changed.length) dispatch({ type: TASKS_SAVED, payload: changed });
  queueProjectChange({ kind: 'deleteTask', projectId, taskId, body: { starts, changedAt: nowIso() }, label: gone.name });
});

/**
 * Save the chart table's layout ({ widths, folded, tableFolded }) on the
 * account. Shown at once; if saving fails it still applies on this page.
 */
export const saveProjectsLayout = (layout) => async (dispatch, getState, api) => {
  dispatch({ type: PROJECTS_LAYOUT_SET, payload: layout });
  await onlineOrQueued(
    () => projectsCall(() => api.put('/projects/layout', layout, JSON_HEADERS), "Couldn't save the layout."),
    () => queueProjectChange({ kind: 'layout', body: layout, label: 'the column layout' }),
  ).catch(() => { /* only how the table looks: kept on this page */ });
};

// ---- Task groups and order (api/projects.js; utils/projectArrange.js) ------

/** A new group in a project, at the end of its list. Resolves to the group. */
export const createTaskGroup = (projectId, name) => async (dispatch, getState, api) => {
  const id = newProjectId();
  return onlineOrQueued(async () => {
    const data = await projectsCall(() => api.post(`/projects/${pid(projectId)}/groups`, { id, name }, JSON_HEADERS), "Couldn't make the group.");
    dispatch({ type: PROJECT_STATE, payload: data });
    return data.group;
  }, () => {
    const state = getState().projects;
    const group = { id, projectId, name, order: topLevelMax(state, projectId) + 1 };
    const mine = (list) => list.filter((x) => x.projectId === projectId);
    dispatch({ type: PROJECT_STATE, payload: { projectId, tasks: mine(state.tasks), groups: [...mine(state.groups || []), group] } });
    queueProjectChange({ kind: 'createGroup', projectId, groupId: id, body: { id, name }, label: name });
    return group;
  });
};

export const renameTaskGroup = (projectId, groupId, name) => async (dispatch, getState, api) => onlineOrQueued(async () => {
  const data = await projectsCall(() => api.put(`/projects/${pid(projectId)}/groups/${pid(groupId)}`, { name }, JSON_HEADERS), "Couldn't rename the group.");
  dispatch({ type: PROJECT_STATE, payload: data });
}, () => {
  const state = getState().projects;
  const mine = (list) => list.filter((x) => x.projectId === projectId);
  const old = (state.groups || []).find((g) => g.id === groupId) || {};
  dispatch({ type: PROJECT_STATE, payload: { projectId, tasks: mine(state.tasks), groups: mine(state.groups || []).map((g) => (g.id === groupId ? { ...g, name } : g)) } });
  queueProjectChange({ kind: 'renameGroup', projectId, groupId, body: { name, changedAt: nowIso() }, label: old.name || name });
});

/**
 * Give a group a colour ("teal"), or take it off (null): its tasks' bars and
 * its own line show it, except tasks that have a colour of their own.
 */
export const setTaskGroupColor = (projectId, groupId, color) => async (dispatch, getState, api) => onlineOrQueued(async () => {
  const data = await projectsCall(() => api.put(`/projects/${pid(projectId)}/groups/${pid(groupId)}`, { color }, JSON_HEADERS), "Couldn't change the group's colour.");
  dispatch({ type: PROJECT_STATE, payload: data });
}, () => {
  const state = getState().projects;
  const mine = (list) => list.filter((x) => x.projectId === projectId);
  const old = (state.groups || []).find((g) => g.id === groupId) || {};
  dispatch({ type: PROJECT_STATE, payload: { projectId, tasks: mine(state.tasks), groups: mine(state.groups || []).map((g) => (g.id === groupId ? { ...g, color } : g)) } });
  queueProjectChange({ kind: 'groupColor', projectId, groupId, body: { color, changedAt: nowIso() }, label: old.name || 'a group' });
});

/** Ungroup: the group goes, its tasks stay where it was. */
export const ungroupTaskGroup = (projectId, groupId) => async (dispatch, getState, api) => onlineOrQueued(async () => {
  const data = await projectsCall(() => api.delete(`/projects/${pid(projectId)}/groups/${pid(groupId)}`), "Couldn't ungroup.");
  dispatch({ type: PROJECT_STATE, payload: data });
}, () => {
  // As the server would: the group's tasks take its place in the project's list.
  const state = getState().projects;
  const arr = arrangement(projectId, state.tasks, state.groups || []);
  const members = arr.groups[groupId] || [];
  const top = arr.top.flatMap((item) => (item.type === 'group' && item.id === groupId ? members : [item]));
  const groups = { ...arr.groups };
  delete groups[groupId];
  const mine = (list) => list.filter((x) => x.projectId === projectId);
  const shown = applyPlaces(mine(state.tasks), mine(state.groups || []).filter((g) => g.id !== groupId), toPlaces({ top, groups }));
  const old = (state.groups || []).find((g) => g.id === groupId) || {};
  dispatch({ type: PROJECT_STATE, payload: { projectId, ...shown } });
  queueProjectChange({ kind: 'ungroup', projectId, groupId, body: {}, label: old.name || 'a group' });
});

/**
 * Save new places (projectArrange.toPlaces): shown at once, then replaced by
 * what the server kept. If saving fails, the projects are loaded again so
 * the page shows what's really saved.
 */
export const arrangeProject = (projectId, places) => async (dispatch, getState, api) => {
  const now = getState().projects;
  if (now) {
    const mine = (list) => list.filter((x) => x.projectId === projectId);
    const shown = applyPlaces(mine(now.tasks), mine(now.groups || []), places);
    dispatch({ type: PROJECT_STATE, payload: { projectId, ...shown } });
  }
  try {
    await onlineOrQueued(async () => {
      const data = await projectsCall(() => api.put(`/projects/${pid(projectId)}/arrange`, places, JSON_HEADERS), "Couldn't save the new order.");
      dispatch({ type: PROJECT_STATE, payload: data });
    }, () => queueProjectChange({ kind: 'arrange', projectId, body: places, label: 'the order of tasks' }));
  } catch (err) {
    dispatch(fetchProjects()).catch(() => {});
    throw err;
  }
};

/**
 * Save the holiday list (all projects; skipped like weekends). Shown at
 * once; resolves to the list as the server kept it (sorted, one per date).
 */
export const saveHolidays = (holidays) => async (dispatch, getState, api) => {
  const before = getState().projects && getState().projects.holidays;
  dispatch({ type: HOLIDAYS_SET, payload: holidays });
  try {
    return await onlineOrQueued(async () => {
      const kept = await projectsCall(() => api.put('/projects/holidays', holidays, JSON_HEADERS), "Couldn't save the holidays.");
      dispatch({ type: HOLIDAYS_SET, payload: kept });
      return kept;
    }, () => {
      queueProjectChange({ kind: 'holidays', body: holidays, label: 'the holidays' });
      return holidays;
    });
  } catch (err) {
    dispatch({ type: HOLIDAYS_SET, payload: before || [] });
    throw err;
  }
};
