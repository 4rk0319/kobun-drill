import { clearChildren, formatDuration, formatSec, renderHighlightedText } from '../dom.js';

export function createResultView({ onRetryWrong, onStartNext, onExcludeQuestion }) {
  const headingEl = document.getElementById('result-heading');
  const accuracyEl = document.getElementById('res-accuracy');
  const accuracySubEl = document.getElementById('res-accuracy-sub');
  const avgTimeEl = document.getElementById('res-avg-time');
  const avgSubEl = document.getElementById('res-avg-sub');
  const durationEl = document.getElementById('res-duration');
  const categoryTbodyEl = document.getElementById('res-category-tbody');
  const wrongTabEl = document.getElementById('res-tab-wrong');
  const slowTabEl = document.getElementById('res-tab-slow');
  const reviewEmptyEl = document.getElementById('res-review-empty');
  const reviewListEl = document.getElementById('res-review-list');
  const retryWrongBtnEl = document.getElementById('retry-wrong-btn');
  const startNextBtnEl = document.getElementById('start-next-session-btn');

  let reviewTab = 'wrong';
  let lastSessionResults = [];
  let lastExcludedIds = [];

  wrongTabEl.addEventListener('click', () => {
    reviewTab = 'wrong';
    renderAccordion();
  });

  slowTabEl.addEventListener('click', () => {
    reviewTab = 'slow';
    renderAccordion();
  });

  retryWrongBtnEl.addEventListener('click', () => {
    const wrongIds = lastSessionResults.filter((r) => !r.isCorrect).map((r) => r.questionId);
    if (onRetryWrong) onRetryWrong(wrongIds);
  });

  startNextBtnEl.addEventListener('click', () => {
    if (onStartNext) onStartNext();
  });

  function renderAccordion() {
    wrongTabEl.classList.toggle('active', reviewTab === 'wrong');
    slowTabEl.classList.toggle('active', reviewTab === 'slow');

    const list = reviewTab === 'wrong'
      ? lastSessionResults.filter((r) => !r.isCorrect)
      : lastSessionResults.filter((r) => r.outcome === 'slow_correct');

    clearChildren(reviewListEl);

    if (list.length === 0) {
      reviewEmptyEl.textContent = reviewTab === 'wrong'
        ? '間違えた問題はありません。'
        : '速度閾値を超過した正解はありません。';
      return;
    }
    reviewEmptyEl.textContent = '';

    for (let i = 0; i < list.length; i += 1) {
      const item = list[i];
      const wrap = document.createElement('div');
      wrap.className = 'accordion-item';

      const trig = document.createElement('button');
      trig.type = 'button';
      trig.className = 'accordion-trigger';

      const main = document.createElement('div');
      main.className = 'accordion-head-main';

      const meta = document.createElement('div');
      meta.className = 'accordion-meta';
      meta.textContent = `${item.category} · ${formatSec(item.elapsedMs)}`;

      const title = document.createElement('div');
      title.className = 'accordion-title';
      title.textContent = item.text;

      main.appendChild(meta);
      main.appendChild(title);

      const toggleTxt = document.createElement('span');
      toggleTxt.className = 'muted';
      toggleTxt.style.fontSize = '12px';
      toggleTxt.style.flexShrink = '0';
      toggleTxt.textContent = '詳細';

      trig.appendChild(main);
      trig.appendChild(toggleTxt);
      trig.addEventListener('click', () => {
        const opened = wrap.classList.toggle('open');
        toggleTxt.textContent = opened ? '閉じる' : '詳細';
      });

      const body = document.createElement('div');
      body.className = 'accordion-body';

      const sentence = document.createElement('p');
      sentence.className = 'review-sentence';
      renderHighlightedText(sentence, item.text, item.target, item.targetIndex);

      const kv = document.createElement('div');
      kv.className = 'review-kv';
      const ansYou = document.createElement('span');
      ansYou.textContent = `あなたの回答：${item.chosenLabel}`;
      const ansRight = document.createElement('span');
      ansRight.style.fontWeight = '700';
      ansRight.textContent = `正解：${item.correctLabel}`;
      kv.appendChild(ansYou);
      kv.appendChild(ansRight);

      const reason = document.createElement('div');
      reason.style.fontSize = '13px';
      reason.textContent = item.reason;

      const actions = document.createElement('div');
      actions.className = 'review-actions';

      const isAlreadyExcluded = lastExcludedIds.indexOf(item.questionId) !== -1;
      const exBtn = document.createElement('button');
      exBtn.type = 'button';
      exBtn.className = 'btn btn-sm';
      const confirmBtn = document.createElement('button');
      confirmBtn.type = 'button';
      confirmBtn.className = 'btn btn-sm btn-danger-outline';
      confirmBtn.style.display = 'none';
      confirmBtn.textContent = '除外する';
      const cancelBtn = document.createElement('button');
      cancelBtn.type = 'button';
      cancelBtn.className = 'btn btn-sm';
      cancelBtn.style.display = 'none';
      cancelBtn.textContent = '取消';

      if (isAlreadyExcluded) {
        exBtn.textContent = '除外済み';
        exBtn.disabled = true;
      } else {
        exBtn.textContent = '検収：除外';
        exBtn.addEventListener('click', () => {
          exBtn.style.display = 'none';
          confirmBtn.style.display = 'inline-flex';
          cancelBtn.style.display = 'inline-flex';
        });
        cancelBtn.addEventListener('click', () => {
          exBtn.style.display = 'inline-flex';
          confirmBtn.style.display = 'none';
          cancelBtn.style.display = 'none';
        });
        confirmBtn.addEventListener('click', () => {
          if (onExcludeQuestion) onExcludeQuestion(item.questionId);
          if (lastExcludedIds.indexOf(item.questionId) === -1) {
            lastExcludedIds.push(item.questionId);
          }
          confirmBtn.style.display = 'none';
          cancelBtn.style.display = 'none';
          exBtn.style.display = 'inline-flex';
          exBtn.textContent = '除外済み';
          exBtn.disabled = true;
        });
      }

      actions.appendChild(exBtn);
      actions.appendChild(confirmBtn);
      actions.appendChild(cancelBtn);

      body.appendChild(sentence);
      body.appendChild(kv);
      body.appendChild(reason);
      body.appendChild(actions);

      wrap.appendChild(trig);
      wrap.appendChild(body);
      reviewListEl.appendChild(wrap);
    }
  }

  function render({
    total,
    correct,
    fastCorrect,
    avgMs,
    totalRawMs,
    byCategory,
    sessionResults,
    isRetryOnly,
    settings,
    excludedIds,
  }) {
    lastSessionResults = sessionResults;
    lastExcludedIds = excludedIds.slice();

    const accPct = total > 0 ? Math.round((correct / total) * 100) : 0;
    headingEl.textContent = isRetryOnly ? '誤答復習の結果' : 'セッション結果';
    accuracyEl.textContent = `${accPct}%`;
    accuracySubEl.textContent = `${correct} / ${total}問（速答 ${fastCorrect}問）`;
    avgTimeEl.textContent = formatSec(avgMs);
    const thSec = (settings.speedThresholdMs / 1000).toFixed(1);
    avgSubEl.textContent = `閾値 ${thSec}秒（${avgMs <= settings.speedThresholdMs ? '基準内' : '超過'}）`;
    durationEl.textContent = formatDuration(totalRawMs);

    clearChildren(categoryTbodyEl);
    const cats = Object.keys(byCategory);
    for (let i = 0; i < cats.length; i += 1) {
      const c = cats[i];
      const b = byCategory[c];
      const tr = document.createElement('tr');
      const tdCat = document.createElement('td');
      tdCat.textContent = c;
      const tdRatio = document.createElement('td');
      tdRatio.className = 'right';
      tdRatio.textContent = `${b.correct} / ${b.total}`;
      const tdAcc = document.createElement('td');
      tdAcc.className = 'right';
      tdAcc.textContent = `${Math.round((b.correct / b.total) * 100)}%`;
      const tdTime = document.createElement('td');
      tdTime.className = 'right';
      tdTime.textContent = formatSec(b.totalMs / b.total);
      tr.appendChild(tdCat);
      tr.appendChild(tdRatio);
      tr.appendChild(tdAcc);
      tr.appendChild(tdTime);
      categoryTbodyEl.appendChild(tr);
    }

    const wrongItems = sessionResults.filter((r) => !r.isCorrect);
    const slowItems = sessionResults.filter((r) => r.outcome === 'slow_correct');
    wrongTabEl.textContent = `間違えた問題 (${wrongItems.length})`;
    slowTabEl.textContent = `遅かった問題 (${slowItems.length})`;

    if (wrongItems.length > 0) {
      retryWrongBtnEl.style.display = 'inline-flex';
      retryWrongBtnEl.textContent = `間違えた${wrongItems.length}問を今すぐ復習`;
    } else {
      retryWrongBtnEl.style.display = 'none';
    }

    startNextBtnEl.textContent = `次のセッションを開始（${settings.sessionSize}問）`;
    reviewTab = wrongItems.length > 0 ? 'wrong' : slowItems.length > 0 ? 'slow' : 'wrong';
    renderAccordion();
  }

  return { render };
}
