import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const ROOT_DIR = path.resolve(__dirname, '..');
export const QUESTIONS_JSON_PATH = path.join(ROOT_DIR, 'data', 'questions.json');
export const INDEX_HTML_PATH = path.join(ROOT_DIR, 'index.html');
export const CSS_DIR = path.join(ROOT_DIR, 'css');
export const JS_DIR = path.join(ROOT_DIR, 'js');

export const ALLOWED_CATEGORIES = [
  '助動詞の意味',
  '助動詞の識別',
  '活用形',
  '活用の種類',
  '助詞の識別',
  '敬語の種類',
  '単語の意味',
  '現代語訳（短）',
  '主語の判定',
];

export const KATSUYO_FORM_CHOICES = [
  '未然形',
  '連用形',
  '終止形',
  '連体形',
  '已然形',
  '命令形',
];

const REQUIRED_CSS_FILES = ['tokens.css', 'base.css', 'views.css'];
const EMOJI_RE = /\p{Extended_Pictographic}/u;
const NATIVE_DIALOG_RE = /\b(?:alert|confirm|prompt)\s*\(/;
const EXTERNAL_URL_RE = /https?:\/\//i;
const IMPORT_RE = /^\s*(?:import|export)\s+(?:[\s\S]*?\s+from\s+)?['"](\.[^'"]+)['"]/gm;

function countOccurrences(text, needle) {
  if (!needle) return 0;
  let count = 0;
  let pos = 0;
  while (true) {
    const idx = text.indexOf(needle, pos);
    if (idx === -1) break;
    count += 1;
    pos = idx + needle.length;
  }
  return count;
}

function collectFilesRecursive(dir, ext) {
  const results = [];
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectFilesRecursive(full, ext));
    } else if (entry.name.endsWith(ext)) {
      results.push(full);
    }
  }
  return results.sort((a, b) => a.localeCompare(b, 'en'));
}

function toRel(filePath) {
  return path.relative(ROOT_DIR, filePath).replace(/\\/g, '/');
}

function hasExternalUrl(content) {
  const stripped = content.replace(/http:\/\/www\.w3\.org\/2000\/svg/g, '');
  const match = stripped.match(EXTERNAL_URL_RE);
  return match ? match[0] : null;
}

export function validateQuestions(questions) {
  const errors = [];
  if (!Array.isArray(questions)) {
    return { errors: ['questions.json が配列ではありません。'], categoryCounts: new Map(), total: 0 };
  }

  if (questions.length < 200) {
    errors.push(`問題数が不足しています: ${questions.length}問（200問以上必須）`);
  }

  const ids = new Set();
  const categoryCounts = new Map();
  for (const cat of ALLOWED_CATEGORIES) {
    categoryCounts.set(cat, 0);
  }

  questions.forEach((item, index) => {
    const label = `[#${index + 1} ${item && item.id ? item.id : 'no-id'}]`;
    if (!item || typeof item !== 'object') {
      errors.push(`${label} オブジェクトではありません`);
      return;
    }

    if (typeof item.id !== 'string' || item.id.trim() === '') {
      errors.push(`${label} id が空です`);
    } else if (ids.has(item.id)) {
      errors.push(`${label} id が重複しています: ${item.id}`);
    } else {
      ids.add(item.id);
    }

    if (!ALLOWED_CATEGORIES.includes(item.category)) {
      errors.push(`${label} 未許可カテゴリです: ${item.category}`);
    } else {
      categoryCounts.set(item.category, categoryCounts.get(item.category) + 1);
    }

    if (typeof item.chapter !== 'string' || item.chapter.trim() === '') {
      errors.push(`${label} chapter が空です`);
    }

    if (typeof item.text !== 'string' || item.text.trim() === '') {
      errors.push(`${label} text が空です`);
    }

    if (typeof item.target !== 'string' || item.target.trim() === '') {
      errors.push(`${label} target が空です`);
    } else if (typeof item.text === 'string') {
      const occ = countOccurrences(item.text, item.target);
      if (occ === 0) {
        errors.push(`${label} target「${item.target}」が text「${item.text}」内に存在しません`);
      } else if (occ >= 2) {
        if (!Number.isInteger(item.targetIndex) || item.targetIndex < 0 || item.targetIndex >= occ) {
          errors.push(
            `${label} target「${item.target}」が ${occ} 回出現しますが、targetIndex が未指定または範囲外です`
          );
        }
      } else if (item.targetIndex !== undefined) {
        if (!Number.isInteger(item.targetIndex) || item.targetIndex !== 0) {
          errors.push(`${label} target の出現が 1 回なのに targetIndex が ${item.targetIndex} です`);
        }
      }
    }

    if (typeof item.question !== 'string' || item.question.trim() === '') {
      errors.push(`${label} question が空です`);
    }

    if (!Array.isArray(item.choices) || item.choices.length < 2 || item.choices.length > 6) {
      errors.push(`${label} choices は長さ 2〜6 の配列である必要があります`);
    } else {
      const seen = new Set();
      for (const ch of item.choices) {
        if (typeof ch !== 'string' || ch.trim() === '') {
          errors.push(`${label} choices に空要素があります`);
        } else if (seen.has(ch)) {
          errors.push(`${label} choices に重複があります: ${ch}`);
        } else {
          seen.add(ch);
        }
      }

      if (item.category === '活用形') {
        const matches =
          item.choices.length === KATSUYO_FORM_CHOICES.length &&
          item.choices.every((c, i) => c === KATSUYO_FORM_CHOICES[i]);
        if (!matches) {
          errors.push(`${label} 活用形カテゴリの choices は6活用形固定順である必要があります`);
        }
      }

      if (!Number.isInteger(item.answer) || item.answer < 0 || item.answer >= item.choices.length) {
        errors.push(`${label} answer が範囲外です: ${item.answer}`);
      }
    }

    if (typeof item.reason !== 'string' || item.reason.trim() === '') {
      errors.push(`${label} reason が空です`);
    } else {
      if (item.reason.includes('\n') || item.reason.includes('\r')) {
        errors.push(`${label} reason に改行が含まれています`);
      }
      if (item.reason.length > 120) {
        errors.push(`${label} reason が120文字を超えています (${item.reason.length}文字)`);
      }
    }

    if (typeof item.source !== 'string' || item.source.trim() === '') {
      errors.push(`${label} source が空です`);
    }

    const serialized = JSON.stringify(item);
    if (EMOJI_RE.test(serialized)) {
      errors.push(`${label} 絵文字が含まれています`);
    }
    if (/削除予定|要修正|再確認|TODO|FIXME/.test(serialized)) {
      errors.push(`${label} 下書きマーカーが含まれています`);
    }
  });

  for (const [cat, count] of categoryCounts.entries()) {
    if (count < 20) {
      errors.push(`カテゴリ「${cat}」の問題数が不足しています: ${count}問（20問以上必須）`);
    }
  }

  return { errors, categoryCounts, total: questions.length };
}

export function validateAssets() {
  const errors = [];

  // 1. index.html
  if (!fs.existsSync(INDEX_HTML_PATH)) {
    errors.push(`HTML ファイルが見つかりません: ${INDEX_HTML_PATH}`);
  } else {
    const html = fs.readFileSync(INDEX_HTML_PATH, 'utf8');
    if (EMOJI_RE.test(html)) {
      errors.push('index.html に絵文字が含まれています');
    }
    const extUrl = hasExternalUrl(html);
    if (extUrl) {
      errors.push(`index.html に外部 URL 参照が含まれています: ${extUrl}`);
    }
    if (/<script[^>]+id=["']questions-data["']/i.test(html)) {
      errors.push('index.html に廃止済みの埋め込み <script id="questions-data"> が残っています');
    }

    for (const cssFile of REQUIRED_CSS_FILES) {
      const pattern = new RegExp(`href=["']\\./css/${cssFile.replace('.', '\\.')}["']`);
      if (!pattern.test(html)) {
        errors.push(`index.html に ./css/${cssFile} の参照がありません`);
      }
    }
    if (!/<script\s+type=["']module["']\s+src=["']\.\/js\/app\.js["']\s*><\/script>/i.test(html)) {
      errors.push('index.html に <script type="module" src="./js/app.js"></script> がありません');
    }

    const scriptRe = /<script([^>]*)>([\s\S]*?)<\/script>/gi;
    let inlineIndex = 0;
    let m;
    while ((m = scriptRe.exec(html)) !== null) {
      const attrs = m[1] || '';
      const code = m[2] || '';
      if (/\bsrc=/i.test(attrs)) continue;
      inlineIndex += 1;
      try {
        new vm.Script(code, { filename: `index.html#inline-${inlineIndex}` });
      } catch (err) {
        errors.push(`index.html inline script #${inlineIndex} 構文エラー: ${err.message}`);
      }
      if (NATIVE_DIALOG_RE.test(code)) {
        errors.push(`index.html inline script #${inlineIndex} にネイティブダイアログが含まれています`);
      }
    }
  }

  // 2. CSS files
  const cssFiles = collectFilesRecursive(CSS_DIR, '.css');
  for (const required of REQUIRED_CSS_FILES) {
    const expectedPath = path.join(CSS_DIR, required);
    if (!fs.existsSync(expectedPath)) {
      errors.push(`必須 CSS ファイルが見つかりません: css/${required}`);
    }
  }
  for (const cssPath of cssFiles) {
    const rel = toRel(cssPath);
    const content = fs.readFileSync(cssPath, 'utf8');
    if (content.trim() === '') {
      errors.push(`${rel} が空です`);
    }
    if (EMOJI_RE.test(content)) {
      errors.push(`${rel} に絵文字が含まれています`);
    }
    const extUrl = hasExternalUrl(content);
    if (extUrl) {
      errors.push(`${rel} に外部 URL 参照が含まれています: ${extUrl}`);
    }
  }

  // 3. JS ES Modules (syntax, relative imports, DAG cycle detection, lint guards)
  const jsFiles = collectFilesRecursive(JS_DIR, '.js');
  if (jsFiles.length === 0) {
    errors.push('js/ に JavaScript ファイルがありません');
  }

  const graph = new Map();
  for (const jsPath of jsFiles) {
    const rel = toRel(jsPath);
    const content = fs.readFileSync(jsPath, 'utf8');

    try {
      execFileSync(process.execPath, ['--check', jsPath], { stdio: 'pipe' });
    } catch (err) {
      const detail = err.stderr ? String(err.stderr).trim() : err.message;
      errors.push(`${rel} 構文エラー: ${detail}`);
    }

    if (EMOJI_RE.test(content)) {
      errors.push(`${rel} に絵文字が含まれています`);
    }
    if (NATIVE_DIALOG_RE.test(content)) {
      errors.push(`${rel} にネイティブダイアログ (alert/confirm/prompt) が含まれています`);
    }
    const extUrl = hasExternalUrl(content);
    if (extUrl) {
      errors.push(`${rel} に外部 URL 参照が含まれています: ${extUrl}`);
    }

    const deps = [];
    IMPORT_RE.lastIndex = 0;
    let match;
    while ((match = IMPORT_RE.exec(content)) !== null) {
      const specifier = match[1];
      const resolved = path.resolve(path.dirname(jsPath), specifier);
      if (!fs.existsSync(resolved)) {
        errors.push(`${rel} の import 先が存在しません: ${specifier}`);
      } else {
        deps.push(toRel(resolved));
      }
    }
    graph.set(rel, deps);
  }

  // Check forbidden views/* cross-imports
  for (const [node, deps] of graph.entries()) {
    if (node.startsWith('js/views/')) {
      for (const dep of deps) {
        if (dep.startsWith('js/views/')) {
          errors.push(`views 間の相互 import が検出されました: ${node} -> ${dep}`);
        }
      }
    }
  }

  // DFS cycle detection
  const visiting = new Set();
  const visited = new Set();
  const reportedCycles = new Set();

  function dfs(node, stack) {
    if (visiting.has(node)) {
      const startIdx = stack.indexOf(node);
      const cycle = [...stack.slice(startIdx), node].join(' -> ');
      if (!reportedCycles.has(cycle)) {
        reportedCycles.add(cycle);
        errors.push(`循環依存を検出しました: ${cycle}`);
      }
      return;
    }
    if (visited.has(node)) return;
    visiting.add(node);
    const deps = graph.get(node) || [];
    for (const dep of deps) {
      dfs(dep, [...stack, node]);
    }
    visiting.delete(node);
    visited.add(node);
  }

  for (const node of graph.keys()) {
    dfs(node, []);
  }

  return { errors, cssCount: cssFiles.length, jsCount: jsFiles.length };
}

export function validateAll(questions) {
  const dataResult = validateQuestions(questions);
  const assetResult = validateAssets();
  return {
    total: dataResult.total,
    categoryCounts: dataResult.categoryCounts,
    cssCount: assetResult.cssCount,
    jsCount: assetResult.jsCount,
    errors: [...dataResult.errors, ...assetResult.errors],
  };
}

function runCli() {
  const onlyData = process.argv.includes('--data-only');
  if (!fs.existsSync(QUESTIONS_JSON_PATH)) {
    console.error(`ERROR: ${QUESTIONS_JSON_PATH} が存在しません。先に build.mjs を実行してください。`);
    process.exit(1);
  }

  let questions;
  try {
    questions = JSON.parse(fs.readFileSync(QUESTIONS_JSON_PATH, 'utf8'));
  } catch (err) {
    console.error(`ERROR: questions.json パース失敗: ${err.message}`);
    process.exit(1);
  }

  if (onlyData) {
    const res = validateQuestions(questions);
    console.log(`問題データ検証: 合計 ${res.total} 問 / ${ALLOWED_CATEGORIES.length} カテゴリ`);
    for (const [cat, count] of res.categoryCounts.entries()) {
      console.log(`  - ${cat}: ${count} 問`);
    }
    if (res.errors.length > 0) {
      console.error(`\n検証エラー: ${res.errors.length} 件`);
      for (const err of res.errors) console.error(`  x ${err}`);
      process.exit(1);
    }
    console.log('アセット検証: スキップ');
    return;
  }

  const res = validateAll(questions);
  console.log(`問題データ検証: 合計 ${res.total} 問 / ${ALLOWED_CATEGORIES.length} カテゴリ`);
  for (const [cat, count] of res.categoryCounts.entries()) {
    console.log(`  - ${cat}: ${count} 問`);
  }

  if (res.errors.length > 0) {
    console.error(`\n検証エラー: ${res.errors.length} 件`);
    for (const err of res.errors) {
      console.error(`  x ${err}`);
    }
    process.exit(1);
  }

  console.log(
    `アセット検証: OK（HTML / CSS ${res.cssCount}ファイル / JS ${res.jsCount}ファイル・構文0エラー・循環依存0・絵文字0・ダイアログ0・外部URL0）`
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  runCli();
}
