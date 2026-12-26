import { computeStats } from '../engine.js';
import { clearChildren, cssVar, formatSec } from '../dom.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

function drawLineChart(svgEl, points, options) {
  clearChildren(svgEl);

  const W = 640;
  const H = 160;
  const padL = 44;
  const padR = 16;
  const padT = 16;
  const padB = 26;
  const innerW = W - padL - padR;
  const innerH = H - padT - padB;

  const gridColor = cssVar('--border', '#DFDDD6');
  const mutedColor = cssVar('--text-muted', '#52525B');
  const lineColor = options.color;

  for (let t = 0; t < options.yTicks.length; t += 1) {
    const val = options.yTicks[t];
    const y = padT + innerH - ((val - options.minY) / (options.maxY - options.minY)) * innerH;
    const line = document.createElementNS(SVG_NS, 'line');
    line.setAttribute('x1', String(padL));
    line.setAttribute('x2', String(W - padR));
    line.setAttribute('y1', y.toFixed(1));
    line.setAttribute('y2', y.toFixed(1));
    line.setAttribute('stroke', gridColor);
    line.setAttribute('stroke-width', '1');
    svgEl.appendChild(line);

    const label = document.createElementNS(SVG_NS, 'text');
    label.setAttribute('x', String(padL - 6));
    label.setAttribute('y', (y + 4).toFixed(1));
    label.setAttribute('text-anchor', 'end');
    label.setAttribute('font-size', '11');
    label.setAttribute('fill', mutedColor);
    label.textContent = options.formatY(val);
    svgEl.appendChild(label);
  }

  if (options.thresholdY !== undefined && options.thresholdY >= options.minY && options.thresholdY <= options.maxY) {
    const ty = padT + innerH - ((options.thresholdY - options.minY) / (options.maxY - options.minY)) * innerH;
    const thLine = document.createElementNS(SVG_NS, 'line');
    thLine.setAttribute('x1', String(padL));
    thLine.setAttribute('x2', String(W - padR));
    thLine.setAttribute('y1', ty.toFixed(1));
    thLine.setAttribute('y2', ty.toFixed(1));
    thLine.setAttribute('stroke', cssVar('--ng', '#B45309'));
    thLine.setAttribute('stroke-width', '1.5');
    thLine.setAttribute('stroke-dasharray', '5 4');
    svgEl.appendChild(thLine);
  }

  if (points.length === 0) return;

  const coords = points.map((pt, idx) => {
    const x = points.length === 1
      ? padL + innerW / 2
      : padL + (idx / (points.length - 1)) * innerW;
    const clamped = Math.max(options.minY, Math.min(options.maxY, pt.y));
    const y = padT + innerH - ((clamped - options.minY) / (options.maxY - options.minY)) * innerH;
    return { x, y, label: pt.label };
  });

  if (coords.length >= 2) {
    const d = coords.map((c, i) => `${i === 0 ? 'M ' : 'L '}${c.x.toFixed(1)} ${c.y.toFixed(1)}`).join(' ');
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', d);
    path.setAttribute('fill', 'none');
    path.setAttribute('stroke', lineColor);
    path.setAttribute('stroke-width', '2.2');
    path.setAttribute('stroke-linejoin', 'round');
    path.setAttribute('stroke-linecap', 'round');
    svgEl.appendChild(path);
  }

  for (let p = 0; p < coords.length; p += 1) {
    const dot = document.createElementNS(SVG_NS, 'circle');
    dot.setAttribute('cx', coords[p].x.toFixed(1));
    dot.setAttribute('cy', coords[p].y.toFixed(1));
    dot.setAttribute('r', '3.5');
    dot.setAttribute('fill', lineColor);
    svgEl.appendChild(dot);

    if (p === 0 || p === coords.length - 1 || (coords.length > 6 && p === Math.floor(coords.length / 2))) {
      const xt = document.createElementNS(SVG_NS, 'text');
      xt.setAttribute('x', coords[p].x.toFixed(1));
      xt.setAttribute('y', String(H - 6));
      xt.setAttribute('text-anchor', 'middle');
      xt.setAttribute('font-size', '10');
      xt.setAttribute('fill', mutedColor);
      xt.textContent = coords[p].label;
      svgEl.appendChild(xt);
    }
  }
}

export function createStatsView() {
  const overallProgressEl = document.getElementById('stats-overall-progress');
  const dueTodayEl = document.getElementById('due-today');
  const dueTomorrowEl = document.getElementById('due-tomorrow');
  const dueWeekEl = document.getElementById('due-week');
  const tbodyEl = document.getElementById('stats-category-tbody');
  const chartSelectEl = document.getElementById('stats-chart-category');
  const chartEmptyEl = document.getElementById('stats-chart-empty');
  const chartAreaEl = document.getElementById('stats-chart-area');
  const chartAccLatestEl = document.getElementById('chart-acc-latest');
  const chartTimeLatestEl = document.getElementById('chart-time-latest');
  const chartAccSvgEl = document.getElementById('chart-acc-svg');
  const chartTimeSvgEl = document.getElementById('chart-time-svg');

  let currentState = null;

  function renderCharts() {
    if (!currentState) return;
    const sel = chartSelectEl.value || '__ALL__';
    let series = [];
    for (let i = 0; i < currentState.history.length; i += 1) {
      const h = currentState.history[i];
      const d = new Date(h.ts);
      const lbl = `${d.getMonth() + 1}/${d.getDate()}`;
      if (sel === '__ALL__') {
        series.push({
          label: lbl,
          acc: (h.correct / h.total) * 100,
          sec: h.avgMs / 1000,
        });
      } else if (h.byCategory && h.byCategory[sel]) {
        const b = h.byCategory[sel];
        series.push({
          label: lbl,
          acc: (b.correct / b.total) * 100,
          sec: b.totalMs / b.total / 1000,
        });
      }
    }

    if (series.length > 20) series = series.slice(series.length - 20);

    if (series.length === 0) {
      chartEmptyEl.style.display = 'block';
      chartAreaEl.style.display = 'none';
      chartEmptyEl.textContent = sel === '__ALL__'
        ? 'まだ完了したセッションがありません。ドリルを1回完了すると推移グラフが表示されます。'
        : `「${sel}」の履歴がまだありません。`;
      return;
    }

    chartEmptyEl.style.display = 'none';
    chartAreaEl.style.display = 'block';

    const latest = series[series.length - 1];
    const thSec = currentState.settings.speedThresholdMs / 1000;
    chartAccLatestEl.textContent = `直近 ${Math.round(latest.acc)}%`;
    chartTimeLatestEl.textContent = `直近 ${latest.sec.toFixed(1)}秒（閾値 ${thSec.toFixed(1)}秒）`;

    drawLineChart(
      chartAccSvgEl,
      series.map((s) => ({ label: s.label, y: s.acc })),
      {
        minY: 0,
        maxY: 100,
        yTicks: [0, 25, 50, 75, 100],
        formatY: (v) => `${v}%`,
        color: cssVar('--ok', '#1E3A5F'),
      }
    );

    let maxDataSec = thSec + 2;
    for (let j = 0; j < series.length; j += 1) {
      if (series[j].sec > maxDataSec) maxDataSec = series[j].sec;
    }
    const maxY = Math.max(6, Math.ceil(maxDataSec / 2) * 2);

    drawLineChart(
      chartTimeSvgEl,
      series.map((s) => ({ label: s.label, y: s.sec })),
      {
        minY: 0,
        maxY,
        yTicks: [0, maxY / 2, maxY],
        formatY: (v) => `${v}秒`,
        thresholdY: thSec,
        color: cssVar('--accent', '#1E3A5F'),
      }
    );
  }

  chartSelectEl.addEventListener('change', renderCharts);

  function render({ questions, state, allCategories }) {
    currentState = state;
    const stats = computeStats(questions, state, Date.now(), allCategories);

    overallProgressEl.textContent =
      `既習 ${stats.learnedCount} / ${stats.totalActive}問 · 除外 ${stats.excludedCount}問`;
    dueTodayEl.textContent = String(stats.dueToday);
    dueTomorrowEl.textContent = String(stats.dueTomorrow);
    dueWeekEl.textContent = String(stats.dueWeek);

    clearChildren(tbodyEl);
    for (let i = 0; i < stats.categoryRows.length; i += 1) {
      const row = stats.categoryRows[i];
      const tr = document.createElement('tr');

      const tdCat = document.createElement('td');
      tdCat.textContent = row.category;

      const tdLearned = document.createElement('td');
      tdLearned.className = 'right';
      tdLearned.textContent = `${row.learnedQuestions}/${row.totalQuestions}`;

      const tdAcc = document.createElement('td');
      tdAcc.className = 'right';
      tdAcc.textContent = row.accuracy === null ? '-' : `${Math.round(row.accuracy * 100)}%`;

      const tdFast = document.createElement('td');
      tdFast.className = 'right';
      tdFast.textContent = row.fastRate === null ? '-' : `${Math.round(row.fastRate * 100)}%`;

      const tdAvg = document.createElement('td');
      tdAvg.className = 'right';
      tdAvg.textContent = row.avgMs === null ? '-' : formatSec(row.avgMs);

      const tdStatus = document.createElement('td');
      const badge = document.createElement('span');
      badge.className = 'status-tag';
      if (row.status === 'mastered') {
        badge.classList.add('good');
        badge.textContent = '○ 定着';
      } else if (row.status === 'weak') {
        badge.classList.add('weak');
        badge.textContent = '△ 強化中';
      } else if (row.status === 'progress') {
        badge.textContent = '学習中';
      } else {
        badge.textContent = '未着手';
      }
      tdStatus.appendChild(badge);

      tr.appendChild(tdCat);
      tr.appendChild(tdLearned);
      tr.appendChild(tdAcc);
      tr.appendChild(tdFast);
      tr.appendChild(tdAvg);
      tr.appendChild(tdStatus);
      tbodyEl.appendChild(tr);
    }

    const prevVal = chartSelectEl.value || '__ALL__';
    clearChildren(chartSelectEl);
    const optAll = document.createElement('option');
    optAll.value = '__ALL__';
    optAll.textContent = '全カテゴリ';
    chartSelectEl.appendChild(optAll);
    for (let j = 0; j < allCategories.length; j += 1) {
      const opt = document.createElement('option');
      opt.value = allCategories[j];
      opt.textContent = allCategories[j];
      chartSelectEl.appendChild(opt);
    }
    chartSelectEl.value = prevVal;
    renderCharts();
  }

  return { render, renderCharts };
}
