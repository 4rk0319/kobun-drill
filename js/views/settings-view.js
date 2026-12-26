import { getFilteredPool } from '../engine.js';
import { exportStateJson, parseImportedFile } from '../storage.js';

function clear(el) {
  while (el && el.firstChild) el.removeChild(el.firstChild);
}

export function createSettingsView({
  onUpdateSettings,
  onRestartSession,
  onImportState,
  onRestoreExcluded,
  onRestoreAllExcluded,
  onResetProgress,
}) {
  const noticeEl = document.getElementById('settings-notice');
  const restartBarEl = document.getElementById('settings-restart-bar');
  const applyRestartBtnEl = document.getElementById('apply-restart-btn');

  const inputSizeEl = document.getElementById('input-session-size');
  const inputSpeedEl = document.getElementById('input-speed-sec');
  const toggleFixKatsuyoEl = document.getElementById('toggle-fix-katsuyo');

  const activePoolSummaryEl = document.getElementById('active-pool-summary');
  const catGridEl = document.getElementById('category-checks');
  const catSelectAllBtnEl = document.getElementById('cat-select-all');
  const catClearAllBtnEl = document.getElementById('cat-clear-all');

  const chapterChipsEl = document.getElementById('chapter-chips');
  const chapterSelectAllBtnEl = document.getElementById('chapter-select-all');
  const chapterClearAllBtnEl = document.getElementById('chapter-clear-all');

  const exportBtnEl = document.getElementById('export-btn');
  const importBtnEl = document.getElementById('import-btn');
  const importFileInputEl = document.getElementById('import-file');

  const resetProgressBtnEl = document.getElementById('reset-progress-btn');
  const resetConfirmBtnEl = document.getElementById('reset-confirm-btn');
  const resetCancelBtnEl = document.getElementById('reset-cancel-btn');

  const excludedEmptyEl = document.getElementById('excluded-empty');
  const excludedListEl = document.getElementById('excluded-list');
  const restoreAllExcludedBtnEl = document.getElementById('restore-all-excluded-btn');

  let pendingResetConfirm = false;
  let ctx = null;

  function showNotice(message, kind) {
    noticeEl.className = `notice ${kind || ''}`;
    noticeEl.textContent = message;
    noticeEl.style.display = 'flex';
  }

  function setResetConfirmUi(showConfirm) {
    pendingResetConfirm = showConfirm;
    resetProgressBtnEl.style.display = showConfirm ? 'none' : 'inline-flex';
    resetConfirmBtnEl.style.display = showConfirm ? 'inline-flex' : 'none';
    resetCancelBtnEl.style.display = showConfirm ? 'inline-flex' : 'none';
  }

  function updateActivePoolSummary() {
    if (!ctx) return;
    const pool = getFilteredPool(ctx.questions, ctx.state);
    activePoolSummaryEl.textContent =
      `現在の出題対象：${pool.length}問（全 ${ctx.questions.length}問中）`;
  }

  function applySessionSize(val) {
    if (!ctx) return;
    const n = parseInt(val, 10);
    if (Number.isNaN(n)) return;
    onUpdateSettings({ sessionSize: Math.max(5, Math.min(50, n)) }, true);
  }

  function applySpeedSec(val) {
    if (!ctx) return;
    const sec = parseFloat(val);
    if (Number.isNaN(sec)) return;
    const clamped = Math.max(1, Math.min(30, Math.round(sec * 2) / 2));
    onUpdateSettings({ speedThresholdMs: Math.round(clamped * 1000) }, false);
  }

  document.querySelectorAll('[data-size-preset]').forEach((btn) => {
    btn.addEventListener('click', () => applySessionSize(btn.getAttribute('data-size-preset')));
  });
  inputSizeEl.addEventListener('change', (ev) => applySessionSize(ev.target.value));

  document.querySelectorAll('[data-speed-preset]').forEach((btn) => {
    btn.addEventListener('click', () => applySpeedSec(btn.getAttribute('data-speed-preset')));
  });
  inputSpeedEl.addEventListener('change', (ev) => applySpeedSec(ev.target.value));

  toggleFixKatsuyoEl.addEventListener('change', (ev) => {
    onUpdateSettings({ fixKatsuyoOrder: Boolean(ev.target.checked) }, false);
  });

  catSelectAllBtnEl.addEventListener('click', () => {
    if (!ctx) return;
    onUpdateSettings({ enabledCategories: ctx.allCategories.slice() }, true);
  });

  catClearAllBtnEl.addEventListener('click', () => {
    if (!ctx) return;
    onUpdateSettings({ enabledCategories: [ctx.allCategories[0]] }, true);
    showNotice('最低1カテゴリを残しました（先頭のみ有効）。', 'ok');
  });

  chapterSelectAllBtnEl.addEventListener('click', () => {
    if (!ctx) return;
    onUpdateSettings({ enabledChapters: ctx.allChapters.slice() }, true);
  });

  chapterClearAllBtnEl.addEventListener('click', () => {
    if (!ctx) return;
    const first = ctx.allChapters.find((ch) =>
      ctx.questions.some(
        (q) =>
          q.chapter === ch &&
          ctx.state.settings.enabledCategories.indexOf(q.category) !== -1 &&
          ctx.state.excludedIds.indexOf(q.id) === -1
      )
    ) || ctx.allChapters[0];
    onUpdateSettings({ enabledChapters: [first] }, true);
    showNotice('出題対象が残るよう1つの章を残しました。', 'ok');
  });

  applyRestartBtnEl.addEventListener('click', () => {
    if (onRestartSession) onRestartSession();
  });

  restoreAllExcludedBtnEl.addEventListener('click', () => {
    if (onRestoreAllExcluded) onRestoreAllExcluded();
    showNotice('除外していた問題をすべて復元しました。', 'ok');
  });

  exportBtnEl.addEventListener('click', () => {
    if (!ctx) return;
    exportStateJson(ctx.state);
    showNotice('バックアップJSONを書き出しました。', 'ok');
  });

  importBtnEl.addEventListener('click', () => {
    importFileInputEl.value = '';
    importFileInputEl.click();
  });

  importFileInputEl.addEventListener('change', async () => {
    if (!ctx) return;
    const file = importFileInputEl.files && importFileInputEl.files[0];
    if (!file) return;
    const res = await parseImportedFile(file, ctx.validIds, ctx.allCategories, ctx.allChapters);
    if (!res.ok) {
      showNotice(`インポート失敗：${res.error}`, 'warn');
      return;
    }
    if (onImportState) onImportState(res.state);
    showNotice(
      `読み込み完了（進捗 ${res.summary.progressCount}件・履歴 ${res.summary.historyCount}件・除外 ${res.summary.excludedCount}件）`,
      'ok'
    );
  });

  resetProgressBtnEl.addEventListener('click', () => setResetConfirmUi(true));
  resetCancelBtnEl.addEventListener('click', () => setResetConfirmUi(false));
  resetConfirmBtnEl.addEventListener('click', () => {
    if (!pendingResetConfirm) return;
    setResetConfirmUi(false);
    if (onResetProgress) onResetProgress();
    showNotice('進捗・履歴・除外リストを初期化しました。', 'ok');
  });

  function render(nextCtx) {
    ctx = nextCtx;
    const { questions, questionMap, state, allCategories, allChapters, settingsDirty } = ctx;

    inputSizeEl.value = String(state.settings.sessionSize);
    document.querySelectorAll('[data-size-preset]').forEach((btn) => {
      const v = parseInt(btn.getAttribute('data-size-preset'), 10);
      btn.classList.toggle('active', v === state.settings.sessionSize);
    });

    const speedSec = state.settings.speedThresholdMs / 1000;
    inputSpeedEl.value = String(speedSec);
    document.querySelectorAll('[data-speed-preset]').forEach((btn) => {
      const sv = parseFloat(btn.getAttribute('data-speed-preset'));
      btn.classList.toggle('active', Math.abs(sv - speedSec) < 0.01);
    });

    toggleFixKatsuyoEl.checked = Boolean(state.settings.fixKatsuyoOrder);

    const catCounts = {};
    for (let q = 0; q < questions.length; q += 1) {
      const item = questions[q];
      if (state.excludedIds.indexOf(item.id) !== -1) continue;
      catCounts[item.category] = (catCounts[item.category] || 0) + 1;
    }

    clear(catGridEl);
    allCategories.forEach((cat) => {
      const lbl = document.createElement('label');
      lbl.className = 'check-item';
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = state.settings.enabledCategories.indexOf(cat) !== -1;
      cb.addEventListener('change', () => {
        const next = state.settings.enabledCategories.slice();
        const idx = next.indexOf(cat);
        if (cb.checked && idx === -1) next.push(cat);
        if (!cb.checked && idx !== -1) next.splice(idx, 1);
        if (next.length === 0) {
          cb.checked = true;
          showNotice('最低1つのカテゴリを有効にする必要があります。', 'warn');
          return;
        }
        const candidateState = { ...state, settings: { ...state.settings, enabledCategories: next } };
        if (getFilteredPool(questions, candidateState).length === 0) {
          cb.checked = true;
          showNotice('出題対象が0問になるため変更できません。', 'warn');
          return;
        }
        onUpdateSettings({ enabledCategories: next }, true);
      });
      const nameSpan = document.createElement('span');
      nameSpan.textContent = cat;
      const countSpan = document.createElement('span');
      countSpan.className = 'check-count';
      countSpan.textContent = `${catCounts[cat] || 0}問`;
      lbl.appendChild(cb);
      lbl.appendChild(nameSpan);
      lbl.appendChild(countSpan);
      catGridEl.appendChild(lbl);
    });

    clear(chapterChipsEl);
    allChapters.forEach((ch) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'chip-btn';
      btn.classList.toggle('active', state.settings.enabledChapters.indexOf(ch) !== -1);
      btn.textContent = ch;
      btn.addEventListener('click', () => {
        const next = state.settings.enabledChapters.slice();
        const idx = next.indexOf(ch);
        if (idx === -1) next.push(ch);
        else next.splice(idx, 1);
        if (next.length === 0) {
          showNotice('最低1つの章・範囲を有効にする必要があります。', 'warn');
          return;
        }
        const candidateState = { ...state, settings: { ...state.settings, enabledChapters: next } };
        if (getFilteredPool(questions, candidateState).length === 0) {
          showNotice('この選択では出題対象が0問になるため変更できません。', 'warn');
          return;
        }
        onUpdateSettings({ enabledChapters: next }, true);
      });
      chapterChipsEl.appendChild(btn);
    });

    updateActivePoolSummary();

    clear(excludedListEl);
    if (state.excludedIds.length === 0) {
      excludedEmptyEl.style.display = 'block';
      restoreAllExcludedBtnEl.style.display = 'none';
    } else {
      excludedEmptyEl.style.display = 'none';
      restoreAllExcludedBtnEl.style.display = 'inline-flex';
      state.excludedIds.forEach((id) => {
        const qItem = questionMap[id];
        const row = document.createElement('div');
        row.className = 'excluded-row';
        const span = document.createElement('span');
        span.textContent = qItem ? `${qItem.category}：${qItem.text.slice(0, 26)}` : id;
        const rBtn = document.createElement('button');
        rBtn.type = 'button';
        rBtn.className = 'btn btn-sm';
        rBtn.textContent = '復元';
        rBtn.addEventListener('click', () => {
          if (onRestoreExcluded) onRestoreExcluded(id);
        });
        row.appendChild(span);
        row.appendChild(rBtn);
        excludedListEl.appendChild(row);
      });
    }

    restartBarEl.style.display = settingsDirty ? 'flex' : 'none';
    setResetConfirmUi(false);
  }

  return { render, showNotice };
}
