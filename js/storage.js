import { createEmptyState, validateImportedState } from './engine.js';

export const STORAGE_KEY = 'kobun_drill_state_v1';
export const THEME_KEY = 'kobun_drill_theme_v1';
export const QUESTIONS_CACHE_KEY = 'kobun_drill_questions_cache_v1';

export function loadState(validIds, allCategories, allChapters) {
  const empty = createEmptyState(allCategories, allChapters);
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return empty;
    const checked = validateImportedState(raw, validIds, allCategories, allChapters);
    if (checked.ok) return checked.state;
  } catch {
    return empty;
  }
  return empty;
}

export function saveState(state) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}

export function loadTheme() {
  try {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved === 'light' || saved === 'dark') return saved;
  } catch {
    // ignore storage access errors
  }
  const prefersDark =
    typeof window !== 'undefined' &&
    window.matchMedia &&
    window.matchMedia('(prefers-color-scheme: dark)').matches;
  return prefersDark ? 'dark' : 'light';
}

export function saveTheme(theme) {
  try {
    localStorage.setItem(THEME_KEY, theme);
  } catch {
    // ignore storage access errors
  }
}

export function exportStateJson(state) {
  const d = new Date();
  const pad = (n) => (n < 10 ? `0${n}` : String(n));
  const stamp = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `kobun-drill-backup-${stamp}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function parseImportedFile(file, validIds, allCategories, allChapters) {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => {
      resolve(validateImportedState(String(reader.result || ''), validIds, allCategories, allChapters));
    };
    reader.onerror = () => {
      resolve({ ok: false, error: 'ファイルの読み込みに失敗しました。' });
    };
    reader.readAsText(file, 'utf-8');
  });
}

function readQuestionsCache() {
  try {
    const raw = localStorage.getItem(QUESTIONS_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) && parsed.length > 0 ? parsed : null;
  } catch {
    return null;
  }
}

function writeQuestionsCache(questions) {
  try {
    localStorage.setItem(QUESTIONS_CACHE_KEY, JSON.stringify(questions));
  } catch {
    // ignore quota errors; online fetch still succeeded
  }
}

export async function loadQuestions() {
  const url = new URL('../data/questions.json', import.meta.url);
  try {
    const response = await fetch(url, { cache: 'no-cache' });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    const questions = await response.json();
    if (!Array.isArray(questions) || questions.length === 0) {
      throw new Error('問題データの形式が不正です。');
    }
    writeQuestionsCache(questions);
    return { questions, fromCache: false };
  } catch {
    const cached = readQuestionsCache();
    if (cached) {
      return { questions: cached, fromCache: true };
    }
    throw new Error(
      '問題データ（data/questions.json）を読み込めませんでした。GitHub Pages またはローカル HTTP サーバー経由で開いてください。'
    );
  }
}
