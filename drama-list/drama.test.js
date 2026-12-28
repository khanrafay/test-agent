import assert from 'node:assert/strict';
import { test } from 'node:test';
import './drama.js';

const {
  MOODS,
  addTask,
  setDone,
  removeTask,
  countRemaining,
  moodOf,
  pickComment,
  pickLastWords,
  parseTasks,
} = globalThis.DramaLogic;

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const START = 1_700_000_000_000;

const at = (time) => () => time;
const always = (number) => () => number;
const listOf = (...texts) =>
  texts.reduce((tasks, text) => addTask(tasks, text, at(START), always(0)), []);

test('adds a trimmed, unfinished task stamped with the clock', () => {
  const [task] = addTask([], '  Buy milk ', at(START), always(0.5));
  assert.equal(task.text, 'Buy milk');
  assert.equal(task.createdAt, START);
  assert.equal(task.done, false);
});

test('rejects blank text, including invisible characters', () => {
  for (const text of ['', '   ', '\n\t', '\u00a0', '\u200b\u2060']) {
    assert.equal(addTask([], text, at(START), always(0)), null);
  }
});

test('keeps markup and very long text exactly as typed', () => {
  const markup = '<img src=x onerror=alert(1)>';
  const long = 'a'.repeat(10_000);
  assert.deepEqual(listOf(markup, long).map((task) => task.text), [markup, long]);
});

test('gives unique IDs even when the clock and random choice repeat', () => {
  const tasks = listOf('one', 'two', 'three', 'four');
  assert.equal(new Set(tasks.map((task) => task.id)).size, 4);

  const afterDelete = addTask(removeTask(tasks, tasks[1].id), 'five', at(START), always(0));
  assert.equal(new Set(afterDelete.map((task) => task.id)).size, 4);
});

test('completes, un-completes and deletes only the chosen task', () => {
  const tasks = listOf('one', 'two');
  const done = setDone(tasks, tasks[0].id, true);
  assert.deepEqual(done.map((task) => task.done), [true, false]);
  assert.deepEqual(tasks.map((task) => task.done), [false, false]);
  assert.deepEqual(setDone(done, tasks[0].id, false), tasks);
  assert.deepEqual(removeTask(tasks, tasks[0].id), [tasks[1]]);
  assert.deepEqual(removeTask(tasks, 'unknown'), tasks);
});

test('counts only unfinished tasks', () => {
  const tasks = listOf('one', 'two', 'three');
  assert.equal(countRemaining([]), 0);
  assert.equal(countRemaining(tasks), 3);
  assert.equal(countRemaining(setDone(tasks, tasks[1].id, true)), 2);
});

test('gets more dramatic the longer a task is ignored', () => {
  const [task] = listOf('one');
  const moodAfter = (age) => moodOf(task, at(START + age)).id;
  assert.equal(moodAfter(0), 'hopeful');
  assert.equal(moodAfter(10 * MINUTE - 1), 'hopeful');
  assert.equal(moodAfter(10 * MINUTE), 'impatient');
  assert.equal(moodAfter(HOUR - 1), 'impatient');
  assert.equal(moodAfter(HOUR), 'wounded');
  assert.equal(moodAfter(DAY - 1), 'wounded');
  assert.equal(moodAfter(DAY), 'tragic');
  assert.equal(moodAfter(3 * DAY - 1), 'tragic');
  assert.equal(moodAfter(3 * DAY), 'operatic');
  assert.equal(moodAfter(1000 * DAY), 'operatic');
});

test('stays hopeful when the clock was moved back', () => {
  const [task] = listOf('one');
  assert.equal(moodOf(task, at(START - DAY)).id, 'hopeful');
});

test('is triumphant when done, whatever its age', () => {
  const [task] = listOf('one');
  assert.equal(moodOf({ ...task, done: true }, at(START + 9 * DAY)).id, 'triumphant');
});

test('picks comments and last words with the given random choice', () => {
  const { comments } = MOODS[0];
  assert.equal(pickComment(MOODS[0], always(0)), comments[0]);
  assert.equal(pickComment(MOODS[0], always(0.999)), comments.at(-1));
  assert.equal(pickComment(MOODS[0], always(1)), comments.at(-1));
  assert.notEqual(pickLastWords(always(0)), pickLastWords(always(0.999)));
});

test('reads back saved tasks', () => {
  const tasks = listOf('one', 'two');
  assert.deepEqual(parseTasks(JSON.stringify(tasks)), { tasks, damaged: false });
  assert.deepEqual(parseTasks(null), { tasks: [], damaged: false });
});

test('survives corrupt saved data', () => {
  for (const saved of ['', '{oops', 'null', '42', '"text"', '{"id":"a"}']) {
    assert.deepEqual(parseTasks(saved), { tasks: [], damaged: true });
  }
});

test('keeps the usable tasks from partly corrupt data', () => {
  const [good] = listOf('good');
  const saved = JSON.stringify([
    null,
    'text',
    { ...good, id: 7 },
    { ...good, id: 'blank', text: ' ' },
    { ...good, id: 'no-date', createdAt: 'yesterday' },
    { ...good, id: 'no-done', done: 'yes' },
    good,
    { ...good, text: 'same ID' },
  ]);
  assert.deepEqual(parseTasks(saved), { tasks: [good], damaged: true });
});
