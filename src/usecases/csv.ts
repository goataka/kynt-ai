/**
 * 表計算ソフトが数式として読む先頭の文字。日本語の環境では全角も数式になることがある
 * 根拠：OWASP「CSV Injection」 https://community.owasp.org/attacks/CSV_Injection
 */
const formulaStart = /^[=+\-@\t\r\n＝＋－＠]/;

/** 数や時間だけの値。負の時間（-1:30 など）は数式にならないので、そのまま出す */
const plainNumber = /^-?\d+(?:[.:]\d+)*$/;

/** 文字の値が数式として動かないよう、先頭にアポストロフィを付ける */
function neutralizeFormula(text: string) {
  return formulaStart.test(text) && !plainNumber.test(text) ? `'${text}` : text;
}

/** CSVの1つの値。カンマ、引用符、改行を含む時は引用符で囲む */
function csvCell(value: string | number) {
  const text =
    typeof value === "string" ? neutralizeFormula(value) : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

/** 書き出す時に付けたアポストロフィを外し、読み込んだ値を元に戻す */
function restoreFormula(cell: string) {
  return cell.startsWith("'") && formulaStart.test(cell.slice(1))
    ? cell.slice(1)
    : cell;
}

/**
 * 表をCSVにする。表計算ソフトで文字化けしないよう、先頭にBOMを付け、改行はCRLF
 * 暫定：文字コードはUTF-8
 */
export function toCsv(rows: readonly (readonly (string | number)[])[]) {
  const lines = rows.map((cells) => cells.map(csvCell).join(","));
  return `﻿${lines.join("\r\n")}\r\n`;
}

/**
 * CSVを表にする。先頭のBOM、引用符で囲んだ値、CRLFとLFの改行を扱う
 * 空の行は飛ばす。書き出す時に数式を防ぐため付けたアポストロフィは外す
 */
export function parseCsv(text: string): string[][] {
  const source = text.startsWith("\uFEFF") ? text.slice(1) : text;
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < source.length; i += 1) {
    const char = source[i];
    if (quoted) {
      if (char === '"' && source[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else if (char === '"') {
        quoted = false;
      } else {
        cell += char;
      }
    } else if (char === '"') {
      quoted = true;
    } else if (char === ",") {
      row.push(cell);
      cell = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && source[i + 1] === "\n") i += 1;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += char;
    }
  }
  if (cell !== "" || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows
    .filter((cells) => cells.some((value) => value.trim() !== ""))
    .map((cells) => cells.map(restoreFormula));
}
