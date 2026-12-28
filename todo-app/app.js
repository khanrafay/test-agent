/** Page code for the todo list: shows the tasks and saves every change at once. */
import {
  KEY_PREFIX,
  chooseFocus,
  cleanText,
  countRemaining,
  createTaskStore,
  filterTasks,
  findLostDrafts,
} from './todo.js';

const NOT_SAVED = 'Your browser is not letting this page save. Tasks will be lost when you close it.';
const DAMAGED = 'Some saved tasks were damaged and could not be brought back.';
const BLANK = 'Please type a task first.';
const EMPTY = {
  all: 'Nothing to do yet. Add your first task above.',
  active: 'No active tasks.',
  completed: 'No completed tasks.',
};
/** Why an edit was lost. */
const LOST = {
  deleted: 'A task you edited was deleted, so your edit was not saved.',
  changed: 'A task you edited was also changed in another tab, so your edit was not saved.',
  completed: 'The task you were editing was marked completed, so your edit was closed and not saved.',
  reopened: 'The task you were editing was marked active, so your edit was closed and not saved.',
};

const addForm = document.getElementById('add-form');
const newTask = document.getElementById('new-task');
const addError = document.getElementById('add-error');
const storageNote = document.getElementById('storage-note');
const notice = document.getElementById('notice');
const noticeMessages = document.getElementById('notice-messages');
const dismissButton = document.getElementById('dismiss-notice');
const filterButtons = document.querySelectorAll('[data-filter]');
const list = document.getElementById('tasks');
const empty = document.getElementById('empty');
const remaining = document.getElementById('remaining');
const clearButton = document.getElementById('clear-completed');

/** The tasks being edited, by ID, as `{ text, before }`: the unsaved text, and what it was. */
const drafts = new Map();
let filter = 'all';
const store = createTaskStore({
  getStorage: () => window.localStorage,
  onChange: showChange,
});

/** Shows the changed list, and any edits that were lost because of the change. */
function showChange(lostEdits) {
  const lostDrafts = findLostDrafts(drafts, shownIds(), store.tasks, filter);
  for (const { id } of lostDrafts) drafts.delete(id);
  const lost = [...lostEdits, ...lostDrafts];
  for (const { text, reason } of lost) {
    const message = document.createElement('p');
    message.textContent = `${LOST[reason]} Your text was: ${text}`;
    noticeMessages.append(message);
  }
  if (lost.length > 0) notice.hidden = false;
  render(lost.map(({ id }) => id));
}

/** Rebuilds the list, keeping the keyboard focus where it was if possible. */
function render(lostIds = []) {
  const { tasks } = store;
  const focused = rememberFocus();
  const visible = filterTasks(tasks, filter);
  list.replaceChildren(...visible.map(createItem));
  list.hidden = visible.length === 0;

  empty.hidden = visible.length > 0;
  empty.textContent = tasks.length === 0 ? EMPTY.all : EMPTY[filter];
  const count = countRemaining(tasks);
  remaining.textContent = `${count} ${count === 1 ? 'task' : 'tasks'} remaining`;
  clearButton.disabled = count === tasks.length;
  for (const button of filterButtons) {
    button.setAttribute('aria-pressed', String(button.dataset.filter === filter));
  }
  if (store.unsaved) storageNote.textContent = NOT_SAVED;
  else storageNote.textContent = store.damaged ? DAMAGED : '';
  if (focused) restoreFocus(focused, lostIds);
}

function shownIds() {
  return [...list.children].map((item) => item.dataset.id);
}

function rememberFocus() {
  const control = document.activeElement;
  const item = control?.closest('#tasks > li');
  if (!item) return null;
  return {
    id: item.dataset.id,
    index: [...list.children].indexOf(item),
    editing: control.closest('.edit-form') !== null,
    action: control.dataset.action,
    selection: control.type === 'text' ? [control.selectionStart, control.selectionEnd] : null,
  };
}

/** If the focused task is gone, moves to the one that took its place, unless it was being edited. */
function restoreFocus(focused, lostIds) {
  const { place, id } = chooseFocus(focused, shownIds(), lostIds);
  if (place === 'notice') return notice.focus();
  if (place === 'new-task') return newTask.focus();
  const { action, selection } = focused;
  const item = [...list.children].find((child) => child.dataset.id === id);
  const control =
    item.querySelector(`[data-action="${action}"]`) ?? item.querySelector('[data-action]');
  control.focus();
  if (id === focused.id && selection && control.type === 'text') {
    control.setSelectionRange(...selection);
  }
}

function focusTask(id, action) {
  const item = [...list.children].find((child) => child.dataset.id === id);
  const control = item?.querySelector(`[data-action="${action}"]`);
  control?.focus();
  return control;
}

function createItem(task) {
  const item = document.createElement('li');
  item.dataset.id = task.id;
  item.classList.toggle('done', task.done);
  item.append(...(drafts.has(task.id) ? [createEditForm(task)] : createView(task)));
  return item;
}

function createView(task) {
  const label = document.createElement('label');
  const checkbox = document.createElement('input');
  checkbox.type = 'checkbox';
  checkbox.checked = task.done;
  checkbox.dataset.action = 'toggle';
  checkbox.addEventListener('change', () => store.setDone(task.id, checkbox.checked));
  const text = document.createElement('span');
  text.className = 'text';
  text.textContent = task.text;
  label.append(checkbox, text);

  const edit = createButton('Edit', 'edit', task);
  edit.addEventListener('click', () => {
    drafts.set(task.id, { text: task.text, before: task.text });
    render();
    focusTask(task.id, 'draft').select();
  });
  const remove = createButton('Delete', 'delete', task);
  remove.addEventListener('click', () => {
    drafts.delete(task.id);
    store.remove(task.id);
  });
  return [label, edit, remove];
}

function createEditForm(task) {
  const form = document.createElement('form');
  form.className = 'edit-form';
  form.autocomplete = 'off';
  const { text, before } = drafts.get(task.id);
  const input = document.createElement('input');
  input.type = 'text';
  input.value = text;
  input.dataset.action = 'draft';
  input.setAttribute('aria-label', `New text for ${task.text}`);
  const save = createButton('Save', 'save', task);
  save.type = 'submit';
  const cancel = createButton('Cancel', 'cancel', task);
  const error = document.createElement('p');
  error.className = 'error';
  error.setAttribute('role', 'alert');
  form.append(input, save, cancel, error);

  const close = () => {
    drafts.delete(task.id);
    render();
    focusTask(task.id, 'edit');
  };
  input.addEventListener('input', () => {
    drafts.set(task.id, { text: input.value, before });
    error.textContent = '';
  });
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (cleanText(input.value) === null) {
      error.textContent = BLANK;
      input.focus();
      return;
    }
    drafts.delete(task.id);
    store.edit(task.id, input.value, before);
    focusTask(task.id, 'edit');
  });
  form.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !event.isComposing) close();
  });
  cancel.addEventListener('click', close);
  return form;
}

function createButton(name, action, task) {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = name;
  button.dataset.action = action;
  button.setAttribute('aria-label', `${name} ${task.text}`);
  return button;
}

addForm.addEventListener('submit', (event) => {
  event.preventDefault();
  const text = newTask.value;
  newTask.focus();
  if (cleanText(text) === null) {
    addError.textContent = BLANK;
    return;
  }
  addError.textContent = '';
  newTask.value = '';
  // A new task would be invisible in the completed list.
  if (filter === 'completed') filter = 'all';
  store.add(text);
});

newTask.addEventListener('input', () => {
  addError.textContent = '';
});

for (const button of filterButtons) {
  button.addEventListener('click', () => {
    filter = button.dataset.filter;
    render();
  });
}

clearButton.addEventListener('click', () => {
  store.clearCompleted();
  newTask.focus();
});

dismissButton.addEventListener('click', () => {
  noticeMessages.replaceChildren();
  notice.hidden = true;
  newTask.focus();
});

// Another tab changed the list.
window.addEventListener('storage', (event) => {
  if (event.key === null || event.key.startsWith(KEY_PREFIX)) store.refresh();
});

// The last chance to save anything that could not be saved before.
window.addEventListener('pagehide', store.refresh);

render();
