import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as Engine from '../js/engine.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const QUESTIONS_PATH = path.join(ROOT, 'data', 'questions.json');

const QUESTIONS = JSON.parse(fs.readFileSync(QUESTIONS_PATH, 'utf8'));
const ALL_CATEGORIES = [...new Set(QUESTIONS.map((q) => q.category))];
const ALL_CHAPTERS = [...new Set(QUESTIONS.map((q) => q.chapter))];
const VALID_IDS = new Set(QUESTIONS.map((q) => q.id));

test('computeNextSrs: fast_correct advances stages 1 -> 3 -> 7 -> 14 -> 30 -> 60', () => {
  const now = 1_700_000_000_000;
  let rec = null;
  const expected = [1, 3, 7, 14, 30, 60, 60];
  for (let i = 0; i < expected.length; i += 1) {
    const res = Engine.computeNextSrs(rec, true, 2500, 5000, now);
    assert.equal(res.outcome, 'fast_correct');
    assert.equal(res.record.intervalDays, expected[i]);
    assert.equal(res.record.dueAt, now + expected[i] * Engine.DAY_MS);
    rec = res.record;
  }
});

test('computeNextSrs: slow_correct halves interval growth', () => {
  const now = 1_700_000_000_000;
  const first = Engine.computeNextSrs(null, true, 6500, 5000, now);
  assert.equal(first.outcome, 'slow_correct');
  assert.equal(first.record.intervalDays, 0.5);
  assert.equal(first.record.stage, 0);
  assert.equal(first.record.dueAt, now + 0.5 * Engine.DAY_MS);

  const base1 = { attempts: 1, correct: 1, fastCorrect: 1, totalMs: 2000, lastMs: 2000, lastOutcome: 'fast_correct', stage: 0, intervalDays: 1, dueAt: now, updatedAt: now };
  assert.equal(Engine.computeNextSrs(base1, true, 7000, 5000, now).record.intervalDays, 2);

  const base3 = { ...base1, stage: 1, intervalDays: 3 };
  assert.equal(Engine.computeNextSrs(base3, true, 7000, 5000, now).record.intervalDays, 5);

  const base7 = { ...base1, stage: 2, intervalDays: 7 };
  assert.equal(Engine.computeNextSrs(base7, true, 7000, 5000, now).record.intervalDays, 10.5);

  const base14 = { ...base1, stage: 3, intervalDays: 14 };
  assert.equal(Engine.computeNextSrs(base14, true, 7000, 5000, now).record.intervalDays, 22);
});

test('computeNextSrs: wrong resets interval and schedules 10-minute retry', () => {
  const now = 1_700_000_000_000;
  const prev = { attempts: 4, correct: 4, fastCorrect: 4, totalMs: 8000, lastMs: 2000, lastOutcome: 'fast_correct', stage: 3, intervalDays: 14, dueAt: now, updatedAt: now };
  const res = Engine.computeNextSrs(prev, false, 3000, 5000, now);
  assert.equal(res.outcome, 'wrong');
  assert.equal(res.record.stage, 0);
  assert.equal(res.record.intervalDays, 0);
  assert.equal(res.record.dueAt, now + 10 * 60 * 1000);
  assert.equal(res.record.attempts, 5);
  assert.equal(res.record.correct, 4);
});

test('computeNextSrs: caps elapsedMs at 60000ms for stat totalMs only', () => {
  const now = 1_700_000_000_000;
  const res = Engine.computeNextSrs(null, true, 125000, 5000, now);
  assert.equal(res.outcome, 'slow_correct');
  assert.equal(res.record.lastMs, 125000);
  assert.equal(res.record.totalMs, 60000);
});

test('buildSession: prioritizes overdue wrong items first, then overdue reviews, respecting filters', () => {
  const now = 1_700_000_000_000;
  const state = Engine.createEmptyState(ALL_CATEGORIES, ALL_CHAPTERS);
  state.settings.sessionSize = 6;
  const q1 = QUESTIONS[0];
  const q2 = QUESTIONS[1];
  const q3 = QUESTIONS[2];
  const qEx = QUESTIONS[3];

  state.progress[q1.id] = { attempts: 2, correct: 2, fastCorrect: 2, totalMs: 4000, lastMs: 2000, lastOutcome: 'fast_correct', stage: 0, intervalDays: 1, dueAt: now - 5000, updatedAt: now - 86400000 };
  state.progress[q2.id] = { attempts: 2, correct: 1, fastCorrect: 1, totalMs: 4000, lastMs: 2000, lastOutcome: 'wrong', stage: 0, intervalDays: 0, dueAt: now - 1000, updatedAt: now - 600000 };
  state.progress[q3.id] = { attempts: 1, correct: 1, fastCorrect: 1, totalMs: 2000, lastMs: 2000, lastOutcome: 'fast_correct', stage: 0, intervalDays: 1, dueAt: now - 2000, updatedAt: now - 86400000 };
  state.excludedIds = [qEx.id];

  const session = Engine.buildSession(QUESTIONS, state, now);
  assert.equal(session.length, 6);
  assert.equal(session[0].question.id, q2.id);
  assert.equal(session[0].kind, 'retry');
  assert.equal(session[1].question.id, q1.id);
  assert.equal(session[1].kind, 'review');
  assert.equal(session[2].question.id, q3.id);
  assert.equal(session[2].kind, 'review');
  assert.ok(session.every((s) => s.question.id !== qEx.id));
});

test('buildSession: weak category receives clearly higher share of new questions', () => {
  const now = 1_700_000_000_000;
  const weakCat = '助動詞の識別';
  const strongCat = '助動詞の意味';
  const subset = QUESTIONS.filter((q) => q.category === weakCat || q.category === strongCat);
  const weakQs = subset.filter((q) => q.category === weakCat);
  const strongQs = subset.filter((q) => q.category === strongCat);

  const state = Engine.createEmptyState([weakCat, strongCat], ALL_CHAPTERS);
  state.settings.sessionSize = 10;

  for (let i = 0; i < 5; i += 1) {
    state.progress[weakQs[i].id] = {
      attempts: 5, correct: 2, fastCorrect: 1, totalMs: 20000, lastMs: 4000,
      lastOutcome: 'wrong', stage: 0, intervalDays: 1, dueAt: now + 10 * Engine.DAY_MS, updatedAt: now,
    };
    state.progress[strongQs[i].id] = {
      attempts: 20, correct: 19, fastCorrect: 18, totalMs: 40000, lastMs: 2000,
      lastOutcome: 'fast_correct', stage: 3, intervalDays: 14, dueAt: now + 10 * Engine.DAY_MS, updatedAt: now,
    };
  }

  let seed = 42;
  const rng = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 0x100000000;
  };

  let weakPicked = 0;
  let strongPicked = 0;
  for (let trial = 0; trial < 200; trial += 1) {
    const sess = Engine.buildSession(subset, state, now, rng);
    for (const item of sess) {
      if (item.question.category === weakCat) weakPicked += 1;
      if (item.question.category === strongCat) strongPicked += 1;
    }
  }
  assert.ok(
    weakPicked > strongPicked * 1.6,
    `弱点カテゴリの配分増加が不十分です: weak=${weakPicked}, strong=${strongPicked}`
  );
});

test('prepareChoices: fixes order for 活用形 when enabled, shuffles and preserves answer otherwise', () => {
  const katsuyoQ = QUESTIONS.find((q) => q.category === '活用形');
  assert.ok(katsuyoQ);
  const fixed = Engine.prepareChoices(katsuyoQ, true);
  assert.deepEqual(fixed.choices, ['未然形', '連用形', '終止形', '連体形', '已然形', '命令形']);
  assert.equal(fixed.choices[fixed.answerIndex], katsuyoQ.choices[katsuyoQ.answer]);

  const unfixed = Engine.prepareChoices(katsuyoQ, false, () => 0.1);
  assert.equal(unfixed.choices[unfixed.answerIndex], katsuyoQ.choices[katsuyoQ.answer]);
  assert.notDeepEqual(unfixed.choices, fixed.choices);

  const otherQ = QUESTIONS.find((q) => q.category === '助動詞の意味');
  const shuffled = Engine.prepareChoices(otherQ, true, () => 0.2);
  assert.equal(shuffled.choices.length, otherQ.choices.length);
  assert.equal(shuffled.choices[shuffled.answerIndex], otherQ.choices[otherQ.answer]);
});

test('highlightTargetParts: marks exact occurrence by targetIndex', () => {
  const text = '男もすなる日記といふものを、女もしてみむとてするなり。';
  const parts = Engine.highlightTargetParts(text, 'なり', 0);
  const marked = parts.filter((p) => p.marked);
  assert.equal(marked.length, 1);
  assert.equal(marked[0].text, 'なり');
  assert.equal(parts.map((p) => p.text).join(''), text);
  assert.equal(parts[0].text, '男もすなる日記といふものを、女もしてみむとてする');

  const multi = 'ににに';
  const p2 = Engine.highlightTargetParts(multi, 'に', 1);
  assert.deepEqual(p2, [
    { text: 'に', marked: false },
    { text: 'に', marked: true },
    { text: 'に', marked: false },
  ]);
});

test('computeStats: calculates due buckets and category status accurately', () => {
  const now = 1_700_000_000_000;
  const state = Engine.createEmptyState(ALL_CATEGORIES, ALL_CHAPTERS);
  const masteredQ = QUESTIONS.find((q) => q.category === '助動詞の意味');
  const weakQ = QUESTIONS.find((q) => q.category === '助動詞の識別');
  const excludedQ = QUESTIONS.find((q) => q.category === '活用形');

  state.progress[masteredQ.id] = {
    attempts: 10,
    correct: 9,
    fastCorrect: 9,
    totalMs: 25000,
    lastMs: 2500,
    lastOutcome: 'fast_correct',
    stage: 2,
    intervalDays: 7,
    dueAt: now - 1000,
    updatedAt: now - Engine.DAY_MS,
  };
  state.progress[weakQ.id] = {
    attempts: 4,
    correct: 2,
    fastCorrect: 1,
    totalMs: 24000,
    lastMs: 6000,
    lastOutcome: 'wrong',
    stage: 0,
    intervalDays: 0,
    dueAt: now + Engine.DAY_MS * 1.5,
    updatedAt: now,
  };
  state.excludedIds = [excludedQ.id];

  const stats = Engine.computeStats(QUESTIONS, state, now, ALL_CATEGORIES);
  assert.equal(stats.totalActive, QUESTIONS.length - 1);
  assert.equal(stats.learnedCount, 2);
  assert.equal(stats.excludedCount, 1);
  assert.equal(stats.dueToday, 1);
  assert.equal(stats.dueTomorrow, 1);
  assert.equal(stats.dueWeek, 2);

  const rowMastered = stats.categoryRows.find((r) => r.category === '助動詞の意味');
  const rowWeak = stats.categoryRows.find((r) => r.category === '助動詞の識別');
  const rowUnstarted = stats.categoryRows.find((r) => r.category === '敬語の種類');
  assert.equal(rowMastered.status, 'mastered');
  assert.equal(rowWeak.status, 'weak');
  assert.equal(rowUnstarted.status, 'unstarted');
});

test('validateImportedState: accepts valid backup and rejects invalid or corrupted JSON', () => {
  const sampleId = QUESTIONS[0].id;
  const valid = {
    version: 1,
    settings: {
      sessionSize: 15,
      speedThresholdMs: 4000,
      fixKatsuyoOrder: false,
      enabledCategories: [ALL_CATEGORIES[0]],
      enabledChapters: [ALL_CHAPTERS[0]],
    },
    progress: {
      [sampleId]: {
        attempts: 3, correct: 2, fastCorrect: 1, totalMs: 10000, lastMs: 3000,
        lastOutcome: 'fast_correct', stage: 1, intervalDays: 3, dueAt: 1700000000000, updatedAt: 1700000000000,
      },
      'non-existent-id': { attempts: 1, correct: 1 },
    },
    history: [
      { ts: 1700000000000, total: 10, correct: 8, fastCorrect: 6, avgMs: 3500, durationMs: 35000, byCategory: {} },
    ],
    excludedIds: [QUESTIONS[1].id, 'unknown-id'],
  };

  const okRes = Engine.validateImportedState(JSON.stringify(valid), VALID_IDS, ALL_CATEGORIES, ALL_CHAPTERS);
  assert.equal(okRes.ok, true);
  assert.equal(okRes.state.settings.sessionSize, 15);
  assert.equal(okRes.state.settings.speedThresholdMs, 4000);
  assert.equal(okRes.state.settings.fixKatsuyoOrder, false);
  assert.equal(okRes.summary.progressCount, 1);
  assert.equal(okRes.summary.excludedCount, 1);
  assert.equal(okRes.summary.historyCount, 1);

  assert.equal(Engine.validateImportedState('{broken', VALID_IDS, ALL_CATEGORIES, ALL_CHAPTERS).ok, false);
  assert.equal(Engine.validateImportedState(JSON.stringify({ version: 99 }), VALID_IDS, ALL_CATEGORIES, ALL_CHAPTERS).ok, false);
  assert.equal(Engine.validateImportedState('[]', VALID_IDS, ALL_CATEGORIES, ALL_CHAPTERS).ok, false);
});
