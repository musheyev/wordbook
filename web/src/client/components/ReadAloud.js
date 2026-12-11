import React, { useEffect, useRef, useState } from 'react';
import ttsPlayer from '../utils/ttsPlayer';
import { getFirstSentenceOnly, setFirstSentenceOnly } from '../utils/tts';
import { getShowTtsMarks, setShowTtsMarks } from '../utils/ttsMarks';
import VoiceSpeedPicker from './VoiceSpeedPicker';
import SentenceGapPicker from './SentenceGapPicker';

let uid = 0;

// Read-aloud control: a play/pause button, a stop button while active, and a
// voice picker. `getChunks` returns the chunks to read (may be async, e.g. a
// whole notebook). Playback is shared across the app via ttsPlayer.
// `voices={false}` leaves out the voice picker (e.g. Play selected, next to
// Play all which has one). `firstSentence` adds "First sentence of each
// note only" to the menu (Play all; Play selected follows it too).
// `sourceId`: the player's name for this reading, when something else can
// start or get it ready too — a note's is "note:<id>" (utils/noteAudio.js),
// so the button shows the note playing from the big controls, and plays it
// when it's only ready there.
// The ⌄ menu: voice and speed per language (VoiceSpeedPicker), "Pause after
// each sentence" (SentenceGapPicker) and "Show read-aloud marks" — all
// remembered on this device; on a phone they're on More → Read-aloud too.
function ReadAloud({ getChunks, title, label, sourceId, voices: withVoices = true, firstSentence = false }) {
    const ownId = useRef(`ra${++uid}`);
    const idRef = { current: sourceId || ownId.current };
    const [state, setState] = useState(ttsPlayer.snapshot());
    const [error, setError] = useState('');
    const [menuOpen, setMenuOpen] = useState(false);
    const [showMarks, setShowMarks] = useState(getShowTtsMarks);
    const [firstOnly, setFirstOnly] = useState(getFirstSentenceOnly);

    useEffect(() => ttsPlayer.subscribe(setState), []);

    const mine = state.sourceId === idRef.current;
    const active = mine && state.status !== 'idle' && state.status !== 'ready';

    const onToggle = async () => {
        setError('');
        if (mine && state.status === 'playing') { ttsPlayer.pause(); return; }
        if (mine && state.status === 'paused') { ttsPlayer.resume(); return; }
        if (mine && state.status === 'ready') { ttsPlayer.start(); return; }
        ttsPlayer.prime(); // must run synchronously in the click (iOS)
        let chunks = [];
        try { chunks = await getChunks(); } catch (e) { setError('Could not prepare audio.'); return; }
        if (!chunks || chunks.length === 0) { setError('Nothing to read here.'); return; }
        await ttsPlayer.play(chunks, { title, sourceId: idRef.current });
        const snap = ttsPlayer.snapshot();
        if (snap.error) setError(snap.error);
    };

    const openMenu = () => setMenuOpen((v) => !v);

    const playIcon = state.status === 'loading' ? 'spinner loading'
        : (mine && state.status === 'playing') ? 'pause' : 'volume up';

    return (
        <span className="read-aloud">
            {label ? (
                <button type="button" className="cb-btn cb-btn--ghost read-aloud__labelled" onClick={onToggle}>
                    <i className={`${playIcon} icon`}></i>
                    {mine && state.status === 'playing' ? 'Pause' : label}
                </button>
            ) : (
                <button type="button" className="card-tool" title="Read aloud" aria-label="Read aloud" onClick={onToggle}>
                    <i className={`${playIcon} icon`}></i>
                </button>
            )}

            {active && (
                <button type="button" className="card-tool read-aloud__stop" title="Stop" aria-label="Stop reading"
                    onClick={() => ttsPlayer.stop()}>
                    <i className="stop icon"></i>
                </button>
            )}

            {withVoices && <span className="read-aloud__voices-wrap">
                <button type="button" className="card-tool read-aloud__voices" title="Choose voice"
                    aria-label="Choose voice" aria-haspopup="menu" aria-expanded={menuOpen} onClick={openMenu}>
                    <i className="angle down icon"></i>
                </button>
                {menuOpen && (
                    <>
                        <div className="cb-menu__backdrop" onMouseDown={() => setMenuOpen(false)} />
                        <div className="cb-menu__list read-aloud__menu" role="menu">
                            {/* Takes effect the next time Play all or Play
                                selected starts. */}
                            {firstSentence && (
                                <label className="read-aloud__first">
                                    <input type="checkbox" checked={firstOnly}
                                        onChange={(e) => { setFirstSentenceOnly(e.target.checked); setFirstOnly(e.target.checked); }} />
                                    First sentence of each note only
                                </label>
                            )}
                            {/* Voice and speed per language (VoiceSpeedPicker). */}
                            <VoiceSpeedPicker />
                            {/* Kept in view at the foot of the menu: "Pause
                                after each sentence" (takes effect the next
                                time something starts being read;
                                utils/readAloudSettings.js), and whether notes
                                being read show how they're read aloud too
                                (utils/ttsMarks.js). */}
                            <div className="read-aloud__foot">
                                <div className="read-aloud__gap">
                                    <span className="read-aloud__gap-label">Pause after each sentence</span>
                                    <SentenceGapPicker />
                                </div>
                                <label className="read-aloud__marks">
                                    <input type="checkbox" checked={showMarks}
                                        onChange={(e) => { setShowTtsMarks(e.target.checked); setShowMarks(e.target.checked); }} />
                                    Show read-aloud marks in notes
                                </label>
                            </div>
                        </div>
                    </>
                )}
            </span>}

            {error && <span className="read-aloud__error">{error}</span>}
        </span>
    );
}

export default ReadAloud;
