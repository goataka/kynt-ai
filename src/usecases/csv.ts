/** CSVの1つの値。カンマ、引用符、改行を含む時は引用符で囲む */
function csvCell(value: string | number) {
  const text = String(value);
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

/**
 * 表をCSVにする。表計算ソフトで文字化けしないよう、先頭にBOMを付け、改行はCRLF
 * 暫定：文字コードはUTF-8
 */
export function toCsv(rows: readonly (readonly (string | number)[])[]) {
  const lines = rows.map((cells) => cells.map(csvCell).join(","));
  return `﻿${lines.join("\r\n")}\r\n`;
}
