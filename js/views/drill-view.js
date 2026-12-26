import { formatInterval } from '../engine.js';
import { clearChildren, createSvgIcon, formatSec, renderHighlightedText } from '../dom.js';

export function createDrillView({ onAnswer, onNext, onRetryLoad }) {
  const loadingEl = document.getElementById('drill-loading');
  const errorEl = document.getElementById('drill-error');
  const errorTextEl = document.getElementById('drill-error-text');
  const retryLoadBtn = document.getElementById('drill-retry-load-btn');
  const emptyEl = document.getElementById('drill-empty');
  const activeEl = document.getElementById('drill-active');

  const progressTextEl = document.getElementById('drill-progress-text');
  const progressFillEl = document.getElementById('drill-progress-fill');
  const poolInfoEl = document.getElementById('drill-pool-info');

  const timerEl = document.getElementById('drill-timer');
  const timerValEl = document.getElementById('drill-timer-val');
  const timerOverEl = document.getElementById('drill-timer-over');

  const metaTextEl = document.getElementById('question-meta-text');
  const kindBadgeEl = document.getElementById('question-kind-badge');
  const questionTextEl = document.getElementById('question-text');
  const questionSourceEl = document.getElementById('question-source');
  const questionPromptEl = document.getElementById('question-prompt');

  const choicesListEl = document.getElementById('choices-list');
  const feedbackBoxEl = document.getElementById('feedback-box');
  const feedbackVerdictEl = document.getElementById('feedback-verdict');
  const feedbackTimingEl = document.getElementById('feedback-timing');
  const feedbackReasonEl = document.getElementById('feedback-reason');
  const nextBtnEl = document.getElementById('next-question-btn');

  nextBtnEl.addEventListener('click', () => {
    if (onNext) onNext();
  });

  if (retryLoadBtn) {
    retryLoadBtn.addEventListener('click', () => {
      if (onRetryLoad) onRetryLoad();
    });
  }

  function showOnly(target) {
    loadingEl.style.display = target === 'loading' ? 'flex' : 'none';
    errorEl.style.display = target === 'error' ? 'flex' : 'none';
    emptyEl.style.display = target === 'empty' ? 'flex' : 'none';
    activeEl.style.display = target === 'active' ? 'flex' : 'none';
  }

  function renderLoading() {
    showOnly('loading');
  }

  function renderLoadError(message) {
    errorTextEl.textContent = message;
    showOnly('error');
  }

  function renderEmpty() {
    showOnly('empty');
  }

  function updateTimer(ms, thresholdMs) {
    if (timerValEl) timerValEl.textContent = formatSec(ms);
    const isOver = ms > thresholdMs;
    if (timerEl) timerEl.classList.toggle('over', isOver);
    if (timerOverEl) timerOverEl.style.display = isOver ? 'inline' : 'none';
  }

  function renderQuestion(entry, prepared, { index, total, poolLen, isRetryOnly }) {
    showOnly('active');
    feedbackBoxEl.style.display = 'none';
    feedbackBoxEl.className = 'feedback-box';

    const q = entry.question;
    progressTextEl.textContent = `${index + 1} / ${total}`;
    progressFillEl.style.width = `${Math.round((index / total) * 100)}%`;
    poolInfoEl.textContent = isRetryOnly ? '誤答復習' : `対象 ${poolLen}問`;
    metaTextEl.textContent = `${q.category} · ${q.chapter}`;

    kindBadgeEl.className = 'kind-badge';
    if (entry.kind === 'retry') {
      kindBadgeEl.textContent = '再出題';
      kindBadgeEl.classList.add('retry');
    } else if (entry.kind === 'review') {
      kindBadgeEl.textContent = '復習';
      kindBadgeEl.classList.add('review');
    } else {
      kindBadgeEl.textContent = '新規';
    }

    renderHighlightedText(questionTextEl, q.text, q.target, q.targetIndex);
    questionSourceEl.textContent = `出典：${q.source}`;
    questionPromptEl.textContent = q.question;

    clearChildren(choicesListEl);
    for (let i = 0; i < prepared.choices.length; i += 1) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'choice-btn';
      btn.setAttribute('data-choice-idx', String(i));

      const keySpan = document.createElement('span');
      keySpan.className = 'choice-key';
      keySpan.textContent = String(i + 1);

      const labelSpan = document.createElement('span');
      labelSpan.className = 'choice-label';
      labelSpan.textContent = prepared.choices[i];

      const markSpan = document.createElement('span');
      markSpan.className = 'choice-mark';

      btn.appendChild(keySpan);
      btn.appendChild(labelSpan);
      btn.appendChild(markSpan);
      btn.addEventListener('click', () => {
        if (onAnswer) onAnswer(i);
      });
      choicesListEl.appendChild(btn);
    }
  }

  function renderAnswerFeedback({ outcome, elapsedMs, intervalDays, reason }, prepared, chosenIdx, index, total) {
    const isCorrect = chosenIdx === prepared.answerIndex;
    const choiceBtns = choicesListEl.querySelectorAll('.choice-btn');
    for (let i = 0; i < choiceBtns.length; i += 1) {
      const btn = choiceBtns[i];
      btn.disabled = true;
      const mark = btn.querySelector('.choice-mark');
      if (i === prepared.answerIndex) {
        btn.classList.add('is-correct');
        mark.appendChild(createSvgIcon('circle'));
        mark.appendChild(document.createTextNode(' 正解'));
      } else if (i === chosenIdx && !isCorrect) {
        btn.classList.add('is-wrong');
        mark.appendChild(createSvgIcon('cross'));
        mark.appendChild(document.createTextNode(' 選択'));
      } else {
        btn.classList.add('is-dimmed');
      }
    }

    clearChildren(feedbackVerdictEl);
    if (outcome === 'fast_correct') {
      feedbackBoxEl.className = 'feedback-box outcome-fast';
      feedbackVerdictEl.appendChild(createSvgIcon('circle'));
      feedbackVerdictEl.appendChild(document.createTextNode('正解'));
    } else if (outcome === 'slow_correct') {
      feedbackBoxEl.className = 'feedback-box outcome-slow';
      feedbackVerdictEl.appendChild(createSvgIcon('clock'));
      feedbackVerdictEl.appendChild(document.createTextNode('正解（速度超過）'));
    } else {
      feedbackBoxEl.className = 'feedback-box outcome-wrong';
      feedbackVerdictEl.appendChild(createSvgIcon('cross'));
      feedbackVerdictEl.appendChild(document.createTextNode('不正解'));
    }

    feedbackTimingEl.textContent = `${formatSec(elapsedMs)} · 次回：${formatInterval(intervalDays)}`;
    feedbackReasonEl.textContent = reason;
    nextBtnEl.textContent = index + 1 >= total ? '結果を見る' : '次の問題へ';
    feedbackBoxEl.style.display = 'flex';
    progressFillEl.style.width = `${Math.round(((index + 1) / total) * 100)}%`;
  }

  return {
    renderLoading,
    renderLoadError,
    renderEmpty,
    renderQuestion,
    renderAnswerFeedback,
    updateTimer,
  };
}
