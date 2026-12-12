import React, { useState } from 'react';
import { connect, useDispatch, useSelector } from 'react-redux';
import { fetchWordbooks, fetchWordWordbooks, openCardEditor, deleteCard, saveWordNote, deleteWordNote, fetchSourceVotes, setSourceVote, fetchWordData, fetchCardData, requestErrorMessage } from '../actions';
import Definition from './Definition';
import Spinner from './Spinner';
import LoadError from './LoadError';
import useDraft from '../utils/useDraft';
import { reportNoteAudio } from '../utils/ttsPlayer';
import { timeAgo } from '../utils/timeAgo';
import AddToCardbook from './AddToCardbook';
import ReadAloud from './ReadAloud';
import RichTextEditor from './LazyRichTextEditor';
import NoteZoomButton, { NoteZoomControls } from './NoteZoomButton';
import { useNoteZoom } from '../utils/noteZoom';
import ItemTags from './ItemTags';
import NoteLinkLists from './NoteLinkLists';
import NoteLinksRow from './NoteLinksRow';
import BookmarkButton from './BookmarkButton';
import CopyNoteButton from './CopyNoteButton';
import { quizCardsForLinked } from '../actions';
import { openQuiz } from '../utils/quizLauncher';
import { sanitizeCardHtml } from '../utils/sanitize';
import { showApiImages } from '../offline/images';
import { useIsOffline } from './DownloadBadge';
import { NoteDownloadButton } from './DownloadButtons';
import { renderMathIn } from '../utils/math';
import { noteOpened, noteClosed, noteSource } from '../utils/noteAudio';
import { htmlToChunks, htmlToPlainText, textToChunks, cardChunks, tagItem } from '../utils/tts';
import TranslateMenu from './TranslateMenu';
import ShareDialog from './ShareDialog';
import WordImages from './WordImages';
import SpanishMarkupButton from './SpanishMarkupButton';
import AudioPausesButton from './AudioPausesButton';
import SelectionPlayButton from './SelectionPlayButton';
import ItemColorButton from './ItemColorButton';
import NoteHistoryButton from './NoteHistoryButton';
import NotePropertiesButton from './NotePropertiesButton';
import NoteMoreMenu from './NoteMoreMenu';
import NoteWidthGrip from './NoteWidthGrip';
import { colorOf } from '../utils/itemColors';
import { keepPlace, useRestoredPlace } from '../utils/notePlace';
import usePhoneLayout from '../utils/usePhoneLayout';

// True when a note's HTML has no visible text (empty editor, whitespace only).
function isEmptyHtml(html) {
    return (html || '').replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').trim() === '';
}

function SearchResult({ currentWord, currentWordType, currentCard, wordSearchResult, wordNote, auth, wordbooks, itemColors,
    fetchWordbooks, fetchWordWordbooks, openCardEditor, deleteCard, saveWordNote, deleteWordNote, fetchWordData, fetchCardData,
    fetchSourceVotes, setSourceVote }) {
    const [shouldDisplayPopup, setShouldDisplayPopup] = useState(false);
    const [confirmingDelete, setConfirmingDelete] = useState(false);
    // Offline (iPhone app, no connection): deleting needs a connection.
    const noConnection = useIsOffline();
    const currentWordbook = useSelector((state) => state.currentWordbook);
    const isAdmin = useSelector((state) => state.isAdmin);
    const dispatch = useDispatch();
    const [sharing, setSharing] = useState(false);
    // Phones: one row of buttons, the rest in the ⋯ sheet (NoteMoreMenu.js),
    // and Text size (from there) as a bar above the note.
    const phone = usePhoneLayout();
    const [sizing, setSizing] = useState(false);
    const [editingNote, setEditingNote] = useState(false);
    const [noteDraft, setNoteDraft] = useState('');

    // Per-user dictionary-source thumbs. `sourceVotes` drives the thumb highlight
    // and updates live on click; `sourceOrder` is the display order of the
    // dictionary names, FROZEN when the word loads so voting never reshuffles
    // the page (it re-ranks only the next time a word loads). votesLoaded gates
    // the one-time freeze. Only the order is frozen, never the definitions.
    const [sourceVotes, setSourceVotes] = useState({});
    const [sourceOrder, setSourceOrder] = useState(null);
    const [votesLoaded, setVotesLoaded] = useState(false);

    // The store keeps the last looked-up word's data until the next lookup
    // answers, so right after switching words it still holds the previous
    // word's. Use it only when it is for the word on screen.
    const wordData = wordSearchResult && wordSearchResult.word === currentWord ? wordSearchResult : null;
    const defsObj = (wordData && wordData.definitions) || null;
    // [dictionary name, definitions] in display order.
    const sources = !defsObj ? [] : sourceOrder
        ? sourceOrder.filter((name) => name in defsObj).map((name) => [name, defsObj[name]])
        : Object.entries(defsObj);

    // On word change: reset, then this user's votes for the word. They come
    // with the word lookup (wordData.personal) when signed in; only if they
    // didn't (an older server) are they fetched on their own.
    const lookedUp = wordData ? wordData.word : null;
    const personalVotes = wordData && wordData.personal ? wordData.personal.sourceVotes : undefined;
    React.useEffect(() => {
        setSourceOrder(null);
        setVotesLoaded(false);
        setSourceVotes({});
        if (!currentWord || auth === '') { setVotesLoaded(true); return undefined; }
        if (lookedUp !== currentWord) return undefined; // wait for the lookup
        if (personalVotes !== undefined) {
            setSourceVotes(personalVotes || {});
            setVotesLoaded(true);
            return undefined;
        }
        let cancelled = false;
        fetchSourceVotes(currentWord).then((v) => {
            if (cancelled) return;
            setSourceVotes(v || {});
            setVotesLoaded(true);
        });
        return () => { cancelled = true; };
    }, [currentWord, auth, lookedUp]);

    // Freeze the source order ONCE per word, once both the definitions and the
    // votes are available. Liked (+1) first, disliked (-1) last, others in
    // original order between (a stable sort preserves ties).
    React.useEffect(() => {
        if (sourceOrder || !votesLoaded || !defsObj) return;
        const names = Object.keys(defsObj);
        if (names.length === 0) return;
        const rank = (src) => (sourceVotes[src] === 1 ? 0 : sourceVotes[src] === -1 ? 2 : 1);
        const ordered = names
            .map((name, i) => ({ name, i }))
            .sort((a, b) => rank(a.name) - rank(b.name) || a.i - b.i)
            .map((x) => x.name);
        setSourceOrder(ordered);
    }, [defsObj, votesLoaded, sourceOrder, sourceVotes]);

    // Toggle a source's thumb (click the active one again to clear). Updates the
    // highlight immediately; the order is untouched until the next load.
    const voteSource = (source, vote) => {
        const next = sourceVotes[source] === vote ? 0 : vote;
        setSourceVotes((prev) => {
            const copy = { ...prev };
            if (next === 0) delete copy[source]; else copy[source] = next;
            return copy;
        });
        setSourceVote(currentWord, source, next);
    };

    // The note belongs to this word only if it was fetched for it.
    const noteContent = wordNote && wordNote.word === currentWord ? wordNote.content : null;
    const hasNote = !!noteContent && !isEmptyHtml(noteContent);

    // Render KaTeX math inside the word note after it's in the DOM.
    const noteRef = React.useRef(null);
    React.useEffect(() => { renderMathIn(noteRef.current); showApiImages(noteRef.current, `word:${currentWord}`); });

    // Saving the note waits for the server: on failure the editor stays open
    // with the text and a "Try again", and the text is kept on this device
    // until it's saved (useDraft; offered back next time if it never was).
    const [noteSaving, setNoteSaving] = useState(false);
    const [noteError, setNoteError] = useState('');
    const [noteEditorKey, setNoteEditorKey] = useState(0);
    const noteDraftStore = useDraft(editingNote && currentWord ? `wordnote:${currentWord}` : null,
        noteDraft, noteContent || '');

    const startAddNote = () => { setNoteDraft(''); setNoteError(''); setEditingNote(true); };
    const startEditNote = () => { setNoteDraft(noteContent || ''); setNoteError(''); setEditingNote(true); };
    const onSaveNote = async () => {
        if (noteSaving) return;
        setNoteSaving(true);
        setNoteError('');
        try {
            if (isEmptyHtml(noteDraft)) {
                if (hasNote) await deleteWordNote(currentWord);
            } else {
                await saveWordNote(currentWord, noteDraft);
                reportNoteAudio(`wordnote:${currentWord}`, noteDraft);
            }
            noteDraftStore.clear();
            setEditingNote(false);
        } catch (err) {
            setNoteError(requestErrorMessage(err, "Couldn't save your note."));
        }
        setNoteSaving(false);
    };
    const onCancelNote = () => { noteDraftStore.clear(); setNoteError(''); setEditingNote(false); };
    const restoreNoteDraft = () => {
        const value = noteDraftStore.takeRestorable();
        if (typeof value === 'string') { setNoteDraft(value); setNoteEditorKey((k) => k + 1); }
    };
    const onDeleteNote = () => { deleteWordNote(currentWord); setEditingNote(false); };

    // Render any KaTeX math in the card body after the HTML is in the DOM,
    // and, in the iPhone app, load its images (offline/images.js).
    const cardRef = React.useRef(null);
    // Text size of the open note, while it's open (utils/noteZoom.js).
    const [noteZoom, setNoteZoom] = useNoteZoom(currentCard ? currentCard.card_id : null);
    React.useEffect(() => {
        renderMathIn(cardRef.current);
        if (currentCard) showApiImages(cardRef.current, `card:${currentCard.card_id}`);
    });

    // The read-aloud controls follow the open note (utils/noteAudio.js):
    // ready to play it (on phones the controls come up), and a note that
    // was playing before gives way to this one.
    const openCardId = currentCard ? currentCard.card_id : null;
    const openCardContent = currentCard ? currentCard.content : null;
    React.useEffect(() => {
        if (!openCardId || typeof openCardContent !== 'string') return undefined;
        noteOpened(currentCard);
        return undefined;
    }, [openCardId, openCardContent]); // eslint-disable-line react-hooks/exhaustive-deps
    React.useEffect(() => (openCardId ? () => noteClosed(openCardId) : undefined), [openCardId]);

    // Reset the delete confirmation and note editor whenever the selection changes.
    React.useEffect(() => {
        setConfirmingDelete(false);
        setEditingNote(false);
        setSizing(false);
    }, [currentWord]);

    if (auth != "") {
        React.useEffect(
            () => {
                fetchWordbooks();
            }, [auth]
        );

        // Which notebooks hold this item. A word's come with its lookup
        // (fetchWordData); a note's are fetched here.
        React.useEffect(
            () => {
                if (currentWordType === 'card') fetchWordWordbooks(currentWord);
            }, [auth, currentWord, currentWordType]
        );
    }

    const isCard = currentWordType === 'card';
    // The card content is fetched after selection; until it arrives (and matches
    // the selected id) show a blank pane rather than the raw card_id (a GUID).
    const cardForThis = isCard && currentCard != null && currentCard.card_id === currentWord;
    const cardLoadError = cardForThis && currentCard.loadError ? currentCard.loadError : null;
    const cardReady = cardForThis && !cardLoadError;
    // Back from the editor (Save or Cancel): open at the paragraph that was
    // at the top there, not at the start (utils/notePlace.js).
    const noteText = () => cardRef.current && cardRef.current.querySelector('.note-zoom-text');
    useRestoredPlace(cardReady ? currentCard.card_id : null, noteText, cardReady);

    // Shared "Add to cardbook" bookmark button + popover (used by both words and
    // cards). The popover is anchored to the button so it drops right under it.
    const addToWordbookControl = (
        <span className="a2c-anchor">
            <button className="card-tool" title="Add to notebook" aria-label="Add to notebook"
                onClick={() => setShouldDisplayPopup((v) => !v)}>
                <i className="bookmark outline icon"></i>
            </button>
            {shouldDisplayPopup && (
                <AddToCardbook align="left" onClose={() => setShouldDisplayPopup(false)} />
            )}
        </span>
    );

    // Share button + dialog (used by both words and cards): sends a copy of
    // the current item to another user's Inbox.
    const shareItemInfo = isCard
        ? { type: 'card', id: currentWord, title: cardReady ? currentCard.title : '' }
        : { type: 'word', id: currentWord, title: currentWord };
    const shareDialog = <ShareDialog open={sharing} item={shareItemInfo} onClose={() => setSharing(false)} />;
    const shareControl = (
        <>
            <button className="card-tool" title="Share with someone" aria-label="Share with someone"
                onClick={() => setSharing(true)}>
                <i className="paper plane outline icon"></i>
            </button>
            {shareDialog}
        </>
    );

    // Quiz (admins): this note (or this word's note) and the notes and words
    // it links to, whichever notebooks they're in (actions: quizCardsForLinked).
    // The quiz's sheet offers your cards or questions written from the notes.
    const quizControl = (item) => isAdmin && (
        <button className="card-tool" title="Quiz: this note and the notes it links to"
            aria-label="Quiz this note and its links"
            onClick={() => openQuiz({
                title: item.title,
                notebook: '',
                oneGo: true,
                spot: `note:${item.type}:${item.id}`,
                load: () => dispatch(quizCardsForLinked(item)),
            })}>
            <i className="question circle outline icon"></i>
            <span className="card-tool__name">Quiz this note and its links</span>
        </button>
    );

    // The note's colour, if it has one (ItemColorButton): its stripe and tint.
    const noteColor = currentCard && currentCard.card_id ? colorOf(itemColors, { type: 'card', id: currentCard.card_id }) : null;

    // ---- Card view ---------------------------------------------------------
    if (isCard) {
        // Card selected but its content hasn't loaded yet: blank pane, no GUID.
        if (cardLoadError) {
            return (
                <div className="search-result">
                    <LoadError message={cardLoadError} onRetry={() => fetchCardData(currentWord)} />
                </div>
            );
        }
        if (!cardReady) {
            return <div className="search-result"><Spinner label="Loading note…" /></div>;
        }
        // The note's actions. Each is made once here and placed below: all on
        // the toolbar on a computer; on a phone one row of everyday buttons
        // and the rest, with names, in the ⋯ sheet (NoteMoreMenu.js).
        const item = { type: 'card', id: currentCard.card_id, title: currentCard.title };
        const editButton = (
            // Offline (iPhone app), edits are kept and sent later (offline/outbox.js).
            <button className="card-tool" title="Edit note" aria-label="Edit note"
                onClick={() => { keepPlace(currentCard.card_id, noteText()); openCardEditor({ mode: 'edit', card: currentCard }); }}>
                <i className="edit icon"></i>
            </button>
        );
        const readAloud = (
            <ReadAloud getChunks={() => cardChunks(currentCard)} title={currentCard.title}
                sourceId={noteSource(currentCard.card_id)} />
        );
        const bookmark = <BookmarkButton item={item} />;
        // Earlier versions, 30 days (NoteHistory.js).
        const noteHistory = <NoteHistoryButton card={currentCard} disabled={noConnection} disabledTitle="Needs a connection" />;
        const copy = (
            <CopyNoteButton title={currentCard.title} say={phone}
                getShown={() => cardRef.current && cardRef.current.querySelector('.note-zoom-text')} />
        );
        const download = <NoteDownloadButton notebook={currentWordbook} item={item} />;
        const deleteButton = (
            <button className="card-tool card-tool--danger" title={noConnection ? 'Needs a connection' : 'Delete note'}
                aria-label="Delete note" disabled={noConnection}
                onClick={() => setConfirmingDelete(true)}>
                <i className="trash alternate outline icon"></i>
                <span className="card-tool__name">Delete note</span>
            </button>
        );
        const phoneActions = (
            <div className="card-header-actions note-bar">
                {editButton}
                {readAloud}
                {bookmark}
                <NoteMoreMenu title={currentCard.title}>
                    {copy}
                    <button type="button" className="card-tool" onClick={() => setSharing(true)}>
                        <i className="paper plane outline icon" aria-hidden="true"></i>
                        <span className="card-tool__name">Share with someone</span>
                    </button>
                    <button type="button" className="card-tool" onClick={() => setShouldDisplayPopup(true)}>
                        <i className="bookmark outline icon" aria-hidden="true"></i>
                        <span className="card-tool__name">Add to notebook</span>
                    </button>
                    {quizControl(item)}
                    <button type="button" className="card-tool" onClick={() => setSizing(true)}>
                        <i className="text height icon" aria-hidden="true"></i>
                        <span className="card-tool__name">Text size</span>
                        <span className="note-more__value">{Math.round(noteZoom * 100)}%</span>
                    </button>
                    <ItemColorButton items={[{ type: 'card', id: currentCard.card_id }]} className="card-tool" say />
                    <SpanishMarkupButton card={currentCard} />
                    <AudioPausesButton card={currentCard} />
                    <span data-stay>{download}</span>
                    {noteHistory}
                    <div className="note-more__sep" role="separator"></div>
                    {deleteButton}
                </NoteMoreMenu>
                {shouldDisplayPopup && <AddToCardbook align="left" onClose={() => setShouldDisplayPopup(false)} />}
                {shareDialog}
            </div>
        );
        const computerActions = (
            // A toolbar up here, so it stays visible no matter how long the note is.
            <div className="card-header-actions">
                {editButton}
                {noteHistory}
                {deleteButton}
                {readAloud}
                {copy}
                {bookmark}
                {quizControl(item)}
                <NoteZoomButton level={noteZoom} onChange={setNoteZoom} />
                {download}
                {addToWordbookControl}
                {shareControl}
                <ItemColorButton items={[{ type: 'card', id: currentCard.card_id }]} label={null} className="card-tool" />
                <SpanishMarkupButton card={currentCard} />
                <AudioPausesButton card={currentCard} />
                <NotePropertiesButton card={currentCard} disabled={noConnection} disabledTitle="Needs a connection" />
            </div>
        );
        return (
            <div className="search-result search-result--card">
                <div className="current-word-container">
                    <div className="card-heading">
                        <h2>{currentCard.title}</h2>
                    </div>
                    {phone ? phoneActions : computerActions}
                </div>

                {/* Text size on a phone (⋯ → Text size): stays while you try sizes. */}
                {phone && sizing && (
                    <div className="note-size" role="group" aria-label="Text size">
                        <NoteZoomControls level={noteZoom} onChange={setNoteZoom} />
                        <button type="button" className="note-size__done" onClick={() => setSizing(false)}>Done</button>
                    </div>
                )}

                {/* Tags, then the notes this one links to (🔗 Add link). */}
                <div className="item-meta">
                    <ItemTags type="card" id={currentCard.card_id} title={currentCard.title} />
                    <NoteLinksRow type="card" id={currentCard.card_id} title={currentCard.title}
                        version={currentCard.content} />
                </div>

                {confirmingDelete && (
                    <div className="card-confirm">
                        <span className="card-confirm__msg">
                            Delete "{currentCard.title}" from every notebook? This can't be undone.
                        </span>
                        <span className="card-confirm__actions">
                            <button className="card-confirm__cancel"
                                onClick={() => setConfirmingDelete(false)}>Cancel</button>
                            <button className="card-confirm__delete"
                                onClick={() => deleteCard(currentCard.card_id)}>Delete</button>
                        </span>
                    </div>
                )}

                {/* Scrollbar lives on the card content so the header/toolbar stays put. */}
                {/* The text sits in .note-zoom-text, so Text size enlarges it
                    inside the scrolling box (styles.css). */}
                <div className="card-content card-content--scroll" ref={cardRef}
                    style={{
                        ...(noteColor ? { borderLeftColor: noteColor.ink, '--note-tint': noteColor.tint } : {}),
                        '--note-zoom': noteZoom,
                    }}
                    data-color={noteColor ? noteColor.key : undefined}>
                    <div className="note-zoom-text"
                        dangerouslySetInnerHTML={{ __html: sanitizeCardHtml(currentCard.content) }} />
                    {/* Links to / Linked from (reloaded when the note is saved). */}
                    <NoteLinkLists type="card" id={currentCard.card_id} version={currentCard.content} />
                </div>
                <SelectionPlayButton rootRef={cardRef} title={currentCard.title} />
                {/* Desktop: drag to make the note narrower (NoteWidthGrip.js). */}
                <NoteWidthGrip />
            </div>
        );
    }

    // ---- Word (dictionary) view -------------------------------------------
    return (
        <>
            <div className="search-result" >

                {currentWord != "" ?
                    <>
                        <div className="current-word-container">
                            <div><h2>{currentWord}</h2> </div>
                            <div className="card-header-actions">
                                <ReadAloud title={currentWord}
                                    getChunks={() => {
                                        // Read the word, then your note (if any), then the dictionary
                                        // definitions — matching the order shown on screen.
                                        const defs = htmlToPlainText(
                                            sources.map(([, list]) => list).flat().join(' '));
                                        // Tagged by item so the server can track
                                        // each one's audio (utils/tts.js tagItem).
                                        const word = tagItem([...textToChunks(`${currentWord}.`)], `worddefs:${currentWord}`);
                                        const note = hasNote ? tagItem(htmlToChunks(noteContent), `wordnote:${currentWord}`) : [];
                                        const definitions = tagItem(textToChunks(defs), `worddefs:${currentWord}`);
                                        return [...word, ...note, ...definitions];
                                    }} />
                                {auth != "" && !hasNote && !editingNote && (
                                    <button className="card-tool" title="Add note" aria-label="Add note"
                                        onClick={startAddNote}>
                                        <i className="sticky note outline icon"></i>
                                    </button>
                                )}
                                {auth != "" && <BookmarkButton item={{ type: 'word', id: currentWord, title: currentWord }} />}
                                {hasNote && quizControl({ type: 'word', id: currentWord, title: currentWord })}
                                {addToWordbookControl}
                                {shareControl}
                                {auth != "" && (
                                    <ItemColorButton items={[{ type: 'word', id: currentWord }]} label={null} className="card-tool" />
                                )}
                                {/* Google's own definition box can't be fetched or
                                    embedded, so open its "define" search instead. */}
                                <a className="card-tool card-tool--google" title="Define on Google"
                                    aria-label="Define on Google" target="_blank" rel="noopener noreferrer"
                                    href={`https://www.google.com/search?q=${encodeURIComponent(`define ${currentWord}`)}`}>
                                    <span className="card-tool__g" aria-hidden="true">G</span>
                                </a>
                                {/* Example sentences: Google search for use "<word>" in a sentence. */}
                                <a className="card-tool card-tool--sentence" title="See it used in a sentence"
                                    aria-label="See it used in a sentence" target="_blank" rel="noopener noreferrer"
                                    href={`https://www.google.com/search?q=${encodeURIComponent(`use "${currentWord}" in a sentence`)}`}>
                                    <span className="card-tool__g" aria-hidden="true">T</span>
                                </a>
                                <TranslateMenu word={currentWord} />
                            </div>
                        </div>
                        <div className="item-meta">
                            <ItemTags type="word" id={currentWord} title={currentWord} />
                            <NoteLinksRow type="word" id={currentWord} title={currentWord} version={noteContent || ''} />
                        </div>
                    </>
                    : ""}

                {/* Your personal note for this word, shown above the dictionary
                    definitions. Hidden entirely when there's no note. */}
                {currentWord != "" && editingNote ? (
                    <div className="word-note word-note--edit">
                        <div className="word-note__label">Your note</div>
                        {noteDraftStore.restorable && (
                            <div className="card-editor__restore" role="status">
                                <span>You have unsaved changes to this note from {timeAgo(noteDraftStore.restorable.at)}.</span>
                                <button type="button" className="cb-btn cb-btn--accent" onClick={restoreNoteDraft}>Restore</button>
                                <button type="button" className="cb-btn" onClick={noteDraftStore.discard}>Discard</button>
                            </div>
                        )}
                        <RichTextEditor key={noteEditorKey} value={noteDraft} onChange={setNoteDraft} />
                        {noteError && (
                            <div className="card-editor__error" role="alert">
                                <span>{noteError} Your text is kept on this device until it's saved.</span>
                            </div>
                        )}
                        <div className="word-note__actions">
                            <button className="cb-btn cb-btn--ghost" onClick={onCancelNote} disabled={noteSaving}>Cancel</button>
                            <button className="cb-btn cb-btn--accent" onClick={onSaveNote} disabled={noteSaving}>
                                {noteSaving ? 'Saving…' : noteError ? 'Try again' : 'Save'}
                            </button>
                        </div>
                    </div>
                ) : currentWord != "" && hasNote ? (
                    <div className="word-note">
                        <div className="word-note__head">
                            <span className="word-note__label">Your note</span>
                            <span className="word-note__tools">
                                <button className="card-tool" title="Edit note" aria-label="Edit note"
                                    onClick={startEditNote}><i className="edit icon"></i></button>
                                <button className="card-tool card-tool--danger" title="Delete note" aria-label="Delete note"
                                    onClick={onDeleteNote}><i className="trash alternate outline icon"></i></button>
                            </span>
                        </div>
                        <div className="word-note__content" ref={noteRef}
                            dangerouslySetInnerHTML={{ __html: sanitizeCardHtml(noteContent) }} />
                    </div>
                ) : null}

                {/* Links to (from your note) / Linked from, under the note. */}
                {currentWord != "" && auth != "" && !editingNote && (
                    <NoteLinkLists type="word" id={currentWord} version={noteContent || ''} />
                )}

                {currentWord == "" ? null : !wordData ? (
                    <Spinner label={`Looking up “${currentWord}”…`} />
                ) : wordData.Error ? (
                    wordData.retryable
                        ? <LoadError message={wordData.Error} onRetry={() => fetchWordData(currentWord)} />
                        : <div className="search-result__error">{wordData.Error}</div>
                ) : null}

                {sources.length === 0 ? "" :
                    sources.map(([k, v]) => (
                        <div key={k}>
                            <div className="source-dictionary-row">
                                <em className="source-dictionary">{k}</em>
                                {auth != "" && (
                                    <span className="source-vote">
                                        <button type="button"
                                            className={`source-vote__btn${sourceVotes[k] === 1 ? ' on-up' : ''}`}
                                            title="Like this source — sorts to the top next time you open the word"
                                            aria-label="Like this source" aria-pressed={sourceVotes[k] === 1}
                                            onClick={() => voteSource(k, 1)}>
                                            <i className="thumbs up outline icon"></i>
                                        </button>
                                        <button type="button"
                                            className={`source-vote__btn${sourceVotes[k] === -1 ? ' on-down' : ''}`}
                                            title="Dislike this source — sorts to the bottom next time you open the word"
                                            aria-label="Dislike this source" aria-pressed={sourceVotes[k] === -1}
                                            onClick={() => voteSource(k, -1)}>
                                            <i className="thumbs down outline icon"></i>
                                        </button>
                                    </span>
                                )}
                            </div>
                            <ul>
                                {v.map((listEntry, index) => (
                                    <Definition text={listEntry} key={"".concat(k, index)}>

                                    </Definition>
                                ))}
                            </ul>
                        </div>
                    ))
                }
            </div>

            {currentWord != "" && wordData && Array.isArray(wordData.images) && (
                <WordImages word={currentWord} images={wordData.images} />
            )}
        </>
    );
}

function mapStatetoProps({ auth, currentWord, currentWordType, currentCard, word, wordbooks, wordNote, itemColors }, ownProps) {
    return { auth, currentWord, currentWordType, currentCard, wordSearchResult: word, wordbooks, wordNote, itemColors };
}

export default connect(mapStatetoProps, { fetchWordWordbooks, fetchWordbooks, openCardEditor, deleteCard, saveWordNote, deleteWordNote, fetchSourceVotes, setSourceVote, fetchWordData, fetchCardData })(SearchResult);
