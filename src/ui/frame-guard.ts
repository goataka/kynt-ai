/**
 * 画面がほかのページの枠（iframe など）の中で開かれているか
 * 公開先の GitHub Pages は X-Frame-Options を出せず、meta の CSP の frame-ancestors も効かないため、
 * 画面の側で確かめて、枠の中では操作の画面を出さない（クリックジャッキングへの備え。IPA「安全なウェブサイトの作り方」1.9、不具合 D-046）
 * 枠の外の窓が読めない（別の場所の）時も、枠の中として扱う
 */
export function isFramed(
  view: Readonly<{ self: unknown; top: unknown }>,
): boolean {
  try {
    return view.top !== view.self;
  } catch {
    return true;
  }
}
