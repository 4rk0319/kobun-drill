import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const ROOT_DIR = path.resolve(__dirname, '..');
export const QUESTIONS_JSON_PATH = path.join(ROOT_DIR, 'data', 'questions.json');
export const INDEX_HTML_PATH = path.join(ROOT_DIR, 'index.html');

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

const EMOJI_RE = /\p{Extended_Pictographic}/u;
const NATIVE_DIALOG_RE = /\b(?:alert|confirm|prompt)\s*\(/;
const EXTERNAL_URL_RE = /https?:\/\//i;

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

export function validateQuestions(questions) {
  const errors = [];
  if (!Array.isArray(questions)) {
    return ['questions.json が配列ではありません。'];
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

export function validateHtml(htmlPath, expectedQuestions) {
  const errors = [];
  if (!fs.existsSync(htmlPath)) {
    return [`HTML ファイルが見つかりません: ${htmlPath}`];
  }

  const html = fs.readFileSync(htmlPath, 'utf8');

  if (EMOJI_RE.test(html)) {
    errors.push('index.html に絵文字が含まれています');
  }

  const htmlWithoutSvgNs = html.replace(/http:\/\/www\.w3\.org\/2000\/svg/g, '');
  if (EXTERNAL_URL_RE.test(htmlWithoutSvgNs)) {
    const match = htmlWithoutSvgNs.match(EXTERNAL_URL_RE);
    errors.push(`index.html に外部 URL 参照が含まれています: ${match ? match[0] : 'http/https'}`);
  }

  const dataMatch = html.match(
    /<script\s+id=["']questions-data["']\s+type=["']application\/json["'][^>]*>([\s\S]*?)<\/script>/
  );
  if (!dataMatch) {
    errors.push('index.html に <script id="questions-data" type="application/json"> が見つかりません');
  } else {
    try {
      const embedded = JSON.parse(dataMatch[1]);
      if (!Array.isArray(embedded)) {
        errors.push('index.html 埋め込み問題データが配列ではありません');
      } else if (expectedQuestions && embedded.length !== expectedQuestions.length) {
        errors.push(
          `index.html 埋め込み問題数 (${embedded.length}) が questions.json (${expectedQuestions.length}) と一致しません`
        );
      } else if (expectedQuestions) {
        const embeddedStr = JSON.stringify(embedded);
        const expectedStr = JSON.stringify(expectedQuestions);
        if (embeddedStr !== expectedStr) {
          errors.push('index.html 埋め込み問題データの内容が questions.json と一致しません');
        }
      }
    } catch (err) {
      errors.push(`index.html 埋め込み JSON のパースに失敗しました: ${err.message}`);
    }
  }

  const scriptRe = /<script([^>]*)>([\s\S]*?)<\/script>/gi;
  let scriptIndex = 0;
  let m;
  while ((m = scriptRe.exec(html)) !== null) {
    const attrs = m[1] || '';
    const code = m[2] || '';
    if (/type=["']application\/json["']/i.test(attrs)) {
      continue;
    }
    scriptIndex += 1;
    try {
      new vm.Script(code, { filename: `index.html#script-${scriptIndex}` });
    } catch (err) {
      errors.push(`script #${scriptIndex} 構文エラー: ${err.message}`);
    }
    if (NATIVE_DIALOG_RE.test(code)) {
      errors.push(`script #${scriptIndex} にネイティブダイアログ (alert/confirm/prompt) が含まれています`);
    }
  }

  if (scriptIndex === 0) {
    errors.push('index.html に実行スクリプトがありません');
  }

  return errors;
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

  const result = validateQuestions(questions);
  if (Array.isArray(result)) {
    for (const e of result) console.error(`ERROR: ${e}`);
    process.exit(1);
  }

  const { errors: dataErrors, categoryCounts, total } = result;
  const htmlErrors =
    !onlyData && fs.existsSync(INDEX_HTML_PATH) ? validateHtml(INDEX_HTML_PATH, questions) : [];

  console.log(`問題データ検証: 合計 ${total} 問 / ${ALLOWED_CATEGORIES.length} カテゴリ`);
  for (const [cat, count] of categoryCounts.entries()) {
    console.log(`  - ${cat}: ${count} 問`);
  }

  const allErrors = [...dataErrors, ...htmlErrors];
  if (allErrors.length > 0) {
    console.error(`\n検証エラー: ${allErrors.length} 件`);
    for (const err of allErrors) {
      console.error(`  x ${err}`);
    }
    process.exit(1);
  }

  if (!onlyData && fs.existsSync(INDEX_HTML_PATH)) {
    console.log('HTML完成品検証: OK（埋め込みJSON一致・全script構文0エラー・絵文字0・ダイアログ0・外部URL0）');
  } else {
    console.log('HTML完成品検証: スキップ');
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  runCli();
}
