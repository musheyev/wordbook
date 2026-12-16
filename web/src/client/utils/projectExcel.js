// Export to Excel (My Projects): the Gantt chart drawn in a spreadsheet's
// cells, so it looks much like the page and stays a normal spreadsheet
// (decided: option 1).
//
//        A                 B       C       D    E           F             G         | one column per day
//   1    Kitchen remodel
//   2                                                                                | Nov            Dec
//   3    Task              Starts  Ends    Days Who         Waits for     Done      | 16 17 18 …
//   4    ▾ Prep                                                           1/2 done  | ████████   (group: its span)
//   5      Measure & plan  Nov 16  Nov 20   5                             ✓ Nov 20  | █████
//   6      Demolition      Nov 23  Nov 25   3   Mike        Measure & …             |        ███
//
// - Bars are filled cells in the project's colour; weekends and holidays are
//   shaded; today's column has a red line on its left.
// - Groups (and, on "All projects", projects) use Excel's own row grouping,
//   so they fold with Excel's +/−; what's folded on the page starts folded.
// - Arrows can't be drawn, so "Waits for" names the tasks instead.
// - Done shows the day a task was marked done (still a date, shown "✓ Nov 20").
// - Progress is a real per cent; the part of a bar that's done is darker, to
//   the nearest day. Late says "2 days late" or "at risk", and a late task's
//   days since its end are pale red. While comparing with a saved plan there
//   are Plan start, Plan end and Slip too (utils/projectTracking.js).
// - A milestone is a ◆ in its day's cell, in its colour (red if late), with
//   nothing under Days or Progress.
// - A second sheet lists the holidays.
//
// ExcelJS builds the file in the browser; this file (and ExcelJS, ~1 MB) is
// only loaded when someone clicks "Export to Excel".
import ExcelJS from 'exceljs/dist/exceljs.min.js';
import { toDay, fromDay, weekday, todayDate, lengthLabel, chartRange } from './projectSchedule';
import { percentOf, percentDone, countTracked, countKinds, lateLabel, slipDays, slipLabel, groupSlip } from './projectTracking';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const COLUMNS = [
    { key: 'name', header: 'Task', width: 34 },
    { key: 'start', header: 'Starts', width: 10 },
    { key: 'end', header: 'Ends', width: 10 },
    { key: 'days', header: 'Days', width: 6 },
    { key: 'who', header: 'Who', width: 20 },
    { key: 'after', header: 'Waits for', width: 30 },
    { key: 'progress', header: 'Progress', width: 9 },
    { key: 'done', header: 'Done', width: 10 },
    { key: 'late', header: 'Late', width: 12 },
    // Only while comparing with a saved plan.
    { key: 'planStart', header: 'Plan start', width: 10, plan: true },
    { key: 'planEnd', header: 'Plan end', width: 10, plan: true },
    { key: 'slip', header: 'Slip', width: 9, plan: true },
    { key: 'update', header: 'Latest update', width: 40 },
];
const HEAD_ROWS = 3;

const argb = (hex) => `FF${hex.replace('#', '').toUpperCase()}`;
const fill = (hex) => ({ type: 'pattern', pattern: 'solid', fgColor: { argb: argb(hex) } });
const SHADE = fill('#eef0f4');          // weekends and holidays
const GROUP_ROW = fill('#f6f8fb');
const HEAD = fill('#e9edf3');
const SPAN = fill('#545c6b');           // a group's or project's whole span
const LATE = fill('#fbd5d5');           // from a late task's end to today
const TODAY_LINE = { left: { style: 'medium', color: { argb: 'FFEF4444' } } };
// A bar's cells get a white edge above and below, so the grey of weekends
// and holidays in the rows around never touches it (in Excel a fill covers
// the whole cell; on the page the bar is thinner than its row).
const GAP = { style: 'medium', color: { argb: 'FFFFFFFF' } };

/** A darker shade of a colour, for the part of a bar that's done ("#2563eb" → "#194398"). */
const darker = (hex) => `#${[1, 3, 5].map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * 0.68).toString(16).padStart(2, '0')).join('')}`;

/** "2026-11-28" → a date Excel shows as "Nov 28" (stored as UTC midnight). */
const excelDate = (date) => {
    const [y, m, d] = date.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d));
};


/**
 * Which rows Excel should hide: those under a folded group or project.
 * Rows come in order with their level (0 = top), like the chart's.
 */
function hiddenRows(rows, folded) {
    const open = [];        // the groups above this row: { level, folded }
    return rows.map((r) => {
        while (open.length && open[open.length - 1].level >= r.level) open.pop();
        const hidden = open.some((g) => g.folded);
        if (r.kind === 'group') open.push({ level: r.level, folded: folded.has(r.key) });
        return hidden;
    });
}

/**
 * Build the workbook.
 *
 * @param {object} chart
 * @param {string} chart.title the project's name, or "My Projects"
 * @param {Array} chart.rows every row, none folded (ProjectsPage buildRows)
 * @param {Set<string>} chart.folded what's folded on the page
 * @param {Map<string, {start, end}>} chart.placed each task's dates
 * @param {Array<{date, name}>} chart.holidays
 * @param {{late: Map, risk: Set, today: string}} chart.tracking what's late and at risk
 * @param {{date, tasks}|null} [chart.plan] the saved plan being compared with
 * @returns {Promise<ExcelJS.Workbook>}
 */
export async function projectWorkbook({ title, rows, folded, placed, holidays, tracking, plan = null }) {
    const TABLE = COLUMNS.filter((c) => plan || !c.plan);
    const FIRST_DAY_COL = TABLE.length + 1;
    /** Which column a key is in (1 = the first). */
    const at = new Map(TABLE.map((c, i) => [c.key, i + 1]));
    const wb = new ExcelJS.Workbook();
    wb.creator = 'Remembrancer';
    wb.created = new Date();
    // Not `fitToPage` in pageSetup: together with row grouping, ExcelJS 4.4
    // writes the sheet's settings in an order Excel refuses ("We found a
    // problem…", and the sheet is removed when repaired). Fitting the print to
    // one page wide is left to Excel's print dialog.
    const deepest = Math.max(0, ...rows.map((r) => r.level || 0));
    const ws = wb.addWorksheet('Chart', {
        // Only Task stays put sideways: with all the columns frozen, the table
        // would fill a laptop's window and the timeline couldn't be reached.
        views: [{ state: 'frozen', xSplit: 1, ySplit: HEAD_ROWS }],
        properties: { outlineLevelRow: deepest, outlineProperties: { summaryBelow: false, summaryRight: false } },
        pageSetup: { orientation: 'landscape' },
    });

    const today = toDay(todayDate());
    const range = chartRange([...placed.values()], today, { after: 3 });
    const off = new Map((holidays || []).map((h) => [toDay(h.date), h.name || 'Holiday']));
    const isOff = (day) => weekday(day) === 0 || weekday(day) === 6 || off.has(day);
    const col = (day) => FIRST_DAY_COL + (day - range.first);

    // Columns: the table, then one narrow column per day.
    TABLE.forEach((c, i) => { ws.getColumn(i + 1).width = c.width; });
    for (let i = 0; i < range.count; i += 1) ws.getColumn(FIRST_DAY_COL + i).width = 3;

    // Row 1: the title. Row 2: months. Row 3: the table's headers, and each day's number.
    ws.getCell(1, 1).value = title;
    ws.getCell(1, 1).font = { bold: true, size: 14 };
    const head = ws.getRow(HEAD_ROWS);
    TABLE.forEach((c, i) => { head.getCell(i + 1).value = c.header; });
    let monthStart = null;
    for (let i = 0; i <= range.count; i += 1) {
        const day = range.first + i;
        const date = fromDay(day);
        if (i === range.count || (i > 0 && date.endsWith('-01'))) {
            // Close the month that's running: its name across its days.
            const from = FIRST_DAY_COL + monthStart;
            const to = FIRST_DAY_COL + i - 1;
            const name = fromDay(range.first + monthStart);
            ws.getCell(2, from).value = `${MONTHS[Number(name.slice(5, 7)) - 1]} ${name.slice(0, 4)}`;
            if (to > from) ws.mergeCells(2, from, 2, to);
            monthStart = i;
        }
        if (i === 0) monthStart = 0;
        if (i === range.count) break;
        const cell = head.getCell(FIRST_DAY_COL + i);
        cell.value = Number(date.slice(8));
        cell.font = { size: 7, color: { argb: off.has(day) ? 'FFB45309' : 'FF545C6B' } };
        cell.alignment = { horizontal: 'center' };
        if (off.has(day)) cell.note = off.get(day);
    }
    ws.getRow(2).font = { bold: true, color: { argb: 'FF545C6B' } };
    head.font = { bold: true };
    for (let c = 1; c <= TABLE.length; c += 1) head.getCell(c).fill = HEAD;

    // The rows.
    const hidden = hiddenRows(rows, folded || new Set());
    const nameOf = new Map();
    rows.forEach((r) => { if (r.kind === 'task') nameOf.set(r.task.id, r.task.name); });
    rows.forEach((r, i) => {
        const row = ws.getRow(HEAD_ROWS + 1 + i);
        row.outlineLevel = r.level;
        row.hidden = hidden[i];
        const isGroup = r.kind === 'group';
        const dates = isGroup ? r.span : placed.get(r.task.id);
        const put = (key, value, numFmt) => {
            if (!at.has(key) || value == null || value === '') return;
            const cell = row.getCell(at.get(key));
            cell.value = value;
            if (numFmt) cell.numFmt = numFmt;
        };
        const putDate = (key, date, numFmt = 'mmm d') => { if (date) put(key, excelDate(date), numFmt); };
        put('name', isGroup ? r.name : r.task.name);
        row.getCell(1).alignment = { indent: r.level * 2 };
        if (dates) { putDate('start', dates.start); putDate('end', dates.end); }
        const late = isGroup ? 0 : tracking.late.get(r.task.id) || 0;
        if (isGroup) {
            const members = r.memberTasks || [];
            const kinds = countKinds(members);
            put('days', [`${kinds.tasks} ${kinds.tasks === 1 ? 'task' : 'tasks'}`,
                kinds.milestones && `${kinds.milestones} ${kinds.milestones === 1 ? 'milestone' : 'milestones'}`].filter(Boolean).join(', '));
            const done = members.filter((t) => t && t.done).length;
            if (done) put('done', `${done}/${r.count} done`);
            const percent = percentDone(members);
            if (percent != null) put('progress', percent / 100, '0%');
            const counts = countTracked(tracking, r.members || []);
            put('late', [counts.late && `${counts.late} late`, counts.risk && `${counts.risk} at risk`].filter(Boolean).join(', '));
            const slip = plan ? groupSlip(plan, r.members || [], r.span, holidays) : null;
            if (slip != null) put('slip', slipLabel(slip));
            row.font = { bold: true };
            for (let c = 1; c <= TABLE.length; c += 1) row.getCell(c).fill = GROUP_ROW;
        } else {
            // Days stay a number (1.5) so they can be added up; hours show as typed ("4h").
            put('days', r.task.unit === 'hours' || r.task.milestone ? lengthLabel(r.task) : r.task.days);
            put('who', r.task.who);
            put('after', (r.task.after || []).map((id) => nameOf.get(id)).filter(Boolean).join(', '));
            putDate('done', r.task.done, '"✓ "mmm d');
            if (!r.task.milestone) put('progress', percentOf(r.task) / 100, '0%');
            put('late', late ? lateLabel(late) : tracking.risk.has(r.task.id) ? 'at risk' : '');
            if (late || tracking.risk.has(r.task.id)) row.getCell(at.get('late')).font = { color: { argb: late ? 'FFB91C1C' : 'FFB45309' } };
            const planned = plan ? plan.tasks[r.task.id] : null;
            if (planned) { putDate('planStart', planned.start); putDate('planEnd', planned.end); }
            if (plan && dates) put('slip', planned ? slipLabel(slipDays(planned.end, dates.end, holidays)) : 'new');
            const update = (r.task.updates || [])[0];
            if (update) put('update', `${MONTHS[Number(update.date.slice(5, 7)) - 1]} ${Number(update.date.slice(8))}: ${update.text}`);
        }
        // The timeline: shaded days off, the bar, today's line.
        const barFrom = dates ? toDay(dates.start) : null;
        const barTo = dates ? toDay(dates.end) : null;
        // The part that's done, in whole days; a done task's bar stays one colour.
        const percent = isGroup || r.task.done ? 0 : percentOf(r.task);
        const doneTo = dates ? barFrom + Math.round(((barTo - barFrom + 1) * percent) / 100) : null;
        const milestone = !isGroup && r.task.milestone;
        const lateTo = late && !milestone ? toDay(tracking.today) : null;
        for (let day = range.first; day <= range.last; day += 1) {
            const cell = row.getCell(col(day));
            const onBar = dates && !milestone && day >= barFrom && day <= barTo;
            if (milestone && day === barFrom) {
                cell.value = '◆';
                cell.font = { size: 13, color: { argb: argb(late ? '#dc2626' : r.color || '#2563eb') } };
                cell.alignment = { horizontal: 'center', vertical: 'middle' };
            }
            // A group's line is grey unless the group has a colour of its own.
            if (onBar) cell.fill = isGroup ? (r.color ? fill(r.color) : SPAN) : fill(day < doneTo ? darker(r.color || '#2563eb') : r.color || '#2563eb');
            else if (lateTo && day > barTo && day <= lateTo) cell.fill = LATE;
            else if (isOff(day)) cell.fill = SHADE;
            if (onBar || day === today) cell.border = { ...(onBar ? { top: GAP, bottom: GAP } : {}), ...(day === today ? TODAY_LINE : {}) };
        }
    });
    // Shade days off in the header too, and mark today there.
    for (let day = range.first; day <= range.last; day += 1) {
        const cell = head.getCell(col(day));
        if (isOff(day)) cell.fill = SHADE;
        if (day === today) cell.border = TODAY_LINE;
    }

    // Below the chart: what the shading means.
    const legend = ws.getRow(HEAD_ROWS + rows.length + 2);
    legend.getCell(1).value = 'Shaded days: weekends and holidays. Red line: today. Darker part of a bar: done. Pale red: late. ◆: a milestone. Exported from My Projects.';
    legend.getCell(1).font = { italic: true, color: { argb: 'FF99A1AF' } };

    // A second sheet: the holidays.
    const hs = wb.addWorksheet('Holidays');
    hs.columns = [{ header: 'Date', key: 'date', width: 14 }, { header: 'Holiday', key: 'name', width: 30 }];
    hs.getRow(1).font = { bold: true };
    (holidays || []).forEach((h) => {
        const r = hs.addRow({ date: excelDate(h.date), name: h.name || '' });
        r.getCell(1).numFmt = 'ddd mmm d, yyyy';
    });
    return wb;
}

/** A file name from the title: "Kitchen remodel.xlsx". */
export const fileName = (title) => `${String(title || 'My Projects').replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'My Projects'}.xlsx`;

/** Build the workbook and hand it to the browser as a download. */
export async function downloadProjectExcel(chart) {
    const wb = await projectWorkbook(chart);
    const buffer = await wb.xlsx.writeBuffer();
    const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName(chart.title);
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}
