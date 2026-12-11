// Read-aloud settings kept on this device (localStorage), set on the
// Read-aloud page (More → Read-aloud on a phone, pages/ReadAloudPage.js);
// the sentence pause is in the read-aloud ⌄ menu too, for computers.
//
//   Open audio controls with each note   on a phone, opening a note brings
//                                        up the big controls, ready to play
//                                        (utils/noteAudio.js). On by default,
//                                        as it always was; off, they come up
//                                        only when something is played.
//   Pause after each sentence            a little silence after every
//                                        sentence, line and heading of what's
//                                        read — breathing room, so the
//                                        reading isn't one long stream. Off,
//                                        ½, 1 or 1½ seconds. Nothing in the
//                                        notes changes: the player adds it
//                                        (ttsPlayer, withSentenceGaps in
//                                        utils/tts.js). Off by default.
//
// Each is for every note, not one note: one setting for the device. (A
// note's own pauses, ⏸ in the editor or Audio pauses, are in the note.)
const OPEN_KEY = 'audio-controls-open-with-note';
const GAP_KEY = 'tts-sentence-gap';

/** Lengths the pause after each sentence can have, in seconds (0 = off). */
export const SENTENCE_GAPS = [0, 0.5, 1, 1.5];

/** Label for a sentence pause length: "Off", "½ s", "1 s", "1½ s". */
export const gapLabel = (s) => (s === 0 ? 'Off' : `${s >= 1 ? Math.floor(s) : ''}${s % 1 ? '½' : ''} s`);

const read = (key) => { try { return localStorage.getItem(key); } catch (e) { return null; } };
const write = (key, value) => { try { localStorage.setItem(key, value); } catch (e) { /* this visit only */ } };

/** Whether opening a note on a phone brings up the audio controls (default yes). */
export const getOpenControlsWithNote = () => read(OPEN_KEY) !== '0';
export const setOpenControlsWithNote = (on) => write(OPEN_KEY, on ? '1' : '0');

/** Seconds of silence after each sentence (0: none, the default). */
export function getSentenceGap() {
    const s = Number(read(GAP_KEY));
    return SENTENCE_GAPS.includes(s) ? s : 0;
}
export const setSentenceGap = (s) => write(GAP_KEY, String(SENTENCE_GAPS.includes(s) ? s : 0));
