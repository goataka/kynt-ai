import type { EmployeeId } from "../domain/employee";
import type { RememberedLogin } from "../usecases/auth";

/**
 * ログイン中の人。タブを閉じるとログアウトする（設計の「認証と権限」）
 * 「この端末でログインしたままにする」を選んだ時だけ、番号と期限を端末に残し、タブを閉じても続く（AC-K78）
 */
export type Session = Readonly<{
  get: () => EmployeeId | undefined;
  set: (employeeId: EmployeeId, remembered?: RememberedLogin) => void;
  clear: () => void;
  /** 端末に残したログインの中身。残していない時は無い */
  remembered: () => RememberedLogin | undefined;
  /** 端末に残したログインの、最後に操作した時を進める */
  touch: (now: number) => void;
  /** このタブではまだログインしておらず、端末に残したログインだけがある（タブを開き直した時） */
  resumed: () => boolean;
}>;

// 接頭辞は browser-storage.ts の appSessionStorage と appLocalStorage が付ける。公開版のキーは今まで通り kynt-ai:session
const sessionKey = "session";
const rememberedKey = "remembered-login";

type Stored = RememberedLogin & Readonly<{ employeeId: EmployeeId }>;

function readStored(storage: Storage | undefined): Stored | undefined {
  const text = storage?.getItem(rememberedKey);
  if (!text) return undefined;
  try {
    const value = JSON.parse(text) as Partial<Stored>;
    return typeof value.employeeId === "string" &&
      typeof value.credentialChangedAt === "string" &&
      typeof value.expiresAt === "number" &&
      typeof value.lastActiveAt === "number"
      ? (value as Stored)
      : undefined;
  } catch {
    return undefined;
  }
}

export function createStorageSession(
  storage: Storage,
  persistent?: Storage,
): Session {
  return {
    get: () =>
      storage.getItem(sessionKey) ?? readStored(persistent)?.employeeId,
    set: (employeeId, remembered) => {
      storage.setItem(sessionKey, employeeId);
      if (remembered)
        persistent?.setItem(
          rememberedKey,
          JSON.stringify({ employeeId, ...remembered }),
        );
      else persistent?.removeItem(rememberedKey);
    },
    clear: () => {
      storage.removeItem(sessionKey);
      persistent?.removeItem(rememberedKey);
    },
    remembered: () => {
      const stored = readStored(persistent);
      if (!stored) return undefined;
      return {
        credentialChangedAt: stored.credentialChangedAt,
        expiresAt: stored.expiresAt,
        lastActiveAt: stored.lastActiveAt,
      };
    },
    touch: (now) => {
      const stored = readStored(persistent);
      if (stored)
        persistent?.setItem(
          rememberedKey,
          JSON.stringify({ ...stored, lastActiveAt: now }),
        );
    },
    resumed: () =>
      storage.getItem(sessionKey) === null &&
      readStored(persistent) !== undefined,
  };
}

export function createMemorySession(): Session {
  let current: EmployeeId | undefined;
  let kept: RememberedLogin | undefined;
  return {
    get: () => current,
    set: (employeeId, remembered) => {
      current = employeeId;
      kept = remembered;
    },
    clear: () => {
      current = undefined;
      kept = undefined;
    },
    remembered: () => kept,
    touch: (now) => {
      if (kept) kept = { ...kept, lastActiveAt: now };
    },
    resumed: () => false,
  };
}
