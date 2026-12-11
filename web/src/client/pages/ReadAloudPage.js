import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import requireAuth from '../components/hocs/requireAuth';
import SentenceGapPicker from '../components/SentenceGapPicker';
import VoiceSpeedPicker from '../components/VoiceSpeedPicker';
import { getOpenControlsWithNote, setOpenControlsWithNote } from '../utils/readAloudSettings';

// Read-aloud (/read-aloud): this device's read-aloud settings in one place.
// On a phone: More (the last tab) → Read-aloud.
//
//   ‹ More
//   Read-aloud
//   ON THIS DEVICE
//   Open audio controls with each note                       [on/off]
//     Off: they come up only when you press ▶ on a note
//   Pause after each sentence          [Off] [½ s] [1 s] [1½ s]
//   Voices and speed                   Voice for [English ⌄] · Speed · voices
//
// Each is for every note, remembered on this device
// (utils/readAloudSettings.js, utils/tts.js). The pause and the voices are
// also in the read-aloud ⌄ menu, which is where computers set them.
function ReadAloudPage() {
    const [openWithNote, setOpenWithNote] = useState(getOpenControlsWithNote);
    const toggle = (e) => { setOpenControlsWithNote(e.target.checked); setOpenWithNote(e.target.checked); };

    return (
        <div className="admin-page read-aloud-page">
            <Link to="/more" className="read-aloud-page__back">‹ More</Link>
            <div className="admin-page__head">
                <h1 className="cb-page-title">Read-aloud</h1>
            </div>
            <div className="read-aloud-page__section">On this device · for every note</div>
            <div className="read-aloud-page__row">
                <div className="read-aloud-page__text">
                    <span className="read-aloud-page__label" id="open-with-note-label">Open audio controls with each note</span>
                    <span className="read-aloud-page__hint">
                        {openWithNote
                            ? 'On: opening a note brings up the audio controls, ready to play.'
                            : 'Off: the controls come up only when you press ▶ on a note.'}
                    </span>
                </div>
                <label className="cb-switch">
                    <input type="checkbox" role="switch" aria-labelledby="open-with-note-label"
                        checked={openWithNote} onChange={toggle} />
                    <span className="cb-switch__track" aria-hidden="true"></span>
                </label>
            </div>
            <div className="read-aloud-page__row read-aloud-page__row--stack">
                <div className="read-aloud-page__text">
                    <span className="read-aloud-page__label">Pause after each sentence</span>
                    <span className="read-aloud-page__hint">A little breathing room in everything read aloud. Notes don’t change.</span>
                </div>
                <SentenceGapPicker />
            </div>
            <div className="read-aloud-page__row read-aloud-page__row--stack">
                <div className="read-aloud-page__text">
                    <span className="read-aloud-page__label">Voices and speed</span>
                    <span className="read-aloud-page__hint">The voice and speed for each language.</span>
                </div>
                <div className="read-aloud-page__voices">
                    <VoiceSpeedPicker />
                </div>
            </div>
        </div>
    );
}

export default requireAuth(ReadAloudPage);
