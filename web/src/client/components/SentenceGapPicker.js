import React, { useState } from 'react';
import { SENTENCE_GAPS, gapLabel, getSentenceGap, setSentenceGap } from '../utils/readAloudSettings';

// "Pause after each sentence": Off · ½ s · 1 s · 1½ s, for everything this
// device reads aloud (utils/readAloudSettings.js). Takes effect the next
// time something starts being read. In the read-aloud ⌄ menu (ReadAloud)
// and on the Read-aloud page (pages/ReadAloudPage.js).
export default function SentenceGapPicker() {
    const [gap, setGap] = useState(getSentenceGap);
    const choose = (s) => { setSentenceGap(s); setGap(s); };
    return (
        <span className="gap-pick" role="group" aria-label="Pause after each sentence">
            {SENTENCE_GAPS.map((s) => (
                <button type="button" key={s} aria-pressed={gap === s}
                    className={`gap-pick__btn${gap === s ? ' on' : ''}`} onClick={() => choose(s)}>
                    {gapLabel(s)}
                </button>
            ))}
        </span>
    );
}
