/**
 * GitHub の一覧を、最後のページまで読む。1回に読めるのは100件までなので、1ページだけでは、続きにあるものを「無い」と取り違える
 * 使う所の例：リリースPRの先頭のコミットには、公開の基準の道具が動くたびに確かめが付き、100件を超える（不具合の記録 D-095）
 * @param {(path: string) => any} get 1ページを読む関数
 * @param {string} path 「?」より前の場所
 * @param {string} [key] 一覧が入っている項目。確かめの一覧のように、答えが配列でない時に渡す
 */
export function allPages(get, path, key) {
  const all = [];
  for (let page = 1; ; page += 1) {
    const answer = get(`${path}?per_page=100&page=${page}`);
    const items = key ? answer[key] : answer;
    all.push(...items);
    if (items.length < 100) return all;
  }
}
