/** Page code for Drama List: shows the tasks and saves every change at once. */
(() => {
  const {
    addTask,
    setDone,
    removeTask,
    countRemaining,
    moodOf,
    pickComment,
    pickLastWords,
    parseTasks,
  } = globalThis.DramaLogic;

  const STORAGE_KEY = 'drama-list.tasks';
  const BOW_MS = 3000;
  const FAINT_MS = 3000;
  const MOOD_CHECK_MS = 30 * 1000;
  const PIECE_COUNT = 18;
  const CONFETTI_COLORS = ['#ffd166', '#ef476f', '#06d6a0', '#4cc9f0', '#f4a6ff'];
  const NOT_SAVED = 'Your browser is not letting this page save. Tasks will be lost when you close it.';
  const DAMAGED = 'Some saved tasks were damaged and could not be brought back.';

  const form = document.getElementById('add-form');
  const input = document.getElementById('task-text');
  const addButton = document.getElementById('add-button');
  const addError = document.getElementById('add-error');
  const storageNote = document.getElementById('storage-note');
  const remaining = document.getElementById('remaining');
  const empty = document.getElementById('empty');
  const list = document.getElementById('tasks');
  const announcer = document.getElementById('announcer');
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

  /** The elements showing each task, by task ID. Fainting tasks are not in here. */
  const views = new Map();
  let tasks = load();

  function load() {
    let saved;
    try {
      saved = window.localStorage.getItem(STORAGE_KEY);
    } catch {
      storageNote.textContent = NOT_SAVED;
      return [];
    }
    const result = parseTasks(saved);
    if (result.damaged) storageNote.textContent = DAMAGED;
    return result.tasks;
  }

  /** Every change goes through here, so it is saved before anything is animated. */
  function update(newTasks) {
    tasks = newTasks;
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(tasks));
      storageNote.textContent = '';
    } catch {
      storageNote.textContent = NOT_SAVED;
    }
    render();
  }

  function element(tag, className, text = '') {
    const node = document.createElement(tag);
    node.className = className;
    node.textContent = text;
    return node;
  }

  function createFace() {
    const face = element('div', 'face');
    face.setAttribute('aria-hidden', 'true');
    for (const part of ['brow left', 'brow right', 'eye left', 'eye right', 'tear', 'mouth']) {
      face.append(element('span', part));
    }
    return face;
  }

  function createView(task) {
    const item = element('li', 'task');
    item.tabIndex = -1;
    const words = element('div', 'words');
    const mood = element('p', 'mood');
    const comment = element('p', 'comment');
    words.append(element('p', 'text', task.text), mood, comment);

    const toggleLabel = element('span', '');
    const toggle = element('button', 'toggle');
    const remove = element('button', 'remove', 'Delete');
    toggle.type = 'button';
    remove.type = 'button';
    toggle.append(toggleLabel, element('span', 'visually-hidden', `: ${task.text}`));
    remove.append(element('span', 'visually-hidden', `: ${task.text}`));
    toggle.addEventListener('click', (event) => {
      if (!isRepeatClick(event)) toggleTask(task.id);
    });
    remove.addEventListener('click', (event) => {
      if (!isRepeatClick(event)) deleteTask(task.id);
    });

    const actions = element('div', 'actions');
    actions.append(toggle, remove);
    item.append(createFace(), words, actions);
    return { item, mood, comment, toggleLabel, moodId: null, bowTimer: 0, pieces: null };
  }

  function render() {
    for (const [id, view] of views) {
      if (!tasks.some((task) => task.id === id)) {
        view.item.remove();
        views.delete(id);
      }
    }
    for (const task of tasks) {
      let view = views.get(task.id);
      if (!view) {
        view = createView(task);
        views.set(task.id, view);
        list.append(view.item);
      }
      const mood = moodOf(task, Date.now);
      // Only a new mood gets a new comment, so the words do not keep changing.
      if (view.moodId !== mood.id) {
        view.moodId = mood.id;
        view.item.dataset.mood = mood.id;
        view.mood.textContent = `Mood: ${mood.label}`;
        view.comment.textContent = pickComment(mood, Math.random);
        view.toggleLabel.textContent = task.done ? 'Undo' : 'Done';
      }
      if (!task.done) stopBow(view);
    }
    remaining.textContent = remainingText();
    empty.hidden = tasks.length > 0;
  }

  function remainingText() {
    const count = countRemaining(tasks);
    return `${count} ${count === 1 ? 'task' : 'tasks'} remaining`;
  }

  /** The second click of a double click must not undo or repeat the first one. */
  function isRepeatClick(event) {
    return event.detail > 1;
  }

  function announce(message) {
    announcer.textContent = `${message} ${remainingText()}.`;
  }

  function toggleTask(id) {
    const { text, done } = tasks.find((task) => task.id === id);
    update(setDone(tasks, id, !done));
    const view = views.get(id);
    if (done) {
      announce(`Back on the list: ${text}.`);
    } else {
      startBow(view);
      announce(`Done: ${text}. It takes a bow. "${view.comment.textContent}"`);
    }
  }

  function startBow(view) {
    stopBow(view);
    view.item.classList.add('bowing');
    if (!reducedMotion.matches) {
      view.pieces = createPieces();
      view.item.append(view.pieces);
    }
    view.bowTimer = setTimeout(() => stopBow(view), BOW_MS);
  }

  function stopBow(view) {
    clearTimeout(view.bowTimer);
    view.item.classList.remove('bowing');
    view.pieces?.remove();
    view.pieces = null;
  }

  function createPieces() {
    const pieces = element('div', 'pieces');
    pieces.setAttribute('aria-hidden', 'true');
    const roses = Math.random() < 0.5;
    for (let n = 0; n < PIECE_COUNT; n += 1) {
      const piece = element('span', roses ? 'rose' : 'confetti', roses ? '\u{1F339}' : '');
      piece.style.left = `${Math.random() * 100}%`;
      piece.style.animationDelay = `${Math.random() * 0.8}s`;
      if (!roses) piece.style.background = CONFETTI_COLORS[n % CONFETTI_COLORS.length];
      pieces.append(piece);
    }
    return pieces;
  }

  function deleteTask(id) {
    const index = tasks.findIndex((task) => task.id === id);
    const { text } = tasks[index];
    const view = views.get(id);
    const lastWords = pickLastWords(Math.random);

    // Take the view out first, so that render leaves it on the page to faint.
    views.delete(id);
    update(removeTask(tasks, id));

    const neighbour = tasks[index] ?? tasks[index - 1];
    if (neighbour) views.get(neighbour.id).item.focus();
    else input.focus();

    stopBow(view);
    view.mood.textContent = 'Last words:';
    view.comment.textContent = lastWords;
    view.item.classList.add('fainting');
    view.item.inert = true;
    setTimeout(() => view.item.remove(), FAINT_MS);
    announce(`Deleted: ${text}. Last words: "${lastWords}"`);
  }

  function showAddError(message) {
    addError.textContent = message;
    input.toggleAttribute('aria-invalid', false);
    if (message) input.setAttribute('aria-invalid', 'true');
  }

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const newTasks = addTask(tasks, input.value, Date.now, Math.random);
    input.focus();
    if (!newTasks) {
      showAddError('A star needs a name! Type a task first.');
      return;
    }
    showAddError('');
    input.value = '';
    update(newTasks);
    announce(`Added: ${newTasks.at(-1).text}.`);
  });

  addButton.addEventListener('click', (event) => {
    if (isRepeatClick(event)) event.preventDefault();
  });

  input.addEventListener('input', () => showAddError(''));

  // Holding Enter down would otherwise press the same button again and again.
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && event.repeat) event.preventDefault();
  });

  // Follow changes made in another tab, so that neither tab overwrites the other.
  window.addEventListener('storage', (event) => {
    if (event.key !== STORAGE_KEY && event.key !== null) return;
    tasks = parseTasks(event.newValue).tasks;
    render();
  });

  setInterval(render, MOOD_CHECK_MS);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) render();
  });

  render();
})();
