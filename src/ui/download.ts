/** 文字列をファイルとして保存させる */
export function downloadText(fileName: string, content: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.click();
  URL.revokeObjectURL(url);
}

export const downloadCsv = (fileName: string, content: string) =>
  downloadText(fileName, content, "text/csv;charset=utf-8");
