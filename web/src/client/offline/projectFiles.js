// Project files opened in this browser (pages/ProjectFilePage.js), kept so
// they're still listed next time, until they're removed with "Remove".
//
// They live in IndexedDB (the browser's built-in database; see offline/db.js)
// but in a database of their own, "remembrancer-project-files": the app's
// offline copies are wiped when you sign out, and these don't belong to an
// account. Anyone can open a file here without signing in, and nothing is
// ever sent to the server: the file is read and kept on this computer only.
//
// One store, "files", one record per opened file:
//   { id, name, exportedAt, openedAt, text }
// `text` is the file as it was, checked again (utils/projectFile.js
// readProjectFile) each time it's shown, so a copy kept today still opens
// the same way after the app changes.
const DB_NAME = 'remembrancer-project-files';
const STORE = 'files';

let opening = null;

/** Open the database once (creating its store the first time). */
function openDb() {
    if (!opening) {
        opening = new Promise((resolve, reject) => {
            const req = indexedDB.open(DB_NAME, 1);
            req.onupgradeneeded = () => {
                if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE, { keyPath: 'id' });
            };
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => { opening = null; reject(req.error); };
        });
    }
    return opening;
}

/** Run one request in a transaction and resolve with its result. */
async function run(mode, makeRequest) {
    const db = await openDb();
    return new Promise((resolve, reject) => {
        const tx = db.transaction(STORE, mode);
        const req = makeRequest(tx.objectStore(STORE));
        tx.oncomplete = () => resolve(req.result);
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error);
    });
}

const newId = () => (window.crypto && window.crypto.randomUUID
    ? window.crypto.randomUUID()
    : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`);

/** Every opened file, the most recently opened first (with its text; they're small). */
export async function listOpenedFiles() {
    const all = await run('readonly', (s) => s.getAll());
    return (all || []).sort((a, b) => (a.openedAt < b.openedAt ? 1 : -1));
}

/** One opened file by its id, or undefined. */
export const getOpenedFile = (id) => run('readonly', (s) => s.get(id));

/**
 * Keep a file that was just opened and return its record. Opening the same
 * export again (same project name and export time) replaces the old copy
 * instead of listing it twice.
 *
 * @param {object} file the file as readProjectFile checked it
 * @param {string} text the file's contents
 */
export async function keepOpenedFile(file, text) {
    const all = await listOpenedFiles();
    const same = all.find((r) => r.name === file.project.name && r.exportedAt === file.exportedAt);
    const record = {
        id: same ? same.id : newId(),
        name: file.project.name,
        exportedAt: file.exportedAt,
        openedAt: new Date().toISOString(),
        text,
    };
    await run('readwrite', (s) => s.put(record));
    return record;
}

/** Take a file off this browser's list (the file on the computer stays where it is). */
export const removeOpenedFile = (id) => run('readwrite', (s) => s.delete(id));
