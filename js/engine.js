export const DAY_MS = 86400000;
export const RETRY_MS = 10 * 60 * 1000;
export const STAT_TIME_CAP_MS = 60000;
export const MAX_HISTORY = 200;
export const INTERVAL_STAGES = [1, 3, 7, 14, 30, 60];

export const DEFAULT_SETTINGS = Object.freeze({
  sessionSize: 20,
  speedThresholdMs: 5000,
  fixKatsuyoOrder: true,
  enabledCategories: [],
  enabledChapters: [],
});

export function createEmptyState(allCategories, allChapters) {
  return {
    version: 1,
    settings: {
      sessionSize: DEFAULT_SETTINGS.sessionSize,
      speedThresholdMs: DEFAULT_SETTINGS.speedThresholdMs,
      fixKatsuyoOrder: DEFAULT_SETTINGS.fixKatsuyoOrder,
      enabledCategories: allCategories.slice(),
      enabledChapters: allChapters.slice(),
    },
    progress: {},
    history: [],
    excludedIds: [],
  };
}

export function computeNextSrs(prev, isCorrect, elapsedMs, speedThresholdMs, now) {
  const base = prev || {
    attempts: 0,
    correct: 0,
    fastCorrect: 0,
    totalMs: 0,
    lastMs: 0,
    lastOutcome: null,
    stage: 0,
    intervalDays: 0,
    dueAt: 0,
    updatedAt: 0,
  };
  const safeElapsed = Math.max(0, Number.isFinite(elapsedMs) ? Math.round(elapsedMs) : 0);
  const cappedForStats = Math.min(safeElapsed, STAT_TIME_CAP_MS);
  const threshold = Number.isFinite(speedThresholdMs) && speedThresholdMs > 0 ? speedThresholdMs : 5000;

  let outcome;
  let nextStage;
  let nextIntervalDays;
  let nextDueAt;

  if (!isCorrect) {
    outcome = 'wrong';
    nextStage = 0;
    nextIntervalDays = 0;
    nextDueAt = now + RETRY_MS;
  } else if (safeElapsed <= threshold) {
    outcome = 'fast_correct';
    if (base.attempts === 0 || base.intervalDays === 0) {
      nextStage = 0;
      nextIntervalDays = INTERVAL_STAGES[0];
    } else {
      nextStage = Math.min((base.stage || 0) + 1, INTERVAL_STAGES.length - 1);
      nextIntervalDays = INTERVAL_STAGES[nextStage];
    }
    nextDueAt = now + Math.round(nextIntervalDays * DAY_MS);
  } else {
    outcome = 'slow_correct';
    if (base.attempts === 0 || base.intervalDays === 0) {
      nextStage = 0;
      nextIntervalDays = 0.5;
    } else {
      const targetStage = Math.min((base.stage || 0) + 1, INTERVAL_STAGES.length - 1);
      const targetDays = INTERVAL_STAGES[targetStage];
      nextIntervalDays = Number((base.intervalDays + (targetDays - base.intervalDays) / 2).toFixed(2));
      nextStage = nextIntervalDays >= targetDays ? targetStage : (base.stage || 0);
    }
    nextDueAt = now + Math.round(nextIntervalDays * DAY_MS);
  }

  return {
    outcome,
    record: {
      attempts: base.attempts + 1,
      correct: base.correct + (isCorrect ? 1 : 0),
      fastCorrect: (base.fastCorrect || 0) + (outcome === 'fast_correct' ? 1 : 0),
      totalMs: (base.totalMs || 0) + cappedForStats,
      lastMs: safeElapsed,
      lastOutcome: outcome,
      stage: nextStage,
      intervalDays: nextIntervalDays,
      dueAt: nextDueAt,
      updatedAt: now,
    },
  };
}

export function computeCategoryWeights(questions, progress) {
  const tally = {};
  for (let i = 0; i < questions.length; i += 1) {
    const q = questions[i];
    const cat = q.category;
    if (!tally[cat]) tally[cat] = { attempts: 0, correct: 0 };
    const rec = progress[q.id];
    if (rec && rec.attempts > 0) {
      tally[cat].attempts += rec.attempts;
      tally[cat].correct += rec.correct;
    }
  }
  const weights = {};
  const cats = Object.keys(tally);
  for (let j = 0; j < cats.length; j += 1) {
    const c = cats[j];
    const acc = tally[c].attempts >= 3 ? tally[c].correct / tally[c].attempts : 0.75;
    weights[c] = Math.max(0.25, 1.35 - acc);
  }
  return weights;
}

export function getFilteredPool(questions, state) {
  const catSet = {};
  const cats = (state.settings && state.settings.enabledCategories) || [];
  for (let i = 0; i < cats.length; i += 1) catSet[cats[i]] = true;

  const chSet = {};
  const chs = (state.settings && state.settings.enabledChapters) || [];
  for (let j = 0; j < chs.length; j += 1) chSet[chs[j]] = true;

  const exSet = {};
  const exs = state.excludedIds || [];
  for (let k = 0; k < exs.length; k += 1) exSet[exs[k]] = true;

  const pool = [];
  for (let m = 0; m < questions.length; m += 1) {
    const q = questions[m];
    if (catSet[q.category] && chSet[q.chapter] && !exSet[q.id]) {
      pool.push(q);
    }
  }
  return pool;
}

function weightedSampleWithoutReplacement(items, count, weightFn, rng) {
  const rand = rng || Math.random;
  const remaining = items.slice();
  const picked = [];
  const limit = Math.min(count, remaining.length);

  for (let i = 0; i < limit; i += 1) {
    let totalWeight = 0;
    const weights = [];
    for (let j = 0; j < remaining.length; j += 1) {
      const w = Math.max(0.01, weightFn(remaining[j]));
      weights.push(w);
      totalWeight += w;
    }
    const r = rand() * totalWeight;
    let acc = 0;
    let chosenIdx = remaining.length - 1;
    for (let k = 0; k < weights.length; k += 1) {
      acc += weights[k];
      if (r <= acc) {
        chosenIdx = k;
        break;
      }
    }
    picked.push(remaining[chosenIdx]);
    remaining.splice(chosenIdx, 1);
  }
  return picked;
}

export function buildSession(questions, state, now, rng) {
  const pool = getFilteredPool(questions, state);
  if (pool.length === 0) return [];

  const size = Math.max(1, Math.min(pool.length, (state.settings && state.settings.sessionSize) || 20));
  const progress = state.progress || {};

  const dueItems = [];
  const newItems = [];
  const futureItems = [];

  for (let i = 0; i < pool.length; i += 1) {
    const q = pool[i];
    const rec = progress[q.id];
    if (!rec || rec.attempts === 0) {
      newItems.push(q);
    } else if (rec.dueAt <= now) {
      dueItems.push(q);
    } else {
      futureItems.push(q);
    }
  }

  dueItems.sort((a, b) => {
    const ra = progress[a.id];
    const rb = progress[b.id];
    const wa = ra.lastOutcome === 'wrong' ? 0 : 1;
    const wb = rb.lastOutcome === 'wrong' ? 0 : 1;
    if (wa !== wb) return wa - wb;
    return ra.dueAt - rb.dueAt;
  });

  const result = [];
  for (let d = 0; d < dueItems.length && result.length < size; d += 1) {
    const dq = dueItems[d];
    const drec = progress[dq.id];
    result.push({
      question: dq,
      kind: drec && drec.lastOutcome === 'wrong' ? 'retry' : 'review',
    });
  }

  if (result.length < size && newItems.length > 0) {
    const weights = computeCategoryWeights(pool, progress);
    const pickedNew = weightedSampleWithoutReplacement(
      newItems,
      size - result.length,
      (item) => weights[item.category] || 0.6,
      rng
    );
    for (let n = 0; n < pickedNew.length; n += 1) {
      result.push({ question: pickedNew[n], kind: 'new' });
    }
  }

  if (result.length < size && futureItems.length > 0) {
    futureItems.sort((a, b) => progress[a.id].dueAt - progress[b.id].dueAt);
    for (let f = 0; f < futureItems.length && result.length < size; f += 1) {
      result.push({ question: futureItems[f], kind: 'review' });
    }
  }

  return result;
}

export function prepareChoices(question, fixKatsuyoOrder, rng) {
  const rand = rng || Math.random;
  const items = question.choices.map((label, idx) => ({
    label,
    isCorrect: idx === question.answer,
    originalIndex: idx,
  }));

  const shouldKeepOrder = fixKatsuyoOrder && question.category === '活用形';
  if (!shouldKeepOrder) {
    for (let i = items.length - 1; i > 0; i -= 1) {
      const j = Math.floor(rand() * (i + 1));
      const tmp = items[i];
      items[i] = items[j];
      items[j] = tmp;
    }
  }

  let answerIndex = 0;
  const labels = [];
  for (let k = 0; k < items.length; k += 1) {
    labels.push(items[k].label);
    if (items[k].isCorrect) answerIndex = k;
  }
  return { choices: labels, answerIndex };
}

export function highlightTargetParts(text, target, targetIndex) {
  if (!target) return [{ text, marked: false }];
  const wantIdx = Number.isInteger(targetIndex) && targetIndex >= 0 ? targetIndex : 0;
  let pos = 0;
  let foundCount = 0;
  let start = -1;
  while (true) {
    const idx = text.indexOf(target, pos);
    if (idx === -1) break;
    if (foundCount === wantIdx) {
      start = idx;
      break;
    }
    foundCount += 1;
    pos = idx + target.length;
  }
  if (start === -1) return [{ text, marked: false }];
  const parts = [];
  if (start > 0) parts.push({ text: text.slice(0, start), marked: false });
  parts.push({ text: text.slice(start, start + target.length), marked: true });
  if (start + target.length < text.length) {
    parts.push({ text: text.slice(start + target.length), marked: false });
  }
  return parts;
}

export function formatInterval(intervalDays) {
  if (intervalDays === 0) return '10分後に再出題';
  if (intervalDays < 1) {
    return `${Math.round(intervalDays * 24)}時間後`;
  }
  if (Number.isInteger(intervalDays)) {
    return `${intervalDays}日後`;
  }
  return `${intervalDays.toFixed(1).replace(/\.0$/, '')}日後`;
}

export function computeStats(questions, state, now, allCategories) {
  const progress = state.progress || {};
  const exSet = {};
  const exs = state.excludedIds || [];
  for (let e = 0; e < exs.length; e += 1) exSet[exs[e]] = true;

  const activeQuestions = questions.filter((q) => !exSet[q.id]);
  let dueToday = 0;
  let dueTomorrow = 0;
  let dueWeek = 0;
  let learnedCount = 0;

  const tomorrowStart = now + DAY_MS;
  const tomorrowEnd = now + DAY_MS * 2;
  const weekEnd = now + DAY_MS * 7;

  const byCategory = {};
  for (let c = 0; c < allCategories.length; c += 1) {
    byCategory[allCategories[c]] = {
      category: allCategories[c],
      totalQuestions: 0,
      learnedQuestions: 0,
      attempts: 0,
      correct: 0,
      fastCorrect: 0,
      totalMs: 0,
    };
  }

  for (let i = 0; i < activeQuestions.length; i += 1) {
    const q = activeQuestions[i];
    const bucket = byCategory[q.category];
    if (bucket) bucket.totalQuestions += 1;

    const rec = progress[q.id];
    if (rec && rec.attempts > 0) {
      learnedCount += 1;
      if (rec.dueAt <= now) {
        dueToday += 1;
        dueWeek += 1;
      } else if (rec.dueAt <= weekEnd) {
        dueWeek += 1;
        if (rec.dueAt >= tomorrowStart && rec.dueAt <= tomorrowEnd) {
          dueTomorrow += 1;
        }
      }

      if (bucket) {
        bucket.learnedQuestions += 1;
        bucket.attempts += rec.attempts;
        bucket.correct += rec.correct;
        bucket.fastCorrect += rec.fastCorrect || 0;
        bucket.totalMs += rec.totalMs || 0;
      }
    }
  }

  const thresholdMs = (state.settings && state.settings.speedThresholdMs) || 5000;
  const categoryRows = allCategories.map((cat) => {
    const b = byCategory[cat];
    const accuracy = b.attempts > 0 ? b.correct / b.attempts : null;
    const fastRate = b.attempts > 0 ? b.fastCorrect / b.attempts : null;
    const avgMs = b.attempts > 0 ? b.totalMs / b.attempts : null;
    let status = 'unstarted';
    if (b.attempts > 0) {
      status = accuracy >= 0.9 && avgMs <= thresholdMs
        ? 'mastered'
        : accuracy < 0.75
          ? 'weak'
          : 'progress';
    }
    return {
      category: cat,
      totalQuestions: b.totalQuestions,
      learnedQuestions: b.learnedQuestions,
      attempts: b.attempts,
      accuracy,
      fastRate,
      avgMs,
      status,
    };
  });

  return {
    totalActive: activeQuestions.length,
    learnedCount,
    excludedCount: exs.length,
    dueToday,
    dueTomorrow,
    dueWeek,
    categoryRows,
  };
}

export function validateImportedState(rawText, validIdsSet, allCategories, allChapters) {
  let parsed;
  try {
    parsed = typeof rawText === 'string' ? JSON.parse(rawText) : rawText;
  } catch {
    return { ok: false, error: 'JSONの形式が不正です。' };
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, error: 'バックアップデータの形式が不正です。' };
  }
  if (parsed.version !== 1) {
    return { ok: false, error: '未対応のバージョンです（version: 1 のみ対応）。' };
  }

  const catAllow = {};
  for (let c = 0; c < allCategories.length; c += 1) catAllow[allCategories[c]] = true;
  const chAllow = {};
  for (let h = 0; h < allChapters.length; h += 1) chAllow[allChapters[h]] = true;

  const s = parsed.settings && typeof parsed.settings === 'object' ? parsed.settings : {};
  const sessionSize = Number.isInteger(s.sessionSize) ? Math.max(5, Math.min(50, s.sessionSize)) : 20;
  const speedThresholdMs = Number.isFinite(s.speedThresholdMs)
    ? Math.max(1000, Math.min(30000, Math.round(s.speedThresholdMs)))
    : 5000;
  const fixKatsuyoOrder = typeof s.fixKatsuyoOrder === 'boolean' ? s.fixKatsuyoOrder : true;

  let enabledCategories = Array.isArray(s.enabledCategories)
    ? s.enabledCategories.filter((x) => typeof x === 'string' && catAllow[x])
    : allCategories.slice();
  if (enabledCategories.length === 0) enabledCategories = allCategories.slice();

  let enabledChapters = Array.isArray(s.enabledChapters)
    ? s.enabledChapters.filter((x) => typeof x === 'string' && chAllow[x])
    : allChapters.slice();
  if (enabledChapters.length === 0) enabledChapters = allChapters.slice();

  const cleanProgress = {};
  const rawProg = parsed.progress;
  let importedProgressCount = 0;
  if (rawProg && typeof rawProg === 'object' && !Array.isArray(rawProg)) {
    const keys = Object.keys(rawProg);
    for (let i = 0; i < keys.length; i += 1) {
      const id = keys[i];
      if (validIdsSet && !validIdsSet.has(id)) continue;
      const r = rawProg[id];
      if (!r || typeof r !== 'object' || Array.isArray(r)) continue;
      if (!Number.isInteger(r.attempts) || r.attempts < 0) continue;
      if (!Number.isInteger(r.correct) || r.correct < 0 || r.correct > r.attempts) continue;
      cleanProgress[id] = {
        attempts: r.attempts,
        correct: r.correct,
        fastCorrect: Number.isInteger(r.fastCorrect) && r.fastCorrect >= 0 ? Math.min(r.fastCorrect, r.correct) : 0,
        totalMs: Number.isFinite(r.totalMs) && r.totalMs >= 0 ? r.totalMs : 0,
        lastMs: Number.isFinite(r.lastMs) && r.lastMs >= 0 ? r.lastMs : 0,
        lastOutcome:
          r.lastOutcome === 'fast_correct' || r.lastOutcome === 'slow_correct' || r.lastOutcome === 'wrong'
            ? r.lastOutcome
            : null,
        stage: Number.isInteger(r.stage) ? Math.max(0, Math.min(INTERVAL_STAGES.length - 1, r.stage)) : 0,
        intervalDays: Number.isFinite(r.intervalDays) && r.intervalDays >= 0 ? r.intervalDays : 0,
        dueAt: Number.isFinite(r.dueAt) && r.dueAt >= 0 ? r.dueAt : 0,
        updatedAt: Number.isFinite(r.updatedAt) && r.updatedAt >= 0 ? r.updatedAt : 0,
      };
      importedProgressCount += 1;
    }
  }

  let cleanHistory = [];
  if (Array.isArray(parsed.history)) {
    for (let j = 0; j < parsed.history.length; j += 1) {
      const item = parsed.history[j];
      if (!item || typeof item !== 'object') continue;
      if (!Number.isFinite(item.ts) || !Number.isInteger(item.total) || item.total <= 0) continue;
      if (!Number.isInteger(item.correct) || item.correct < 0 || item.correct > item.total) continue;
      const cleanByCat = {};
      if (item.byCategory && typeof item.byCategory === 'object') {
        const bcKeys = Object.keys(item.byCategory);
        for (let k = 0; k < bcKeys.length; k += 1) {
          const catName = bcKeys[k];
          if (!catAllow[catName]) continue;
          const b = item.byCategory[catName];
          if (!b || !Number.isInteger(b.total) || b.total <= 0 || !Number.isInteger(b.correct)) continue;
          cleanByCat[catName] = {
            total: b.total,
            correct: Math.max(0, Math.min(b.total, b.correct)),
            totalMs: Number.isFinite(b.totalMs) && b.totalMs >= 0 ? b.totalMs : 0,
          };
        }
      }
      cleanHistory.push({
        ts: item.ts,
        total: item.total,
        correct: item.correct,
        fastCorrect: Number.isInteger(item.fastCorrect) ? Math.max(0, Math.min(item.correct, item.fastCorrect)) : 0,
        avgMs: Number.isFinite(item.avgMs) && item.avgMs >= 0 ? item.avgMs : 0,
        durationMs: Number.isFinite(item.durationMs) && item.durationMs >= 0 ? item.durationMs : 0,
        byCategory: cleanByCat,
      });
    }
  }
  if (cleanHistory.length > MAX_HISTORY) {
    cleanHistory = cleanHistory.slice(cleanHistory.length - MAX_HISTORY);
  }

  const cleanExcluded = [];
  const seenEx = {};
  if (Array.isArray(parsed.excludedIds)) {
    for (let x = 0; x < parsed.excludedIds.length; x += 1) {
      const eid = parsed.excludedIds[x];
      if (typeof eid !== 'string' || seenEx[eid]) continue;
      if (validIdsSet && !validIdsSet.has(eid)) continue;
      seenEx[eid] = true;
      cleanExcluded.push(eid);
    }
  }

  return {
    ok: true,
    state: {
      version: 1,
      settings: {
        sessionSize,
        speedThresholdMs,
        fixKatsuyoOrder,
        enabledCategories,
        enabledChapters,
      },
      progress: cleanProgress,
      history: cleanHistory,
      excludedIds: cleanExcluded,
    },
    summary: {
      progressCount: importedProgressCount,
      historyCount: cleanHistory.length,
      excludedCount: cleanExcluded.length,
    },
  };
}
