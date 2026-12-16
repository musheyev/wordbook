// Tests for My Projects on the server (../projects.js), with no AWS at all:
// the DynamoDB client is swapped for a small in-memory one that answers the
// few calls projects.js makes. Run with:  npm test   (in api/)
//
// The tests/ folder is left out of the Lambda bundle (infra exclude list).
const { test, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const database = require("../dynamoDb");

// ---- An in-memory stand-in for the DynamoDB document client ----------------
// Rows live in a Map keyed by "table|user_name|sort key". Each method returns
// { promise() } like the adapter in dynamoDb.js.
let rows;
const SORT_KEYS = { dictionary_projects: "item_key", dictionary_cards: "card_id" };
const keyOf = (table, item) => `${table}|${item.user_name}|${item[SORT_KEYS[table]]}`;
const done = (value) => ({ promise: async () => value });

const fake = {
    get: ({ TableName, Key }) => done({ Item: rows.get(keyOf(TableName, Key)) }),
    put: ({ TableName, Item }) => { rows.set(keyOf(TableName, Item), { ...Item }); return done({}); },
    // "SET a = :x, #b = :y [REMOVE #c]" updates, which is all projects.js uses.
    update: ({ TableName, Key, UpdateExpression, ExpressionAttributeNames = {}, ExpressionAttributeValues = {}, ConditionExpression }) => {
        const existing = rows.get(keyOf(TableName, Key));
        if (ConditionExpression && !existing) return { promise: async () => { throw Object.assign(new Error("ConditionalCheckFailed"), { name: "ConditionalCheckFailedException" }); } };
        const row = { ...(existing || Key) };
        const [setPart, removePart] = UpdateExpression.split(" REMOVE ");
        setPart.replace(/^SET /, "").split(",").forEach((part) => {
            const [lhs, rhs] = part.split("=").map((x) => x.trim());
            row[ExpressionAttributeNames[lhs] || lhs] = ExpressionAttributeValues[rhs];
        });
        if (removePart) removePart.split(",").forEach((name) => { delete row[ExpressionAttributeNames[name.trim()] || name.trim()]; });
        rows.set(keyOf(TableName, Key), row);
        return done({});
    },
    query: ({ TableName, ExpressionAttributeValues: v }) => {
        const sk = SORT_KEYS[TableName];
        const Items = [...rows.entries()]
            .filter(([key, r]) => key.startsWith(`${TableName}|`)
                && r.user_name === v[":u"] && (!v[":p"] || String(r[sk]).startsWith(v[":p"])))
            .map(([, r]) => r);
        return done({ Items });
    },
    batchWrite: ({ RequestItems }) => {
        Object.entries(RequestItems).forEach(([table, requests]) => requests.forEach((r) => rows.delete(keyOf(table, r.DeleteRequest.Key))));
        return done({});
    },
    batchGet: ({ RequestItems }) => {
        const Responses = {};
        Object.entries(RequestItems).forEach(([table, { Keys }]) => {
            Responses[table] = Keys.map((k) => rows.get(keyOf(table, k))).filter(Boolean);
        });
        return done({ Responses });
    },
};
database.dynamoDbClientInstance = () => fake;

const projects = require("../projects");

const USER = "tester";
const MON = "2026-11-16";

beforeEach(() => { rows = new Map(); });

/** Expects a ProjectError with this status. */
async function refuses(promise, status) {
    await assert.rejects(promise, (err) => err instanceof projects.ProjectError && err.status === status);
}

test("cleanTask: a task that waits for nothing needs a start", () => {
    assert.throws(() => projects.cleanTask({ name: "Plan", days: 5 }), /start date/);
    const t = projects.cleanTask({ name: " Plan ", days: 5, start: MON, who: " Mike ", notes: [{ type: "card", id: "n1" }, { type: "card", id: "n1" }] });
    assert.deepEqual(t, { name: "Plan", days: 5, after: [], start: MON, who: "Mike", notes: [{ type: "card", id: "n1" }], order: 0 });
});

test("cleanTask: a waiting task may have a “not before” date", () => {
    const t = projects.cleanTask({ name: "Pick", days: 3, after: ["a", "a"], start: MON });
    assert.deepEqual(t.after, ["a"]);
    assert.equal(t.start, MON);
    assert.equal(projects.cleanTask({ name: "Pick", days: 3, after: ["a"], start: null }).start, null);
    assert.equal(projects.cleanTask({ name: "Pick", days: 3, after: ["a"], start: "" }).start, null);
    assert.throws(() => projects.cleanTask({ name: "Pick", days: 3, after: ["a"], start: "2026-02-30" }), /not before/);
});

test("cleanTask: refuses bad days, dates and links", () => {
    assert.throws(() => projects.cleanTask({ name: "x", days: 0, start: MON }), /half an hour/);
    assert.throws(() => projects.cleanTask({ name: "x", days: 0.01, start: MON }), /half an hour/);
    assert.throws(() => projects.cleanTask({ name: "x", days: 1000, start: MON }), /half an hour/);
    assert.throws(() => projects.cleanTask({ name: "x", days: "lots", start: MON }), /half an hour/);
    assert.throws(() => projects.cleanTask({ name: "x", days: 1, start: "2026-02-30" }), /start date/);
    assert.throws(() => projects.cleanTask({ name: "", days: 1, start: MON }), /name/);
    assert.throws(() => projects.cleanTask({ name: "x", days: 1, start: MON, notes: [{ type: "web", id: "1" }] }), /note/);
    assert.throws(() => projects.cleanTask({ name: "x", days: 1, after: ["bad id!"] }), /Waits for/);
});

test("cleanTask: fractions of a day, to the nearest half hour", () => {
    const t = (days, unit) => projects.cleanTask({ name: "x", days, start: MON, ...(unit ? { unit } : {}) });
    assert.equal(t(1.5).days, 1.5);
    assert.equal(t(0.0625).days, 0.0625);           // half an hour
    assert.equal(t(0.3).days, 0.3125);              // 2.4 hours → 2.5 hours
    assert.equal(t(0.5, "hours").unit, "hours");
    assert.equal(t(0.5, "weeks").unit, "days");
    assert.equal("unit" in t(2), false);
});

test("a task's unit is saved, kept by edits that leave it out", async () => {
    const { p, a } = await abc();
    const base = { name: "A", days: 0.5, start: MON };
    assert.deepEqual(await projects.updateTask(USER, p.id, a.id, { ...base, unit: "hours" }).then((x) => [x.days, x.unit]), [0.5, "hours"]);
    assert.equal((await projects.updateTask(USER, p.id, a.id, base)).unit, "hours");
    assert.equal((await projects.updateTask(USER, p.id, a.id, { ...base, unit: "days" })).unit, "days");
    assert.equal((await projects.listAll(USER)).tasks.find((x) => x.id === a.id).unit, "days");
});

test("deleting a task keeps the colour and unit of the tasks that waited for it", async () => {
    const { p, a, b } = await abc();
    await projects.updateTask(USER, p.id, b.id, { name: "B", days: 0.5, after: [a.id], color: "pink", unit: "hours" });
    const { changed } = await projects.deleteTask(USER, p.id, a.id, { [b.id]: MON });
    const kept = changed.find((t) => t.id === b.id);
    assert.deepEqual([kept.color, kept.unit, kept.days, kept.start], ["pink", "hours", 0.5, MON]);
});

test("cleanTask: a row height in lines, 1 to 5", () => {
    const t = (lines) => projects.cleanTask({ name: "x", days: 1, start: MON, lines });
    assert.equal(t(3).lines, 3);
    assert.equal(t(2.6).lines, 3);
    assert.equal(t(9).lines, 5);
    assert.equal(t(0).lines, 1);
    assert.equal(t("tall").lines, 1);
    assert.equal("lines" in projects.cleanTask({ name: "x", days: 1, start: MON }), false);
});

test("a task's row height is saved, kept by edits and by deleting what it waited for", async () => {
    const { p, a, b } = await abc();
    const base = { name: "A", days: 1, start: MON };
    assert.equal(a.lines, 1);
    assert.equal((await projects.updateTask(USER, p.id, a.id, { ...base, lines: 3 })).lines, 3);
    // An edit that leaves it out (an older copy of the app) keeps it.
    assert.equal((await projects.updateTask(USER, p.id, a.id, base)).lines, 3);
    assert.equal((await projects.listAll(USER)).tasks.find((x) => x.id === a.id).lines, 3);
    assert.equal((await projects.updateTask(USER, p.id, a.id, { ...base, lines: 1 })).lines, 1);
    await projects.updateTask(USER, p.id, b.id, { name: "B", days: 1, after: [a.id], lines: 2 });
    const { changed } = await projects.deleteTask(USER, p.id, a.id, { [b.id]: MON });
    assert.equal(changed.find((t) => t.id === b.id).lines, 2);
});

test("cleanTask: done is a date or null", () => {
    const t = (done) => projects.cleanTask({ name: "x", days: 1, start: MON, done });
    assert.equal(t(MON).done, MON);
    assert.equal(t(null).done, null);
    assert.equal(t("").done, null);
    assert.throws(() => t("yesterday"), /done/);
    assert.equal("done" in projects.cleanTask({ name: "x", days: 1, start: MON }), false);
});

test("a task's done date is saved, kept by edits that leave it out, and can be taken off", async () => {
    const { p, a, b } = await abc();
    const base = { name: "A", days: 1, start: MON };
    assert.equal(a.done, null);
    assert.equal((await projects.updateTask(USER, p.id, a.id, { ...base, done: MON })).done, MON);
    assert.equal((await projects.updateTask(USER, p.id, a.id, base)).done, MON);
    assert.equal((await projects.listAll(USER)).tasks.find((x) => x.id === a.id).done, MON);
    assert.equal((await projects.updateTask(USER, p.id, a.id, { ...base, done: null })).done, null);
    await projects.updateTask(USER, p.id, b.id, { name: "B", days: 1, after: [a.id], done: MON });
    const { changed } = await projects.deleteTask(USER, p.id, a.id, { [b.id]: MON });
    assert.equal(changed.find((t) => t.id === b.id).done, MON);
});

test("makesLoop", () => {
    const tasks = [{ id: "a", after: [] }, { id: "b", after: ["a"] }];
    assert.equal(projects.makesLoop(tasks, "a", ["b"]), true);
    assert.equal(projects.makesLoop(tasks, "b", ["a"]), false);
});

test("projects: make, rename, list", async () => {
    const p = await projects.createProject(USER, { name: "Kitchen remodel" });
    assert.equal(p.name, "Kitchen remodel");
    await projects.renameProject(USER, p.id, { name: "Kitchen" });
    const all = await projects.listAll(USER);
    assert.deepEqual(all.projects.map((x) => x.name), ["Kitchen"]);
    await refuses(projects.renameProject(USER, "nope", { name: "x" }), 404);
    // Someone else sees nothing.
    assert.deepEqual((await projects.listAll("someone-else")).projects, []);
});

test("tasks: waits for, order, loops refused", async () => {
    const p = await projects.createProject(USER, { name: "Kitchen" });
    const plan = await projects.createTask(USER, p.id, { name: "Plan", days: 5, start: MON });
    const pick = await projects.createTask(USER, p.id, { name: "Pick", days: 3, after: [plan.id] });
    assert.equal(plan.order, 1);
    assert.equal(pick.order, 2);
    assert.equal(pick.start, null);

    // Plan can't wait for Pick: Pick already waits for Plan.
    await refuses(projects.updateTask(USER, p.id, plan.id, { name: "Plan", days: 5, after: [pick.id] }), 400);
    // Can't wait for itself, or for a task that isn't in the project.
    await refuses(projects.updateTask(USER, p.id, pick.id, { name: "Pick", days: 3, after: [pick.id] }), 400);
    const other = await projects.createProject(USER, { name: "Other" });
    const elsewhere = await projects.createTask(USER, other.id, { name: "X", days: 1, start: MON });
    await refuses(projects.createTask(USER, p.id, { name: "Y", days: 1, after: [elsewhere.id] }), 400);

    const updated = await projects.updateTask(USER, p.id, pick.id, { name: "Pick cabinets", days: 4, after: [plan.id], who: "Me", order: 2 });
    assert.equal(updated.name, "Pick cabinets");
    assert.equal(updated.who, "Me");
});

test("deleting a task: waiting tasks keep the start the web app sends", async () => {
    const p = await projects.createProject(USER, { name: "Kitchen" });
    const a = await projects.createTask(USER, p.id, { name: "A", days: 5, start: MON });
    const c = await projects.createTask(USER, p.id, { name: "C", days: 1, start: MON });
    const b = await projects.createTask(USER, p.id, { name: "B", days: 2, after: [a.id] });
    const d = await projects.createTask(USER, p.id, { name: "D", days: 1, after: [a.id, c.id] });

    const { changed } = await projects.deleteTask(USER, p.id, a.id, { [b.id]: "2026-11-23" });
    const byId = Object.fromEntries(changed.map((t) => [t.id, t]));
    assert.deepEqual(byId[b.id].after, []);
    assert.equal(byId[b.id].start, "2026-11-23");
    assert.deepEqual(byId[d.id].after, [c.id]);
    assert.equal(byId[d.id].start, null);
    const left = (await projects.listAll(USER)).tasks.map((t) => t.name).sort();
    assert.deepEqual(left, ["B", "C", "D"]);
});

test("deleting a project deletes its tasks, not other projects'", async () => {
    const p = await projects.createProject(USER, { name: "Kitchen" });
    const q = await projects.createProject(USER, { name: "Taxes" });
    await projects.createTask(USER, p.id, { name: "A", days: 1, start: MON });
    await projects.createTask(USER, q.id, { name: "B", days: 1, start: MON });
    await projects.deleteProject(USER, p.id);
    const all = await projects.listAll(USER);
    assert.deepEqual(all.projects.map((x) => x.name), ["Taxes"]);
    assert.deepEqual(all.tasks.map((t) => t.name), ["B"]);
});

test("linked notes come with titles; deleted notes drop off", async () => {
    rows.set(`dictionary_cards|${USER}|n1`, { user_name: USER, card_id: "n1", title: "Cabinet quotes" });
    const p = await projects.createProject(USER, { name: "Kitchen" });
    await projects.createTask(USER, p.id, {
        name: "Order", days: 1, start: MON,
        notes: [{ type: "card", id: "n1" }, { type: "card", id: "deleted" }, { type: "word", id: "hola" }],
    });
    const [task] = (await projects.listAll(USER)).tasks;
    assert.deepEqual(task.notes, [
        { type: "card", id: "n1", title: "Cabinet quotes" },
        { type: "word", id: "hola", title: "hola" },
    ]);
});

test("cleanLayout keeps only sensible widths and foldable columns", () => {
    assert.deepEqual(projects.cleanLayout({
        widths: { name: 20, who: 180.4, days: 9999, bogus: 50 },
        folded: ["who", "name", "who", "nope"],
        tableFolded: "yes",
    }), { widths: { name: 100, who: 180, days: 600 }, folded: ["who"], tableFolded: false });
    assert.deepEqual(projects.cleanLayout(null), { widths: {}, folded: [], tableFolded: false });
});

test("the layout is saved on the account and comes back with GET /projects", async () => {
    assert.deepEqual((await projects.listAll(USER)).layout, { widths: {}, folded: [], tableFolded: false });
    await projects.setLayout(USER, { widths: { who: 120 }, folded: ["days"], tableFolded: true });
    assert.deepEqual((await projects.listAll(USER)).layout, { widths: { who: 120 }, folded: ["days"], tableFolded: true });
});

// ---- Groups and order --------------------------------------------------------

/** A project with tasks A, B, C (C waits for A). */
async function abc() {
    const p = await projects.createProject(USER, { name: "Kitchen" });
    const a = await projects.createTask(USER, p.id, { name: "A", days: 2, start: MON });
    const b = await projects.createTask(USER, p.id, { name: "B", days: 1, start: MON });
    const c = await projects.createTask(USER, p.id, { name: "C", days: 1, after: [a.id] });
    return { p, a, b, c };
}

test("new tasks and groups go at the end of the project's list", async () => {
    const { p, a, b, c } = await abc();
    assert.deepEqual([a.order, b.order, c.order], [1, 2, 3]);
    assert.equal(a.group, null);
    const made = await projects.createGroup(USER, p.id, { name: "Cabinets" });
    assert.equal(made.group.order, 4);
    const d = await projects.createTask(USER, p.id, { name: "D", days: 1, start: MON });
    assert.equal(d.order, 5);
    assert.deepEqual((await projects.listAll(USER)).groups.map((g) => g.name), ["Cabinets"]);
});

test("arrange puts tasks in a group and keeps them there when the task is edited", async () => {
    const { p, a, b, c } = await abc();
    const { group } = await projects.createGroup(USER, p.id, { name: "Cabinets" });
    const state = await projects.arrange(USER, p.id, {
        groups: [{ id: group.id, order: 1 }],
        tasks: [{ id: b.id, group: null, order: 2 }, { id: a.id, group: group.id, order: 1 }, { id: c.id, group: group.id, order: 2 }],
    });
    const byId = Object.fromEntries(state.tasks.map((t) => [t.id, t]));
    assert.equal(byId[a.id].group, group.id);
    assert.equal(byId[c.id].order, 2);
    assert.equal(state.groups[0].order, 1);
    // Editing a task in the window doesn't move it out of its group.
    const edited = await projects.updateTask(USER, p.id, a.id, { name: "A!", days: 3, start: MON, order: 99 });
    assert.equal(edited.group, group.id);
    assert.equal(edited.order, 1);
    // Unknown tasks or groups are refused.
    await refuses(projects.arrange(USER, p.id, { tasks: [{ id: a.id, group: "nope", order: 1 }] }), 400);
    await refuses(projects.arrange(USER, p.id, { tasks: [{ id: "nope", group: null, order: 1 }] }), 400);
});

test("taking a task out of its group removes the group from the task", async () => {
    const { p, a } = await abc();
    const { group } = await projects.createGroup(USER, p.id, { name: "G" });
    await projects.arrange(USER, p.id, { tasks: [{ id: a.id, group: group.id, order: 1 }] });
    const state = await projects.arrange(USER, p.id, { tasks: [{ id: a.id, group: null, order: 5 }] });
    assert.equal(state.tasks.find((t) => t.id === a.id).group, null);
});

test("ungroup keeps the tasks, in the group's place", async () => {
    const { p, a, b, c } = await abc();
    const { group } = await projects.createGroup(USER, p.id, { name: "G" });
    // List: B, G(A, C)
    await projects.arrange(USER, p.id, {
        groups: [{ id: group.id, order: 2 }],
        tasks: [{ id: b.id, group: null, order: 1 }, { id: a.id, group: group.id, order: 1 }, { id: c.id, group: group.id, order: 2 }],
    });
    const state = await projects.ungroup(USER, p.id, group.id);
    assert.deepEqual(state.groups, []);
    assert.deepEqual(state.tasks.map((t) => [t.name, t.order, t.group]), [["B", 1, null], ["A", 2, null], ["C", 3, null]]);
});

test("renaming a group; deleting a project deletes its groups", async () => {
    const { p } = await abc();
    const { group } = await projects.createGroup(USER, p.id, { name: "G" });
    const renamed = await projects.renameGroup(USER, p.id, group.id, { name: "Finishing" });
    assert.equal(renamed.groups[0].name, "Finishing");
    await refuses(projects.renameGroup(USER, p.id, "nope", { name: "x" }), 404);
    await projects.deleteProject(USER, p.id);
    assert.deepEqual((await projects.listAll(USER)).groups, []);
});

test("cleanColor: one of the colours, or none", () => {
    assert.equal(projects.cleanColor("teal"), "teal");
    assert.equal(projects.cleanColor(null), null);
    assert.equal(projects.cleanColor(""), null);
    assert.throws(() => projects.cleanColor("#ff0000"), /colours/);
    assert.throws(() => projects.cleanColor("chartreuse"), /colours/);
});

test("a task's colour is saved, kept by edits that leave it out, and taken off with null", async () => {
    const { p, a } = await abc();
    const base = { name: "A", days: 1, start: MON };
    const pink = await projects.updateTask(USER, p.id, a.id, { ...base, color: "pink" });
    assert.equal(pink.color, "pink");
    const edited = await projects.updateTask(USER, p.id, a.id, { ...base, name: "A2" });
    assert.equal(edited.color, "pink");
    const cleared = await projects.updateTask(USER, p.id, a.id, { ...base, color: null });
    assert.equal(cleared.color, null);
    await refuses(projects.updateTask(USER, p.id, a.id, { ...base, color: "gold" }), 400);
    const made = await projects.createTask(USER, p.id, { name: "E", days: 1, start: MON, color: "red" });
    assert.equal((await projects.listAll(USER)).tasks.find((t) => t.id === made.id).color, "red");
});

test("a group's colour: set without a name, kept by a rename, taken off with null", async () => {
    const { p } = await abc();
    const { group } = await projects.createGroup(USER, p.id, { name: "G" });
    assert.equal(group.color, null);
    assert.equal((await projects.renameGroup(USER, p.id, group.id, { color: "green" })).groups[0].color, "green");
    const renamed = (await projects.renameGroup(USER, p.id, group.id, { name: "Finishing" })).groups[0];
    assert.deepEqual([renamed.name, renamed.color], ["Finishing", "green"]);
    const cleared = (await projects.renameGroup(USER, p.id, group.id, { color: null })).groups[0];
    assert.deepEqual([cleared.name, cleared.color], ["Finishing", null]);
    await refuses(projects.renameGroup(USER, p.id, group.id, { color: "gold" }), 400);
    await refuses(projects.renameGroup(USER, p.id, group.id, {}), 400);
});

test("deleting a task keeps the group of the tasks that waited for it", async () => {
    const { p, a, c } = await abc();
    const { group } = await projects.createGroup(USER, p.id, { name: "G" });
    await projects.arrange(USER, p.id, { tasks: [{ id: c.id, group: group.id, order: 1 }] });
    const { changed } = await projects.deleteTask(USER, p.id, a.id, { [c.id]: "2026-11-18" });
    assert.equal(changed[0].group, group.id);
});

// ---- Holidays ---------------------------------------------------------------

test("cleanHolidays: real dates, one per date, sorted, names trimmed", () => {
    assert.deepEqual(projects.cleanHolidays([
        { date: "2026-12-25", name: " Christmas " }, "2026-11-26", { date: "2026-12-25", name: "Xmas" },
    ]), [{ date: "2026-11-26", name: "" }, { date: "2026-12-25", name: "Xmas" }]);
    assert.throws(() => projects.cleanHolidays([{ date: "2026-02-30" }]), /real date/);
    assert.throws(() => projects.cleanHolidays("nope"), /list/);
});

test("holidays are kept on the account and come back with GET /projects", async () => {
    assert.deepEqual((await projects.listAll(USER)).holidays, []);
    await projects.setHolidays(USER, [{ date: "2026-12-25", name: "Christmas" }]);
    assert.deepEqual((await projects.listAll(USER)).holidays, [{ date: "2026-12-25", name: "Christmas" }]);
});

// ---- Offline: ids made by the web app, latest change wins ---------------------
const LONG_AGO = "2000-01-01T00:00:00.000Z";   // an offline change older than anything stored
const LATER = "2999-01-01T00:00:00.000Z";      // …and one newer than anything stored

test("making the same project, task or group twice makes it once", async () => {
    const p1 = await projects.createProject(USER, { id: "proj-0001", name: "Kitchen" });
    const p2 = await projects.createProject(USER, { id: "proj-0001", name: "Kitchen" });
    assert.equal(p1.id, "proj-0001");
    assert.equal(p2.id, "proj-0001");
    await projects.createTask(USER, p1.id, { id: "task-0001", name: "A", days: 1, start: MON });
    await projects.createTask(USER, p1.id, { id: "task-0001", name: "A", days: 1, start: MON });
    await projects.createGroup(USER, p1.id, { id: "group-0001", name: "G" });
    const again = await projects.createGroup(USER, p1.id, { id: "group-0001", name: "G" });
    assert.equal(again.group.id, "group-0001");
    const all = await projects.listAll(USER);
    assert.deepEqual([all.projects.length, all.tasks.length, all.groups.length], [1, 1, 1]);
    await refuses(projects.createProject(USER, { id: "bad id!", name: "x" }), 400);
});

test("an offline edit older than the stored task: the stored one is kept", async () => {
    const p = await projects.createProject(USER, { name: "Kitchen" });
    const a = await projects.createTask(USER, p.id, { name: "A", days: 5, start: MON });
    const old = await projects.updateTask(USER, p.id, a.id, { name: "A", days: 9, start: MON, changedAt: LONG_AGO });
    assert.equal(old.kept, "theirs");
    assert.equal(old.days, 5);
    const newer = await projects.updateTask(USER, p.id, a.id, { name: "A", days: 9, start: MON, changedAt: LATER });
    assert.equal(newer.kept, "yours");
    assert.equal(newer.days, 9);
    // Made online (no changedAt): always saved, no `kept`.
    const online = await projects.updateTask(USER, p.id, a.id, { name: "A", days: 3, start: MON });
    assert.equal(online.kept, undefined);
    await refuses(projects.updateTask(USER, p.id, a.id, { name: "A", days: 3, start: MON, changedAt: "not a time" }), 400);
});

test("renames made offline: latest wins too", async () => {
    const p = await projects.createProject(USER, { name: "Kitchen" });
    assert.equal((await projects.renameProject(USER, p.id, { name: "Old", changedAt: LONG_AGO })).kept, "theirs");
    assert.equal((await projects.listAll(USER)).projects[0].name, "Kitchen");
    assert.equal((await projects.renameProject(USER, p.id, { name: "New", changedAt: LATER })).kept, "yours");
    const { group } = await projects.createGroup(USER, p.id, { name: "G" });
    assert.equal((await projects.renameGroup(USER, p.id, group.id, { name: "Old", changedAt: LONG_AGO })).kept, "theirs");
    assert.equal((await projects.renameGroup(USER, p.id, group.id, { name: "Finishing", changedAt: LATER })).groups[0].name, "Finishing");
});

test("a delete made offline: kept if the task changed after it; harmless if sent twice", async () => {
    const p = await projects.createProject(USER, { name: "Kitchen" });
    const a = await projects.createTask(USER, p.id, { name: "A", days: 1, start: MON });
    const kept = await projects.deleteTask(USER, p.id, a.id, {}, LONG_AGO);
    assert.equal(kept.kept, "theirs");
    assert.equal((await projects.listAll(USER)).tasks.length, 1);
    await projects.deleteTask(USER, p.id, a.id, {}, LATER);
    assert.equal((await projects.listAll(USER)).tasks.length, 0);
    assert.equal((await projects.deleteTask(USER, p.id, a.id, {}, LATER)).kept, "yours");
});

// ---- Progress, updates and the saved plan ---------------------------------------

const UPDATE = { id: "update-0001", text: "Waiting on  the supplier ", date: "2026-12-15", at: "2026-12-15T10:00:00.000Z" };

test("progress: 0, 25, 50 or 75; an older app that leaves it out doesn't reset it", async () => {
    assert.throws(() => projects.cleanTask({ name: "A", days: 1, start: MON, progress: 40 }), /Progress/);
    const p = await projects.createProject(USER, { name: "Kitchen" });
    const t = await projects.createTask(USER, p.id, { name: "Order", days: 3, start: MON, progress: 50 });
    assert.equal(t.progress, 50);
    const renamed = await projects.updateTask(USER, p.id, t.id, { name: "Order cabinets", days: 3, start: MON });
    assert.equal(renamed.progress, 50);
    // Done keeps the per cent, so unticking brings it back.
    const ticked = await projects.updateTask(USER, p.id, t.id, { ...renamed, done: "2026-11-20" });
    assert.equal(ticked.progress, 50);
    assert.equal((await projects.updateTask(USER, p.id, t.id, { ...ticked, done: null })).progress, 50);
    assert.equal((await projects.updateTask(USER, p.id, t.id, { ...ticked, progress: 0 })).progress, 0);
});

test("updates: newest first, sent twice is kept once, and saving the task leaves them alone", async () => {
    const p = await projects.createProject(USER, { name: "Kitchen" });
    const t = await projects.createTask(USER, p.id, { name: "Order", days: 3, start: MON });
    await projects.addUpdate(USER, p.id, t.id, UPDATE);
    await projects.addUpdate(USER, p.id, t.id, UPDATE);
    // Written offline earlier, sent later: still in the order they were written.
    const { updates } = await projects.addUpdate(USER, p.id, t.id, { id: "update-0000", text: "Ordered", date: "2026-12-11", at: "2026-12-11T09:00:00.000Z" });
    assert.deepEqual(updates.map((u) => u.text), ["Waiting on the supplier", "Ordered"]);
    // A copy of the task from before the updates, saved now, can't wipe them.
    const saved = await projects.updateTask(USER, p.id, t.id, { ...t, name: "Order cabinets", updates: [] });
    assert.equal(saved.updates.length, 2);
    await refuses(projects.addUpdate(USER, p.id, t.id, { ...UPDATE, id: "update-0002", text: "  " }), 400);
    await refuses(projects.addUpdate(USER, p.id, t.id, { text: "x", date: "2026-02-30" }), 400);
    await refuses(projects.addUpdate(USER, p.id, "no-such-task", { text: "x", date: "2026-12-15" }), 404);
});

test("updates: adding one isn't a change to the task, so an earlier offline edit still applies", async () => {
    const p = await projects.createProject(USER, { name: "Kitchen" });
    const t = await projects.createTask(USER, p.id, { name: "Order", days: 3, start: MON });
    const editedAt = new Date(Date.now() + 5).toISOString();
    await new Promise((r) => { setTimeout(r, 15); });
    await projects.addUpdate(USER, p.id, t.id, UPDATE);
    const saved = await projects.updateTask(USER, p.id, t.id, { ...t, name: "Edited offline", changedAt: editedAt });
    assert.equal(saved.kept, "yours");
    assert.equal(saved.updates.length, 1);
});

test("updates: reword one, delete one, delete all only deletes the ones named", async () => {
    const p = await projects.createProject(USER, { name: "Kitchen" });
    const t = await projects.createTask(USER, p.id, { name: "Order", days: 3, start: MON });
    for (const n of [1, 2, 3]) await projects.addUpdate(USER, p.id, t.id, { id: `update-000${n}`, text: `No. ${n}`, date: "2026-12-15", at: `2026-12-15T10:0${n}:00.000Z` });
    const edited = await projects.editUpdate(USER, p.id, t.id, "update-0002", { text: "Changed" });
    assert.equal(edited.updates[1].text, "Changed");
    assert.equal(edited.updates[1].date, "2026-12-15");
    const left = await projects.deleteUpdates(USER, p.id, t.id, ["update-0001", "update-0002"]);
    assert.deepEqual(left.updates.map((u) => u.id), ["update-0003"]);
    await refuses(projects.deleteUpdates(USER, p.id, t.id, undefined), 400);
    await refuses(projects.editUpdate(USER, p.id, t.id, "update-0001", { text: "x" }), 404);
});

test("deleting a task keeps the progress and updates of the tasks that waited for it", async () => {
    const p = await projects.createProject(USER, { name: "Kitchen" });
    const a = await projects.createTask(USER, p.id, { name: "A", days: 1, start: MON });
    const b = await projects.createTask(USER, p.id, { name: "B", days: 1, after: [a.id], progress: 75 });
    await projects.addUpdate(USER, p.id, b.id, UPDATE);
    const { changed } = await projects.deleteTask(USER, p.id, a.id, { [b.id]: "2026-11-17" });
    assert.equal(changed[0].progress, 75);
    assert.equal(changed[0].updates.length, 1);
});

test("the saved plan: kept on the project, replaced by saving again, deleted", async () => {
    const p = await projects.createProject(USER, { name: "Kitchen" });
    assert.equal(p.plan, null);
    const t = await projects.createTask(USER, p.id, { name: "A", days: 1, start: MON });
    const dates = { start: MON, end: "2026-11-18" };
    await projects.savePlan(USER, p.id, { date: "2026-12-01", tasks: { [t.id]: { ...dates, extra: 1 } } });
    assert.deepEqual((await projects.listAll(USER)).projects[0].plan, { date: "2026-12-01", tasks: { [t.id]: dates } });
    assert.equal((await projects.renameProject(USER, p.id, { name: "New name" })).plan.date, "2026-12-01");
    await projects.savePlan(USER, p.id, { date: "2026-12-10", tasks: { [t.id]: dates } });
    assert.equal((await projects.listAll(USER)).projects[0].plan.date, "2026-12-10");
    assert.equal((await projects.deletePlan(USER, p.id)).plan, null);
    assert.equal((await projects.listAll(USER)).projects[0].plan, null);
    await refuses(projects.savePlan(USER, p.id, { date: "2026-12-01", tasks: {} }), 400);
    await refuses(projects.savePlan(USER, p.id, { date: "2026-12-01", tasks: { [t.id]: { start: "2026-12-05", end: "2026-12-01" } } }), 400);
});

test("the table's layout keeps the new columns", () => {
    assert.deepEqual(projects.cleanLayout({ widths: { update: 220 }, folded: ["progress", "slip"] }).folded, ["progress", "slip"]);
});

test("a milestone is saved, kept by edits that leave it out and by deleting what it waited for, and can be turned back", async () => {
    const p = await projects.createProject(USER, { name: "Kitchen" });
    const a = await projects.createTask(USER, p.id, { name: "Fix last things", days: 3, start: MON });
    assert.equal(a.milestone, false);
    const m = await projects.createTask(USER, p.id, { name: "Handover", days: 2, after: [a.id], milestone: true });
    assert.equal(m.milestone, true);
    const renamed = await projects.updateTask(USER, p.id, m.id, { name: "Hand over keys", days: 2, after: [a.id] });
    assert.equal(renamed.milestone, true);
    const { changed } = await projects.deleteTask(USER, p.id, a.id, { [m.id]: "2026-11-18" });
    assert.equal(changed[0].milestone, true);
    assert.equal(changed[0].start, "2026-11-18");
    const task = await projects.updateTask(USER, p.id, m.id, { ...changed[0], milestone: false });
    assert.equal(task.milestone, false);
    assert.equal(task.days, 2, "its length from before is still there");
    // Only true makes one.
    assert.equal(projects.cleanTask({ name: "x", days: 1, start: MON, milestone: "yes" }).milestone, false);
});
