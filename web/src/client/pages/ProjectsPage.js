import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useDispatch, useSelector } from 'react-redux';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
    fetchProjects, createProject, renameProject, deleteProject, saveProjectsLayout,
    createTaskGroup, renameTaskGroup, ungroupTaskGroup, setTaskGroupColor, arrangeProject, setTaskLines, setTaskDone,
    setTaskProgress, setTaskDates, saveProjectPlan,
} from '../actions';
import {
    arrangement, toPlaces, moveTask, moveGroup, putInGroup, takeOut, visibleRows,
} from '../utils/projectArrange';
import { schedule, span, lengthLabel } from '../utils/projectSchedule';
import { trackTasks, countTracked, countKinds, percentDone, makePlan, plannedEnd, slipDays } from '../utils/projectTracking';
import { colorHex, COLOR_CHOICES } from '../utils/projectColors';
import { projectChartRows } from '../utils/projectRows';
import { makeProjectFile, projectFileName } from '../utils/projectFile';
import { ComputerOnly } from '../utils/computerOnly';
import ProjectGantt, { projectColor, shortDate } from '../components/ProjectGantt';
import ProjectTaskWindow from '../components/ProjectTaskWindow';
import ProjectPlanMenu from '../components/ProjectPlanMenu';
import ProjectZoom, { useProjectZoom } from '../components/ProjectZoom';
import { ProjectFind, ProjectFilterMenu, FilterChips } from '../components/ProjectFilter';
import { NO_FILTER, readFilter, filterParams, isFiltering, wordsOf, shownRows } from '../utils/projectFilter';
import { TrackChips, PercentBar, SlipDays } from '../components/ProjectTracking';
import ProjectHolidays from '../components/ProjectHolidays';
import ProjectsOfflineBar from '../components/ProjectsOfflineBar';
import ConfirmDialog from '../components/ConfirmDialog';
import Spinner from '../components/Spinner';
import { PROJECTS_PATH, projectPath } from '../components/ProjectsNav';
import requireAuth from '../components/hocs/requireAuth';

// My Projects (computers only; decided).
//
//   /projects       All projects on one timeline, each one a group whose
//                   tasks fold away (▸ / ▾, remembered on this device)
//   /projects/:id   one project: its tasks and bars, Rename and Delete; its
//                   tasks can be dragged, selected and put in groups
//
// Groups fold on both pages (▾, remembered on this device with the projects'
// folds); only a project's own page changes them (decided).
//
// The projects and tasks come from the store (actions: fetchProjects). Each
// task's dates are worked out here from its days and "waits for"
// (utils/projectSchedule.js), so a change to one task redraws every task
// after it. Clicking a task opens its window (ProjectTaskWindow).
//
// Is it on time (utils/projectTracking.js): what's late or at risk, how much
// is done, and, on a project's own page, how far its dates have moved since
// its saved plan (ProjectPlanMenu). A plan is compared with until that's
// turned off, remembered on this device like the folds.
//
// Dragging a bar saves at once, and a message at the bottom says what changed,
// with Undo (decided). The zoom (Days, Weeks, Months) is kept per project on
// this device (components/ProjectZoom.js).
//
// Find and Filter (utils/projectFilter.js) are in the page's address, so Back
// undoes them. Hide done is remembered for each project (and All projects)
// on this device, like the folds. While any of them hides rows, rows can't be
// dragged to reorder them: where one lands among hidden rows isn't clear.
const FOLDED_KEY = 'projects-folded';
const HIDE_DONE_KEY = 'projects-hide-done';
const NOT_COMPARED_KEY = 'projects-plan-off';
const UNDO_MS = 10000;                  // how long "… · Undo" stays after a drag

const readList = (key) => {
    try { return JSON.parse(localStorage.getItem(key) || '[]'); } catch (e) { return []; }
};

// Signed out: off to the home page, like the other signed-in pages (requireAuth).
function ProjectsPage() {
    return (
        <ComputerOnly title="My Projects works on a computer.">
            <Projects />
        </ComputerOnly>
    );
}

export default requireAuth(ProjectsPage);

function Projects() {
    const dispatch = useDispatch();
    const navigate = useNavigate();
    const { projectId } = useParams();
    const data = useSelector((state) => state.projects);
    // Offline (offline/projectsOffline.js): tasks with a change waiting get an amber dot.
    const sync = useSelector((state) => state.projectsSync);
    const pendingIds = useMemo(() => new Set((sync && sync.pending) || []), [sync]);
    const offline = !!(sync && sync.offline);
    const [loadError, setLoadError] = useState('');
    const [folded, setFolded] = useState(() => readList(FOLDED_KEY));
    const [notCompared, setNotCompared] = useState(() => readList(NOT_COMPARED_KEY));
    const [hideDoneIn, setHideDoneIn] = useState(() => readList(HIDE_DONE_KEY));
    const chartId = projectId || 'all';
    const hideDone = hideDoneIn.includes(chartId);
    const setHideDone = (on) => setHideDoneIn((was) => {
        const next = on ? [...new Set([...was, chartId])] : was.filter((id) => id !== chartId);
        try { localStorage.setItem(HIDE_DONE_KEY, JSON.stringify(next)); } catch (e) { /* only a preference */ }
        return next;
    });
    // Find and Filter, from the address (?find=…&who=…).
    const [params, setParams] = useSearchParams();
    const filter = useMemo(() => readFilter(params), [params]);
    const filtering = isFiltering(filter);
    const findWords = useMemo(() => wordsOf(filter.find), [filter.find]);
    /** Each change is a step Back can undo, but typing on in Find is the same step. */
    const setFilter = (next) => setParams(filterParams(next), { replace: !!(filter.find && next.find && next.find !== filter.find) });
    // The task window: { projectId, task } (task null = a new one), or null.
    const [windowFor, setWindowFor] = useState(null);
    const [naming, setNaming] = useState(null);     // 'new' | 'rename' | null
    const [confirmingDelete, setConfirmingDelete] = useState(false);
    const [error, setError] = useState('');
    // Back online: the "needs a connection" message no longer applies.
    useEffect(() => {
        if (!offline) setError((was) => (was === 'Deleting a project needs an internet connection.' ? '' : was));
    }, [offline]);
    // Select (a project's page): ticked task ids, or null when not selecting.
    const [picked, setPicked] = useState(null);
    // Renaming a group: its id.
    const [renamingGroup, setRenamingGroup] = useState(null);
    const [showHolidays, setShowHolidays] = useState(false);
    const [exporting, setExporting] = useState(false);

    useEffect(() => {
        if (data === null) dispatch(fetchProjects()).catch((err) => setLoadError(err.message));
    }, [data, dispatch]);
    // Another project (or All): close the window and any message.
    useEffect(() => { setWindowFor(null); setError(''); setPicked(null); setDragged(null); }, [projectId]);
    const [zoom, setZoom] = useProjectZoom(chartId);
    // The last drag on the chart, for its message: { text, taskId, old (the fields it changed), saved }.
    const [dragged, setDragged] = useState(null);
    useEffect(() => {
        if (!dragged) return undefined;
        const timer = setTimeout(() => setDragged(null), UNDO_MS);
        return () => clearTimeout(timer);
    }, [dragged]);

    const projects = data ? data.projects : [];
    const tasks = data ? data.tasks : [];
    const groups = (data && data.groups) || [];
    const holidays = (data && data.holidays) || [];
    const project = projectId ? projects.find((p) => p.id === projectId) : null;
    const colorOf = (id) => projectColor(Math.max(0, projects.findIndex((p) => p.id === id)));
    const placed = useMemo(() => schedule(tasks, { holidays }), [tasks, holidays]);
    // The dates of the tasks on this page only. A project's page shows one
    // project, so its chart (and Excel file) starts and ends with its own
    // tasks, not with another project's.
    const shownPlaced = useMemo(() => {
        if (!projectId) return placed;
        const mine = new Set(tasks.filter((t) => t.projectId === projectId).map((t) => t.id));
        return new Map([...placed].filter(([id]) => mine.has(id)));
    }, [placed, tasks, projectId]);
    const tracking = useMemo(() => trackTasks(tasks, placed, { holidays }), [tasks, placed, holidays]);
    // The saved plan being compared with (a project's own page only).
    const comparing = !!(project && project.plan && !notCompared.includes(projectId));
    const plan = comparing ? project.plan : null;
    /** What a task in this project looks like with no colour of its own: its group's colour, else the project's. */
    const autoColorOf = (pid, task) => {
        const group = task && task.group ? groups.find((g) => g.id === task.group) : null;
        const hex = group && colorHex(group.color);
        return hex ? { hex, label: 'Same as group' } : { hex: colorOf(pid), label: 'Same as project' };
    };

    const foldedSet = useMemo(() => new Set(folded), [folded]);
    // This project's list (groups and tasks in order), and the rows shown.
    const arr = useMemo(() => (projectId ? arrangement(projectId, tasks, groups) : null), [projectId, tasks, groups]);
    const dragRows = useMemo(() => (arr ? visibleRows(arr, foldedSet) : null), [arr, foldedSet]);

    /** The chart's rows with these groups and projects folded. */
    const buildRows = (fset) => {
        const taskById = new Map(tasks.map((t) => [t.id, t]));
        const groupById = new Map(groups.map((g) => [g.id, g]));
        /** The rows of one project, its groups and tasks one level in from `level` (utils/projectRows.js). */
        const projectRows = (pid, level, editable) => projectChartRows({
            arr: pid === projectId && arr ? arr : arrangement(pid, tasks, groups),
            taskById, groupById, placed, folded: fset, color: colorOf(pid), level, editable,
        });
        if (projectId) return projectRows(projectId, 0, true);
        const out = [];
        projects.forEach((p) => {
            const mine = tasks.filter((t) => t.projectId === p.id);
            const isFolded = fset.has(p.id);
            out.push({
                kind: 'group', key: p.id, name: p.name, level: 0, folded: isFolded, editable: false,
                count: mine.length, members: mine.map((t) => t.id), memberTasks: mine, span: span(placed, mine.map((t) => t.id)),
            });
            if (!isFolded) out.push(...projectRows(p.id, 1, false));
        });
        return out;
    };
    // Every row, as folded. While finding or filtering, nothing is folded, so
    // nothing that matches is out of sight.
    // buildRows only depends on these
    // eslint-disable-next-line react-hooks/exhaustive-deps
    const allRows = useMemo(() => buildRows(filtering ? new Set() : foldedSet), [projectId, projects, tasks, groups, foldedSet, placed, arr, filtering]);
    // The rows shown: without what Hide done, Find and Filter leave out.
    const rows = useMemo(() => {
        const groupName = new Map(groups.map((g) => [g.id, g.name]));
        const projectName = new Map(projects.map((p) => [p.id, p.name]));
        return shownRows(allRows, {
            filter, hideDone, tracking, placed,
            groupName: (task) => (task.group ? groupName.get(task.group) : ''),
            projectName: (task) => (projectId ? '' : projectName.get(task.projectId)),
        });
    }, [allRows, hideDone, filter, tracking, placed, groups, projects, projectId]);
    // Rows hidden: no dragging rows to reorder them.
    const hidingRows = filtering || rows.length !== allRows.length;

    // Save a new arrangement of this project (dragging, Put in group, Take out).
    const saveArrangement = (next) => {
        if (next === arr) return;
        setError('');
        dispatch(arrangeProject(projectId, toPlaces(next))).catch((err) => setError(err.message));
    };
    const onDrop = (dragged, place) => saveArrangement(dragged.type === 'task'
        ? moveTask(arr, dragged.id, place)
        : moveGroup(arr, dragged.id, place.before));
    // A task row's bottom edge was dragged (or double-clicked): its new height in lines.
    const onResizeTask = (task, lines) => {
        setError('');
        dispatch(setTaskLines(task, lines)).catch((err) => setError(err.message));
    };
    // A task's done circle was clicked.
    const onToggleDone = (task, done) => {
        setError('');
        dispatch(setTaskDone(task, done)).catch((err) => setError(err.message));
    };

    // A per cent was picked in the Progress column (100 = done).
    const onProgress = (task, percent) => {
        setError('');
        dispatch(setTaskProgress(task, percent)).catch((err) => setError(err.message));
    };
    // A bar was dragged (components/useBarDrag.js says what it gives).
    const onDragTask = ({ task, changes, kind, before, dates, moved }) => {
        setError('');
        const what = {
            move: `${task.name} ${task.milestone ? 'is now on' : 'now starts'} ${shortDate(dates.start)}`,
            size: `${task.name} now takes ${lengthLabel({ ...task, ...changes }, { long: true })}`,
            link: before && `${task.name} now waits for ${before.name}`,
        }[kind];
        const old = Object.fromEntries(Object.keys(changes).map((key) => [key, task[key]]));
        const saved = dispatch(setTaskDates(task.id, changes));
        setDragged({ text: `${what}${moved ? ` · ${moved} more moved with it` : ''}`, taskId: task.id, old, saved });
        saved.catch((err) => { setDragged(null); setError(err.message); });
    };
    const undoDrag = async () => {
        const { taskId, old, saved } = dragged;
        setDragged(null);
        // Once the drag itself is saved, so the two can't arrive the wrong way round.
        try { await saved; } catch (err) { return; }
        dispatch(setTaskDates(taskId, old)).catch((err) => setError(err.message));
    };
    const setComparing = (on) => setNotCompared((was) => {
        const next = on ? was.filter((id) => id !== projectId) : [...new Set([...was, projectId])];
        try { localStorage.setItem(NOT_COMPARED_KEY, JSON.stringify(next)); } catch (e) { /* only a preference */ }
        return next;
    });
    /** Save today's dates as the plan (and compare with it), or delete the plan. */
    const changePlan = (next) => {
        setError('');
        dispatch(saveProjectPlan(project, next)).then(() => { if (next) setComparing(true); }).catch((err) => setError(err.message));
    };

    // Select: tick tasks, then put them in a group or take them out of one.
    const selection = picked ? {
        active: true,
        isPicked: (id) => picked.has(id),
        toggle: (id) => setPicked((was) => { const next = new Set(was); if (next.has(id)) next.delete(id); else next.add(id); return next; }),
    } : null;
    /** The ticked tasks, top to bottom (folded groups included). */
    const pickedInOrder = () => (arr && picked ? visibleRows(arr, new Set()).filter((r) => r.type === 'task' && picked.has(r.id)).map((r) => r.id) : []);
    const putPickedIn = (groupId) => { saveArrangement(putInGroup(arr, pickedInOrder(), groupId)); setPicked(new Set()); };
    const takePickedOut = () => { saveArrangement(takeOut(arr, pickedInOrder())); setPicked(new Set()); };
    /** A new group, where the first ticked task is, with the ticked tasks in it. */
    const newGroupForPicked = async (name) => {
        const ids = pickedInOrder();
        const group = await dispatch(createTaskGroup(projectId, name));
        const first = ids[0];
        const inGroup = first && Object.keys(arr.groups).find((g) => arr.groups[g].some((t) => t.id === first));
        const anchor = inGroup ? { type: 'group', id: inGroup } : { type: 'task', id: first };
        const at = arr.top.findIndex((x) => x.type === anchor.type && x.id === anchor.id);
        const top = [...arr.top];
        top.splice(at < 0 ? top.length : at + (inGroup ? 1 : 0), 0, { type: 'group', id: group.id });
        saveArrangement(putInGroup({ top, groups: { ...arr.groups, [group.id]: [] } }, ids, group.id));
        setPicked(new Set());
    };
    // Export to Excel: the chart as it is now (this project, or all of them),
    // drawn in cells (utils/projectExcel.js, loaded only when asked for).
    const exportExcel = async () => {
        setExporting(true);
        setError('');
        try {
            const { downloadProjectExcel } = await import('../utils/projectExcel');
            await downloadProjectExcel({
                title: project ? project.name : 'My Projects',
                // Every row, folded or not: what's folded here is folded in Excel too.
                rows: buildRows(new Set()),
                folded: foldedSet,
                placed: shownPlaced, holidays, tracking, plan,
            });
        } catch (err) {
            setError('Couldn’t make the Excel file. Please try again.');
        }
        setExporting(false);
    };

    // Export a project file: a read-only copy anyone can open at /open
    // without an account (utils/projectFile.js, pages/ProjectFilePage.js).
    // It's made here in the browser and saved straight to the computer.
    const exportFile = () => {
        setError('');
        try {
            const index = Math.max(0, projects.findIndex((p) => p.id === projectId));
            const file = makeProjectFile({
                project,
                color: COLOR_CHOICES[index % COLOR_CHOICES.length].key,
                tasks: tasks.filter((t) => t.projectId === projectId),
                groups: groups.filter((g) => g.projectId === projectId),
                placed: shownPlaced, holidays, layout: data.layout,
            });
            const blob = new Blob([JSON.stringify(file, null, 2)], { type: 'application/json' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = projectFileName(project.name);
            document.body.appendChild(a);
            a.click();
            a.remove();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
        } catch (err) {
            setError('Couldn’t make the project file. Please try again.');
        }
    };

    const onGroupAction = (groupId, action, color) => {
        if (action === 'rename') setRenamingGroup(groupId);
        else if (action === 'color') dispatch(setTaskGroupColor(projectId, groupId, color)).catch((err) => setError(err.message));
        else dispatch(ungroupTaskGroup(projectId, groupId)).catch((err) => setError(err.message));
    };

    const toggleGroup = (id) => {
        setFolded((was) => {
            const next = was.includes(id) ? was.filter((x) => x !== id) : [...was, id];
            try { localStorage.setItem(FOLDED_KEY, JSON.stringify(next)); } catch (e) { /* only a preference */ }
            return next;
        });
    };

    if (data === null) {
        return <div className="projects-page">{loadError ? <div className="cb-sheet__error">{loadError}</div> : <Spinner label="Loading projects…" />}</div>;
    }
    if (projectId && !project) {
        return (
            <div className="projects-page">
                <div className="cb-empty">That project wasn’t found. It may have been deleted.</div>
            </div>
        );
    }

    const shownTasks = projectId ? tasks.filter((t) => t.projectId === projectId) : tasks;
    const shownGroups = projectId ? groups.filter((g) => g.projectId === projectId) : [];
    const whole = span(placed, shownTasks.map((t) => t.id));
    const taskCount = (n) => `${n} ${n === 1 ? 'task' : 'tasks'}`;
    // How many of the tasks shown are done, in green after the task count.
    // Milestones are counted apart.
    const kinds = countKinds(shownTasks);
    const doneNote = (
        <>
            {kinds.done ? <> · <em className="projects-page__done">{kinds.done} done</em></> : null}
            {kinds.milestones ? ` · ${kinds.milestones} ${kinds.milestones === 1 ? 'milestone' : 'milestones'}` : ''}
            {kinds.reached ? <> · <em className="projects-page__done">{kinds.reached} reached</em></> : null}
        </>
    );
    const tracked = countTracked(tracking, shownTasks.map((t) => t.id));
    // While comparing: the project's end in the plan, and how far it has moved.
    const planEnd = plan && whole ? plannedEnd(plan) : null;
    const meta = projectId
        ? <>{taskCount(kinds.tasks)}{doneNote}{shownGroups.length ? ` · ${shownGroups.length} ${shownGroups.length === 1 ? 'group' : 'groups'}` : ''}{whole ? ` · ends ${shortDate(whole.end)}` : ''}{planEnd ? <> · plan {shortDate(planEnd)} · <SlipDays days={slipDays(planEnd, whole.end, holidays)} /></> : null}</>
        : <>{projects.length} {projects.length === 1 ? 'project' : 'projects'} · {taskCount(kinds.tasks)}{doneNote}</>;

    // What Find, Filter and Hide done leave: how many, and the names for Who.
    const rowTaskIds = rows.filter((r) => r.kind === 'task').map((r) => r.task.id);
    const doneHidden = hideDone ? shownTasks.filter((t) => t.done).length : 0;
    const people = [...new Set(shownTasks.map((t) => (t.who || '').trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b));
    const clearFilters = () => setFilter(NO_FILTER);

    const newTask = () => setWindowFor({ projectId: projectId || projects[0].id, task: null });

    const saveName = async (name) => {
        setError('');
        try {
            if (naming === 'new') {
                const p = await dispatch(createProject(name));
                setNaming(null);
                navigate(projectPath(p.id));
            } else {
                await dispatch(renameProject(projectId, name));
                setNaming(null);
            }
        } catch (err) {
            return err.message;
        }
        return '';
    };

    const removeProject = async () => {
        setConfirmingDelete(false);
        try {
            await dispatch(deleteProject(projectId));
            navigate(PROJECTS_PATH);
        } catch (err) {
            setError(err.message);
        }
    };

    return (
        <div className="projects-page">
            <div className="projects-page__head">
                <h1 className="cb-page-title">{project ? project.name : 'My Projects'}</h1>
                <span className="projects-page__meta">{meta}</span>
                {project && <PercentBar percent={percentDone(shownTasks)} />}
                <TrackChips {...tracked} />
                <span className="projects-page__grow" />
                {project ? (
                    <>
                        {shownTasks.length > 0 && (
                            <button type="button" className={`cb-btn cb-btn--ghost${picked ? ' projects-page__on' : ''}`} aria-pressed={!!picked}
                                onClick={() => setPicked(picked ? null : new Set())}>
                                <i className="check square outline icon" aria-hidden="true"></i>Select
                            </button>
                        )}
                        <button type="button" className="cb-btn cb-btn--ghost" onClick={() => setNaming('rename')}>Rename</button>
                        {/* Deleting a whole project needs a connection (decided). Offline it's
                            greyed out, and only says why when pointed at or clicked. */}
                        <button type="button" className={`cb-btn cb-btn--ghost${offline ? ' projects-page__offbtn' : ''}`}
                            aria-disabled={offline || undefined}
                            title={offline ? 'Deleting a project needs an internet connection' : undefined}
                            onClick={() => (offline ? setError('Deleting a project needs an internet connection.') : setConfirmingDelete(true))}>
                            Delete
                        </button>
                    </>
                ) : (
                    <button type="button" className="cb-btn cb-btn--ghost" onClick={() => setNaming('new')}>+ Project</button>
                )}
                <button type="button" className="cb-btn cb-btn--ghost" onClick={() => setShowHolidays(true)}
                    title="Days skipped like weekends in all projects">
                    <i className="calendar alternate outline icon" aria-hidden="true"></i>Holidays
                </button>
                {/* A project's page: Export ▾ (Excel, or a project file). All
                    projects: Excel only, as before. */}
                {allRows.length > 0 && project && (
                    <ProjectPlanMenu plan={project.plan} comparing={comparing} onCompare={() => setComparing(!comparing)}
                        onSave={() => changePlan(makePlan(shownTasks, placed))} onDelete={() => changePlan(null)} />
                )}
                {allRows.length > 0 && project && <ExportMenu exporting={exporting} onExcel={exportExcel} onFile={exportFile} />}
                {allRows.length > 0 && !project && (
                    <button type="button" className="cb-btn cb-btn--ghost" onClick={exportExcel} disabled={exporting}
                        title="Download this chart as an Excel file">
                        <i className="file excel outline icon" aria-hidden="true"></i>{exporting ? 'Exporting…' : 'Export to Excel'}
                    </button>
                )}
                {projects.length > 0 && <button type="button" className="cb-btn cb-btn--accent" onClick={newTask}>+ Task</button>}
            </div>
            {allRows.length > 0 && (
                <div className="projects-page__tools">
                    <ProjectFind value={filter.find} onChange={(find) => setFilter({ ...filter, find })} />
                    <ProjectFilterMenu filter={filter} onChange={setFilter} people={people} hideDone={hideDone} onHideDone={setHideDone} />
                    <FilterChips filter={filter} onChange={setFilter} />
                    {filtering && <span className="projects-page__shown" role="status">{rowTaskIds.length} of {shownTasks.length} shown</span>}
                    {doneHidden > 0 && (
                        <button type="button" className="projects-page__link projects-page__donehidden" onClick={() => setHideDone(false)}
                            title="Show done tasks again">{doneHidden} done hidden</button>
                    )}
                    <span className="projects-page__grow" />
                    <ProjectZoom zoom={zoom} onZoom={setZoom} />
                </div>
            )}
            <ProjectsOfflineBar />
            {error && <div className="cb-sheet__error" role="alert">{error}</div>}
            {picked && arr && (
                <TaskSelectBar count={picked.size} groups={shownGroups} anyInGroup={pickedInOrder().some((id) => (tasks.find((t) => t.id === id) || {}).group)}
                    allPicked={(hidingRows ? rowTaskIds : shownTasks.map((t) => t.id)).length > 0 && (hidingRows ? rowTaskIds : shownTasks.map((t) => t.id)).every((id) => picked.has(id))}
                    onPutIn={putPickedIn} onNewGroup={newGroupForPicked} onTakeOut={takePickedOut}
                    onAll={(all) => setPicked(new Set(all ? (hidingRows ? rowTaskIds : shownTasks.map((t) => t.id)) : []))}
                    onCancel={() => setPicked(null)} />
            )}

            {projects.length === 0 ? (
                <div className="cb-empty">
                    No projects yet. <button type="button" className="projects-page__link" onClick={() => setNaming('new')}>Make your first project</button>,
                    then add its tasks: how many workdays each takes, what it waits for, and who does it.
                </div>
            ) : allRows.length === 0 ? (
                <div className="cb-empty">
                    No tasks yet. <button type="button" className="projects-page__link" onClick={newTask}>Add the first task</button>.
                </div>
            ) : rows.length === 0 ? (
                <div className="cb-empty">
                    {filtering
                        ? <>No tasks match. <button type="button" className="projects-page__link" onClick={clearFilters}>Clear search and filters</button></>
                        : <>Everything here is done. <button type="button" className="projects-page__link" onClick={() => setHideDone(false)}>Show done tasks</button></>}
                    {filtering && doneHidden > 0 && <> or <button type="button" className="projects-page__link" onClick={() => setHideDone(false)}>show done tasks</button></>}.
                </div>
            ) : (
                <ProjectGantt rows={rows} placed={shownPlaced} selectedId={windowFor && windowFor.task ? windowFor.task.id : null}
                    onOpenTask={(task) => setWindowFor({ projectId: task.projectId, task })} onToggleGroup={filtering ? null : toggleGroup}
                    layout={data.layout} onLayoutChange={(next) => dispatch(saveProjectsLayout(next))}
                    selection={selection}
                    dragRows={projectId && !hidingRows ? dragRows : null} onDrop={projectId && !hidingRows ? onDrop : null}
                    onGroupAction={projectId ? onGroupAction : null} onResizeTask={onResizeTask} onToggleDone={onToggleDone}
                    onProgress={onProgress} tracking={tracking} plan={plan}
                    holidays={holidays} pendingIds={pendingIds} zoom={zoom} chartId={projectId || 'all'}
                    dragTasks={tasks} onDragTask={onDragTask} findWords={findWords} />
            )}
            {dragged && createPortal(
                <div className="undo-toast" role="status">
                    {dragged.text}
                    <button type="button" onClick={undoDrag}>Undo</button>
                </div>,
                document.body,
            )}

            {windowFor && (
                <ProjectTaskWindow key={windowFor.task ? windowFor.task.id : `new:${windowFor.projectId}`}
                    target={windowFor} projects={projects} allTasks={tasks} chooseProject={!projectId} holidays={holidays}
                    autoColor={autoColorOf}
                    onClose={() => setWindowFor(null)} />
            )}

            {naming && (
                <NameDialog title={naming === 'new' ? 'New project' : 'Rename project'}
                    initial={naming === 'rename' && project ? project.name : ''}
                    confirmLabel={naming === 'new' ? 'Make project' : 'Rename'}
                    onSave={saveName} onCancel={() => setNaming(null)} />
            )}
            {showHolidays && <ProjectHolidays holidays={holidays} onClose={() => setShowHolidays(false)} />}
            {renamingGroup && (
                <NameDialog title="Rename group" placeholder="Group name"
                    initial={(groups.find((g) => g.id === renamingGroup) || {}).name || ''} confirmLabel="Rename"
                    onSave={async (name) => {
                        try { await dispatch(renameTaskGroup(projectId, renamingGroup, name)); setRenamingGroup(null); return ''; } catch (err) { return err.message; }
                    }}
                    onCancel={() => setRenamingGroup(null)} />
            )}
            <ConfirmDialog open={confirmingDelete} tone="danger" confirmLabel="Delete project"
                title={project ? `Delete “${project.name}”?` : ''}
                message={shownTasks.length
                    ? `Its ${shownTasks.length === 1 ? 'task' : `${shownTasks.length} tasks`} will be deleted too. Linked notes stay as they are.`
                    : 'It has no tasks.'}
                onConfirm={removeProject} onCancel={() => setConfirmingDelete(false)} />
        </div>
    );
}

/**
 * A project's Export ▾ button and its menu:
 *
 *   Excel (.xlsx)          To print or share as a sheet
 *   Project file (.json)   A read-only copy anyone can open
 */
function ExportMenu({ exporting, onExcel, onFile }) {
    const [open, setOpen] = useState(false);
    const wrapRef = useRef(null);
    useEffect(() => {
        if (!open) return undefined;
        const close = (e) => { if (wrapRef.current && !wrapRef.current.contains(e.target)) setOpen(false); };
        const onKey = (e) => { if (e.key === 'Escape') setOpen(false); };
        window.addEventListener('pointerdown', close);
        window.addEventListener('keydown', onKey);
        return () => { window.removeEventListener('pointerdown', close); window.removeEventListener('keydown', onKey); };
    }, [open]);
    const pick = (action) => () => { setOpen(false); action(); };
    return (
        <span className="pexport" ref={wrapRef}>
            <button type="button" className="cb-btn cb-btn--ghost" aria-haspopup="menu" aria-expanded={open} disabled={exporting}
                onClick={() => setOpen(!open)}>
                <i className="download icon" aria-hidden="true"></i>{exporting ? 'Exporting…' : 'Export'}
                <i className="caret down icon pexport__caret" aria-hidden="true"></i>
            </button>
            {open && (
                <span className="pexport__menu" role="menu">
                    <button type="button" role="menuitem" onClick={pick(onExcel)}>
                        <i className="file excel outline icon" aria-hidden="true"></i>
                        <span>Excel (.xlsx)<small>To print or share as a sheet</small></span>
                    </button>
                    <button type="button" role="menuitem" onClick={pick(onFile)}>
                        <i className="file code outline icon" aria-hidden="true"></i>
                        <span>Project file (.json)<small>A read-only copy anyone can open</small></span>
                    </button>
                </span>
            )}
        </span>
    );
}

/**
 * A small dialog with one name box (new project, rename). `onSave(name)`
 * resolves to '' when done, or a message to show.
 */
function NameDialog({ title, initial, confirmLabel, onSave, onCancel, placeholder = 'Project name' }) {
    const [name, setName] = useState(initial);
    const [message, setMessage] = useState('');
    const [saving, setSaving] = useState(false);
    const inputRef = useRef(null);
    useEffect(() => { if (inputRef.current) { inputRef.current.focus(); inputRef.current.select(); } }, []);
    useEffect(() => {
        const onKey = (e) => { if (e.key === 'Escape') onCancel(); };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [onCancel]);

    const submit = async (e) => {
        e.preventDefault();
        if (!name.trim() || saving) return;
        setSaving(true);
        const said = await onSave(name.trim());
        if (said) { setMessage(said); setSaving(false); }
    };

    return createPortal(
        <div className="cb-dialog__overlay" onMouseDown={onCancel}>
            <form className="cb-dialog" role="dialog" aria-modal="true" aria-label={title}
                onMouseDown={(e) => e.stopPropagation()} onSubmit={submit}>
                <h3 className="cb-dialog__title">{title}</h3>
                <input ref={inputRef} className="projects-page__nameinput" value={name} maxLength={200}
                    placeholder={placeholder} onChange={(e) => setName(e.target.value)} />
                {message && <div className="cb-sheet__error" role="alert">{message}</div>}
                <div className="cb-dialog__actions">
                    <button type="button" className="cb-btn cb-btn--ghost" onClick={onCancel}>Cancel</button>
                    <button type="submit" className="cb-btn cb-btn--accent" disabled={!name.trim() || saving}>{confirmLabel}</button>
                </div>
            </form>
        </div>,
        document.body,
    );
}

/**
 * The bar shown while selecting tasks (like a notebook's Select):
 *
 *   3 selected  [Put in group ▾]  [Take out of group]        Select all   Cancel
 *
 * "Put in group" lists the project's groups, and "+ New group" with a name box.
 */
function TaskSelectBar({ count, groups, anyInGroup, allPicked, onPutIn, onNewGroup, onTakeOut, onAll, onCancel }) {
    const [menuOpen, setMenuOpen] = useState(false);
    const [naming, setNaming] = useState(false);
    const [name, setName] = useState('');
    const [message, setMessage] = useState('');
    const wrapRef = useRef(null);
    useEffect(() => {
        if (!menuOpen) return undefined;
        const close = (e) => { if (wrapRef.current && !wrapRef.current.contains(e.target)) { setMenuOpen(false); setNaming(false); } };
        window.addEventListener('pointerdown', close);
        return () => window.removeEventListener('pointerdown', close);
    }, [menuOpen]);
    const closeMenu = () => { setMenuOpen(false); setNaming(false); setName(''); setMessage(''); };
    const make = async (e) => {
        e.preventDefault();
        if (!name.trim()) return;
        try { await onNewGroup(name.trim()); closeMenu(); } catch (err) { setMessage(err.message); }
    };
    return (
        <div className="nb-selectbar projects-selectbar" role="toolbar" aria-label="Selected tasks">
            <span className="nb-selectbar__count">{count === 0 ? 'Tick tasks to group them' : `${count} selected`}</span>
            <span className="projects-selectbar__menuwrap" ref={wrapRef}>
                <button type="button" className="cb-btn cb-btn--ghost" disabled={count === 0} aria-haspopup="menu" aria-expanded={menuOpen}
                    onClick={() => (menuOpen ? closeMenu() : setMenuOpen(true))}>
                    Put in group <i className="caret down icon" aria-hidden="true"></i>
                </button>
                {menuOpen && (
                    <span className="projects-selectbar__menu" role="menu">
                        {groups.map((g) => (
                            <button key={g.id} type="button" role="menuitem" onClick={() => { onPutIn(g.id); closeMenu(); }}>{g.name}</button>
                        ))}
                        {naming ? (
                            <form className="projects-selectbar__new" onSubmit={make}>
                                <input autoFocus value={name} maxLength={200} placeholder="Group name" aria-label="New group name"
                                    onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') closeMenu(); }} />
                                {message && <span className="nav-projects__error" role="alert">{message}</span>}
                            </form>
                        ) : (
                            <button type="button" role="menuitem" className="projects-selectbar__add" onClick={() => setNaming(true)}>+ New group</button>
                        )}
                    </span>
                )}
            </span>
            <button type="button" className="cb-btn cb-btn--ghost" disabled={!anyInGroup} onClick={onTakeOut}>Take out of group</button>
            <span className="nb-selectbar__spacer" />
            <button type="button" className="nb-selectbar__link" onClick={() => onAll(!allPicked)}>{allPicked ? 'Select none' : 'Select all'}</button>
            <button type="button" className="nb-selectbar__link" onClick={onCancel}>Cancel</button>
        </div>
    );
}
