/**
 * The chart's rows for one project (components/ProjectGantt.js `rows`):
 * its groups and tasks in their saved order, without the tasks of folded
 * groups. Used by My Projects (pages/ProjectsPage.js) and by a project file
 * opened read-only (pages/ProjectFilePage.js), so both draw the same chart.
 *
 * A task row:  { kind: 'task', task, color, level }
 * A group row: { kind: 'group', key, name, level, folded, editable, color, colorKey,
 *                autoColor, count, members, memberTasks, span }
 */
import { visibleRows } from './projectArrange';
import { span } from './projectSchedule';
import { colorHex, taskColor } from './projectColors';

/**
 * @param {object} p
 * @param {{top: Array, groups: object}} p.arr the project's arrangement (projectArrange.arrangement)
 * @param {Map<string, object>} p.taskById
 * @param {Map<string, object>} p.groupById
 * @param {Map<string, {start, end}>} p.placed every task's dates
 * @param {Set<string>} p.folded folded group (and project) ids
 * @param {string} p.color the project's colour (hex)
 * @param {number} [p.level] how far in its rows start (1 under "All projects")
 * @param {boolean} [p.editable] its groups have a ⋯ menu
 */
export function projectChartRows({ arr, taskById, groupById, placed, folded, color, level = 0, editable = false }) {
    return visibleRows(arr, folded).map((r) => {
        if (r.type === 'task') {
            const task = taskById.get(r.id);
            // Its own colour, else its group's, else the project's.
            return { kind: 'task', task, color: taskColor(task, r.group ? groupById.get(r.group) : null, color), level: level + (r.group ? 1 : 0) };
        }
        const memberTasks = (arr.groups[r.id] || []).map((t) => taskById.get(t.id));
        const group = groupById.get(r.id);
        return {
            kind: 'group', key: r.id, name: group.name, level, folded: !r.open, editable,
            color: colorHex(group.color), colorKey: group.color || null, autoColor: color,
            count: memberTasks.length, members: memberTasks.map((t) => t.id), memberTasks,
            span: span(placed, memberTasks.map((t) => t.id)),
        };
    });
}
