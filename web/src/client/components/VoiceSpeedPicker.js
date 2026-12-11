import React, { useEffect, useState } from 'react';
import {
    getChosenVoices, setChosenVoice, TTS_LANGUAGES, TTS_SPEEDS, getChosenSpeeds, setChosenSpeed,
} from '../utils/tts';
import { loadVoices } from '../utils/ttsVoices';

// The voice and speed this device reads each language in:
//
//   Voice for [English ⌄]
//   Speed  0.6× 0.75× 0.9× [1×] 1.25×
//   [Default] Achernar  Aoede  Charon …
//
// One language at a time (there are several, each with many voices).
// "Default" is the app's voice for that language (DEFAULT_VOICES; otherwise
// Google's). Remembered on this device (utils/tts.js); a change takes effect
// from the next sentence read in that language. Shown in the read-aloud ⌄
// menu (ReadAloud) and on the Read-aloud page (pages/ReadAloudPage.js).
export default function VoiceSpeedPicker() {
    const [pickerLang, setPickerLang] = useState('en-US');
    const [voices, setVoices] = useState({});
    const [chosen, setChosen] = useState(getChosenVoices);
    const [speeds, setSpeeds] = useState(getChosenSpeeds);

    // A language's voices, loaded the first time it's shown.
    useEffect(() => {
        if (voices[pickerLang]) return undefined;
        let live = true;
        const show = (list) => { if (live) setVoices((prev) => ({ ...prev, [pickerLang]: list })); };
        loadVoices(pickerLang).then(show, () => show([]));
        return () => { live = false; };
    }, [pickerLang, voices]);

    const pick = (lang, name) => { setChosenVoice(lang, name); setChosen(getChosenVoices()); };
    const pickSpeed = (lang, speed) => { setChosenSpeed(lang, speed); setSpeeds(getChosenSpeeds()); };
    const speed = speeds[pickerLang] || 1;

    return (
        <>
            <label className="read-aloud__lang-pick">
                Voice for
                <select value={pickerLang} onChange={(e) => setPickerLang(e.target.value)}>
                    {TTS_LANGUAGES.map((l) => (
                        <option key={l.code} value={l.code}>
                            {l.label}{chosen[l.code] ? ' •' : ''}{speeds[l.code] ? ` (${speeds[l.code]}×)` : ''}
                        </option>
                    ))}
                </select>
            </label>
            <div className="read-aloud__speed" role="group" aria-label="Reading speed">
                <span className="read-aloud__speed-label">Speed</span>
                {TTS_SPEEDS.map((sp) => (
                    <button type="button" key={sp} aria-pressed={speed === sp}
                        className={`read-aloud__speed-btn${speed === sp ? ' on' : ''}`}
                        onClick={() => pickSpeed(pickerLang, sp)}>
                        {sp}×
                    </button>
                ))}
            </div>
            <div className="read-aloud__lang">
                <button type="button" className={`read-aloud__voice${!chosen[pickerLang] ? ' on' : ''}`}
                    onClick={() => pick(pickerLang, '')}>Default</button>
                {(voices[pickerLang] || []).map((v) => (
                    <button type="button" key={v.name}
                        className={`read-aloud__voice${chosen[pickerLang] === v.name ? ' on' : ''}`}
                        onClick={() => pick(pickerLang, v.name)}>
                        {v.label}
                        {v.gender && <span className={`voice-pick__gender voice-pick__gender--${v.gender}`}>{v.gender}</span>}
                    </button>
                ))}
                {!voices[pickerLang] && <div className="read-aloud__none">Loading voices…</div>}
                {voices[pickerLang] && voices[pickerLang].length === 0 && (
                    <div className="read-aloud__none">No voices found</div>
                )}
            </div>
        </>
    );
}
