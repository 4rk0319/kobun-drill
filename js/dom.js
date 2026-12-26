import { highlightTargetParts } from './engine.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

export function clearChildren(el) {
  while (el && el.firstChild) {
    el.removeChild(el.firstChild);
  }
}

export function createSvgIcon(kind) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('class', 'icon-svg');
  svg.setAttribute('aria-hidden', 'true');

  if (kind === 'circle') {
    const c = document.createElementNS(SVG_NS, 'circle');
    c.setAttribute('cx', '12');
    c.setAttribute('cy', '12');
    c.setAttribute('r', '8');
    svg.appendChild(c);
  } else if (kind === 'clock') {
    const c = document.createElementNS(SVG_NS, 'circle');
    c.setAttribute('cx', '12');
    c.setAttribute('cy', '12');
    c.setAttribute('r', '8');
    svg.appendChild(c);
    const p = document.createElementNS(SVG_NS, 'path');
    p.setAttribute('d', 'M12 8v4l3 2');
    svg.appendChild(p);
  } else if (kind === 'cross') {
    const l1 = document.createElementNS(SVG_NS, 'line');
    l1.setAttribute('x1', '6');
    l1.setAttribute('y1', '6');
    l1.setAttribute('x2', '18');
    l1.setAttribute('y2', '18');
    svg.appendChild(l1);
    const l2 = document.createElementNS(SVG_NS, 'line');
    l2.setAttribute('x1', '18');
    l2.setAttribute('y1', '6');
    l2.setAttribute('x2', '6');
    l2.setAttribute('y2', '18');
    svg.appendChild(l2);
  }
  return svg;
}

export function renderHighlightedText(container, text, target, targetIndex) {
  clearChildren(container);
  const parts = highlightTargetParts(text, target, targetIndex);
  for (let i = 0; i < parts.length; i += 1) {
    if (parts[i].marked) {
      const mark = document.createElement('mark');
      mark.className = 'target-span';
      mark.textContent = parts[i].text;
      container.appendChild(mark);
    } else {
      container.appendChild(document.createTextNode(parts[i].text));
    }
  }
}

export function formatSec(ms) {
  return `${(ms / 1000).toFixed(1)}秒`;
}

export function formatDuration(ms) {
  const totalSec = Math.round(ms / 1000);
  const min = Math.floor(totalSec / 60);
  const sec = totalSec % 60;
  return `${min}:${sec < 10 ? '0' : ''}${sec}`;
}

export function cssVar(name, fallback) {
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return v || fallback;
}
