import type { EmployeeId } from "../domain/employee";

/** ログイン中の人。タブを閉じるとログアウトする（設計の「認証と権限」） */
export type Session = Readonly<{
  get: () => EmployeeId | undefined;
  set: (employeeId: EmployeeId) => void;
  clear: () => void;
}>;

// 接頭辞は browser-storage.ts の appSessionStorage が付ける。公開版のキーは今まで通り kynt-ai:session
const sessionKey = "session";

export function createStorageSession(storage: Storage): Session {
  return {
    get: () => storage.getItem(sessionKey) ?? undefined,
    set: (employeeId) => storage.setItem(sessionKey, employeeId),
    clear: () => storage.removeItem(sessionKey),
  };
}

export function createMemorySession(): Session {
  let current: EmployeeId | undefined;
  return {
    get: () => current,
    set: (employeeId) => {
      current = employeeId;
    },
    clear: () => {
      current = undefined;
    },
  };
}
