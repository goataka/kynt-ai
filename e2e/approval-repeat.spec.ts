import { expect, test, type Locator, type Page } from "@playwright/test";
import { login, openTab, openWithTestData, switchUser } from "./helpers";
import { pressRepeatedly, sizes, wide, type Scene } from "./press-repeatedly";

/*
 * 守る条件（不具合 D-091、AC-K104、AC-G27）
 * 1. 承認の画面と、締めと出力の画面で、同じ所を何度続けて押しても、判断されるのは、初めに確かめた分だけ
 * 2. 画面の幅と高さ（ページが画面に収まり、送れない時も）、押す所、押す間、残りの件数、ほかの確かめの欄が開いているかによらない
 * 3. 確かめを開くボタンや「やめる」を続けて押しても、判断されることは無い
 * 4. 確かめの欄は、いつも画面に1つだけ開く
 * 5. キーボードで Enter を続けて押しても、絞りを変えても同じ
 * 6. 月の確定をまとめて承認する時は、確かめに並べた月だけが承認され、知らせのある月は入らない（AC-G28）
 *
 * 画面の大きさ、押す所、間を増やして確かめる時は、REPEAT_WIDE=1 を付けて動かす
 */
const requestCards = (page: Page) =>
  page.getByRole("list", { name: "承認待ちの申請" }).getByRole("listitem");
const closeCards = (page: Page) =>
  page.getByRole("list", { name: "承認待ちの月の確定" }).getByRole("listitem");

/** 保存した申請と月の締めの、今の段階。「E011 2026-12-18」や「E005 2026-11」を鍵にする */
const stagesOf = (page: Page) =>
  page.evaluate(() => {
    const read = (name: string) =>
      Object.keys(localStorage)
        .filter((key) => key.endsWith(name))
        .flatMap((key) => JSON.parse(localStorage.getItem(key)!));
    return Object.fromEntries([
      ...read("requests").map((r) => [
        `${r.applicantId} ${r.targetDate}`,
        r.status,
      ]),
      ...read("monthlyCloses").map((c) => [
        `${c.employeeId} ${c.month}`,
        c.stage,
      ]),
    ]) as Record<string, string>;
  });

/** 要確認の日の無い E005 の11月の確定を、ほかの人にも写し、同じ段階にする */
const copyCloses = (
  page: Page,
  stage: "confirmed" | "approved",
  others: readonly string[] = ["E006", "E007", "E011"],
) =>
  page.evaluate(
    ([to, ids]) => {
      for (const key of Object.keys(localStorage)) {
        if (!key.endsWith("monthlyCloses")) continue;
        const closes = JSON.parse(localStorage.getItem(key)!);
        const source = closes.find(
          (close: { stage: string }) => close.stage === "confirmed",
        );
        source.stage = to;
        const text = JSON.stringify(source);
        for (const id of ids)
          closes.push(JSON.parse(text.replaceAll("E005", id)));
        localStorage.setItem(key, JSON.stringify(closes));
      }
    },
    [stage, others] as const,
  );

const openQuietCloses = (page: Page) =>
  page.getByRole("button", { name: /^知らせの無い\d+件の合計を見て/ });
const quietClosesBox = (page: Page) =>
  page.getByRole("group", { name: "まとめて承認する月" });

/** 申請と、月の確定（ふつうは4件）が、上長（E003）の承認を待つ形にする */
async function prepareApproval(
  page: Page,
  days: readonly string[],
  others?: readonly string[],
) {
  await openWithTestData(page);
  await copyCloses(page, "confirmed", others);
  await page.reload();
  await login(page, "E004");
  await openTab(page, "申請");
  for (const day of days) {
    await page.getByLabel("対象の日").first().fill(day);
    await page.getByLabel("時間", { exact: true }).fill("1");
    await page.getByLabel("理由", { exact: true }).fill("締めの準備");
    await page.getByRole("button", { name: "申請する", exact: true }).click();
    await expect(page.getByRole("status")).toHaveText("申請しました。");
  }
  await switchUser(page, "E003");
}
const threeDays = ["2026-12-16", "2026-12-17", "2026-12-18"];

/** 1件目の申請と、2人目と3人目の月の確定の確かめを、続けて開く */
async function openConfirms(page: Page) {
  await requestCards(page)
    .first()
    .getByRole("button", { name: "承認する" })
    .click();
  for (const index of [1, 2])
    await closeCards(page)
      .nth(index)
      .getByRole("button", { name: "月の確定を承認する" })
      .click();
}
async function confirmLastRequest(page: Page): Promise<Locator> {
  const card = requestCards(page).last();
  await card.getByRole("button", { name: "承認する" }).click();
  return card.getByRole("button", { name: "承認を確定する" });
}

/** 全部の申請で、伝えることを書いておく。別の行を開くと畳まれるが、文は残る */
async function writeAllReturns(page: Page) {
  for (const card of await requestCards(page).all()) {
    await card.getByRole("button", { name: "差し戻す" }).click();
    await card.getByLabel("本人に伝えること（必須）").fill("確かめた");
  }
}

const approvalScenes: Readonly<
  Record<
    string,
    Readonly<{
      days?: readonly string[];
      open: (page: Page) => Promise<Scene>;
    }>
  >
> = {
  いちばん下の申請を承認する: {
    open: async (page) => ({
      button: await confirmLastRequest(page),
      changed: ["E004 2026-12-18"],
    }),
  },
  // どの行にも伝えることを書いておく。書いてあるだけで、続けて差し戻されないことを見る
  いちばん上の申請を差し戻す: {
    open: async (page) => {
      await writeAllReturns(page);
      const card = requestCards(page).first();
      await card.getByRole("button", { name: "差し戻す" }).click();
      return {
        button: card.getByRole("button", { name: "差し戻しを確定する" }),
        changed: ["E004 2026-12-16"],
      };
    },
  },
  // 残りが1件になると、絞りの欄とまとめて承認の欄が消えて、下が大きく動く
  申請が2件の時に承認する: {
    days: ["2026-12-16", "2026-12-18"],
    open: async (page) => ({
      button: await confirmLastRequest(page),
      changed: ["E004 2026-12-18"],
    }),
  },
  申請が1件だけの時に承認する: {
    days: ["2026-12-18"],
    open: async (page) => ({
      button: await confirmLastRequest(page),
      changed: ["E004 2026-12-18"],
    }),
  },
  月の確定を承認する: {
    open: async (page) => {
      const card = closeCards(page).first();
      await card.getByRole("button", { name: "月の確定を承認する" }).click();
      return {
        button: card.getByRole("button", { name: "月の承認を確定する" }),
        changed: ["E005 2026-11"],
      };
    },
  },
  ほかの確かめを開いた後に申請を承認する: {
    open: async (page) => {
      await openConfirms(page);
      return {
        button: await confirmLastRequest(page),
        changed: ["E004 2026-12-18"],
      };
    },
  },
  ほかの確かめを開いた後に月の確定を差し戻す: {
    open: async (page) => {
      await openConfirms(page);
      const card = closeCards(page).first();
      await card.getByRole("button", { name: "月の確定を差し戻す" }).click();
      return {
        button: card.getByRole("button", { name: "差し戻しを確定する" }),
        changed: ["E005 2026-11"],
      };
    },
  },
  "2件をまとめて承認する": {
    open: async (page) => {
      await openConfirms(page);
      for (const index of [0, 1])
        await requestCards(page)
          .nth(index)
          .getByLabel("まとめて承認に選ぶ")
          .check();
      await page
        .getByRole("button", { name: "選んだ2件をまとめて承認" })
        .click();
      return {
        button: page.getByRole("button", { name: "まとめての承認を確定" }),
        changed: ["E004 2026-12-16", "E004 2026-12-17"],
      };
    },
  },
  ほかの確かめを開いた後に月の差し戻しをやめる: {
    open: async (page) => {
      await openConfirms(page);
      const card = closeCards(page).first();
      await card.getByRole("button", { name: "月の確定を差し戻す" }).click();
      return {
        button: card.getByRole("button", { name: "やめる" }),
        changed: [],
      };
    },
  },
  ほかの確かめを開いた後に申請の承認をやめる: {
    open: async (page) => {
      await openConfirms(page);
      await confirmLastRequest(page);
      return {
        button: requestCards(page)
          .last()
          .getByRole("button", { name: "やめる" }),
        changed: [],
      };
    },
  },
  ほかの確かめを開いた後にまとめての承認をやめる: {
    open: async (page) => {
      await page.getByLabel(/^表示中の\d件をすべて選ぶ$/).check();
      await openConfirms(page);
      await page
        .getByRole("button", { name: "選んだ3件をまとめて承認" })
        .click();
      return {
        button: page
          .locator(".bulk-approval")
          .getByRole("button", { name: "やめる" }),
        changed: [],
      };
    },
  },
  ほかの確かめを開いた後に月の確定をまとめて承認する: {
    open: async (page) => {
      await openConfirms(page);
      await openQuietCloses(page).click();
      return {
        button: quietClosesBox(page).getByRole("button", {
          name: "4件の月の承認を確定する",
        }),
        changed: ["E005", "E006", "E007", "E011"].map((id) => `${id} 2026-11`),
      };
    },
  },
  月のまとめての承認を開いた後に1人の月を承認する: {
    open: async (page) => {
      await openQuietCloses(page).click();
      const card = closeCards(page).nth(1);
      await card.getByRole("button", { name: "月の確定を承認する" }).click();
      return {
        button: card.getByRole("button", { name: "月の承認を確定する" }),
        changed: ["E006 2026-11"],
      };
    },
  },
  ほかの確かめを開いた後に月のまとめての承認をやめる: {
    open: async (page) => {
      await openConfirms(page);
      await openQuietCloses(page).click();
      return {
        button: quietClosesBox(page).getByRole("button", { name: "やめる" }),
        changed: [],
      };
    },
  },
  月のまとめての承認の確かめを開くボタン: {
    open: async (page) => ({ button: openQuietCloses(page), changed: [] }),
  },
  申請の確かめを開くボタン: {
    open: async (page) => ({
      button: requestCards(page)
        .nth(1)
        .getByRole("button", { name: "承認する" }),
      changed: [],
    }),
  },
  申請を差し戻す欄を開くボタン: {
    open: async (page) => {
      await writeAllReturns(page);
      return {
        button: requestCards(page)
          .nth(1)
          .getByRole("button", { name: "差し戻す" }),
        changed: [],
      };
    },
  },
  ほかの確かめを開いた後に申請の差し戻しをやめる: {
    open: async (page) => {
      await openConfirms(page);
      const card = requestCards(page).first();
      await card.getByRole("button", { name: "差し戻す" }).click();
      return {
        button: card.getByRole("button", { name: "やめる" }),
        changed: [],
      };
    },
  },
  月の確定の確かめを開くボタン: {
    open: async (page) => ({
      button: closeCards(page)
        .nth(1)
        .getByRole("button", { name: "月の確定を承認する" }),
      changed: [],
    }),
  },
  まとめて承認の確かめを開くボタン: {
    open: async (page) => {
      await page.getByLabel(/^表示中の\d件をすべて選ぶ$/).check();
      return {
        button: page.getByRole("button", { name: "選んだ3件をまとめて承認" }),
        changed: [],
      };
    },
  },
};

async function openClosing(page: Page) {
  await openTab(page, "締めと出力");
  await page.getByLabel("対象月").fill("2026-11");
}
async function confirmClose(page: Page, employeeId: string) {
  await page.getByRole("button", { name: `${employeeId}を締める` }).click();
  return page.getByRole("button", { name: "月の締めを確定する" });
}
const closingScenes: Readonly<Record<string, (page: Page) => Promise<Scene>>> =
  {
    "2番目の人を締める": async (page) => ({
      button: await confirmClose(page, "E006"),
      changed: ["E006 2026-11"],
    }),
    いちばん下の人を締める: async (page) => ({
      button: await confirmClose(page, "E011"),
      changed: ["E011 2026-11"],
    }),
    // 締めた人は絞った表から消え、下の人が上へ詰まる（AC-G31）
    上長が承認した人だけに絞って締める: async (page) => {
      await page
        .getByRole("group", { name: "締めの段階で絞る" })
        .getByRole("button", { name: /^上長が承認/ })
        .click();
      return {
        button: await confirmClose(page, "E005"),
        changed: ["E005 2026-11"],
      };
    },
    まとめての締めの確かめを開いた後に1人を締める: async (page) => {
      await page
        .getByRole("button", { name: "知らせの無い4人をまとめて締める" })
        .click();
      return {
        button: await confirmClose(page, "E007"),
        changed: ["E007 2026-11"],
      };
    },
    "1人の確かめを開いた後にまとめて締める": async (page) => {
      await confirmClose(page, "E006");
      await page
        .getByRole("button", { name: "知らせの無い4人をまとめて締める" })
        .click();
      return {
        button: page.getByRole("button", { name: "まとめての締めを確定" }),
        changed: ["E005", "E006", "E007", "E011"].map((id) => `${id} 2026-11`),
      };
    },
    ほかの確かめを開いた後に1人の締めをやめる: async (page) => {
      await confirmClose(page, "E007");
      await confirmClose(page, "E005");
      return {
        button: page
          .getByRole("table")
          .getByRole("button", { name: "やめる" })
          .first(),
        changed: [],
      };
    },
    ほかの確かめを開いた後にまとめての締めをやめる: async (page) => {
      await confirmClose(page, "E005");
      await page
        .getByRole("button", { name: "知らせの無い4人をまとめて締める" })
        .click();
      return {
        button: page
          .getByRole("group", { name: "まとめて締める" })
          .getByRole("button", { name: "やめる" }),
        changed: [],
      };
    },
    理由を書いて締めを解除する: async (page) => {
      await page.getByRole("button", { name: "E004の締めを解除する" }).click();
      await page.getByLabel(/^E004の解除の理由/).fill("打刻の直し");
      return {
        button: page.getByRole("button", { name: "締めの解除を確定する" }),
        changed: ["E004 2026-11"],
      };
    },
    締めの解除の確かめを開くボタン: async (page) => ({
      button: page.getByRole("button", { name: "E004の締めを解除する" }),
      changed: [],
    }),
    締めの確かめを開くボタン: async (page) => ({
      button: page.getByRole("button", { name: "E006を締める" }),
      changed: [],
    }),
    まとめて締める確かめを開くボタン: async (page) => ({
      button: page.getByRole("button", {
        name: "知らせの無い4人をまとめて締める",
      }),
      changed: [],
    }),
  };

test.describe("同じ所を続けて押す", () => {
  test.describe.configure({ timeout: wide ? 900_000 : 60_000 });
  for (const [name, { days = threeDays, open }] of Object.entries(
    approvalScenes,
  ))
    test(
      `AC-K104 承認で続けて押しても、確かめた分だけが判断される：${name}`,
      { tag: ["@UC-06", "@P-03"] },
      async ({ page }) => {
        await prepareApproval(page, days);
        await pressRepeatedly(
          page,
          stagesOf,
          async () => {
            await openTab(page, "承認");
            await expect(requestCards(page)).toHaveCount(days.length);
            await expect(closeCards(page)).toHaveCount(4);
          },
          open,
        );
      },
    );

  for (const [name, open] of Object.entries(closingScenes))
    test(
      `AC-G27 締めで続けて押しても、確かめた分だけが締まる：${name}`,
      { tag: ["@UC-03", "@P-02"] },
      async ({ page }) => {
        await openWithTestData(page);
        await copyCloses(page, "approved");
        await page.reload();
        await login(page, "E002");
        await pressRepeatedly(page, stagesOf, () => openClosing(page), open);
      },
    );
});

/*
 * ページが画面に収まると、送って外すことができない（#678 の2回目のレビュー）。
 * 前の欄が畳まれた分だけ下が上がり、新しく開いた「確定する」が、ちょうど押した所に来る
 */
test.describe("画面を送れない時に、確かめを開くボタンを続けて押す", () => {
  test.describe.configure({ timeout: wide ? 900_000 : 60_000 });
  const tall: typeof sizes = wide
    ? [
        [1024, 2100],
        [1200, 2100],
        [1920, 2100],
      ]
    : [[1024, 2100]];
  /** ページを下へ送れる量 */
  const roomOf = (page: Page) =>
    page.evaluate(
      () =>
        document.documentElement.scrollHeight -
        document.documentElement.clientHeight,
    );
  /** 1件目で開くボタンと、2件目で続けて押すボタン */
  const openers: Readonly<
    Record<string, (page: Page, index: number) => Locator>
  > = {
    申請を承認する: (page, index) =>
      requestCards(page).nth(index).getByRole("button", { name: "承認する" }),
    申請を差し戻す: (page, index) =>
      requestCards(page).nth(index).getByRole("button", { name: "差し戻す" }),
    月の確定を承認する: (page, index) =>
      closeCards(page)
        .nth(index)
        .getByRole("button", { name: "月の確定を承認する" }),
    月の確定を差し戻す: (page, index) =>
      closeCards(page)
        .nth(index)
        .getByRole("button", { name: "月の確定を差し戻す" }),
    月の確定をまとめて承認する: openQuietCloses,
  };
  for (const [name, second] of Object.entries(openers))
    test(
      `AC-K104 ほかの確かめを開いた後に続けて押しても、確かめを読まずに判断されない：${name}`,
      { tag: ["@UC-06", "@P-03"] },
      async ({ page }) => {
        await prepareApproval(page, ["2026-12-16", "2026-12-18"], ["E006"]);
        // まとめての承認のボタンは画面に1つだけで、開くと無くなる
        const firsts = Object.values(openers).filter(
          (first) => first !== openQuietCloses || second !== openQuietCloses,
        );
        for (const first of firsts)
          await pressRepeatedly(
            page,
            stagesOf,
            async () => {
              await openTab(page, "承認");
              await expect(closeCards(page)).toHaveCount(2);
              // 送れると、この場面を見たことにならない
              expect(await roomOf(page)).toBe(0);
            },
            async () => {
              await first(page, 0).click();
              return { button: second(page, 1), changed: [] };
            },
            tall,
          );
      },
    );

  test(
    "AC-G27 締めの確かめを開いた後に、別の人の締めるを続けて押しても、確かめを読まずに締まらない",
    { tag: ["@UC-03", "@P-02"] },
    async ({ page }) => {
      await openWithTestData(page);
      await copyCloses(page, "approved");
      await page.reload();
      await login(page, "E002");
      await pressRepeatedly(
        page,
        stagesOf,
        async () => {
          await openClosing(page);
          await expect(
            page.getByRole("button", { name: "E011を締める" }),
          ).toBeVisible();
          expect(await roomOf(page)).toBe(0);
        },
        async () => {
          await confirmClose(page, "E005");
          return {
            button: page.getByRole("button", { name: "E011を締める" }),
            changed: [],
          };
        },
        wide
          ? [
              [1440, 3400],
              [1280, 4000],
            ]
          : [[1280, 4000]],
      );
    },
  );

  test(
    "AC-K104 送るために足した余白は、確かめを畳むと無くなる",
    { tag: ["@UC-06", "@P-03"] },
    async ({ page }) => {
      await prepareApproval(page, ["2026-12-16", "2026-12-18"], ["E006"]);
      await page.setViewportSize({ width: 1024, height: 2100 });
      await openTab(page, "承認");
      const open = openers["月の確定を承認する"]!(page, 1);
      const proceed = page.locator("[data-proceed]");
      await open.click();
      const box = (await proceed.boundingBox())!;
      await page.getByRole("button", { name: "やめる" }).click();
      expect(await roomOf(page)).toBe(0);
      // 確かめるボタンの来る所を押したことにして、同じ欄を開く。行の高さや書体が変わっても、必ず余白の要る形になる
      const at = {
        x: box.x + box.width / 2,
        y: box.y + box.height / 2,
      };
      await open.dispatchEvent("click", {
        clientX: at.x,
        clientY: at.y,
        detail: 1,
      });
      expect(await roomOf(page)).toBeGreaterThan(0);
      const moved = (await proceed.boundingBox())!;
      expect(moved.y > at.y || moved.y + moved.height < at.y).toBe(true);
      await page.getByRole("button", { name: "やめる" }).click();
      expect(await roomOf(page)).toBe(0);
    },
  );
});

test(
  "AC-K104 キーボードで Enter を続けて押しても、判断されるのは確かめた1件だけ",
  { tag: ["@UC-06", "@P-03"] },
  async ({ page }) => {
    await prepareApproval(page, threeDays);
    await openTab(page, "承認");
    const before = await stagesOf(page);
    await closeCards(page)
      .first()
      .getByRole("button", { name: "月の確定を承認する" })
      .press("Enter");
    await expect(
      page.getByRole("button", { name: "月の承認を確定する" }),
    ).toBeFocused();
    for (let count = 0; count < 5; count += 1)
      await page.keyboard.press("Enter");
    expect(await stagesOf(page)).toEqual({
      ...before,
      "E005 2026-11": "approved",
    });
  },
);

test(
  "AC-K104 確かめを開いたまま、キーボードで絞りを変えて戻しても、確かめは畳まれ、位置は絞りの欄に残る",
  { tag: ["@UC-06", "@P-03"] },
  async ({ page }) => {
    await prepareApproval(page, threeDays);
    // もう1人の申請を足し、絞りで出たり消えたりする形にする
    await page.evaluate(() => {
      for (const key of Object.keys(localStorage)) {
        if (!key.endsWith("requests")) continue;
        const requests = JSON.parse(localStorage.getItem(key)!);
        const source = requests.find(
          (r: { status: string; applicantId: string }) =>
            r.status === "pending" && r.applicantId === "E004",
        );
        requests.push({ ...source, id: "other-person", applicantId: "E005" });
        localStorage.setItem(key, JSON.stringify(requests));
      }
    });
    await page.reload();
    await openTab(page, "承認");
    await expect(requestCards(page)).toHaveCount(4);
    const before = await stagesOf(page);
    await confirmLastRequest(page);
    await openConfirms(page);
    const filter = page.getByLabel("申請した人");
    await filter.focus();
    for (const count of [3, 1, 4]) {
      await filter.selectOption({
        label: { 3: "田中 翔太", 1: "伊藤 大輔", 4: "すべて" }[count]!,
      });
      await expect(requestCards(page)).toHaveCount(count);
      await expect(filter).toBeFocused();
      await expect(
        page.getByRole("button", { name: /を確定する$/ }),
      ).toHaveCount(0);
      await page.keyboard.press("Enter");
      await page.keyboard.press("Escape");
    }
    expect(await stagesOf(page)).toEqual(before);
  },
);

test(
  "AC-K104 確かめの欄はいつも1つだけ開き、書きかけの文は開き直すと残っている",
  { tag: ["@UC-06", "@P-03"] },
  async ({ page }) => {
    await prepareApproval(page, threeDays);
    await openTab(page, "承認");
    const written = closeCards(page).filter({ hasText: "吉田 美咲" });
    const sendBack = () =>
      written.getByRole("button", { name: "月の確定を差し戻す" }).click();
    const text = written.getByLabel("本人に伝えること（任意）");
    const proceeds = page.locator("[data-proceed]");
    await sendBack();
    await text.fill("10日を直してください");
    // ほかの確かめを開くと、前の欄は畳まれる
    await confirmLastRequest(page);
    await expect(proceeds).toHaveText(["承認を確定する"]);
    await openConfirms(page);
    await expect(proceeds).toHaveText(["月の承認を確定する"]);
    await page.getByLabel(/^表示中の\d件をすべて選ぶ$/).check();
    await expect(proceeds).toHaveCount(0);
    await page.getByRole("button", { name: "選んだ3件をまとめて承認" }).click();
    await expect(proceeds).toHaveText(["まとめての承認を確定"]);
    await sendBack();
    await expect(proceeds).toHaveText(["差し戻しを確定する"]);
    await expect(text).toHaveValue("10日を直してください");
    // 「やめる」を押した時は、その欄の文も消す
    await written.getByRole("button", { name: "やめる" }).click();
    await expect(proceeds).toHaveCount(0);
    await sendBack();
    await expect(text).toHaveValue("");
  },
);

test(
  "AC-G27 締めの画面でも確かめの欄は1つだけ開き、対象月を変えると畳まれる",
  { tag: ["@UC-03", "@P-02"] },
  async ({ page }) => {
    await openWithTestData(page);
    await copyCloses(page, "approved");
    await page.reload();
    await login(page, "E002");
    const proceeds = page.locator("[data-proceed]");
    // 11月は使い始める前の月で書き出せないので、書き出しの確かめは12月で開く
    await openTab(page, "締めと出力");
    await page.getByLabel("対象月").fill("2026-12");
    await page.getByRole("button", { name: "給与向けのCSVを書き出す" }).click();
    const exportAnyway = page.getByRole("button", {
      name: "未確定のまま書き出す",
    });
    await expect(exportAnyway).toBeVisible();
    await page.getByLabel("対象月").fill("2026-11");
    await expect(exportAnyway).toHaveCount(0);
    await confirmClose(page, "E006");
    await expect(proceeds).toHaveText(["月の締めを確定する"]);
    await page
      .getByRole("button", { name: "知らせの無い4人をまとめて締める" })
      .click();
    await expect(proceeds).toHaveText(["まとめての締めを確定"]);
    await confirmClose(page, "E007");
    await expect(proceeds).toHaveText(["月の締めを確定する"]);
    await page.getByLabel("対象月").fill("2026-12");
    await expect(proceeds).toHaveCount(0);
    await expect(exportAnyway).toHaveCount(0);
  },
);

test.describe("月の確定をまとめて承認する確かめ", () => {
  /** 部下を増やし、知らせの無い月を画面に収まらない数にする。知らせのある月も1件混ぜる */
  async function prepareMany(page: Page) {
    await openWithTestData(page);
    await page.evaluate(() => {
      for (const key of Object.keys(localStorage)) {
        const items = JSON.parse(localStorage.getItem(key)!);
        if (key.endsWith("employees")) {
          for (const employee of items)
            if (employee.id > "E011") employee.managerId = "E003";
          localStorage.setItem(key, JSON.stringify(items));
        }
        if (key.endsWith("monthlyCloses")) {
          const source = items.find(
            (close: { stage: string }) => close.stage === "confirmed",
          );
          const copy = (from: string, to: string) =>
            items.push(JSON.parse(JSON.stringify(source).replaceAll(from, to)));
          for (let id = 6; id <= 31; id += 1)
            if (![8, 9, 10].includes(id))
              copy("E005", `E${String(id).padStart(3, "0")}`);
          // 期間の途中の月は、知らせが出る
          copy("2026-11", "2026-12");
          localStorage.setItem(key, JSON.stringify(items));
        }
      }
    });
    await page.reload();
    await login(page, "E003");
    await openTab(page, "承認");
  }

  for (const [width, height] of [
    [320, 640],
    [1280, 400],
  ] as const)
    test(
      `AC-G28 幅${width}で、一覧の初めから合計を見せ、並べた月だけを承認する`,
      { tag: ["@UC-06", "@P-03"] },
      async ({ page }) => {
        await prepareMany(page);
        await page.setViewportSize({ width, height });
        const cards = await closeCards(page).count();
        await openQuietCloses(page).click();
        const box = quietClosesBox(page);
        await expect(box).toBeFocused();
        const rows = box.getByRole("listitem");
        const shown = await rows.count();
        expect(shown).toBeGreaterThan(5);
        expect(shown).toBeLessThan(cards);
        await expect(rows.first()).toBeInViewport({ ratio: 1 });
        await expect(rows.first()).toContainText(
          /分：実労働 \d+:\d\d、法定外 \d+:\d\d/,
        );
        // 一覧が画面に収まらない時、確かめるボタンは、下まで読まないと出ない
        const confirm = box.getByRole("button", {
          name: `${shown}件の月の承認を確定する`,
        });
        await expect(confirm).not.toBeInViewport();
        const before = await stagesOf(page);
        // 欄を開いた後に Enter と Space を続けて押しても、承認しない
        for (const key of ["Enter", "Space", "Enter"])
          await page.keyboard.press(key);
        expect(await stagesOf(page)).toEqual(before);
        const names = await rows.allTextContents();
        await confirm.click();
        await expect(closeCards(page)).toHaveCount(cards - shown);
        await expect(
          page.getByText(`${shown}件の月の確定を承認しました。`),
        ).toBeInViewport();
        const after = await stagesOf(page);
        const changed = Object.keys(after).filter(
          (key) => before[key] !== after[key],
        );
        expect(changed).toHaveLength(names.length);
        expect(changed.every((key) => key.endsWith("2026-11"))).toBe(true);
        expect(after["E005 2026-12"]).toBe("confirmed");
      },
    );

  // 開くボタンが画面の下の端にあると、欄が画面の外に開き、何が起きたか分からなかった（#684 のレビュー）
  const counts = {
    "2件": ["E006"],
    "4件": undefined,
    画面に収まらない数: null,
  };
  for (const [width, height] of [
    [320, 640],
    [390, 660],
    [768, 900],
    [1280, 700],
  ] as const)
    for (const [count, others] of Object.entries(counts))
      test(
        `AC-G28 幅${width}、${count}で、画面の下の端のボタンから開いても、一覧の初めが見え、押した所に確かめるボタンは来ない`,
        { tag: ["@UC-06", "@P-03"] },
        async ({ page }) => {
          await page.setViewportSize({ width, height });
          if (others === null) await prepareMany(page);
          else {
            // 上に申請のカードを並べ、ボタンを画面の下の端まで動かせるようにする
            await prepareApproval(page, threeDays, others);
            await openTab(page, "承認");
          }
          const opener = openQuietCloses(page);
          // 見える範囲の下の端（スマートフォンの幅では、画面の切り替えの帯の上）に合わせる
          await opener.evaluate((button) => {
            const root = document.documentElement;
            const covered =
              Number.parseFloat(getComputedStyle(root).scrollPaddingBottom) ||
              0;
            window.scrollBy({
              top:
                button.getBoundingClientRect().bottom -
                (root.clientHeight - covered),
              behavior: "instant",
            });
          });
          const place = (await opener.boundingBox())!;
          const point = {
            x: place.x + place.width / 2,
            y: place.y + place.height / 2,
          };
          expect(point.y).toBeGreaterThan(height * 0.6);
          await page.mouse.click(point.x, point.y);
          const box = quietClosesBox(page);
          await expect(box).toBeFocused();
          await expect(box.getByRole("listitem").first()).toBeInViewport({
            ratio: 1,
          });
          // 帯の下に隠れていないこと
          const isShown = await box
            .getByRole("listitem")
            .first()
            .evaluate((row) => {
              const { left, top, bottom } = row.getBoundingClientRect();
              return [top + 2, bottom - 2].every((y) =>
                row.contains(document.elementFromPoint(left + 2, y)),
              );
            });
          expect(isShown).toBe(true);
          const before = await stagesOf(page);
          for (let press = 0; press < 3; press += 1)
            await page.mouse.click(point.x, point.y);
          expect(await stagesOf(page)).toEqual(before);
        },
      );
});

test(
  "AC-K110 承認待ちの申請は、パソコンでは1件が1行で列がそろい、スマートフォンでは重ならず横にもはみ出さない",
  { tag: ["@UC-06", "@P-03"] },
  async ({ page }) => {
    await prepareApproval(page, threeDays);
    const boxesOf = (selector: string) =>
      requestCards(page)
        .locator(selector)
        .evaluateAll((places) =>
          places.map((place) => {
            const { left, right, top, bottom } = place.getBoundingClientRect();
            return { left, right, top, bottom };
          }),
        );
    const columns = [
      ".request-choose",
      ".request-person",
      ".request-kind",
      ".request-date",
      ".request-detail",
      ".request-reason",
      ".request-time",
      ".request-actions",
    ];
    for (const width of [1280, 1440, 1920, 1024, 393, 360, 320]) {
      await page.setViewportSize({ width, height: 900 });
      await openTab(page, "承認");
      const places = await Promise.all(columns.map(boxesOf));
      if (width >= 1280)
        for (const place of places)
          expect(new Set(place.map(({ left }) => Math.round(left))).size).toBe(
            1,
          );
      // 1件の中の、どの2つの欄も重ならない
      for (const row of threeDays.keys())
        for (const [i, column] of places.entries())
          for (const other of places.slice(i + 1)) {
            const [a, b] = [column[row]!, other[row]!];
            const apart =
              a.right <= b.left + 0.5 ||
              b.right <= a.left + 0.5 ||
              a.bottom <= b.top + 0.5 ||
              b.bottom <= a.top + 0.5;
            expect(apart, `幅${width}、${columns[i]}`).toBe(true);
          }
      const heights = await requestCards(page).evaluateAll((rows) =>
        rows.map((row) => row.getBoundingClientRect().height),
      );
      if (width >= 1280) expect(Math.max(...heights)).toBeLessThanOrEqual(66);
      // 差し戻す欄を開いても、ページは横にはみ出さない
      const first = requestCards(page).first();
      await first.getByRole("button", { name: "差し戻す" }).click();
      await expect(first.getByLabel("本人に伝えること（必須）")).toBeInViewport(
        { ratio: 1 },
      );
      expect(
        await page.evaluate(
          () =>
            document.documentElement.scrollWidth -
            document.documentElement.clientWidth,
        ),
      ).toBe(0);
      await first.getByRole("button", { name: "やめる" }).click();
    }
  },
);

/** 申請を、内容の列が長くなる形に変える。打刻修正、休憩の両方の打刻修正、確定した11月が未確定に戻る打刻修正 */
const widenDetails = (page: Page) =>
  page.evaluate((days) => {
    const punch = (day: string, kind: string, time: string) => ({
      kind,
      location: "office",
      punchedAt: new Date(`${day}T${time}:00+09:00`).toISOString(),
    });
    for (const key of Object.keys(localStorage)) {
      if (key.endsWith("monthlyCloses")) {
        const closes = JSON.parse(localStorage.getItem(key)!);
        const november = closes.find(
          (close: { employeeId: string; month: string }) =>
            close.employeeId === "E004" && close.month === "2026-11",
        );
        november.stage = "confirmed";
        localStorage.setItem(key, JSON.stringify(closes));
      }
      if (!key.endsWith("requests")) continue;
      const requests = JSON.parse(localStorage.getItem(key)!);
      for (const r of requests) {
        const index = days.indexOf(r.targetDate);
        if (index < 0 || r.applicantId !== "E004" || r.status !== "pending")
          continue;
        if (index === 2) r.targetDate = "2026-11-18";
        r.kind = "punchCorrection";
        delete r.plannedMinutes;
        delete r.timing;
        r.reason =
          "お客様の会社での打ち合わせが長引き、帰りの電車が遅れたため、会社に戻らずに家で打刻しようとして忘れました";
        r.correctedPunch =
          index === 1
            ? punch(r.targetDate, "breakStart", "12:10")
            : punch(r.targetDate, "clockOut", "18:30");
        if (index === 1)
          r.breakEndPunch = punch(r.targetDate, "breakEnd", "13:10");
      }
      localStorage.setItem(key, JSON.stringify(requests));
    }
  }, threeDays);

test(
  "AC-K110 打刻修正や、未確定に戻る印のある申請でも、どの幅でもボタンと印が枠の中に収まる",
  { tag: ["@UC-06", "@P-03"] },
  async ({ page }) => {
    await prepareApproval(page, threeDays, []);
    await widenDetails(page);
    await page.reload();
    for (const width of [
      320, 393, 768, 1024, 1199, 1200, 1240, 1279, 1280, 1300, 1366, 1439, 1440,
      1600,
    ]) {
      await page.setViewportSize({ width, height: 900 });
      await openTab(page, "承認");
      await expect(requestCards(page)).toHaveCount(3);
      await expect(
        requestCards(page).getByText("11月分が未確定に戻る"),
      ).toHaveCount(1);
      const problems = await requestCards(page).evaluateAll((rows) =>
        rows.flatMap((row) => {
          const box = row.getBoundingClientRect();
          return [...row.querySelectorAll(":scope > :not(.sr-only), button")]
            .filter((place) => {
              const {
                left,
                right,
                width: wide,
              } = place.getBoundingClientRect();
              return (
                wide > 1 && (left < box.left - 0.5 || right > box.right + 0.5)
              );
            })
            .map((place) => `${place.className} ${place.textContent}`);
        }),
      );
      expect(problems, `幅${width}`).toEqual([]);
      expect(
        await page.evaluate(
          () =>
            document.documentElement.scrollWidth -
            document.documentElement.clientWidth,
        ),
        `幅${width}`,
      ).toBe(0);
    }
  },
);

/** 11字、空白の無い17字、19字の氏名。外国籍の人の氏名では珍しくない長さ */
const longNames: Record<string, string> = {
  E004: "アレクサンドラ マリア フェルナンデス",
  E005: "アレクサンドロフェルナンデスシルバ",
  E006: "長谷川ウィリアム 健太郎",
};

test(
  "AC-G33 承認待ちの月の確定は、パソコンでは1件が1行で列がそろい、長い氏名でも、どの幅でも申請と月の確定が枠の中に収まる",
  { tag: ["@UC-06", "@P-03"] },
  async ({ page }) => {
    await prepareApproval(page, threeDays);
    // 12月は、要確認の日が何種類もあり、深夜と休日の時間もある。いちばん行が込み合う形
    await page.evaluate((names: Record<string, string>) => {
      const edit = (name: string, change: (list: Saved[]) => Saved[]) => {
        const key = Object.keys(localStorage).find((k) => k.endsWith(name))!;
        const list = JSON.parse(localStorage.getItem(key)!) as Saved[];
        localStorage.setItem(key, JSON.stringify(change(list)));
      };
      type Saved = Record<string, unknown>;
      edit("monthlyCloses", (list) => [
        ...list,
        {
          ...list.find(({ employeeId }) => employeeId === "E005"),
          id: "E004:2026-12",
          employeeId: "E004",
          month: "2026-12",
        },
      ]);
      edit("employees", (list) =>
        list.map((one) =>
          names[String(one.id)] ? { ...one, name: names[String(one.id)] } : one,
        ),
      );
    }, longNames);
    await page.reload();
    for (const width of [320, 360, 393, 768, 1024, 1279, 1280, 1300, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await openTab(page, "承認");
      await expect(closeCards(page)).toHaveCount(5);
      for (const cards of [requestCards(page), closeCards(page)]) {
        const { problems, places } = await cards.evaluateAll((rows) => {
          const frame = rows[0]!.parentElement!.getBoundingClientRect();
          return {
            problems: rows.flatMap((row) =>
              [...row.querySelectorAll(":scope > :not(.sr-only), button")]
                .map((place) => ({
                  box: place.getBoundingClientRect(),
                  name: `${place.className} ${place.textContent}`,
                }))
                .filter(
                  ({ box }) =>
                    box.width > 1 &&
                    (box.left < frame.left - 0.5 ||
                      box.right > frame.right + 0.5),
                )
                .map(({ name }) => name),
            ),
            // ボタンが行ごとに同じ列に並ぶか
            places: new Set(
              rows.map((row) =>
                Math.round(
                  [...row.querySelectorAll("button")]
                    .at(-1)!
                    .getBoundingClientRect().left,
                ),
              ),
            ).size,
          };
        });
        expect(problems, `幅${width}`).toEqual([]);
        expect(places, `幅${width}`).toBe(1);
        // 長い氏名が先に幅を取って、右の列の文字が1字ずつ縦に並ばないか
        if (width < 480)
          for (const text of await cards
            .locator(
              ".request-kind, .request-detail, .close-month, .close-overtime",
            )
            .all())
            expect(
              (await text.boundingBox())!.width,
              `幅${width} ${await text.textContent()}`,
            ).toBeGreaterThan(90);
      }
      expect(
        await page.evaluate(
          () =>
            document.documentElement.scrollWidth -
            document.documentElement.clientWidth,
        ),
        `幅${width}`,
      ).toBe(0);
    }
  },
);
