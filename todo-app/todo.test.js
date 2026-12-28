import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  STORAGE_KEY,
  addTask,
  chooseFocus,
  clearCompleted,
  countRemaining,
  createTaskStore,
  editTask,
  filterTasks,
  findLostDrafts,
  parseTasks,
  removeTask,
  setDone,
} from './todo.js';

const BLANKS = ['', '   ', '\n\t', '\u00a0', '\u200b\u2060'];
const listOf = (...texts) => texts.reduce((tasks, text) => addTask(tasks, text), []);
const textsOf = (tasks) => tasks.map((task) => task.text);

test('adds trimmed, unfinished tasks in order with unique IDs', () => {
  const tasks = listOf('  Buy milk ', 'Buy milk');
  assert.deepEqual(textsOf(tasks), ['Buy milk', 'Buy milk']);
  assert.deepEqual(tasks.map((task) => task.done), [false, false]);
  assert.notEqual(tasks[0].id, tasks[1].id);
});

test('rejects blank text when adding and editing', () => {
  const tasks = listOf('one');
  for (const text of BLANKS) {
    assert.equal(addTask(tasks, text), null);
    assert.equal(editTask(tasks, tasks[0].id, text), null);
  }
});

test('keeps markup exactly as typed', () => {
  const markup = '<img src=x onerror=alert(1)>';
  assert.deepEqual(textsOf(listOf(markup)), [markup]);
});

test('edits, completes and deletes only the chosen task', () => {
  const tasks = listOf('one', 'two');
  const [first, second] = tasks;
  assert.deepEqual(editTask(tasks, first.id, ' new '), [{ ...first, text: 'new' }, second]);

  const done = setDone(tasks, first.id, true);
  assert.deepEqual(done, [{ ...first, done: true }, second]);
  assert.deepEqual(setDone(done, first.id, false), tasks);

  assert.deepEqual(removeTask(tasks, first.id), [second]);
  assert.deepEqual(removeTask(tasks, 'unknown'), tasks);
  assert.deepEqual(tasks, [first, second]);
});

test('filters, counts and clears completed tasks', () => {
  const start = listOf('one', 'two', 'three');
  const tasks = setDone(start, start[1].id, true);
  assert.deepEqual(textsOf(filterTasks(tasks, 'all')), ['one', 'two', 'three']);
  assert.deepEqual(textsOf(filterTasks(tasks, 'active')), ['one', 'three']);
  assert.deepEqual(textsOf(filterTasks(tasks, 'completed')), ['two']);
  assert.equal(countRemaining(tasks), 2);
  assert.equal(countRemaining([]), 0);
  assert.deepEqual(textsOf(clearCompleted(tasks)), ['one', 'three']);
});

test('reads back saved tasks', () => {
  const tasks = listOf('one', 'two');
  assert.deepEqual(parseTasks(JSON.stringify(tasks)), { tasks, damaged: false });
  assert.deepEqual(parseTasks(null), { tasks: [], damaged: false });
});

test('survives corrupt saved data', () => {
  for (const json of ['', '{oops', 'null', '42', '"text"', '{}']) {
    assert.deepEqual(parseTasks(json), { tasks: [], damaged: true });
  }
});

test('keeps the usable tasks from partly corrupt data', () => {
  const [good] = listOf('one');
  const saved = [
    null,
    'text',
    { ...good, id: 1 },
    { ...good, text: ' ' },
    { ...good, done: 'yes' },
    good,
    { ...good, text: 'same ID' },
  ];
  assert.deepEqual(parseTasks(JSON.stringify(saved)), { tasks: [good], damaged: true });
});

/**
 * Storage shared by several tabs, starting with tasks saved by an earlier version. Tabs only hear
 * about changes when a test calls refresh().
 */
function createStorage(tasks = []) {
  return createStorageFrom(new Map([[STORAGE_KEY, JSON.stringify(tasks)]]));
}

function createStorageFrom(values, onWrite = () => {}) {
  const write = (key, value) => {
    if (value === null) values.delete(key);
    else values.set(key, value);
    onWrite(key, value);
  };
  return {
    full: false,
    values,
    get length() {
      return values.size;
    },
    key: (index) => [...values.keys()][index] ?? null,
    getItem: (key) => values.get(key) ?? null,
    setItem(key, value) {
      if (this.full && value.length > (values.get(key)?.length ?? -1)) {
        throw new Error('Storage is full');
      }
      write(key, value);
    },
    removeItem: (key) => write(key, null),
    /** What a newly opened tab shows. */
    get tasks() {
      return openTab(this).store.tasks;
    },
  };
}

/** Two tabs' views of one storage, which only see each other's writes when sync() is called. */
function createLateStorages(tasks) {
  const { values } = createStorage(tasks);
  const writes = [];
  const views = [0, 1].map(() =>
    createStorageFrom(new Map(values), (key, value) => writes.push([key, value])),
  );
  const sync = () => {
    for (const [key, value] of writes.splice(0)) {
      for (const view of views) {
        if (value === null) view.values.delete(key);
        else view.values.set(key, value);
      }
    }
  };
  return { views, sync };
}

function openTab(storage) {
  const lost = [];
  const store = createTaskStore({
    getStorage: () => storage,
    onChange: (edits) => lost.push(...edits),
  });
  return { store, lost };
}

test('keeps a task added in another tab that this tab has not heard about', () => {
  const [one, two] = listOf('one', 'two');
  const storage = createStorage([one, two]);
  const { store: a } = openTab(storage);
  const { store: b } = openTab(storage);
  b.add('from b');
  a.add('from a');
  assert.deepEqual(textsOf(storage.tasks), ['one', 'two', 'from b', 'from a']);
  b.setDone(one.id, true);
  a.edit(two.id, 'new two', 'two');
  b.remove(one.id);
  a.setDone(two.id, true);
  assert.deepEqual(storage.tasks[0], { ...two, text: 'new two', done: true });
  assert.deepEqual(textsOf(storage.tasks), ['new two', 'from b', 'from a']);
});

test('keeps every change when two tabs see each other late', () => {
  const [one, two, three, four] = listOf('one', 'two', 'three', 'four');
  const { views, sync } = createLateStorages([one, two, three, four]);
  const [{ store: a }, { store: b }] = views.map((view) => openTab(view));
  for (let count = 0; count < 20; count += 1) {
    a.add(`a${count}`);
    b.add(`b${count}`);
  }
  // Neither tab knows about the other's change to the same task, or to the old list.
  a.setDone(one.id, true);
  b.edit(one.id, 'new one', 'one');
  a.remove(two.id);
  b.remove(three.id);
  b.edit(two.id, 'new two', 'two');
  sync();
  a.refresh();
  b.refresh();

  assert.deepEqual(a.tasks, b.tasks);
  assert.deepEqual(a.tasks, views[0].tasks);
  assert.deepEqual(a.tasks.slice(0, 2), [{ ...one, text: 'new one', done: true }, four]);
  const added = textsOf(a.tasks.slice(2));
  assert.equal(added.length, 40);
  for (const tab of ['a', 'b']) {
    const expected = Array.from({ length: 20 }, (_, count) => `${tab}${count}`);
    assert.deepEqual(added.filter((text) => text.startsWith(tab)), expected);
  }
});

test('does not bring back a new task that another tab changes as it is deleted', () => {
  const { views, sync } = createLateStorages([]);
  const [{ store: a }, { store: b }] = views.map((view) => openTab(view));
  a.add('one');
  sync();
  b.refresh();
  const [{ id }] = b.tasks;
  a.remove(id);
  b.setDone(id, true);
  b.edit(id, 'new one', 'one');
  sync();
  b.refresh();
  assert.deepEqual(b.tasks, []);
  assert.deepEqual(views[0].tasks, []);
});

test('carries over the old list once, in order, when two tabs open together', () => {
  const [one, two, three] = listOf('one', 'two', 'three');
  const old = [one, { ...two, done: true }, three];
  const { views, sync } = createLateStorages(old);
  const [{ store: a }, { store: b }] = views.map((view) => openTab(view));
  assert.deepEqual(a.tasks, old);
  assert.deepEqual(b.tasks, old);
  a.add('new');
  a.remove(one.id);
  b.edit(three.id, 'new three', 'three');
  sync();
  b.refresh();
  assert.deepEqual(textsOf(b.tasks), ['two', 'new three', 'new']);
  assert.deepEqual(views[0].tasks, b.tasks);
});

test('keeps a deleted task away when a tab still running the old version writes it back', () => {
  const [one, two] = listOf('one', 'two');
  const storage = createStorage([one, two]);
  openTab(storage).store.remove(one.id);
  const [added] = listOf('from the old version');
  storage.setItem(STORAGE_KEY, JSON.stringify([one, two, added]));
  assert.deepEqual(storage.tasks, [two, added]);
});

test('keeps usable tasks and the warning about damage until the next save', () => {
  const [one] = listOf('one');
  const storage = createStorage([one, null]);
  storage.setItem('todo-app.task.broken', '{oops');
  storage.setItem(`todo-app.text.${one.id}`, ' ');
  const { store } = openTab(storage);
  assert.deepEqual(store.tasks, [one]);
  assert.equal(store.damaged, true);
  assert.equal(openTab(storage).store.damaged, true);
  store.add('two');
  assert.equal(store.damaged, false);
  assert.equal(openTab(storage).store.damaged, false);
  assert.deepEqual(textsOf(storage.tasks), ['one', 'two']);
});

test('an unchanged edit leaves newer text alone, and a changed one reports it', () => {
  const [milk] = listOf('Buy milk');
  const storage = createStorage([milk]);
  const { store: a, lost } = openTab(storage);
  openTab(storage).store.edit(milk.id, 'Buy oat milk', 'Buy milk');
  a.refresh();
  a.edit(milk.id, ' Buy milk ', 'Buy milk');
  assert.deepEqual(textsOf(storage.tasks), ['Buy oat milk']);
  assert.deepEqual(lost, []);

  a.edit(milk.id, 'Buy soy milk', 'Buy milk');
  assert.deepEqual(textsOf(a.tasks), ['Buy oat milk']);
  assert.deepEqual(textsOf(storage.tasks), ['Buy oat milk']);
  assert.deepEqual(lost, [{ id: milk.id, text: 'Buy soy milk', reason: 'changed' }]);
  assert.equal(a.unsaved, false);

  a.edit(milk.id, 'Buy soy milk', 'Buy oat milk');
  assert.deepEqual(textsOf(storage.tasks), ['Buy soy milk']);
});

test('can delete when storage is full, and drops what was waiting for that task', () => {
  const [one, two] = listOf('one', 'two');
  const storage = createStorage([one, two]);
  const { store } = openTab(storage);
  storage.full = true;
  store.add('unsaved');
  store.setDone(two.id, true);
  store.remove(store.tasks[2].id);
  store.clearCompleted();
  assert.deepEqual(textsOf(store.tasks), ['one']);
  storage.full = false;
  store.refresh();
  assert.equal(store.unsaved, false);
  assert.deepEqual(storage.tasks, [one]);
});

test('clears only the tasks that were shown as completed', () => {
  const [one, two, three] = listOf('one', 'two', 'three');
  const storage = createStorage([{ ...one, done: true }, { ...two, done: true }, three]);
  const { store: a } = openTab(storage);
  const { store: b } = openTab(storage);
  b.setDone(two.id, false);
  b.setDone(three.id, true);
  a.clearCompleted();
  assert.deepEqual(textsOf(storage.tasks), ['two', 'three']);
});

test('keeps unsaved changes and the warning until they are saved', () => {
  const [one, two, three] = listOf('one', 'two', 'three');
  const storage = createStorage([one, two, three]);
  const { store: a } = openTab(storage);
  const { store: b } = openTab(storage);
  storage.full = true;
  a.add('unsaved');
  a.setDone(one.id, true);
  assert.equal(a.unsaved, true);

  storage.full = false;
  b.remove(two.id);
  b.edit(three.id, 'new three', 'three');
  storage.full = true;
  a.refresh();
  assert.deepEqual(textsOf(a.tasks), ['one', 'new three', 'unsaved']);
  assert.equal(a.tasks[0].done, true);
  assert.equal(a.unsaved, true);
  assert.deepEqual(textsOf(storage.tasks), ['one', 'new three']);

  storage.full = false;
  a.refresh();
  assert.equal(a.unsaved, false);
  assert.deepEqual(storage.tasks, a.tasks);
  assert.deepEqual(textsOf(storage.tasks), ['one', 'new three', 'unsaved']);
});

test('works in memory when storage cannot be used at all', () => {
  const store = createTaskStore({
    getStorage() {
      throw new Error('Blocked');
    },
    onChange() {},
  });
  assert.equal(store.unsaved, true);
  store.add('one');
  store.add('two');
  assert.deepEqual(textsOf(store.tasks), ['one', 'two']);
  assert.equal(store.unsaved, true);
});

test('reports an edit that another tab made impossible', () => {
  const [one, two] = listOf('one', 'two');
  const storage = createStorage([one, two]);
  const { store: a, lost } = openTab(storage);
  const { store: b } = openTab(storage);
  storage.full = true;
  a.edit(one.id, 'my one', 'one');
  a.edit(two.id, 'my two', 'two');
  storage.full = false;
  b.remove(one.id);
  b.edit(two.id, 'their two', 'two');
  a.refresh();
  assert.deepEqual(lost, [
    { id: one.id, text: 'my one', reason: 'deleted' },
    { id: two.id, text: 'my two', reason: 'changed' },
  ]);
  assert.deepEqual(textsOf(storage.tasks), ['their two']);
  assert.equal(a.unsaved, false);
});

test('finds the drafts whose edit box was removed', () => {
  const [one, two] = listOf('one', 'two');
  const drafts = new Map([[one.id, { text: 'draft', before: 'one' }]]);
  const shown = [one.id, two.id];
  const doneOne = { ...one, done: true };
  const lost = (reason) => [{ id: one.id, text: 'draft', reason }];
  assert.deepEqual(findLostDrafts(drafts, shown, [two], 'all'), lost('deleted'));
  assert.deepEqual(findLostDrafts(drafts, shown, [doneOne, two], 'active'), lost('completed'));
  assert.deepEqual(findLostDrafts(drafts, shown, [one, two], 'completed'), lost('reopened'));
  assert.deepEqual(findLostDrafts(drafts, shown, [doneOne, two], 'all'), []);
  // Hidden by the filter already, so it comes back when the filter changes.
  assert.deepEqual(findLostDrafts(drafts, [two.id], [doneOne, two], 'active'), []);
});

test('never moves the focus from a removed edit box to another task', () => {
  const editing = { id: 'a', index: 0, editing: true };
  assert.deepEqual(chooseFocus(editing, ['a', 'b'], []), { place: 'task', id: 'a' });
  assert.deepEqual(chooseFocus(editing, ['b'], ['a']), { place: 'notice' });
  assert.deepEqual(chooseFocus(editing, ['b'], []), { place: 'new-task' });

  const deleting = { id: 'c', index: 2, editing: false };
  assert.deepEqual(chooseFocus(deleting, ['a', 'b'], []), { place: 'task', id: 'b' });
  assert.deepEqual(chooseFocus(deleting, [], []), { place: 'new-task' });
});
