import fs from 'node:fs';
import path from 'node:path';
import {
  ROOT_DIR,
  QUESTIONS_JSON_PATH,
  INDEX_HTML_PATH,
  validateQuestions,
  validateHtml,
} from './validate.mjs';

const CATEGORIES_DIR = path.join(ROOT_DIR, 'data', 'categories');

function escapeJsonForScript(jsonString) {
  return jsonString
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

function main() {
  if (!fs.existsSync(CATEGORIES_DIR)) {
    console.error(`ERROR: カテゴリディレクトリが見つかりません: ${CATEGORIES_DIR}`);
    process.exit(1);
  }

  const files = fs
    .readdirSync(CATEGORIES_DIR)
    .filter((name) => name.endsWith('.json'))
    .sort((a, b) => a.localeCompare(b, 'en'));

  if (files.length === 0) {
    console.error('ERROR: data/categories/ に JSON ファイルがありません。');
    process.exit(1);
  }

  const merged = [];
  for (const file of files) {
    const filePath = path.join(CATEGORIES_DIR, file);
    const raw = fs.readFileSync(filePath, 'utf8');
    let list;
    try {
      list = JSON.parse(raw);
    } catch (err) {
      console.error(`ERROR: ${file} の JSON パースに失敗しました: ${err.message}`);
      process.exit(1);
    }
    if (!Array.isArray(list)) {
      console.error(`ERROR: ${file} のルート要素が配列ではありません。`);
      process.exit(1);
    }
    for (const item of list) {
      merged.push(item);
    }
  }

  const validation = validateQuestions(merged);
  if (Array.isArray(validation)) {
    for (const e of validation) console.error(`ERROR: ${e}`);
    process.exit(1);
  }

  console.log(`結合完了: ${files.length} ファイル / 合計 ${validation.total} 問`);
  for (const [cat, count] of validation.categoryCounts.entries()) {
    console.log(`  - ${cat}: ${count} 問`);
  }

  if (validation.errors.length > 0) {
    console.error(`\n問題データ検証エラー: ${validation.errors.length} 件`);
    for (const err of validation.errors) {
      console.error(`  x ${err}`);
    }
    process.exit(1);
  }

  fs.mkdirSync(path.dirname(QUESTIONS_JSON_PATH), { recursive: true });
  fs.writeFileSync(QUESTIONS_JSON_PATH, `${JSON.stringify(merged, null, 2)}\n`, 'utf8');
  console.log(`書き出し完了: ${QUESTIONS_JSON_PATH}`);

  if (!fs.existsSync(INDEX_HTML_PATH)) {
    console.log('index.html がまだ存在しないため埋め込みをスキップしました。');
    return;
  }

  const html = fs.readFileSync(INDEX_HTML_PATH, 'utf8');
  const markerRe =
    /(<script\s+id=["']questions-data["']\s+type=["']application\/json["'][^>]*>)[\s\S]*?(<\/script>)/;
  if (!markerRe.test(html)) {
    console.error('ERROR: index.html に <script id="questions-data" type="application/json"> がありません。');
    process.exit(1);
  }

  const safeJson = escapeJsonForScript(JSON.stringify(merged));
  const updatedHtml = html.replace(markerRe, `$1${safeJson}$2`);
  fs.writeFileSync(INDEX_HTML_PATH, updatedHtml, 'utf8');
  console.log(`埋め込み完了: ${INDEX_HTML_PATH} (${Buffer.byteLength(updatedHtml, 'utf8')} bytes)`);

  const htmlErrors = validateHtml(INDEX_HTML_PATH, merged);
  if (htmlErrors.length > 0) {
    console.error(`\nHTML完成品検証エラー: ${htmlErrors.length} 件`);
    for (const err of htmlErrors) {
      console.error(`  x ${err}`);
    }
    process.exit(1);
  }

  console.log('HTML完成品検証: OK（埋め込みJSON一致・全script構文0エラー・絵文字0・ダイアログ0・外部URL0）');
}

main();
