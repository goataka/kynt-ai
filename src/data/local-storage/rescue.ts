import { CollectionName } from "../collection-store";
import { schemaVersion } from "../migrations";
import { storageKey } from "./local-storage-store";

/**
 * 思いがけない不具合で画面を出せない時に、保存したデータをそのまま書き出す形。AC-K20
 * 読めるデータは「JSONで書き出す」と同じ形にするので、直った版でそのまま読み込める
 * JSON として読めないデータは、元の文字のまま unreadable に入れて残す
 */
export type RescueDump = Readonly<{
  format: "kynt-ai-backup";
  schemaVersion: number;
  exportedAt: string;
  collections: Readonly<Record<string, unknown>>;
  unreadable?: Readonly<Record<string, string>>;
}>;

/** 画面やデータの扱いの仕組みを通さず、保存先から直接読む。不具合がその仕組みの中にあっても書き出せるようにする */
export function rescueDump(storage: Storage, exportedAt: Date): RescueDump {
  const collections: Record<string, unknown> = {};
  const unreadable: Record<string, string> = {};
  Object.values(CollectionName).forEach((name) => {
    const json = storage.getItem(storageKey(name));
    if (json === null) {
      collections[name] = [];
      return;
    }
    try {
      collections[name] = JSON.parse(json) as unknown;
    } catch {
      unreadable[name] = json;
    }
  });
  return {
    format: "kynt-ai-backup",
    schemaVersion,
    exportedAt: exportedAt.toISOString(),
    collections,
    ...(Object.keys(unreadable).length > 0 ? { unreadable } : {}),
  };
}
