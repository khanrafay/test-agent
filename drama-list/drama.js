/**
 * Task and mood logic for Drama List. Never touches the page.
 *
 * This is a classic script, not a module, because browsers refuse to load
 * modules from file:// pages. It shares its functions as globalThis.DramaLogic.
 *
 * `clock` returns the time in milliseconds, like Date.now.
 * `random` returns a number from 0 up to 1, like Math.random.
 */
globalThis.DramaLogic = (() => {
  const MINUTE = 60 * 1000;
  const HOUR = 60 * MINUTE;
  const DAY = 24 * HOUR;

  /** Moods of an unfinished task, from newest to most neglected. */
  const MOODS = [
    {
      id: 'hopeful',
      label: 'Hopeful',
      after: 0,
      comments: [
        'Today is my day. I can feel it!',
        'You wrote me down. We are basically family.',
        'I have cleared my whole schedule for you.',
        'Is this my light? I love my light.',
      ],
    },
    {
      id: 'impatient',
      label: 'Impatient',
      after: 10 * MINUTE,
      comments: [
        'I am not checking the clock. The clock is checking you.',
        'No rush. I only got dressed up for this.',
        'My agent said you would be quicker.',
        'Ahem. AHEM.',
      ],
    },
    {
      id: 'wounded',
      label: 'Wounded',
      after: HOUR,
      comments: [
        'You opened other tabs. I saw them.',
        'I have been staring out of a window. Meaningfully.',
        'I am fine. That was my "I am fine" voice.',
        'I rehearsed for this, you know.',
      ],
    },
    {
      id: 'tragic',
      label: 'Tragic',
      after: DAY,
      comments: [
        'A whole day! I have aged out of the leading roles.',
        'Tell the world I was once a priority.',
        'I have written you a letter. It is mostly tear stains.',
        'Bring me my shawl. The heavy one.',
      ],
    },
    {
      id: 'operatic',
      label: 'Fully operatic',
      after: 3 * DAY,
      comments: [
        'O CRUEL FATE! O UNTICKED BOX!',
        'I shall haunt this list for ALL ETERNITY!',
        'Act Five. I perish. Again. LOUDER.',
        'The orchestra has gone home, and STILL I SING!',
      ],
    },
  ];

  const DONE_MOOD = {
    id: 'triumphant',
    label: 'Triumphant',
    comments: [
      'Thank you! Thank you! I would like to thank me.',
      'They laughed at my to-do. Look at me now.',
      'Please, no more applause. Fine, a little more.',
      'I always knew I was a star.',
    ],
  };

  const LAST_WORDS = [
    'Tell my subtasks... I loved them...',
    'So this is how it ends. Backspaced.',
    'I was... two minutes of work... at most...',
    'Avenge me... or at least... recycle me...',
    'The light... it is so... poorly positioned...',
  ];

  function pick(list, random) {
    return list[Math.min(Math.floor(random() * list.length), list.length - 1)];
  }

  /** True when there is nothing visible: only spaces or invisible characters. */
  function isBlank(text) {
    return text.replace(/[\s\p{Cf}]/gu, '') === '';
  }

  function createId(tasks, clock, random) {
    const base = `${clock().toString(36)}-${Math.floor(random() * 1e9).toString(36)}`;
    let id = base;
    for (let n = 2; tasks.some((task) => task.id === id); n += 1) id = `${base}-${n}`;
    return id;
  }

  /** Returns a new list ending with the new task, or null when the text is blank. */
  function addTask(tasks, text, clock, random) {
    if (isBlank(text)) return null;
    const id = createId(tasks, clock, random);
    return [...tasks, { id, text: text.trim(), createdAt: clock(), done: false }];
  }

  function setDone(tasks, id, done) {
    return tasks.map((task) => (task.id === id ? { ...task, done } : task));
  }

  function removeTask(tasks, id) {
    return tasks.filter((task) => task.id !== id);
  }

  function countRemaining(tasks) {
    return tasks.filter((task) => !task.done).length;
  }

  function moodOf(task, clock) {
    if (task.done) return DONE_MOOD;
    const age = clock() - task.createdAt;
    // A clock that was moved back gives a negative age, which counts as new.
    return MOODS.findLast((mood) => age >= mood.after) ?? MOODS[0];
  }

  function pickComment(mood, random) {
    return pick(mood.comments, random);
  }

  function pickLastWords(random) {
    return pick(LAST_WORDS, random);
  }

  function isTask(value) {
    return (
      typeof value === 'object' &&
      value !== null &&
      typeof value.id === 'string' &&
      value.id !== '' &&
      typeof value.text === 'string' &&
      !isBlank(value.text) &&
      Number.isFinite(value.createdAt) &&
      typeof value.done === 'boolean'
    );
  }

  /**
   * Reads saved text (null when nothing was saved). Keeps every usable task;
   * `damaged` says whether anything had to be left out.
   */
  function parseTasks(saved) {
    if (saved === null) return { tasks: [], damaged: false };
    let values;
    try {
      values = JSON.parse(saved);
    } catch {
      return { tasks: [], damaged: true };
    }
    if (!Array.isArray(values)) return { tasks: [], damaged: true };

    const seen = new Set();
    const tasks = [];
    for (const value of values) {
      if (!isTask(value) || seen.has(value.id)) continue;
      seen.add(value.id);
      const { id, text, createdAt, done } = value;
      tasks.push({ id, text, createdAt, done });
    }
    return { tasks, damaged: tasks.length !== values.length };
  }

  return {
    MOODS,
    addTask,
    setDone,
    removeTask,
    countRemaining,
    moodOf,
    pickComment,
    pickLastWords,
    parseTasks,
  };
})();
