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

  it("AC-K78 ログインしたままにすると、タブを閉じて開き直しても続き、ログアウトすると端末からも消える", () => {
    const memoryStorage = () => {
      const values = new Map<string, string>();
      return {
        getItem: (key: string) => values.get(key) ?? null,
        setItem: (key: string, value: string) => values.set(key, value),
        removeItem: (key: string) => values.delete(key),
      } as unknown as Storage;
    };
    const device = memoryStorage();
    const remembered = {
      credentialChangedAt: "2026-12-14T00:00:00.000Z",
      expiresAt: 2000,
      lastActiveAt: 1000,
    };
    createStorageSession(memoryStorage(), device).set("E004", remembered);

    const reopened = createStorageSession(memoryStorage(), device);
    expect(reopened.get()).toBe("E004");
    expect(reopened.remembered()).toEqual(remembered);
    reopened.touch(1500);
    expect(reopened.remembered()?.lastActiveAt).toBe(1500);

    reopened.clear();
    expect(createStorageSession(memoryStorage(), device).get()).toBeUndefined();
  });

  it("AC-K78 選ばずにログインすると、前に端末に残したログインを消す", () => {
    const device = window.localStorage;
    createStorageSession(window.sessionStorage, device).set("E004", {
      credentialChangedAt: "x",
      expiresAt: 2,
      lastActiveAt: 1,
    });

    createStorageSession(window.sessionStorage, device).set("E005");

    expect(
      createStorageSession(window.sessionStorage, device).remembered(),
    ).toBeUndefined();
  });
});
