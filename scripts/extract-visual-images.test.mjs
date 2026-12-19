import { describe, expect, it } from "vitest";
import { collectImages, extensionOf } from "./extract-visual-images.mjs";

describe("見た目の点検の画像をログから戻す", () => {
  it("区切った行を順につなぎ、名前ごとのデータに戻す", () => {
    const data = Buffer.from("画像のデータ").toString("base64");
    const log = [
      `2026-12-16T05:00:00.0000000Z VISUAL desktop-punch 0 ${data.slice(0, 4)}`,
      "2026-12-16T05:00:00.0000000Z ほかの行",
      `2026-12-16T05:00:00.0000000Z VISUAL desktop-punch 1 ${data.slice(4)}`,
    ].join("\n");

    const images = collectImages(log);

    expect([...images.keys()]).toEqual(["desktop-punch"]);
    expect(images.get("desktop-punch")?.toString()).toBe("画像のデータ");
  });

  it("同じ名前が2回出たら、後の回を使う", () => {
    const first = Buffer.from("前").toString("base64");
    const second = Buffer.from("後").toString("base64");
    const log = `VISUAL a 0 ${first}\nVISUAL a 0 ${second}`;

    expect(collectImages(log).get("a")?.toString()).toBe("後");
  });

  it("英数字と「-」「_」のほかを含む名前は使わない", () => {
    const data = Buffer.from("画像").toString("base64");
    const log = [
      `VISUAL ../outside 0 ${data}`,
      `VISUAL a/b 0 ${data}`,
      `VISUAL phone_punch-2 0 ${data}`,
    ].join("\n");

    expect([...collectImages(log).keys()]).toEqual(["phone_punch-2"]);
  });

  it("画像の行が無いログからは何も返さない", () => {
    expect(collectImages("ほかの行だけ").size).toBe(0);
  });

  it("データの先頭で、PNG と JPEG を見分ける", () => {
    expect(extensionOf(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d]))).toBe(
      "png",
    );
    expect(extensionOf(Buffer.from([0xff, 0xd8, 0xff, 0xe0]))).toBe("jpg");
  });
});
