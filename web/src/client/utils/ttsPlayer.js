// A single shared audio player for read-aloud. Plays a queue of chunks (each a
// sentence/language-run) by fetching MP3s from /api/tts and chaining them on one
// reused <audio> element, so playback continues in the background / on the iOS
// lock screen and shows Media Session controls (play/pause, back/forward).
//
// Going back and forward (seekBy, the big controls in PlayerPanel and the
// lock screen; 5 or 10 seconds, see SKIP_CHOICES) works in seconds of
// listening, across sentences: back from
// the start of a sentence continues into the end of the one before. The
// last few sentences' audio stays in memory (KEEP_BEHIND) so that's instant.
import { getChosenSpeeds, htmlToChunks, chunkRequest, withSentenceGaps } from './tts';
import { getSentenceGap } from './readAloudSettings';
import { apiFetch } from '../native/auth';
import { chunkAudio } from '../offline/audio';
import { site } from './site';

let audioEl = null;
function getAudio() {
    if (!audioEl) {
        audioEl = new Audio();
        audioEl.preload = 'auto';
    }
    return audioEl;
}

// A silent clip, built at runtime. A tiny one, played inside the click
// handler, "unlocks" the audio element so iOS lets us set a real src after the
// async fetch (which would otherwise be blocked as not user-initiated).
// Longer ones are a note's pauses (chunks { pause: seconds }): silence keeps
// the reading going on a locked phone, where simply waiting could stop it,
// and ±5 seconds works inside a pause like in a sentence.
function silentUrl(seconds = 0.05) {
    const sr = 8000;
    const n = Math.floor(sr * seconds);
    const buf = new ArrayBuffer(44 + n * 2);
    const view = new DataView(buf);
    const wr = (o, s) => { for (let i = 0; i < s.length; i++) view.setUint8(o + i, s.charCodeAt(i)); };
    wr(0, 'RIFF'); view.setUint32(4, 36 + n * 2, true); wr(8, 'WAVE'); wr(12, 'fmt ');
    view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
    view.setUint32(24, sr, true); view.setUint32(28, sr * 2, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true);
    wr(36, 'data'); view.setUint32(40, n * 2, true);
    return URL.createObjectURL(new Blob([buf], { type: 'audio/wav' }));
}

// Sentences behind the current one whose audio is kept for going back.
const KEEP_BEHIND = 8;

// How far back/forward jumps (the big controls' Skip choice, and the lock
// screen), remembered on this device.
export const SKIP_CHOICES = [5, 10];
const SKIP_KEY = 'player-skip-seconds';
// Repeat (the big controls' 🔁): when the reading ends, start it again from
// the beginning, until Stop. Remembered on this device.
const REPEAT_KEY = 'player-repeat';
const readRepeat = () => { try { return localStorage.getItem(REPEAT_KEY) === '1'; } catch (e) { return false; } };

const readSkip = () => {
    try { const v = Number(localStorage.getItem(SKIP_KEY)); return SKIP_CHOICES.includes(v) ? v : 5; } catch (e) { return 5; }
};

// Resolves once the audio element knows the length of what's loaded.
const whenLoaded = (a) => new Promise((resolve) => {
    if (a.readyState >= 1 && Number.isFinite(a.duration)) { resolve(); return; }
    const done = () => { a.removeEventListener('loadedmetadata', done); a.removeEventListener('error', done); resolve(); };
    a.addEventListener('loadedmetadata', done);
    a.addEventListener('error', done);
});

const asRequest = chunkRequest;

/**
 * Tell the server which audio an item uses now (api/tts-refs.js), so audio it
 * no longer uses (after an edit, a language or voice change) can be cleaned
 * up by an admin. Best effort: a failure only means that audio isn't cleaned
 * up yet. `chunks` are the item's chunks exactly as they'd be read.
 *
 * @param {string} item e.g. "card:<card_id>"
 * @param {Array} chunks
 */
export function reportItemAudio(item, chunks) {
    if (!item) return;
    apiFetch('/api/tts/item', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ item, chunks: chunks.filter((c) => !c.pause).map(asRequest) }),
    }).catch(() => {});
}

// After saving a note (or a word's own note): its audio list as of now.
export const reportNoteAudio = (item, html) => reportItemAudio(item, htmlToChunks(html));

// Report every item a reading covers (chunks tagged with tagItem). Items
// read only in part (Play all's first sentence only) aren't reported.
function reportItems(chunks) {
    const byItem = new Map();
    chunks.forEach((c) => {
        if (!c.item || c.partial) return;
        if (!byItem.has(c.item)) byItem.set(c.item, []);
        byItem.get(c.item).push(c);
    });
    byItem.forEach((list, item) => reportItemAudio(item, list));
}

// A chunk's audio as a blob URL: the phone's saved copy, or from the server
// (offline/audio.js).
async function fetchChunkUrl(chunk) {
    if (chunk.pause) return silentUrl(chunk.pause);
    return URL.createObjectURL(await chunkAudio(chunk));
}

// What a reading plays: its chunks, plus "Pause after each sentence" if it's
// on (utils/readAloudSettings.js) — not in voice previews or the quiz,
// which read one short thing at a time.
function withGaps(chunks, sourceId) {
    const list = Array.isArray(chunks) ? chunks : [];
    if (sourceId === 'quiz' || sourceId === 'voice-preview') return list;
    return withSentenceGaps(list, getSentenceGap());
}

class TtsPlayer {
    constructor() {
        this.queue = [];
        this.idx = -1;
        // idle | ready (a note waits, nothing played yet; see cue()) |
        // loading | playing | paused | ended (finished; the queue is kept so
        // it can be replayed — PlayerPanel's Replay)
        this.status = 'idle';
        this.sourceId = null; // which UI element owns the current playback
        this.title = '';
        this.error = '';
        this.listeners = new Set();
        this._prefetch = null;
        this._urls = new Map(); // chunk index -> audio (blob URL) kept in memory
        this._durations = new Map(); // chunk index -> seconds of audio
        this.skip = readSkip(); // seconds back/forward jumps
        this.repeat = readRepeat(); // start over when it ends
        this._pendingSeek = 0; // jumps tapped while a sentence was loading
        // Whether the listener wants it playing (Play) or not (Pause).
        // `status` can say "loading" or briefly "paused" while moving to
        // another sentence, so jumps go by this instead.
        this._wantPlay = false;
        this._unlocked = false;
        this._bound = false;
    }

    subscribe(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
    snapshot() {
        // index/total count sentences ("3 of 12"), not pauses; during a
        // pause, index is the sentence before it.
        const spoken = (list) => list.filter((c) => !c.pause).length;
        // Notes (Play all, Play selected): their first chunks carry a title.
        const noteStarts = this._noteStarts();
        const note = noteStarts.filter((i) => i <= this.idx).length;
        return {
            status: this.status, sourceId: this.sourceId, title: this.title, error: this.error, skip: this.skip,
            repeat: this.repeat,
            index: Math.max(0, spoken(this.queue.slice(0, this.idx + 1)) - 1), total: spoken(this.queue),
            notes: noteStarts.length, note: Math.max(1, note),
            bookmarks: this.queue.some((c) => c.bookmark),
        };
    }
    _emit() { const s = this.snapshot(); this.listeners.forEach((fn) => fn(s)); }

    // Call synchronously from a click before any await, to satisfy iOS autoplay.
    prime() {
        const a = getAudio();
        if (this._unlocked) return;
        try {
            const url = silentUrl();
            a.src = url;
            const p = a.play();
            if (p && p.then) p.then(() => { this._unlocked = true; }).catch(() => {});
            else this._unlocked = true;
        } catch (e) { /* ignore */ }
    }

    _bind() {
        if (this._bound) return;
        const a = getAudio();
        a.addEventListener('ended', () => this._advance());
        a.addEventListener('error', () => { if (this.status !== 'idle') this._advance(); });
        this._bound = true;
    }

    async play(chunks, meta = {}) {
        this.stop(false);
        this.queue = withGaps(chunks, meta.sourceId);
        this.sourceId = meta.sourceId || null;
        this.title = meta.title || '';
        this.error = '';
        if (this.queue.length === 0) { this.status = 'idle'; this._emit(); return; }
        this._wantPlay = true;
        this._getGoing();
        await this._playIdx(0);
    }

    /**
     * Get a reading ready without playing it: the big controls show it with
     * ▶, and start() (▶, or the note's own read-aloud button) plays it.
     * Opening a note does this (utils/noteAudio.js), so the controls are
     * already there for it. Whatever was playing stops.
     */
    cue(chunks, meta = {}) {
        this.stop(false);
        this.queue = withGaps(chunks, meta.sourceId);
        this.sourceId = meta.sourceId || null;
        this.title = meta.title || '';
        this.error = '';
        this._wantPlay = false;
        this.status = this.queue.length ? 'ready' : 'idle';
        this._emit();
    }

    /** Play the reading that cue() got ready. Call it from a tap (iOS). */
    start() {
        if (this.status !== 'ready') return;
        this.prime();
        this._wantPlay = true;
        this._getGoing();
        this._playIdx(0);
    }

    // What a reading needs before its first sentence plays: the server's
    // note of which audio is in use, the audio element's events, and the
    // lock-screen buttons.
    _getGoing() {
        reportItems(this.queue);
        this._bind();
        this._setSessionHandlers();
    }

    // Play chunk i, from `startAt` seconds into its audio; `play: false`
    // loads it and stays paused (going back while paused). `holdJumps`:
    // the caller applies jumps tapped meanwhile itself (seekBy, which still
    // has to set the position).
    async _playIdx(i, { startAt = 0, play = true, holdJumps = false } = {}) {
        if (i < 0 || i >= this.queue.length) { this.stop(); return; }
        this.idx = i;
        const chunk = this.queue[i];
        if (chunk.title) this.title = chunk.title;
        this.status = 'loading';
        this._emit();

        let url = this._urls.get(i);
        try {
            if (!url) {
                url = (this._prefetch && this._prefetch.idx === i)
                    ? await this._prefetch.promise
                    : await fetchChunkUrl(chunk);
            }
            if (!url) throw new Error('no audio');
        } catch (err) {
            this.error = err.status === 503
                ? 'Read-aloud isn’t set up on the server yet.'
                : err.isOffline ? 'You’re offline, and this audio wasn’t downloaded.'
                    : 'Could not play audio.';
            this.status = 'idle'; this.sourceId = null; this._emit();
            return;
        }
        // Another chunk was asked for while this one loaded (fast taps).
        if (this.idx !== i) return;

        this._urls.set(i, url);
        this._forgetFarBehind();
        const a = getAudio();
        a.src = url;
        // The chunk's speed (e.g. slower Spanish). Set after
        // `src`: loading a new file resets the rate to defaultPlaybackRate, so
        // both are set. Pitch stays natural while slowed.
        // A speed set on the text in the note wins over the language's.
        const speed = chunk.speed || getChosenSpeeds()[chunk.lang] || 1;
        a.defaultPlaybackRate = speed;
        a.playbackRate = speed;
        a.preservesPitch = true;
        a.webkitPreservesPitch = true;
        a.mozPreservesPitch = true;
        await whenLoaded(a);
        if (this.idx !== i) return;
        if (Number.isFinite(a.duration)) this._durations.set(i, a.duration);
        if (startAt > 0) a.currentTime = Math.min(startAt, Math.max(0, (a.duration || startAt) - 0.05));
        if (!play) this.status = 'paused';
        else {
            try { await a.play(); this.status = 'playing'; } catch (e) { this.status = 'paused'; this._wantPlay = false; }
        }
        this._updateSession();
        this._emit();
        this._prefetchNext();
        if (!holdJumps) this._applyPendingSeek();
    }

    // Jumps tapped while the sentence loaded count once it's ready.
    _applyPendingSeek() {
        const s = this._pendingSeek;
        this._pendingSeek = 0;
        if (s) this.seekBy(s);
    }

    setSkip(seconds) {
        if (!SKIP_CHOICES.includes(seconds)) return;
        this.skip = seconds;
        try { localStorage.setItem(SKIP_KEY, String(seconds)); } catch (e) { /* not remembered */ }
        this._emit();
    }

    _prefetchNext() {
        const n = this.idx + 1;
        if (n >= this.queue.length || this._urls.has(n)) { this._prefetch = null; return; }
        if (this._prefetch && this._prefetch.idx === n) return;
        // An earlier fetch that was never played (we went back past it).
        const old = this._prefetch;
        if (old && !this._urls.has(old.idx)) old.promise.then((u) => u && URL.revokeObjectURL(u)).catch(() => {});
        this._prefetch = { idx: n, promise: fetchChunkUrl(this.queue[n]).catch(() => null) };
    }

    // The current chunk ended: the next one, or the reading is done — start
    // over (Repeat), or keep it, finished, ready to replay. A voice preview
    // simply stops.
    _advance() {
        if (this.idx + 1 < this.queue.length) { this._playIdx(this.idx + 1); return; }
        if (this.sourceId === 'voice-preview') { this.stop(); return; }
        if (this.repeat) { this._playIdx(0); return; }
        this._wantPlay = false;
        this._pendingSeek = 0;
        this.status = 'ended';
        this._updateSession();
        this._emit();
    }

    // Play the whole reading again from the beginning (after it ended, or any time).
    replay() {
        if (!this.queue.length) return;
        this.error = '';
        this._wantPlay = true;
        this._pendingSeek = 0;
        this._playIdx(0);
    }

    setRepeat(on) {
        this.repeat = !!on;
        try { localStorage.setItem(REPEAT_KEY, on ? '1' : '0'); } catch (e) { /* this visit only */ }
        this._emit();
    }
    next() { if (this.idx + 1 < this.queue.length) this._playIdx(this.idx + 1); }
    prev() { if (this.idx > 0) this._playIdx(this.idx - 1); }

    /**
     * Go back (negative) or forward by `seconds` of listening. At 0.6× speed,
     * 5 seconds covers less of the text than at 1×. Crosses into the
     * sentences before or after; forward past the last sentence ends the
     * reading. Paused stays paused.
     */
    async seekBy(seconds) {
        if (this.idx < 0 || this.status === 'idle' || this.status === 'ended' || this.status === 'ready') return;
        if (this.status === 'loading') { this._pendingSeek += seconds; return; }
        const a = getAudio();
        const play = this._wantPlay;
        const rate = (i) => this.queue[i].speed || getChosenSpeeds()[this.queue[i].lang] || 1;
        const duration = Number.isFinite(a.duration) ? a.duration : (this._durations.get(this.idx) || 0);
        const target = a.currentTime + seconds * rate(this.idx);

        if (target >= 0 && target < duration) { a.currentTime = target; this._updateSession(); return; }

        if (target < 0) {
            // Listening seconds still to go back, through earlier sentences
            // (their lengths are known: they were played).
            let left = -target / rate(this.idx);
            let i = this.idx - 1;
            while (i >= 0) {
                const len = (this._durations.get(i) || 0) / rate(i);
                if (left <= len || i === 0) {
                    const into = Math.max(0, len - left) * rate(i);
                    await this._playIdx(i, { startAt: into, play });
                    return;
                }
                left -= len;
                i -= 1;
            }
            a.currentTime = 0; // the first sentence: back to its start
            return;
        }

        // Forward past this sentence: into the next ones (their lengths are
        // only known once loaded, so _playIdx carries what's left over).
        let left = (target - duration) / rate(this.idx);
        let i = this.idx + 1;
        while (i < this.queue.length) {
            await this._playIdx(i, { play: false, holdJumps: true });
            if (this.idx !== i || this.status === 'idle') return;
            const len = (this._durations.get(i) || 0) / rate(i);
            if (left < len || i === this.queue.length - 1) {
                getAudio().currentTime = Math.min(left, len) * rate(i);
                if (play) await this.resume(); else this._emit();
                this._applyPendingSeek();
                return;
            }
            left -= len;
            i += 1;
        }
        this.stop();
    }

    // Where notes start in the queue (chunks with a title; Play all tags each
    // note's first chunk). One note read on its own has none.
    _noteStarts() {
        const out = [];
        this.queue.forEach((c, i) => { if (c.title) out.push(i); });
        return out;
    }

    // Jump to the chunk at `i` (keeps playing, or stays paused).
    _jumpTo(i) {
        if (i < 0 || i >= this.queue.length) return;
        if (this.status === 'ready') this._getGoing(); // 🔖 ⏭ before ▶: there, paused
        this._pendingSeek = 0;
        this._playIdx(i, { play: this._wantPlay });
    }

    // Previous stop among `starts`: the start of the current one if we're
    // more than a moment into it, else the one before (like a music
    // player's ⏮). Before the first stop: the start of the reading.
    _prevOf(starts) {
        const a = getAudio();
        const into = this.status === 'loading' ? 0 : a.currentTime;
        const here = starts.filter((i) => i <= this.idx);
        let target = here.length ? here[here.length - 1] : 0;
        if (target === this.idx && into < 1.5) {
            target = here.length > 1 ? here[here.length - 2] : 0;
            if (target === this.idx) { a.currentTime = 0; return; }
        }
        if (target === this.idx) { a.currentTime = 0; return; }
        this._jumpTo(target);
    }

    // The next bookmark / note (headings and 🔖 in notes; see htmlToChunks).
    nextBookmark() {
        const i = this.queue.findIndex((c, k) => k > this.idx && c.bookmark);
        if (i !== -1) this._jumpTo(i);
    }
    prevBookmark() {
        this._prevOf(this.queue.map((c, k) => (c.bookmark ? k : -1)).filter((k) => k !== -1));
    }
    nextNote() {
        const i = this._noteStarts().find((k) => k > this.idx);
        if (i !== undefined) this._jumpTo(i);
    }
    prevNote() {
        this._prevOf(this._noteStarts());
    }

    pause() { this._wantPlay = false; getAudio().pause(); this.status = 'paused'; this._updateSession(); this._emit(); }
    resume() {
        this._wantPlay = true;
        return getAudio().play().then(() => { this.status = 'playing'; this._updateSession(); this._emit(); }).catch(() => {});
    }
    toggle() {
        if (this.status === 'playing') this.pause();
        else if (this.status === 'paused') this.resume();
        else if (this.status === 'ended') this.replay();
        else if (this.status === 'ready') this.start();
    }

    stop(emit = true) {
        if (audioEl) { audioEl.pause(); try { audioEl.removeAttribute('src'); audioEl.load(); } catch (e) {} }
        this._urls.forEach((u) => URL.revokeObjectURL(u));
        this._urls.clear();
        this._durations.clear();
        this._pendingSeek = 0;
        this._wantPlay = false;
        if (this._prefetch) { this._prefetch.promise.then((u) => u && URL.revokeObjectURL(u)).catch(() => {}); this._prefetch = null; }
        this.queue = []; this.idx = -1; this.status = 'idle'; this.sourceId = null;
        this._clearSession();
        if (emit) this._emit();
    }

    // Free the audio of sentences far behind (and any skipped ahead of).
    _forgetFarBehind() {
        this._urls.forEach((u, i) => {
            if (i < this.idx - KEEP_BEHIND || i > this.idx + 1) { URL.revokeObjectURL(u); this._urls.delete(i); }
        });
    }

    _setSessionHandlers() {
        if (!('mediaSession' in navigator)) return;
        const ms = navigator.mediaSession;
        const set = (name, fn) => { try { ms.setActionHandler(name, fn); } catch (e) {} };
        set('play', () => (this.status === 'ended' ? this.replay() : this.resume()));
        set('pause', () => this.pause());
        set('stop', () => this.stop());
        // Back/forward on the lock screen and headphones, by the chosen Skip
        // (the phone's own suggested amount is ignored). Phones show either
        // these or previous/next sentence, not both, so sentence skipping
        // is turned off.
        set('seekbackward', () => this.seekBy(-this.skip));
        set('seekforward', () => this.seekBy(this.skip));
        set('previoustrack', null);
        set('nexttrack', null);
    }
    _updateSession() {
        if (!('mediaSession' in navigator)) return;
        try {
            navigator.mediaSession.playbackState =
                // Finished counts as paused, so the lock screen's ▶ replays it.
                this.status === 'playing' ? 'playing'
                    : (this.status === 'paused' || this.status === 'ended') ? 'paused' : 'none';
            if (window.MediaMetadata) {
                navigator.mediaSession.metadata = new window.MediaMetadata({
                    title: this.title || 'Reading', artist: site.name,
                });
            }
        } catch (e) { /* ignore */ }
    }
    _clearSession() {
        if (!('mediaSession' in navigator)) return;
        try { navigator.mediaSession.playbackState = 'none'; } catch (e) {}
    }
}

const ttsPlayer = new TtsPlayer();
export default ttsPlayer;
