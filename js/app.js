import {
  MAX_HISTORY,
  STAT_TIME_CAP_MS,
  buildSession,
  computeNextSrs,
  createEmptyState,
  getFilteredPool,
  prepareChoices,
} from './engine.js';
import { loadQuestions, loadState, loadTheme, saveState, saveTheme } from './storage.js';
import { createQuestionTimer } from './timer.js';
import { createDrillView } from './views/drill-view.js';
import { createResultView } from './views/result-view.js';
import { createStatsView } from './views/stats-view.js';
import { createSettingsView } from './views/settings-view.js';

let questions = [];
let questionMap = {};
let validIds = new Set();
let allCategories = [];
let allChapters = [];
let state = createEmptyState([], []);

let currentView = 'drill';
let session = [];
let sessionIndex = 0;
let sessionResults = [];
let sessionIsRetryOnly = false;
let currentPrepared = null;
let answeredCurrent = false;
let settingsDirty = false;
let dataLoaded = false;

const themeToggleBtn = document.getElementById('theme-toggle');
const themeLabelEl = document.getElementById('theme-label');

const timer = createQuestionTimer({
  onTick: (ms) => {
    drillView.updateTimer(ms, state.settings.speedThresholdMs);
  },
  shouldResume: () => dataLoaded && !answeredCurrent && currentView === 'drill' && session.length > 0,
});

function persistState() {
  if (!saveState(state)) {
    settingsView.showNotice('ブラウザの保存領域への書き込みに失敗しました。', 'warn');
  }
}

function applyTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  if (themeLabelEl) themeLabelEl.textContent = theme === 'dark' ? '暗' : '明';
  saveTheme(theme);
  if (currentView === 'stats' && dataLoaded) {
    statsView.renderCharts();
  }
}

function renderSettingsPanel() {
  settingsView.render({
    questions,
    questionMap,
    validIds,
    state,
    allCategories,
    allChapters,
    settingsDirty,
  });
}

function switchView(viewName) {
  if (viewName !== 'drill') {
    timer.pause();
  }
  currentView = viewName;

  const sections = ['drill', 'result', 'stats', 'settings'];
  for (let i = 0; i < sections.length; i += 1) {
    const sec = document.getElementById(`view-${sections[i]}`);
    if (sec) sec.classList.toggle('active', sections[i] === viewName);
  }

  document.querySelectorAll('.nav-tab').forEach((tab) => {
    const target = tab.getAttribute('data-view-target');
    tab.classList.toggle('active', target === viewName || (viewName === 'result' && target === 'drill'));
  });

  if (!dataLoaded) return;

  if (viewName === 'drill') {
    if (session.length === 0 && getFilteredPool(questions, state).length > 0) {
      startNewSession();
    } else {
      timer.resume();
    }
  } else if (viewName === 'stats') {
    statsView.render({ questions, state, allCategories });
  } else if (viewName === 'settings') {
    renderSettingsPanel();
  }
}

function startNewSession(customItems, isRetry) {
  settingsDirty = false;
  sessionIsRetryOnly = Boolean(isRetry);
  session = Array.isArray(customItems) ? customItems : buildSession(questions, state, Date.now());
  sessionIndex = 0;
  sessionResults = [];
  renderCurrentQuestion();
}

function renderCurrentQuestion() {
  if (session.length === 0) {
    timer.pause();
    drillView.renderEmpty();
    return;
  }

  answeredCurrent = false;
  const entry = session[sessionIndex];
  currentPrepared = prepareChoices(entry.question, state.settings.fixKatsuyoOrder);
  const poolLen = getFilteredPool(questions, state).length;

  drillView.renderQuestion(entry, currentPrepared, {
    index: sessionIndex,
    total: session.length,
    poolLen,
    isRetryOnly: sessionIsRetryOnly,
  });
  timer.reset();
}

function submitAnswer(chosenIdx) {
  if (!dataLoaded || answeredCurrent || !currentPrepared || session.length === 0) return;
  if (chosenIdx < 0 || chosenIdx >= currentPrepared.choices.length) return;

  answeredCurrent = true;
  timer.pause();
  const elapsedMs = timer.getElapsedMs();
  drillView.updateTimer(elapsedMs, state.settings.speedThresholdMs);

  const entry = session[sessionIndex];
  const q = entry.question;
  const isCorrect = chosenIdx === currentPrepared.answerIndex;
  const srsResult = computeNextSrs(
    state.progress[q.id],
    isCorrect,
    elapsedMs,
    state.settings.speedThresholdMs,
    Date.now()
  );

  state.progress[q.id] = srsResult.record;
  persistState();

  sessionResults.push({
    questionId: q.id,
    category: q.category,
    chapter: q.chapter,
    text: q.text,
    target: q.target,
    targetIndex: q.targetIndex,
    question: q.question,
    reason: q.reason,
    source: q.source,
    chosenLabel: currentPrepared.choices[chosenIdx],
    correctLabel: currentPrepared.choices[currentPrepared.answerIndex],
    isCorrect,
    outcome: srsResult.outcome,
    elapsedMs,
    intervalDays: srsResult.record.intervalDays,
  });

  drillView.renderAnswerFeedback(
    {
      outcome: srsResult.outcome,
      elapsedMs,
      intervalDays: srsResult.record.intervalDays,
      reason: q.reason,
    },
    currentPrepared,
    chosenIdx,
    sessionIndex,
    session.length
  );
}

function finishSession() {
  timer.pause();
  const total = sessionResults.length;
  let correct = 0;
  let fastCorrect = 0;
  let totalCappedMs = 0;
  let totalRawMs = 0;
  const byCategory = {};

  for (let i = 0; i < sessionResults.length; i += 1) {
    const r = sessionResults[i];
    const capped = Math.min(r.elapsedMs, STAT_TIME_CAP_MS);
    totalCappedMs += capped;
    totalRawMs += r.elapsedMs;
    if (r.isCorrect) correct += 1;
    if (r.outcome === 'fast_correct') fastCorrect += 1;
    if (!byCategory[r.category]) {
      byCategory[r.category] = { total: 0, correct: 0, totalMs: 0 };
    }
    byCategory[r.category].total += 1;
    if (r.isCorrect) byCategory[r.category].correct += 1;
    byCategory[r.category].totalMs += capped;
  }

  const avgMs = total > 0 ? totalCappedMs / total : 0;
  if (!sessionIsRetryOnly && total > 0) {
    state.history.push({
      ts: Date.now(),
      total,
      correct,
      fastCorrect,
      avgMs: Math.round(avgMs),
      durationMs: Math.round(totalRawMs),
      byCategory,
    });
    if (state.history.length > MAX_HISTORY) {
      state.history = state.history.slice(state.history.length - MAX_HISTORY);
    }
    persistState();
  }

  resultView.render({
    total,
    correct,
    fastCorrect,
    avgMs,
    totalRawMs,
    byCategory,
    sessionResults,
    isRetryOnly: sessionIsRetryOnly,
    settings: state.settings,
    excludedIds: state.excludedIds,
  });
  switchView('result');
}

function advanceSession() {
  if (!answeredCurrent) return;
  if (sessionIndex + 1 >= session.length) {
    finishSession();
  } else {
    sessionIndex += 1;
    renderCurrentQuestion();
  }
}

const drillView = createDrillView({
  onAnswer: submitAnswer,
  onNext: advanceSession,
  onRetryLoad: bootstrap,
});

const resultView = createResultView({
  onRetryWrong: (wrongIds) => {
    const items = [];
    for (let i = 0; i < wrongIds.length; i += 1) {
      const q = questionMap[wrongIds[i]];
      if (q && state.excludedIds.indexOf(q.id) === -1) {
        items.push({ question: q, kind: 'retry' });
      }
    }
    startNewSession(items, true);
    switchView('drill');
  },
  onStartNext: () => {
    startNewSession(null, false);
    switchView('drill');
  },
  onExcludeQuestion: (id) => {
    if (state.excludedIds.indexOf(id) === -1) {
      state.excludedIds.push(id);
      persistState();
    }
  },
});

const statsView = createStatsView();

const settingsView = createSettingsView({
  onUpdateSettings: (patch, markDirty) => {
    state.settings = { ...state.settings, ...patch };
    persistState();
    if (markDirty) settingsDirty = true;
    renderSettingsPanel();
  },
  onRestartSession: () => {
    startNewSession(null, false);
    switchView('drill');
  },
  onImportState: (nextState) => {
    state = nextState;
    persistState();
    startNewSession(null, false);
    renderSettingsPanel();
  },
  onRestoreExcluded: (id) => {
    state.excludedIds = state.excludedIds.filter((x) => x !== id);
    persistState();
    settingsDirty = true;
    renderSettingsPanel();
  },
  onRestoreAllExcluded: () => {
    state.excludedIds = [];
    persistState();
    settingsDirty = true;
    renderSettingsPanel();
  },
  onResetProgress: () => {
    const keptSettings = state.settings;
    state = createEmptyState(allCategories, allChapters);
    state.settings = keptSettings;
    persistState();
    startNewSession(null, false);
    renderSettingsPanel();
  },
});

function indexQuestions(list) {
  questions = list;
  questionMap = {};
  validIds = new Set();
  allCategories = [];
  allChapters = [];
  const catSeen = {};
  const chSeen = {};

  for (let i = 0; i < questions.length; i += 1) {
    const q = questions[i];
    questionMap[q.id] = q;
    validIds.add(q.id);
    if (!catSeen[q.category]) {
      catSeen[q.category] = true;
      allCategories.push(q.category);
    }
    if (!chSeen[q.chapter]) {
      chSeen[q.chapter] = true;
      allChapters.push(q.chapter);
    }
  }
  allChapters.sort((a, b) => a.localeCompare(b, 'ja'));
}

async function bootstrap() {
  drillView.renderLoading();
  try {
    const { questions: loaded } = await loadQuestions();
    indexQuestions(loaded);
    state = loadState(validIds, allCategories, allChapters);
    dataLoaded = true;
    startNewSession(null, false);
    if (currentView === 'stats') statsView.render({ questions, state, allCategories });
    if (currentView === 'settings') renderSettingsPanel();
  } catch (err) {
    dataLoaded = false;
    drillView.renderLoadError(err && err.message ? err.message : '問題データの読み込みに失敗しました。');
  }
}

applyTheme(document.documentElement.getAttribute('data-theme') || loadTheme());
themeToggleBtn.addEventListener('click', () => {
  const cur = document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
  applyTheme(cur === 'dark' ? 'light' : 'dark');
});

document.addEventListener('click', (ev) => {
  const target = ev.target.closest('[data-view-target]');
  if (!target) return;
  const v = target.getAttribute('data-view-target');
  if (v) switchView(v);
});

document.addEventListener('keydown', (ev) => {
  const tag = ev.target && ev.target.tagName ? ev.target.tagName.toLowerCase() : '';
  if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
  if (ev.ctrlKey || ev.altKey || ev.metaKey) return;

  if (ev.key === 'Escape' && (currentView === 'stats' || currentView === 'settings')) {
    ev.preventDefault();
    switchView('drill');
    return;
  }

  if (!dataLoaded || currentView !== 'drill' || session.length === 0) return;

  if (!answeredCurrent && /^[1-6]$/.test(ev.key)) {
    const idx = parseInt(ev.key, 10) - 1;
    if (currentPrepared && idx < currentPrepared.choices.length) {
      ev.preventDefault();
      submitAnswer(idx);
    }
    return;
  }

  if (answeredCurrent && (ev.key === 'Enter' || ev.key === ' ')) {
    ev.preventDefault();
    advanceSession();
  }
});

bootstrap();
