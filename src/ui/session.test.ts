import { createStorageSession } from "./session";

describe("ログインの状態", () => {
  it("AC-J06 タブごとの保存先に置くので、タブを閉じて開き直すとログインし直す", () => {
    const closedTab = window.sessionStorage;
    closedTab.clear();
    createStorageSession(closedTab).set("E004");
    expect(createStorageSession(closedTab).get()).toBe("E004");

    // 開き直したタブは、空の保存先から始まる
    const reopenedTab = new Map<string, string>();
    const storage = {
      getItem: (key: string) => reopenedTab.get(key) ?? null,
      setItem: (key: string, value: string) => reopenedTab.set(key, value),
      removeItem: (key: string) => reopenedTab.delete(key),
    } as unknown as Storage;
    expect(createStorageSession(storage).get()).toBeUndefined();
  });

  it("AC-J06 ログアウトすると、ログインの状態を消す", () => {
    const storage = window.sessionStorage;
    const session = createStorageSession(storage);
    session.set("E004");

    session.clear();

    expect(session.get()).toBeUndefined();
  });
});
