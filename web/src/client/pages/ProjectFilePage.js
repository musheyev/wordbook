import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { arrangement } from '../utils/projectArrange';
import { span, lengthLabel, localDate } from '../utils/projectSchedule';
import { colorHex } from '../utils/projectColors';
import { trackTasks, countTracked, countKinds, percentDone, percentOf, progressLabel, plannedEnd, slipDays, lateLabel } from '../utils/projectTracking';
import { TrackChips, PercentBar, SlipDays } from '../components/ProjectTracking';
import { projectChartRows } from '../utils/projectRows';
import { readProjectFile, fileForChart, FILE_PROJECT_ID, MAX_FILE_BYTES } from '../utils/projectFile';
import { listOpenedFiles, getOpenedFile, keepOpenedFile, removeOpenedFile } from '../offline/projectFiles';
import { ComputerOnly } from '../utils/computerOnly';
import ProjectGantt, { shortDate } from '../components/ProjectGantt';
import ProjectZoom from '../components/ProjectZoom';
import { ProjectFind, ProjectFilterMenu, FilterChips } from '../components/ProjectFilter';
import { NO_FILTER, readFilter, filterParams, isFiltering, wordsOf, shownRows } from '../utils/projectFilter';
import Spinner from '../components/Spinner';
import { OPEN_PATH } from '../components/ProjectsNav';

// Project files, opened read-only (decided 2026-12-13). Anyone can use these
// pages, signed in or not: a file exported from a project's page (Export ▾ →
// Project file) is opened here and shown as the same chart, read-only.
//
//   /open          "Open a project file": drop a file or choose one, and the
//                  files opened in this browser before (Open, Remove)
//   /open/:fileId  one opened file: a "Read-only copy" bar with Export to
//                  Excel and Close, then the chart. Groups fold, columns
//                  resize, a task's details open read-only; nothing else
//                  changes, and nothing is saved to an account or synced.
//
// Everything happens in this browser: the file is read from the computer
// (the File API), checked (utils/projectFile.js), kept in this browser's own
// database (offline/projectFiles.js), and drawn here. Nothing is sent to the
// server. Computers only, like My Projects.
const filePath = (id) => `${OPEN_PATH}/${encodeURIComponent(id)}`;

// Files kept for this visit only, when the browser won't keep them (some
// private windows don't allow IndexedDB): they still open, but aren't listed
// next time.
const notKept = new Map();

/** "Dec 13, 2026" from an ISO time, or '' */
const longDate = (iso) => {
    if (!iso) return '';
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
};

export default function ProjectFilePage() {
    const { fileId } = useParams();
    return (
        <ComputerOnly title="Project files open on a computer.">
            {fileId ? <FileView key={fileId} id={fileId} /> : <OpenFiles />}
        </ComputerOnly>
    );
}

/** /open: choose or drop a file; the files opened here before. */
function OpenFiles() {
    const navigate = useNavigate();
    const [list, setList] = useState(null);
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);
    const [over, setOver] = useState(false);
    const inputRef = useRef(null);

    useEffect(() => {
        let live = true;
        listOpenedFiles().then((all) => { if (live) setList(all); }).catch(() => { if (live) setList([]); });
        return () => { live = false; };
    }, []);

    /** Read, check and keep one file, then show it. */
    const open = async (file) => {
        if (!file || busy) return;
        setError('');
        if (file.size > MAX_FILE_BYTES) { setError('That file is too big to be a project file.'); return; }
        setBusy(true);
        try {
            const text = await file.text();
            const checked = readProjectFile(text);
            let id;
            try {
                id = (await keepOpenedFile(checked, text)).id;
            } catch (e) {
                // This browser won't keep it: show it anyway, for this visit.
                id = `visit-${Date.now()}`;
                notKept.set(id, { id, name: checked.project.name, exportedAt: checked.exportedAt, text });
            }
            navigate(filePath(id));
        } catch (err) {
            setError(err.message);
            setBusy(false);
        }
    };
    const remove = async (id) => {
        setList((was) => was.filter((r) => r.id !== id));
        await removeOpenedFile(id).catch(() => {});
    };
    const onDrop = (e) => {
        e.preventDefault();
        setOver(false);
        open(e.dataTransfer.files && e.dataTransfer.files[0]);
    };

    return (
        <div className="projects-page pfile">
            <h1 className="cb-page-title">Open a project file</h1>
            <p className="pfile__lead">
                View a project someone exported from My Projects. The file stays on this computer: it isn’t uploaded,
                and you don’t need an account.
            </p>
            <div className={`pfile__drop${over ? ' pfile__drop--over' : ''}`}
                onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={onDrop}>
                <i className="file outline icon pfile__dropicon" aria-hidden="true"></i>
                {busy ? <Spinner label="Opening…" /> : (
                    <span>
                        Drop a <b>.json</b> project file here, or{' '}
                        <button type="button" className="projects-page__link" onClick={() => inputRef.current && inputRef.current.click()}>choose a file</button>
                    </span>
                )}
                <input ref={inputRef} type="file" accept=".json,application/json" hidden aria-label="Choose a project file"
                    onChange={(e) => { open(e.target.files[0]); e.target.value = ''; }} />
            </div>
            {error && <div className="cb-sheet__error" role="alert">{error}</div>}

            {list && list.length > 0 && (
                <>
                    <h2 className="pfile__subhead">Opened in this browser</h2>
                    <ul className="pfile__list">
                        {list.map((r) => (
                            <li key={r.id} className="pfile__item">
                                <i className="lock icon pfile__lock" aria-hidden="true"></i>
                                <Link className="pfile__name" to={filePath(r.id)}>{r.name}</Link>
                                <span className="pfile__when">{r.exportedAt ? `exported ${longDate(r.exportedAt)}` : ''}</span>
                                <span className="projects-page__grow" />
                                <Link className="cb-btn cb-btn--ghost" to={filePath(r.id)}>Open</Link>
                                <button type="button" className="cb-btn cb-btn--ghost" onClick={() => remove(r.id)}
                                    title="Take it off this list (the file on your computer stays)">Remove</button>
                            </li>
                        ))}
                    </ul>
                </>
            )}
        </div>
    );
}

/** /open/:fileId — one opened file, read-only. */
function FileView({ id }) {
    const navigate = useNavigate();
    const [record, setRecord] = useState(() => notKept.get(id));
    const [missing, setMissing] = useState(false);
    const [folded, setFolded] = useState(() => new Set());
    const [layout, setLayout] = useState(null);
    const [shown, setShown] = useState(null);       // the task whose details are open
    const [exporting, setExporting] = useState(false);
    const [error, setError] = useState('');

    useEffect(() => {
        if (record) return undefined;
        let live = true;
        getOpenedFile(id)
            .then((r) => { if (live) { if (r) setRecord(r); else setMissing(true); } })
            .catch(() => { if (live) setMissing(true); });
        return () => { live = false; };
    }, [id, record]);

    // Checked again every time (utils/projectFile.js): what's kept is the file as it was.
    const read = useMemo(() => {
        if (!record) return null;
        try { return { file: readProjectFile(record.text) }; } catch (err) { return { error: err.message }; }
    }, [record]);
    const file = read && read.file;
    const chart = useMemo(() => (file ? fileForChart(file) : null), [file]);
    const lookups = useMemo(() => (chart ? {
        arr: arrangement(FILE_PROJECT_ID, chart.tasks, chart.groups),
        taskById: new Map(chart.tasks.map((t) => [t.id, t])),
        groupById: new Map(chart.groups.map((g) => [g.id, g])),
    } : null), [chart]);
    // Late and at risk as they were on the day the file was made: the copy
    // can't know what has been done since, so it doesn't call it late.
    const tracking = useMemo(() => (chart ? trackTasks(chart.tasks, chart.placed, {
        holidays: file.holidays, ...(file.exportedAt ? { today: localDate(new Date(file.exportedAt)) } : {}),
    }) : null), [chart, file]);
    const [comparing, setComparing] = useState(true);
    const [zoom, setZoom] = useState('days');
    /** The chart's rows with these groups folded. */
    const buildRows = (fset) => projectChartRows({
        ...lookups, placed: chart.placed, folded: fset, color: colorHex(file.project.color) || '#2563eb',
    });
    // Find and Filter work here too (utils/projectFilter.js), in the address
    // like on My Projects. Hide done isn't remembered for a file.
    const [params, setParams] = useSearchParams();
    const filter = useMemo(() => readFilter(params), [params]);
    const filtering = isFiltering(filter);
    const findWords = useMemo(() => wordsOf(filter.find), [filter.find]);
    const setFilter = (next) => setParams(filterParams(next), { replace: !!(filter.find && next.find && next.find !== filter.find) });
    const [hideDone, setHideDone] = useState(false);
    // buildRows only depends on these
    // eslint-disable-next-line react-hooks/exhaustive-deps
    const allRows = useMemo(() => (lookups ? buildRows(filtering ? new Set() : folded) : []), [lookups, folded, filtering]);
    const rows = useMemo(() => (lookups ? shownRows(allRows, {
        filter, hideDone, tracking, placed: chart.placed,
        groupName: (task) => (task.group && lookups.groupById.get(task.group) ? lookups.groupById.get(task.group).name : ''),
    }) : []), [allRows, filter, hideDone, tracking, chart, lookups]);

    if (read && read.error) {
        return (
            <div className="projects-page pfile">
                <div className="cb-sheet__error" role="alert">{read.error}</div>
                <Link className="projects-page__link" to={OPEN_PATH}>Open a project file</Link>
            </div>
        );
    }
    if (missing) {
        return (
            <div className="projects-page pfile">
                <div className="cb-empty">
                    This file isn’t open in this browser any more. <Link className="projects-page__link" to={OPEN_PATH}>Open a project file</Link>.
                </div>
            </div>
        );
    }
    if (!file) return <div className="projects-page"><Spinner label="Opening…" /></div>;

    const plan = comparing ? file.plan : null;
    const toggleGroup = (gid) => setFolded((was) => {
        const next = new Set(was);
        if (next.has(gid)) next.delete(gid); else next.add(gid);
        return next;
    });
    const exportExcel = async () => {
        setExporting(true);
        setError('');
        try {
            const { downloadProjectExcel } = await import('../utils/projectExcel');
            await downloadProjectExcel({
                title: file.project.name, rows: buildRows(new Set()), folded, placed: chart.placed, holidays: file.holidays, tracking, plan,
            });
        } catch (err) {
            setError('Couldn’t make the Excel file. Please try again.');
        }
        setExporting(false);
    };

    const planEnd = plan ? plannedEnd(plan) : null;
    const whole = span(chart.placed, chart.tasks.map((t) => t.id));
    const kinds = countKinds(chart.tasks);
    const n = chart.tasks.length;
    const g = chart.groups.length;
    const doneHidden = hideDone ? chart.tasks.filter((t) => t.done).length : 0;
    const people = [...new Set(chart.tasks.map((t) => (t.who || '').trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b));

    return (
        <div className="projects-page pfile">
            <div className="pfile__bar" role="status">
                <i className="lock icon" aria-hidden="true"></i>
                <span className="pfile__barText">
                    <b>Read-only copy</b>
                    {file.exportedAt ? ` · exported ${longDate(file.exportedAt)}` : ''} · changes can’t be made or saved
                </span>
                <button type="button" className="cb-btn cb-btn--ghost" onClick={exportExcel} disabled={exporting || n === 0}>
                    <i className="file excel outline icon" aria-hidden="true"></i>{exporting ? 'Exporting…' : 'Export to Excel'}
                </button>
                <button type="button" className="cb-btn cb-btn--ghost" onClick={() => navigate(OPEN_PATH)}>Close</button>
            </div>
            <div className="projects-page__head">
                <h1 className="cb-page-title">{file.project.name}</h1>
                <span className="projects-page__meta">
                    {kinds.tasks} {kinds.tasks === 1 ? 'task' : 'tasks'}
                    {kinds.done ? <> · <em className="projects-page__done">{kinds.done} done</em></> : null}
                    {kinds.milestones ? ` · ${kinds.milestones} ${kinds.milestones === 1 ? 'milestone' : 'milestones'}` : ''}
                    {kinds.reached ? <> · <em className="projects-page__done">{kinds.reached} reached</em></> : null}
                    {g ? ` · ${g} ${g === 1 ? 'group' : 'groups'}` : ''}
                    {whole ? ` · ends ${shortDate(whole.end)}` : ''}
                    {whole && planEnd ? <> · plan {shortDate(planEnd)} · <SlipDays days={slipDays(planEnd, whole.end, file.holidays)} /></> : null}
                </span>
                <PercentBar percent={percentDone(chart.tasks)} />
                <TrackChips {...countTracked(tracking, chart.tasks.map((t) => t.id))} />
                {file.plan && (
                    <button type="button" className={`cb-btn cb-btn--ghost${comparing ? ' projects-page__on' : ''}`} aria-pressed={comparing}
                        onClick={() => setComparing(!comparing)}>
                        <i className="history icon" aria-hidden="true"></i>Compare with plan of {shortDate(file.plan.date)}
                    </button>
                )}
            </div>
            {n > 0 && (
                <div className="projects-page__tools">
                    <ProjectFind value={filter.find} onChange={(find) => setFilter({ ...filter, find })} />
                    <ProjectFilterMenu filter={filter} onChange={setFilter} people={people} hideDone={hideDone} onHideDone={setHideDone} remembered={false} />
                    <FilterChips filter={filter} onChange={setFilter} />
                    {filtering && <span className="projects-page__shown" role="status">{rows.filter((r) => r.kind === 'task').length} of {n} shown</span>}
                    {doneHidden > 0 && (
                        <button type="button" className="projects-page__link projects-page__donehidden" onClick={() => setHideDone(false)}
                            title="Show done tasks again">{doneHidden} done hidden</button>
                    )}
                    <span className="projects-page__grow" />
                    <ProjectZoom zoom={zoom} onZoom={setZoom} />
                </div>
            )}
            {error && <div className="cb-sheet__error" role="alert">{error}</div>}
            {allRows.length === 0 ? <div className="cb-empty">This project has no tasks.</div> : rows.length === 0 ? (
                <div className="cb-empty">
                    {filtering
                        ? <>No tasks match. <button type="button" className="projects-page__link" onClick={() => setFilter(NO_FILTER)}>Clear search and filters</button></>
                        : <>Everything here is done. <button type="button" className="projects-page__link" onClick={() => setHideDone(false)}>Show done tasks</button></>}
                    {filtering && doneHidden > 0 && <> or <button type="button" className="projects-page__link" onClick={() => setHideDone(false)}>show done tasks</button></>}.
                </div>
            ) : (
                <ProjectGantt rows={rows} placed={chart.placed} selectedId={shown ? shown.id : null} findWords={findWords}
                    onOpenTask={setShown} onToggleGroup={filtering ? null : toggleGroup}
                    layout={layout || file.layout} onLayoutChange={setLayout}
                    tracking={tracking} plan={plan} holidays={file.holidays} zoom={zoom} chartId={id} />
            )}
            {shown && (
                <TaskDetails task={shown} tasks={lookups.taskById} group={shown.group ? lookups.groupById.get(shown.group) : null}
                    dates={chart.placed.get(shown.id)} lateDays={tracking.late.get(shown.id)} onClose={() => setShown(null)} />
            )}
        </div>
    );
}

/**
 * A task's details, read-only (in place of the task window that edits):
 * its dates, how long it takes, what it waits for, who, its group, when it
 * was done, and its linked notes' titles (the notes themselves aren't in
 * the file).
 */
function TaskDetails({ task, tasks, group, dates, lateDays, onClose }) {
    useEffect(() => {
        const onKey = (e) => { if (e.key === 'Escape') onClose(); };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [onClose]);
    const waits = task.after.map((tid) => (tasks.get(tid) || {}).name).filter(Boolean);
    const rows = [
        [task.milestone ? 'Date' : 'Dates', dates ? (dates.start === dates.end ? shortDate(dates.start) : `${shortDate(dates.start)} – ${shortDate(dates.end)}`) : ''],
        ['Takes', task.milestone ? '' : lengthLabel(task, { long: true })],
        ['Waits for', waits.join(', ')],
        ['Not before', task.notBefore ? shortDate(task.notBefore) : ''],
        ['Who', task.who],
        ['Group', group ? group.name : ''],
        ['Progress', task.done ? '' : task.milestone ? 'Not reached' : progressLabel(percentOf(task))],
        ['Late', lateDays ? `${lateLabel(lateDays)} when exported` : ''],
        [task.milestone ? 'Reached' : 'Done', task.done ? shortDate(task.done) : ''],
    ].filter(([, value]) => value);
    return createPortal(
        <div className="cb-dialog__overlay" onMouseDown={onClose}>
            <div className="cb-dialog pfile__details" role="dialog" aria-modal="true" aria-label={task.name || 'Task'}
                onMouseDown={(e) => e.stopPropagation()}>
                <h3 className="cb-dialog__title">{task.name || 'Task'}</h3>
                <dl className="pfile__facts">
                    {rows.map(([label, value]) => (
                        <React.Fragment key={label}><dt>{label}</dt><dd>{value}</dd></React.Fragment>
                    ))}
                    {task.updates.length > 0 && (
                        <>
                            <dt>Updates</dt>
                            <dd className="pfile__updates">
                                {task.updates.map((u) => <div key={u.id}><small>{shortDate(u.date)}</small> {u.text}</div>)}
                            </dd>
                        </>
                    )}
                    {task.notes.length > 0 && (
                        <>
                            <dt>Notes</dt>
                            <dd>
                                {task.notes.map((title, i) => <span key={i} className="pfile__note">{title}</span>)}
                                <small className="pfile__hint">Titles only: the notes stay in their owner’s account.</small>
                            </dd>
                        </>
                    )}
                </dl>
                <div className="cb-dialog__actions">
                    <button type="button" className="cb-btn cb-btn--ghost" onClick={onClose} autoFocus>Close</button>
                </div>
            </div>
        </div>,
        document.body,
    );
}
