import fs from 'node:fs';
import path from 'node:path';
import {
  ROOT_DIR,
  QUESTIONS_JSON_PATH,
  validateQuestions,
  validateAll,
} from './validate.mjs';

const CATEGORIES_DIR = path.join(ROOT_DIR, 'data', 'categories');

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

  const dataCheck = validateQuestions(merged);
  console.log(`結合完了: ${files.length} ファイル / 合計 ${dataCheck.total} 問`);
  for (const [cat, count] of dataCheck.categoryCounts.entries()) {
    console.log(`  - ${cat}: ${count} 問`);
  }

  if (dataCheck.errors.length > 0) {
    console.error(`\n問題データ検証エラー: ${dataCheck.errors.length} 件`);
    for (const err of dataCheck.errors) {
      console.error(`  x ${err}`);
    }
    process.exit(1);
  }

  fs.mkdirSync(path.dirname(QUESTIONS_JSON_PATH), { recursive: true });
  fs.writeFileSync(QUESTIONS_JSON_PATH, `${JSON.stringify(merged, null, 2)}\n`, 'utf8');
  console.log(`書き出し完了: ${QUESTIONS_JSON_PATH}`);

  const fullCheck = validateAll(merged);
  if (fullCheck.errors.length > 0) {
    console.error(`\n検証エラー: ${fullCheck.errors.length} 件`);
    for (const err of fullCheck.errors) {
      console.error(`  x ${err}`);
    }
    process.exit(1);
  }

  console.log(
    `アセット検証: OK（HTML / CSS ${fullCheck.cssCount}ファイル / JS ${fullCheck.jsCount}ファイル・構文0エラー・循環依存0・絵文字0・ダイアログ0・外部URL0）`
  );
}

main();
