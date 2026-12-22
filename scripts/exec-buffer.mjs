// 外のコマンド（gh、git）の出力を受け取る大きさの上限。
// Node の初めの値（1MB）では、ファイルの多いPRの一覧や差分が入りきらず、
// 確かめが ENOBUFS で落ちる（不具合の記録 D-037）。scripts の execFileSync はどれもこれを渡す
export const execMaxBuffer = 256 * 1024 * 1024;

// execFileSync の呼び出しのうち、maxBuffer を渡していないものの行番号を返す
export function callsWithoutMaxBuffer(source) {
  const lines = [];
  const pattern = /execFileSync\(/g;
  let match;
  while ((match = pattern.exec(source)) !== null) {
    let depth = 0;
    let end = match.index + "execFileSync".length;
    for (; end < source.length; end += 1) {
      if (source[end] === "(") depth += 1;
      if (source[end] === ")") {
        depth -= 1;
        if (depth === 0) break;
      }
    }
    const call = source.slice(match.index, end + 1);
    if (!call.includes("maxBuffer")) {
      lines.push(source.slice(0, match.index).split("\n").length);
    }
  }
  return lines;
}
