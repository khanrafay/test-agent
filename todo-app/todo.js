/** Task logic for the todo list. Never touches the page, and never changes a list in place. */

export const FILTERS = ['all', 'active', 'completed'];

/** Every storage key of this app starts with this. */
export const KEY_PREFIX = 'todo-app.';

/** Where earlier versions saved the whole list. Its tasks come first, and nothing is added to it. */
export const STORAGE_KEY = `${KEY_PREFIX}tasks`;

/*
 * Each newer task has a key of its own, ending in its ID, so adding one never rewrites another.
 * Changes to any task go under separate keys, which mean nothing once the task is gone.
 */
const TASK_KEY = `${KEY_PREFIX}task.`;
const TEXT_KEY = `${KEY_PREFIX}text.`;
const DONE_KEY = `${KEY_PREFIX}done.`;
/** Marks a deleted task from the old list, which a tab with an old copy could write back. */
const DELETED_KEY = `${KEY_PREFIX}deleted.`;

/** Trimmed text, or null if there is nothing visible in it. */
export function cleanText(text) {
  return /[^\s\p{Cc}\p{Cf}]/u.test(text) ? text.trim() : null;
}

/** The list with a new task at the end, or null if the text is blank. */
export function addTask(tasks, text) {
  const cleaned = cleanText(text);
  if (cleaned === null) return null;
  return [...tasks, { id: crypto.randomUUID(), text: cleaned, done: false }];
}

/** The list with one task's text replaced, or null if the text is blank. */
export function editTask(tasks, id, text) {
  const cleaned = cleanText(text);
  if (cleaned === null) return null;
  return tasks.map((task) => (task.id === id ? { ...task, text: cleaned } : task));
}

export function setDone(tasks, id, done) {
  return tasks.map((task) => (task.id === id ? { ...task, done } : task));
}

export function removeTask(tasks, id) {
  return tasks.filter((task) => task.id !== id);
}

export function clearCompleted(tasks) {
  return tasks.filter((task) => !task.done);
}

export function filterTasks(tasks, filter) {
  if (filter === 'active') return tasks.filter((task) => !task.done);
  if (filter === 'completed') return tasks.filter((task) => task.done);
  return tasks;
}

export function countRemaining(tasks) {
  return tasks.filter((task) => !task.done).length;
}

/**
 * Reads tasks from saved JSON, where null means nothing was saved.
 * Unusable entries are left out, and `damaged` says whether there were any.
 */
export function parseTasks(json) {
  if (json === null) return { tasks: [], damaged: false };
  let saved;
  try {
    saved = JSON.parse(json);
  } catch {
    return { tasks: [], damaged: true };
  }
  if (!Array.isArray(saved)) return { tasks: [], damaged: true };

  const ids = new Set();
  const tasks = [];
  for (const entry of saved) {
    if (!isTask(entry) || ids.has(entry.id)) continue;
    ids.add(entry.id);
    tasks.push({ id: entry.id, text: entry.text, done: entry.done });
  }
  return { tasks, damaged: tasks.length !== saved.length };
}

function isTask(entry) {
  return (
    typeof entry?.id === 'string' &&
    typeof entry.text === 'string' &&
    cleanText(entry.text) !== null &&
    typeof entry.done === 'boolean'
  );
}

/**
 * Reads the saved tasks, each with the `order` it is listed in. `brokenKeys` are the keys of
 * single tasks and changes that are unusable, and `damaged` says whether anything is.
 */
function readStorage(storage) {
  const old = parseTasks(storage.getItem(STORAGE_KEY));
  const found = old.tasks.map((task, order) => ({ ...task, order }));
  const brokenKeys = [];
  for (let index = 0; index < storage.length; index += 1) {
    const key = storage.key(index);
    if (!key.startsWith(TASK_KEY)) continue;
    const task = parseNewTask(key.slice(TASK_KEY.length), storage.getItem(key));
    if (task) found.push(task);
    else brokenKeys.push(key);
  }

  const tasks = [];
  for (const task of found) {
    if (storage.getItem(DELETED_KEY + task.id) !== null) continue;
    const text = storage.getItem(TEXT_KEY + task.id);
    if (text !== null) {
      if (cleanText(text) === null) brokenKeys.push(TEXT_KEY + task.id);
      else task.text = text;
    }
    const done = storage.getItem(DONE_KEY + task.id);
    if (done !== null) {
      if (done !== 'true' && done !== 'false') brokenKeys.push(DONE_KEY + task.id);
      else task.done = done === 'true';
    }
    tasks.push(task);
  }
  return { tasks, brokenKeys, damaged: old.damaged || brokenKeys.length > 0 };
}

function parseNewTask(id, json) {
  try {
    const { text, order } = JSON.parse(json);
    const task = { id, text, done: false, order };
    return isTask(task) && Number.isSafeInteger(order) ? task : null;
  } catch {
    return null;
  }
}

/** Oldest first. Tasks added in two tabs at the same moment are in the same order in both. */
function compareOrder(a, b) {
  return a.order - b.order || (a.id < b.id ? -1 : 1);
}

/** Removes a task from storage. Room is freed first, so that this works when storage is full. */
function deleteSaved(storage, id) {
  if (storage.getItem(TASK_KEY + id) === null) {
    const { tasks } = parseTasks(storage.getItem(STORAGE_KEY));
    storage.setItem(STORAGE_KEY, JSON.stringify(removeTask(tasks, id)));
    storage.setItem(DELETED_KEY + id, '');
  }
  for (const prefix of [TASK_KEY, TEXT_KEY, DONE_KEY]) storage.removeItem(prefix + id);
}

/** Drops what is unusable. */
function repairStorage(storage) {
  const { damaged, tasks } = parseTasks(storage.getItem(STORAGE_KEY));
  if (damaged) storage.setItem(STORAGE_KEY, JSON.stringify(tasks));
  for (const key of readStorage(storage).brokenKeys) storage.removeItem(key);
}

/**
 * Keeps the task list in storage that other tabs also write to.
 *
 * A change only writes the keys of its own task, because a tab may see another tab's writes late.
 * Changes wait in a queue until they are really saved, and are applied to freshly read storage.
 * `onChange` gets the edits that could not be kept, as `{ id, text, reason }`, where the reason
 * is 'deleted' or 'changed'.
 */
export function createTaskStore({ getStorage, onChange }) {
  let saved = [];
  /** The tasks with the queue applied, and the same without their `order`. */
  let ordered = [];
  let tasks = [];
  let queue = [];
  let damaged = false;
  let blocked = false;

  /** Reads storage and applies the queue to it. Returns the edits that could not be kept. */
  function read() {
    try {
      ({ tasks: saved, damaged } = readStorage(getStorage()));
      blocked = false;
    } catch {
      blocked = true;
    }
    const lost = [];
    ordered = saved;
    queue = queue.filter((change) => {
      const reason = change.edit && findConflict(ordered, change.edit);
      if (reason) lost.push({ id: change.id, text: change.edit.text, reason });
      if (reason || !isNeeded(change, ordered)) return false;
      ordered = change.apply(ordered);
      return true;
    });
    ordered = [...ordered].sort(compareOrder);
    tasks = ordered.map(({ id, text, done }) => ({ id, text, done }));
    return lost;
  }

  /** Saves what it can from the queue, keeping the changes to each task in order. */
  function save() {
    const waiting = queue.length;
    const stuck = new Set();
    queue = queue.filter((change) => {
      if (stuck.has(change.id)) return true;
      try {
        change.save(getStorage());
        return false;
      } catch {
        stuck.add(change.id);
        return true;
      }
    });
    if (queue.length === waiting) return;
    // A saved change may have freed the room that an earlier one needs.
    if (queue.length > 0) save();
    else if (damaged) {
      try {
        repairStorage(getStorage());
      } catch {
        // The damage stays, and so does the message about it.
      }
    }
  }

  function refresh() {
    const lost = read();
    if (queue.length > 0) {
      save();
      lost.push(...read());
    }
    onChange(lost);
  }

  function change(...changes) {
    queue.push(...changes);
    refresh();
  }

  /** `onlyDone` leaves the task alone if another tab has marked it active. */
  function removal(id, onlyDone = false) {
    return {
      id,
      onlyDone,
      apply: (list) => removeTask(list, id),
      save: (storage) => deleteSaved(storage, id),
    };
  }

  read();
  return {
    get tasks() {
      return tasks;
    },
    /** Whether storage is not accepting the latest changes. */
    get unsaved() {
      return blocked || queue.length > 0;
    },
    get damaged() {
      return damaged;
    },
    /** Picks up another tab's changes, and tries again to save any waiting ones. */
    refresh,
    add(text) {
      const added = addTask([], text)?.[0];
      if (!added) return;
      const order = Math.max(Date.now(), (ordered.at(-1)?.order ?? 0) + 1);
      change({
        id: added.id,
        isNew: true,
        apply: (list) => [...list, { ...added, order }],
        save: (storage) =>
          storage.setItem(TASK_KEY + added.id, JSON.stringify({ text: added.text, order })),
      });
    },
    /** `before` is the text that the edit started from, which may not be the latest. */
    edit(id, text, before) {
      const cleaned = cleanText(text);
      if (cleaned === null || cleaned === cleanText(before)) return refresh();
      change({
        id,
        edit: { id, text: cleaned, before },
        apply: (list) => editTask(list, id, cleaned),
        save: (storage) => storage.setItem(TEXT_KEY + id, cleaned),
      });
    },
    setDone(id, done) {
      change({
        id,
        apply: (list) => setDone(list, id, done),
        save: (storage) => storage.setItem(DONE_KEY + id, String(done)),
      });
    },
    remove(id) {
      // Nothing else about the task matters any more, and it must not be saved after this.
      queue = queue.filter((waiting) => waiting.id !== id);
      change(removal(id));
    },
    /** Only clears tasks shown as completed here, not ones completed elsewhere since. */
    clearCompleted() {
      const ids = filterTasks(tasks, 'completed').map((task) => task.id);
      const changed = new Set(queue.map((waiting) => waiting.id));
      queue = queue.filter((waiting) => !ids.includes(waiting.id));
      change(...ids.map((id) => removal(id, !changed.has(id))));
    },
  };
}

/** Whether there is still something for a change to do. */
function isNeeded({ id, isNew, onlyDone }, tasks) {
  if (isNew) return true;
  const task = tasks.find((candidate) => candidate.id === id);
  return task !== undefined && (task.done || !onlyDone);
}

/** Why an edit no longer fits the list, or null if it does. */
function findConflict(tasks, { id, text, before }) {
  const task = tasks.find((candidate) => candidate.id === id);
  if (!task) return 'deleted';
  return task.text === before || task.text === text ? null : 'changed';
}

/**
 * The drafts whose edit box a change to the list has removed, as `{ id, text, reason }`, where
 * the reason is 'deleted', 'completed' or 'reopened'. A draft that was already hidden by the
 * filter is only lost if its task is deleted.
 */
export function findLostDrafts(drafts, shownIds, tasks, filter) {
  const visible = filterTasks(tasks, filter);
  const lost = [];
  for (const [id, { text }] of drafts) {
    const task = tasks.find((candidate) => candidate.id === id);
    if (!task) lost.push({ id, text, reason: 'deleted' });
    else if (shownIds.includes(id) && !visible.includes(task)) {
      lost.push({ id, text, reason: task.done ? 'completed' : 'reopened' });
    }
  }
  return lost;
}

/**
 * Where the focus goes after the list is redrawn: `{ place: 'task', id }`, or the place 'notice'
 * or 'new-task'. Someone who was typing in an edit box that is gone never lands on another task.
 */
export function chooseFocus({ id, index, editing }, shownIds, lostIds) {
  if (shownIds.includes(id)) return { place: 'task', id };
  if (lostIds.includes(id)) return { place: 'notice' };
  if (editing || shownIds.length === 0) return { place: 'new-task' };
  return { place: 'task', id: shownIds[Math.min(index, shownIds.length - 1)] };
}
