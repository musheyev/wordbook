import React, { useState } from 'react';

// How close up the Gantt chart is (decided):
//
//   [Days|Weeks|Months]
//
//   Days    every day is easy to see; the chart fits the window if it can
//   Weeks   about two months on screen
//   Months  about four months or more
//
// Each project (and All projects) keeps its own choice on this device, like
// its folded groups: a long project and a short one want different ones.
export const ZOOMS = [
    { key: 'days', label: 'Days' },
    { key: 'weeks', label: 'Weeks' },
    { key: 'months', label: 'Months' },
];
const KEY = 'projects-zoom';

const readAll = () => {
    try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { return {}; }
};

/** @param {string} chartId a project's id, or "all" @returns {[string, (zoom: string) => void]} */
export function useProjectZoom(chartId) {
    const [all, setAll] = useState(readAll);
    const set = (zoom) => setAll((was) => {
        const next = { ...was, [chartId]: zoom };
        try { localStorage.setItem(KEY, JSON.stringify(next)); } catch (e) { /* only a preference */ }
        return next;
    });
    return [ZOOMS.some((z) => z.key === all[chartId]) ? all[chartId] : 'days', set];
}

export default function ProjectZoom({ zoom, onZoom }) {
    return (
        <span className="pzoom" role="group" aria-label="Zoom">
            {ZOOMS.map((z) => (
                <button key={z.key} type="button" aria-pressed={zoom === z.key} onClick={() => onZoom(z.key)}>{z.label}</button>
            ))}
        </span>
    );
}
