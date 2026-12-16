// @vitest-environment node
import { decide, DecideError, servedRetries } from "./decide.mjs";

const sha = (c) => c.repeat(40);
// release の first-parent の履歴：r3 が先頭、r1 が初回のリリース
const r1 = sha("1");
const r2 = sha("2");
const r3 = sha("3");
// main の first-parent の履歴：m3 が先頭
const m1 = sha("a");
const m2 = sha("b");
const m3 = sha("c");
const outside = sha("f");

/**
 * 決める処理に渡す、外の様子
 * @param {{ release?: boolean, releaseHistory?: string[], served?: Record<string, string | undefined | (string | undefined)[]>, recorded?: string, recordedPreview?: string }} [world]
 */
function depsOf(world = {}) {
  const reads = { "version.txt": 0, "preview/version.txt": 0 };
  const notices = [];
  const deps = {
    releaseExists: async () => world.release ?? true,
    firstParent: async (ref) => {
      if (ref === "origin/main") return [m3, m2, m1];
      // HEAD は動かしたブランチ。main の上なら main の履歴
      if (world.release === false) return [m3, m2, m1];
      return world.releaseHistory ?? [r3, r2, r1];
    },
    readServed: async (path) => {
      const value = world.served?.[path];
      const index = reads[path]++;
      return Array.isArray(value)
        ? value[Math.min(index, value.length - 1)]
        : value;
    },
    recordedSite: async () => world.recorded,
    recordedPreview: async () => world.recordedPreview,
    sleep: async () => {},
    notice: (message) => notices.push(message),
  };
  return { deps, reads, notices };
}

const input = (refName, extra = {}) => ({
  refType: "branch",
  refName,
  headSha: refName === "main" ? m3 : r3,
  rollbackSha: "",
  previewSha: "",
  ...extra,
});

describe("公開する版を決める（NF-07、NF-13）", () => {
  describe("release ブランチが無い間", () => {
    it("main への push で、/ も /preview/ も main の先頭にする", async () => {
      const { deps } = depsOf({
        release: false,
        served: { "preview/version.txt": m2 },
      });
      await expect(decide(input("main"), deps)).resolves.toEqual({
        deploy: true,
        siteSha: m3,
        previewSha: m3,
        previewFallbackSha: m2,
      });
    });

    it("確認用が作れない時の作り直しには、今公開している確認用の版を使う。読めない時と同じ版の時は使わない", async () => {
      const unreadable = depsOf({ release: false });
      expect(
        (await decide(input("main"), unreadable.deps)).previewFallbackSha,
      ).toBe("");
      const same = depsOf({
        release: false,
        served: { "preview/version.txt": m3 },
      });
      expect((await decide(input("main"), same.deps)).previewFallbackSha).toBe(
        "",
      );
      const foreign = depsOf({
        release: false,
        served: { "preview/version.txt": outside },
      });
      expect(
        (await decide(input("main"), foreign.deps)).previewFallbackSha,
      ).toBe("");
    });
  });

  describe("release ブランチがある時", () => {
    it("AC-K27 main の deploy.yml は公開しない", async () => {
      const { deps, notices } = depsOf({ release: true });
      await expect(decide(input("main"), deps)).resolves.toMatchObject({
        deploy: false,
      });
      expect(notices.join()).toMatch(/main からは公開しない/);
    });

    it("main の上での切り戻しと確認用の更新は断る", async () => {
      const { deps } = depsOf({ release: true });
      await expect(
        decide(input("main", { rollbackSha: r2 }), deps),
      ).rejects.toThrow(/release の上で/);
      await expect(
        decide(input("main", { previewSha: m3 }), deps),
      ).rejects.toThrow(/release の上で/);
    });

    it("AC-K27 release への push で、/ は release の先頭、/preview/ は今公開している確認用の版のまま", async () => {
      const { deps } = depsOf({ served: { "preview/version.txt": m2 } });
      await expect(decide(input("release"), deps)).resolves.toEqual({
        deploy: true,
        siteSha: r3,
        previewSha: m2,
        previewFallbackSha: "",
      });
    });

    it("release への push で、/preview/ は前の公開の記録の版を先に使う。配られている版が古いままでも戻さない", async () => {
      const { deps, reads } = depsOf({
        served: { "preview/version.txt": m1 },
        recordedPreview: m2,
      });
      await expect(decide(input("release"), deps)).resolves.toEqual({
        deploy: true,
        siteSha: r3,
        previewSha: m2,
        previewFallbackSha: "",
      });
      expect(reads["preview/version.txt"]).toBe(0);
    });

    it("前の公開の記録が main の版でない時（作れなかったページなど）は、配られている版を読む", async () => {
      const { deps } = depsOf({
        served: { "preview/version.txt": m2 },
        recordedPreview: "unavailable",
      });
      expect((await decide(input("release"), deps)).previewSha).toBe(m2);
    });

    it("確認用の更新の作り直しの版にも、前の公開の記録を先に使う", async () => {
      const { deps } = depsOf({
        served: { "version.txt": r3, "preview/version.txt": m1 },
        recorded: r3,
        recordedPreview: m2,
      });
      expect(
        (await decide(input("release", { previewSha: m3 }), deps))
          .previewFallbackSha,
      ).toBe(m2);
    });

    it("release への push で、確認用の版が読めない時は /preview/ を作れなかったページにする（/ は公開する）", async () => {
      const { deps } = depsOf({ served: { "preview/version.txt": outside } });
      await expect(decide(input("release"), deps)).resolves.toEqual({
        deploy: true,
        siteSha: r3,
        previewSha: "",
        previewFallbackSha: "",
      });
    });

    it("AC-K28 切り戻しは release の first-parent の履歴にある版だけ。/preview/ は今のまま", async () => {
      const { deps } = depsOf({ served: { "preview/version.txt": m3 } });
      await expect(
        decide(input("release", { rollbackSha: r1 }), deps),
      ).resolves.toEqual({
        deploy: true,
        siteSha: r1,
        previewSha: m3,
        previewFallbackSha: "",
      });
      await expect(
        decide(input("release", { rollbackSha: m3 }), deps),
      ).rejects.toThrow(/release の first-parent の履歴に無い/);
      await expect(
        decide(input("release", { rollbackSha: "A".repeat(40) }), deps),
      ).rejects.toThrow(/40文字/);
    });

    it("AC-K27 確認用の更新では、/preview/ を main の版にし、/ は今公開している版のままにする", async () => {
      const { deps } = depsOf({
        served: { "version.txt": r2, "preview/version.txt": m2 },
        recorded: r2,
      });
      await expect(
        decide(input("release", { previewSha: m3 }), deps),
      ).resolves.toEqual({
        deploy: true,
        siteSha: r2,
        previewSha: m3,
        previewFallbackSha: m2,
      });
    });

    it("AC-K27 AC-K28 切り戻しの後に確認用を更新しても、/ は切り戻した版のまま", async () => {
      const { deps } = depsOf({
        served: { "version.txt": r1 },
        recorded: r1,
      });
      expect(
        (await decide(input("release", { previewSha: m3 }), deps)).siteSha,
      ).toBe(r1);
    });

    it("確認用の版は40文字の小文字の16進で、main の first-parent の履歴にあるものだけ", async () => {
      const served = { "version.txt": r3 };
      for (const bad of [
        "c".repeat(39),
        m3.toUpperCase(),
        `${m3}\n`,
        "$(id)",
      ]) {
        await expect(
          decide(
            input("release", { previewSha: bad }),
            depsOf({ served }).deps,
          ),
        ).rejects.toThrow(/40文字/);
      }
      await expect(
        decide(
          input("release", { previewSha: outside }),
          depsOf({ served }).deps,
        ),
      ).rejects.toThrow(/main の first-parent の履歴に無い/);
      // release の版も、main の first-parent に無ければ確認用には出さない
      await expect(
        decide(input("release", { previewSha: r3 }), depsOf({ served }).deps),
      ).rejects.toThrow(/main の first-parent の履歴に無い/);
    });

    it("AC-K27 今の / の版が読めない時と、release の版でない時は、公開しないで止める", async () => {
      await expect(
        decide(input("release", { previewSha: m3 }), depsOf().deps),
      ).rejects.toThrow(/読めない/);
      await expect(
        decide(
          input("release", { previewSha: m3 }),
          depsOf({ served: { "version.txt": outside } }).deps,
        ),
      ).rejects.toThrow(/release の first-parent の履歴に無い/);
      await expect(
        decide(
          input("release", { previewSha: m3 }),
          depsOf({ served: { "version.txt": "<html>" } }).deps,
        ),
      ).rejects.toBeInstanceOf(DecideError);
    });

    it("公開の直後で前の版が配られている間は、前の公開の記録と合うまで待つ", async () => {
      const { deps, reads } = depsOf({
        served: { "version.txt": [r2, r2, r3] },
        recorded: r3,
      });
      expect(
        (await decide(input("release", { previewSha: m3 }), deps)).siteSha,
      ).toBe(r3);
      expect(reads["version.txt"]).toBe(3);
    });

    it("AC-K27 待っても前の公開の記録と合わない時は、/ を前の版に戻さないよう、公開しないで止める", async () => {
      const { deps, reads } = depsOf({
        served: { "version.txt": r2 },
        recorded: r3,
      });
      await expect(
        decide(input("release", { previewSha: m3 }), deps),
      ).rejects.toThrow(/合わない/);
      expect(reads["version.txt"]).toBe(servedRetries);
    });

    it("切り戻しと確認用の更新は一緒に動かさない", async () => {
      await expect(
        decide(
          input("release", { rollbackSha: r1, previewSha: m3 }),
          depsOf().deps,
        ),
      ).rejects.toThrow(/一緒に/);
    });
  });

  // 初回のリリースの時の切り替え（docs/manual/release-procedure.md）
  // release は、main から公開している版 m2 から作る。release の first-parent の履歴は main の m2 までと同じ
  describe("初回の切り替えの直後（release を main の公開中の版から作った時）", () => {
    const releaseHistory = [m2, m1];

    it("AC-K27 release を作った最初の push で、/ は同じ版を公開し直し、/preview/ は今の確認用の版のまま", async () => {
      const { deps } = depsOf({
        releaseHistory,
        served: { "version.txt": m2, "preview/version.txt": m2 },
      });
      await expect(
        decide(input("release", { headSha: m2 }), deps),
      ).resolves.toEqual({
        deploy: true,
        siteSha: m2,
        previewSha: m2,
        previewFallbackSha: "",
      });
    });

    it("AC-K27 作った直後の確認用の更新で、main から公開した / の版をそのまま使う", async () => {
      const { deps } = depsOf({
        releaseHistory,
        served: { "version.txt": m2, "preview/version.txt": m2 },
        recorded: m2,
      });
      await expect(
        decide(input("release", { headSha: m2, previewSha: m3 }), deps),
      ).resolves.toEqual({
        deploy: true,
        siteSha: m2,
        previewSha: m3,
        previewFallbackSha: m2,
      });
    });

    it("AC-K27 作る間に main から新しい版が公開されていたら、確認用の更新は / を変えないよう公開しないで止める", async () => {
      const { deps } = depsOf({
        releaseHistory,
        served: { "version.txt": m3, "preview/version.txt": m3 },
        recorded: m3,
      });
      await expect(
        decide(input("release", { headSha: m2, previewSha: m3 }), deps),
      ).rejects.toThrow(/release の first-parent の履歴に無い/);
    });

    it("AC-K27 作る間に main から新しい版が公開されていても、release への公開は release の先頭に戻す", async () => {
      const { deps } = depsOf({
        releaseHistory,
        served: { "version.txt": m3, "preview/version.txt": m3 },
      });
      expect(
        (await decide(input("release", { headSha: m2 }), deps)).siteSha,
      ).toBe(m2);
    });
  });

  it("ブランチ以外と、main と release 以外のブランチでは公開しない", async () => {
    await expect(
      decide(input("release", { refType: "tag" }), depsOf().deps),
    ).rejects.toThrow(/ブランチの上/);
    await expect(decide(input("feat/x"), depsOf().deps)).rejects.toThrow(
      /release か/,
    );
  });
});
