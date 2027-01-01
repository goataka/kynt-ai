import { outOfScopeItems } from "../domain/out-of-scope";
import { monthlyCloseIdOf } from "../domain/monthly-close";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { createCollectionRepositories } from "../data/collection-repositories";
import { CollectionName, type CollectionStore } from "../data/collection-store";
import {
  createLocalStorageStore,
  storageKey,
  StorageFullError,
} from "../data/local-storage/local-storage-store";
import {
  releaseKeyPrefix,
  scopedStorage,
} from "../data/local-storage/browser-storage";
import { createMemoryStore } from "../data/memory/memory-store";
import { loadTestData, testPassword } from "../demo/test-data";
import { toBusinessDate } from "../domain/business-date";
import { addDays, DayType, dayTypeOf, weekdayOf } from "../domain/calendar";
import { defaultCompanySettings } from "../domain/company-settings";
import { payrollColumns } from "../usecases/payroll";
import { toEmployeeCsv } from "../usecases/employees";
import { App } from "./App";
import { doublePressGuard } from "./PunchPanel";
import { createMemorySession, createStorageSession } from "./session";

// 試しのデータは 2026年12月の決まった日付で作ってあるため、時計をデータの「今日」に合わせる。
// 本当の日付のままだと、月が変わると締めや給与向けの集計の月がずれて落ちる（不具合の記録 D-004）
// jsdom には dialog の開け閉めが無いので、開いているかの印だけをまねる。本当の動きは e2e/notices.spec.ts で見る
beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
});

beforeEach(() => {
  vi.useFakeTimers({
    toFake: ["Date"],
    now: new Date("2026-12-15T10:00:00+09:00"),
  });
});
afterEach(() => {
  vi.useRealTimers();
});

async function loginAs(id: string, password = testPassword) {
  fireEvent.change(screen.getByLabelText("従業員番号"), {
    target: { value: id },
  });
  fireEvent.change(screen.getByLabelText("パスワード"), {
    target: { value: password },
  });
  fireEvent.click(screen.getByRole("button", { name: "ログイン" }));
  await screen.findByRole("button", { name: "ログアウト" });
}

function logoutNow() {
  fireEvent.click(screen.getByRole("button", { name: "ログアウト" }));
}

async function switchUser(id: string) {
  logoutNow();
  await loginAs(id);
}

/** ボタンの説明として読み上げられる文（aria-describedby の先） */
const descriptionOf = (button: HTMLElement) =>
  document.getElementById(button.getAttribute("aria-describedby") ?? "")
    ?.textContent;

async function loadDemo() {
  fireEvent.click(
    screen.getByRole("button", { name: "試しのデータを読み込む" }),
  );
  await waitFor(() =>
    expect(
      screen.queryByRole("button", { name: "試しのデータを読み込む" }),
    ).toBeNull(),
  );
}

/** 試しのデータで12月の打刻が無い、監査の従業員。上長は E001 */
async function renderWithDemoData(id = "E010") {
  render(<App store={createMemoryStore()} />);
  await loadDemo();
  await loginAs(id);
}

describe("共用の端末の自動のログアウト（K-31）", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("AC-K66 操作が無いまま決めた分がたつと自動でログアウトし、次の人に理由が出る。操作があれば数え直す", async () => {
    vi.useFakeTimers({
      shouldAdvanceTime: true,
      toFake: ["setTimeout", "clearTimeout"],
    });
    const store = createMemoryStore();
    render(<App store={store} />);
    await loadDemo();
    const { settings } = createCollectionRepositories(store);
    settings.save({ ...settings.get(), autoLogoutMinutes: 1 });
    await loginAs("E010");

    act(() => vi.advanceTimersByTime(50_000));
    fireEvent.keyDown(window, { key: "Shift" });
    act(() => vi.advanceTimersByTime(50_000));
    expect(screen.getByRole("button", { name: "ログアウト" })).toBeTruthy();

    act(() => vi.advanceTimersByTime(15_000));
    expect(
      await screen.findByText(
        /操作が無いまま1分たったので、自動でログアウトしました/,
      ),
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: "ログアウト" })).toBeNull();
    expect(
      createCollectionRepositories(store).auditLogs.list().at(-1)!.detail,
    ).toBe("操作が無いまま1分たったので、自動でログアウトした");
  });
});

describe("App", () => {
  it("AC-K21 ほかのタブで保存したデータが変わると、開いている画面も読み直す。入れている途中の値は消さない", async () => {
    localStorage.clear();
    const appStorage = scopedStorage(localStorage, releaseKeyPrefix);
    render(<App store={createLocalStorageStore(appStorage)} />);
    await loadDemo();
    await loginAs("E010");
    fireEvent.click(screen.getByRole("button", { name: "申請" }));
    const reason = screen.getByLabelText("理由");
    fireEvent.change(reason, { target: { value: "入れている途中" } });
    // ほかのタブで氏名を変えた
    const other = createCollectionRepositories(
      createLocalStorageStore(appStorage),
    );
    const me = other.employees.list().find(({ id }) => id === "E010");
    if (!me) throw new Error("E010 がいない");
    other.employees.save({ ...me, name: "ほかのタブ 変更" });
    expect(screen.queryByText(/ほかのタブ 変更（/)).toBeNull();

    // 確認用の版（/preview/）のタブの変更では読み直さない
    fireEvent(
      window,
      new StorageEvent("storage", {
        key: `kynt-ai-preview:${storageKey("employees")}`,
      }),
    );
    expect(screen.queryByText(/ほかのタブ 変更（/)).toBeNull();

    fireEvent(
      window,
      new StorageEvent("storage", {
        key: `${releaseKeyPrefix}${storageKey("employees")}`,
      }),
    );

    expect(await screen.findByText(/ほかのタブ 変更（/)).toBeTruthy();
    expect((screen.getByLabelText("理由") as HTMLInputElement).value).toBe(
      "入れている途中",
    );
    localStorage.clear();
  });

  it("AC-K16 実証版の知らせに、保証がなく法令の助言ではないことと、ご利用にあたってへの入口がある", () => {
    render(<App store={createMemoryStore()} />);
    expect(
      screen.getByText(/計算の結果は保証せず、法令の判断の助言でもありません/),
    ).toBeTruthy();
    expect(
      screen
        .getByRole("link", { name: "ご利用にあたって" })
        .getAttribute("href"),
    ).toMatch(/#notice$/);
  });

  it("AC-K19 AC-K18 AC-K17 容量の予告を出し、データ管理で容量と最後に書き出した日時が分かり、書き出すと日時が変わる", async () => {
    const downloaded: string[] = [];
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(function (this: HTMLAnchorElement) {
        downloaded.push(this.download);
      });
    const createObjectURL = URL.createObjectURL;
    URL.createObjectURL = () => "blob:test";
    URL.revokeObjectURL ??= () => undefined;
    try {
      render(<App store={createMemoryStore()} storageUsage={() => 0.85} />);
      await loadDemo();
      await loginAs("E001");

      expect(
        within(screen.getByRole("region", { name: "お知らせ" })).getByText(
          /^ブラウザの保存の容量の約85%を使っています。/,
        ),
      ).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: "データ管理" }));
      expect(screen.getByText("まだ書き出していません")).toBeTruthy();
      expect(screen.getByText("約85%（上限の目安は約500万文字）")).toBeTruthy();
      // 文字数では量が分からないので、人数と月数の目安も出す
      expect(
        screen.getByText(/約100人月分です（30人なら3か月、10人なら10か月）/),
      ).toBeTruthy();

      fireEvent.click(screen.getByRole("button", { name: "JSONで書き出す" }));

      expect(downloaded).toHaveLength(1);
      expect(screen.queryByText("まだ書き出していません")).toBeNull();
      expect(screen.getByText(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/)).toBeTruthy();
    } finally {
      click.mockRestore();
      URL.createObjectURL = createObjectURL;
    }
  });

  it("AC-K19 システム管理者でない人には、容量の予告を出さない", async () => {
    render(<App store={createMemoryStore()} storageUsage={() => 0.95} />);
    await loadDemo();
    await loginAs("E004");
    expect(screen.queryByText(/ブラウザの保存の容量の約/)).toBeNull();
  });

  it("AC-K15 ログインの前から、画面のいちばん下に版と作った日を出す", () => {
    render(<App store={createMemoryStore()} />);
    const label = screen.getByText(/^版 \d+\.\d+\.\d+（/);
    expect(label.textContent).toMatch(
      /^版 \d+\.\d+\.\d+（\d{4}-\d{2}-\d{2} 作成、.+）$/,
    );
  });

  it("AC-K01 AC-K33 AC-H15 会社と最初の管理者を登録すると、その管理者でログインでき、会社名が出る", async () => {
    render(<App store={createMemoryStore()} />);
    fireEvent.change(screen.getByLabelText("会社の名前（必須）"), {
      target: { value: "試し商店" },
    });
    fireEvent.change(screen.getByLabelText("管理者の番号（必須）"), {
      target: { value: "A001" },
    });
    fireEvent.change(screen.getByLabelText("管理者の氏名（必須）"), {
      target: { value: "試し 管理" },
    });
    fireEvent.change(screen.getByLabelText(/管理者のパスワード/), {
      target: { value: "kanri-2026" },
    });
    fireEvent.click(screen.getByRole("button", { name: "登録して始める" }));
    await waitFor(() =>
      expect(
        screen.queryByRole("button", { name: "登録して始める" }),
      ).toBeNull(),
    );

    // AC-K97 登録に続けてログインし、勤務形態の画面と、次に登録するものが出る
    expect(screen.queryByRole("button", { name: "ログイン" })).toBeNull();
    expect(screen.getByRole("button", { name: "データ管理" })).toBeTruthy();
    expect(screen.getByText("試し商店")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "勤務形態" })).toBeTruthy();

    // 空で始めても、よく使う勤務形態が入っていて、すぐ従業員を登録できる
    fireEvent.click(
      within(
        screen.getByRole("navigation", { name: "画面の切り替え" }),
      ).getByRole("button", { name: "従業員" }),
    );
    fireEvent.click(
      screen.getByRole("button", { name: "新しい従業員を登録する" }),
    );
    fireEvent.change(screen.getByLabelText("従業員の番号（必須）"), {
      target: { value: "A002" },
    });
    fireEvent.change(screen.getByLabelText("従業員の氏名（必須）"), {
      target: { value: "試し 社員" },
    });
    // AC-H15 入社日と勤務形態は空で始まり、選ばないと保存できない
    const style =
      screen.getByLabelText<HTMLSelectElement>("最初の勤務形態（必須）");
    expect(style.value).toBe("");
    expect(
      screen.getByLabelText<HTMLInputElement>("入社日（必須）").value,
    ).toBe("");
    fireEvent.click(screen.getByRole("button", { name: "保存する" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(
      /入社日は年-月-日で入れてください。[\s\S]*勤務形態を選んでください。/,
    );
    fireEvent.change(screen.getByLabelText("入社日（必須）"), {
      target: { value: "2026-12-01" },
    });
    fireEvent.change(style, {
      target: { value: style.options[1]!.value },
    });
    fireEvent.click(screen.getByRole("button", { name: "保存する" }));
    await screen.findByText(/A002を登録しました/);
  });

  it("AC-K97 自社で始めた管理者に次に登録するものを順に出し、押すとその画面を開く。ほかの人が入れるようになると出さない", async () => {
    render(<App store={createMemoryStore()} />);
    for (const [label, value] of [
      ["会社の名前（必須）", "試し商店"],
      ["管理者の番号（必須）", " A001 "],
      ["管理者の氏名（必須）", "試し 管理"],
      [/管理者のパスワード/, "kanri-2026"],
    ] as const)
      fireEvent.change(screen.getByLabelText(label), { target: { value } });
    fireEvent.click(screen.getByRole("button", { name: "登録して始める" }));

    const steps = within(
      await screen.findByRole("region", { name: "はじめの登録" }),
    );
    expect(steps.getAllByRole("button").map((b) => b.textContent)).toEqual([
      "勤務形態",
      "会社のルール",
      "36協定",
      "締め日",
      "従業員",
      "仮のパスワード",
    ]);
    expect(
      steps
        .getByRole("button", { name: "勤務形態" })
        .getAttribute("aria-current"),
    ).toBe("step");
    fireEvent.click(steps.getByRole("button", { name: "締め日" }));
    expect(document.activeElement?.textContent).toBe("締めと出力");
    // 締める人がまだいないので、締め日を決める欄から見せる
    expect(screen.getByRole("combobox", { name: /^締め日/ })).toBeTruthy();

    // 監査ログに、登録とログインの両方が残る
    fireEvent.click(screen.getByRole("button", { name: "監査ログ" }));
    const log = within(screen.getAllByRole("table").at(-1)!);
    expect(log.getAllByText("会社と最初の管理者の登録")).toHaveLength(1);
    expect(log.getAllByText("ログイン")).toHaveLength(1);

    // 従業員を足し、仮のパスワードを発行するまで出し続ける
    fireEvent.click(steps.getByRole("button", { name: "従業員" }));
    fireEvent.click(
      screen.getByRole("button", { name: "新しい従業員を登録する" }),
    );
    fireEvent.change(screen.getByLabelText("従業員の番号（必須）"), {
      target: { value: "A002" },
    });
    fireEvent.change(screen.getByLabelText("従業員の氏名（必須）"), {
      target: { value: "試し 社員" },
    });
    fireEvent.change(screen.getByLabelText("入社日（必須）"), {
      target: { value: "2026-12-01" },
    });
    const style =
      screen.getByLabelText<HTMLSelectElement>("最初の勤務形態（必須）");
    fireEvent.change(style, { target: { value: style.options[1]!.value } });
    fireEvent.click(screen.getByRole("button", { name: "保存する" }));
    await screen.findByText(/A002を登録しました/);
    fireEvent.click(steps.getByRole("button", { name: "仮のパスワード" }));
    fireEvent.change(screen.getByLabelText("従業員"), {
      target: { value: "A002" },
    });
    fireEvent.change(screen.getByLabelText("発行するパスワード"), {
      target: { value: "kari-2026" },
    });
    fireEvent.click(screen.getByRole("button", { name: "発行する" }));
    await waitFor(() =>
      expect(screen.queryByRole("region", { name: "はじめの登録" })).toBeNull(),
    );
  });

  it("AC-K97 試しのデータの経営者（システム管理者）には、次に登録するものを出さない", async () => {
    await renderWithDemoData("E001");
    expect(screen.queryByRole("region", { name: "はじめの登録" })).toBeNull();
  });

  it("AC-K01 データが無い時は、試しのデータか自社の登録かを選べる", () => {
    render(<App store={createMemoryStore()} />);

    expect(
      screen.getByRole("button", { name: "試しのデータを読み込む" }),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "登録して始める" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "出勤" })).toBeNull();
  });

  it("AC-K47 従業員がまだいない時は、誰も入れないログインの欄を出さず、データを入れると出す", async () => {
    render(<App store={createMemoryStore()} />);
    expect(screen.queryByRole("button", { name: "ログイン" })).toBeNull();

    await loadDemo();
    expect(screen.getByRole("button", { name: "ログイン" })).toBeTruthy();
  });

  it("D-015 試しのデータの説明は、決まった月ではなく読み込んだ月の勤怠と書く", () => {
    render(<App store={createMemoryStore()} />);

    expect(
      screen.getByText(
        /31人（経営、人事、営業、管理、開発、店舗）と、読み込んだ月の勤怠が入ります/,
      ),
    ).toBeTruthy();
    expect(screen.queryByText(/2026年12月の勤怠/)).toBeNull();
  });

  it("AC-K39 AC-K42 試しのデータを読み込むと、済んだことと次にすることを出し、役割を選ぶ最初のボタンへ移る", async () => {
    render(<App store={createMemoryStore()} />);
    await loadDemo();

    expect(screen.getByRole("status").textContent).toMatch(
      /試しのデータを読み込みました。.*役割を選んで試す.*kynt-demo/,
    );
    // 役割を選ぶボタンへの移動は、読み込みの後の描画の effect で行うので、待ってから確かめる
    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole("button", { name: "従業員として入る" }),
      ),
    );
  });

  it.each([
    ["従業員", "田中 翔太", "打刻"],
    ["上長", "鈴木 健一", "承認"],
    ["人事・労務", "佐藤 由美", "締めと出力"],
    ["経営者", "高橋 誠", "状況"],
    ["監査", "加藤 恵", "監査ログ"],
  ])(
    "AC-K42 %sを選ぶと、パスワードを入れずに%sで入り、その役割の画面（%s）が開く",
    async (role, name, tab) => {
      render(<App store={createMemoryStore()} />);
      await loadDemo();
      fireEvent.click(
        screen.getByRole("button", { name: `${role}として入る` }),
      );

      await screen.findByRole("button", { name: "ログアウト" });
      expect(
        screen.getByText(new RegExp(`^${name}（`), {
          selector: ".signed-in-name",
        }),
      ).toBeTruthy();
      expect(
        within(screen.getByRole("navigation", { name: "画面の切り替え" }))
          .getAllByRole("button", { pressed: true })
          .map((b) => b.textContent),
      ).toEqual([expect.stringMatching(new RegExp(`^${tab}`))]);
    },
  );

  it("AC-K54 T-11 働き方を選ぶと、パスワードを入れずにその働き方の人で入り、勤務表が開く", async () => {
    render(<App store={createMemoryStore()} />);
    await loadDemo();
    expect(screen.getByText(/^働き方を選んで試す（11種類）/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "フレックスで試す" }));

    await screen.findByRole("button", { name: "ログアウト" });
    expect(screen.getAllByText(/^林 千尋（/).length).toBeGreaterThan(0);
    expect(
      screen
        .getAllByRole("button", { pressed: true })
        .map((b) => b.textContent),
    ).toEqual([expect.stringMatching(/^勤務表/)]);
  });

  it("AC-K60 前の版で読み込んだ試しのデータが残っていると、置き換え方を出す", async () => {
    const store = createMemoryStore();
    await loadTestData(store, new Date());
    const [settings] = store.read<Record<string, unknown>>(
      CollectionName.settings,
    );
    store.write(CollectionName.settings, [
      { ...settings, demoDataVersion: undefined },
    ]);
    render(<App store={store} />);

    expect(
      screen.getByText(/前の版で読み込んだ試しのデータが残っています/),
    ).toBeTruthy();
  });

  it("AC-K60 今の版の試しのデータでは、置き換え方を出さない", async () => {
    render(<App store={createMemoryStore()} />);
    await loadDemo();

    expect(screen.queryByText(/前の版で読み込んだ試しのデータ/)).toBeNull();
  });

  it("AC-K42 自社で始めた会社では、役割を選ぶ欄を出さない", async () => {
    render(<App store={createMemoryStore()} />);
    fireEvent.change(screen.getByLabelText("会社の名前（必須）"), {
      target: { value: "架空商事" },
    });
    fireEvent.change(screen.getByLabelText("管理者の番号（必須）"), {
      target: { value: "A001" },
    });
    fireEvent.change(screen.getByLabelText("管理者の氏名（必須）"), {
      target: { value: "管理 太郎" },
    });
    fireEvent.change(
      screen.getByLabelText("管理者のパスワード（必須、8文字以上）"),
      { target: { value: "kakuu-pass-1" } },
    );
    fireEvent.click(screen.getByRole("button", { name: "登録して始める" }));
    await waitFor(() =>
      expect(screen.queryByRole("heading", { name: "はじめに" })).toBeNull(),
    );

    expect(
      screen.queryByRole("heading", { name: "役割を選んで試す" }),
    ).toBeNull();
  });

  it("AC-K39 ログアウトすると、従業員番号の欄へ移る", async () => {
    render(<App store={createMemoryStore()} />);
    await loadDemo();
    await loginAs("E004");

    logoutNow();

    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByLabelText("従業員番号")),
    );
    expect(screen.getByRole("status").textContent).toBe("");
  });

  it("パスワードが違うとログインできず、理由を出す", async () => {
    render(<App store={createMemoryStore()} />);
    await loadDemo();
    fireEvent.change(screen.getByLabelText("従業員番号"), {
      target: { value: "E010" },
    });
    fireEvent.change(screen.getByLabelText("パスワード"), {
      target: { value: "wrong" },
    });
    fireEvent.click(screen.getByRole("button", { name: "ログイン" }));

    expect((await screen.findByRole("alert")).textContent).toBe(
      "従業員番号かパスワードが違います。",
    );
    expect(screen.queryByRole("button", { name: "出勤" })).toBeNull();
  });

  it("パスワードを変えると、ログアウトの後は新しいパスワードで入る", async () => {
    await renderWithDemoData();
    fireEvent.click(screen.getByRole("button", { name: "パスワード" }));
    fireEvent.change(screen.getByLabelText("今のパスワード"), {
      target: { value: testPassword },
    });
    fireEvent.change(screen.getByLabelText(/新しいパスワード/), {
      target: { value: "kinmu-2026" },
    });
    fireEvent.click(screen.getByRole("button", { name: "変える" }));
    await screen.findByText("パスワードを変えました。");

    logoutNow();
    await loginAs("E010", "kinmu-2026");

    expect(screen.getByRole("button", { name: "出勤" })).toBeTruthy();
  });

  it("AC-K76 在宅を選んで出勤した人は、次にログインした時も働く場所が在宅で始まる", async () => {
    await renderWithDemoData();
    fireEvent.change(screen.getByLabelText("働く場所"), {
      target: { value: "remote" },
    });
    fireEvent.click(screen.getByRole("button", { name: "出勤" }));

    logoutNow();
    await loginAs("E010");

    expect((screen.getByLabelText("働く場所") as HTMLSelectElement).value).toBe(
      "remote",
    );
  });

  it("AC-K44 出勤を押すと、今日の打刻に出て、出勤のボタンが消え、勤務中と退勤の大きなボタンになる", async () => {
    await renderWithDemoData();

    fireEvent.click(screen.getByRole("button", { name: "出勤" }));

    const todays = screen.getByRole("list", { name: "今日の打刻" });
    expect(within(todays).getByText(/出勤（出社）/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "出勤" })).toBeNull();
    expect(screen.getByText(/^勤務中（\d\d:\d\dから）$/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "退勤" }).classList).toContain(
      "punch-primary",
    );
    expect(screen.getByRole("button", { name: "休憩の開始" })).toBeTruthy();
    // 私用で抜ける中抜けは、休憩の開始と並べて押せる。要件 A-12、AC-A12
    expect(screen.getByRole("button", { name: "中抜けの開始" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "休憩の終了" })).toBeNull();
  });

  it("AC-K45 AC-K107 L-04 L-12 最初の画面には知らせを1件だけ出し、上の帯のお知らせで全部を、法令の知らせを打刻漏れより先にして読める", async () => {
    // 人事・労務の E002 には、試しのデータで36協定の予告2件と打刻漏れ2件が出る。上限超過の並びは notices.test の AC-K45
    await renderWithDemoData("E002");

    const region = screen.getByRole("region", { name: "お知らせ" });
    const shown = [...region.querySelectorAll(":scope > ul > li")];
    expect(shown).toHaveLength(1);
    expect(shown[0]?.textContent).toMatch(/E011/);
    const button = screen.getByRole("button", { name: /^お知らせ \d+件$/ });
    const count = Number(button.getAttribute("aria-label")?.match(/\d+/)?.[0]);
    expect(
      within(region).getByRole("button", {
        name: `ほかのお知らせ（${count - 1}件）`,
      }),
    ).toBeTruthy();

    fireEvent.click(button);
    const dialog = screen.getByRole("dialog", { name: "お知らせ" });
    const texts = within(dialog)
      .getAllByRole("listitem")
      .map((li) => li.textContent ?? "");
    expect(texts).toHaveLength(count);
    const firstPunch = texts.findIndex((text) => text.includes("打刻漏れ"));
    expect(firstPunch).toBeGreaterThan(0);
    expect(texts.slice(firstPunch).every((t) => t.includes("打刻漏れ"))).toBe(
      true,
    );
    // 1件ずつ、直しに行くボタンがある
    expect(
      within(dialog).getAllByRole("button", { name: /を開く$/ }),
    ).toHaveLength(count);
    fireEvent.click(
      within(dialog).getAllByRole("button", { name: "36協定を開く" })[0]!,
    );
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(
      screen
        .getByRole("button", { name: "36協定" })
        .getAttribute("aria-pressed"),
    ).toBe("true");
    // ほかの画面では、帯を出さず、件数だけで知らせる
    expect(screen.queryByRole("region", { name: "お知らせ" })).toBeNull();
    expect(
      screen.getByRole("button", { name: `お知らせ ${count}件` }),
    ).toBeTruthy();
  });

  it("AC-K21 AC-K107 ほかのタブでデータが変わると、覚えておいた知らせも作り直す", async () => {
    localStorage.clear();
    const appStorage = scopedStorage(localStorage, releaseKeyPrefix);
    render(<App store={createLocalStorageStore(appStorage)} />);
    await loadDemo();
    await loginAs("E002");
    expect(screen.getAllByText(/吉田 美咲（E011）/).length).toBeGreaterThan(0);
    const other = createCollectionRepositories(
      createLocalStorageStore(appStorage),
    );
    const employee = other.employees.list().find(({ id }) => id === "E011");
    if (!employee) throw new Error("E011 がいない");
    other.employees.save({ ...employee, name: "ほかのタブ 変更" });
    fireEvent(
      window,
      new StorageEvent("storage", {
        key: `${releaseKeyPrefix}${storageKey("employees")}`,
      }),
    );
    expect(
      screen.getAllByText(/ほかのタブ 変更（E011）/).length,
    ).toBeGreaterThan(0);
  });

  it("AC-K107 知らせが無い人には、件数の丸を出さず、開くと「お知らせはありません。」と出る", async () => {
    await renderWithDemoData("E010");
    const button = screen.getByRole("button", { name: "お知らせ" });
    expect(button.querySelector(".tab-count")).toBeNull();
    fireEvent.click(button);
    const dialog = screen.getByRole("dialog", { name: "お知らせ" });
    expect(within(dialog).getByText("お知らせはありません。")).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: "閉じる" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("AC-A17 勤務表の記録なしの日を「欠勤にする」と、欠勤と決めた日に決めた人と時刻が出て、取り消すと記録なしに戻る", async () => {
    await renderWithDemoData("E010");
    fireEvent.click(screen.getByRole("button", { name: "勤務表" }));
    const [decide] = screen.getAllByRole("button", { name: /を欠勤にする$/ });
    const date =
      decide?.getAttribute("aria-label")?.replace("を欠勤にする", "") ?? "";
    fireEvent.click(decide!);

    const section = screen.getByRole("region", { name: "欠勤と決めた日" });
    expect(section.textContent).toContain(`${date}：加藤 恵が`);
    const undo = screen.getByRole("button", {
      name: `${date}の欠勤を取り消す`,
    });
    fireEvent.click(undo);
    expect(screen.queryByRole("region", { name: "欠勤と決めた日" })).toBeNull();
    expect(
      screen.getByRole("button", { name: `${date}を欠勤にする` }),
    ).toBeTruthy();
  });

  it("AC-K73 本人が勤務表の要確認の日の「申請へ」を押すと、日と種類と時刻を入れた申請の欄が開く", async () => {
    await renderWithDemoData("E004");
    fireEvent.click(screen.getByRole("button", { name: "勤務表" }));
    const [go] = screen.getAllByRole("button", { name: /の申請へ$/ });
    const date = go?.getAttribute("aria-label")?.replace("の申請へ", "") ?? "";
    fireEvent.click(go!);

    expect((screen.getByLabelText("対象の日") as HTMLInputElement).value).toBe(
      date,
    );
    const kind = (screen.getByLabelText("申請の種類") as HTMLSelectElement)
      .value;
    expect(["punchCorrection", "overtime", "holidayWork"]).toContain(kind);
    if (kind === "punchCorrection") {
      // 決まった時刻は欄に入れず、参考として文字で見せる。実際より短い時間が残らないように（AC-K73）
      expect((screen.getByLabelText("時刻") as HTMLInputElement).value).toBe(
        "",
      );
      expect(
        document.getElementById("corrected-time-hint")?.textContent,
      ).toContain("実際に働いた時刻を入れてください。");
    }
  });

  it("AC-K77 勤務表は、この月に時間の無い詳しい列を最初は隠し、「すべての列を出す」で出し、もう一度押すと隠す", async () => {
    await renderWithDemoData("E004");
    fireEvent.click(screen.getByRole("button", { name: "勤務表" }));
    const table = screen.getByRole("table", {
      name: /さんの\d{4}-\d{2}の勤務表/,
    });
    const headers = () =>
      within(table)
        .getAllByRole("columnheader")
        .map((th) => th.textContent);
    // いつも出す列
    for (const name of ["出勤", "退勤", "休憩", "実労働", "法定外", "状態"]) {
      expect(headers()).toContain(name);
    }
    const detail = ["所定外", "深夜", "法定休日", "所定休日"];
    const hiddenAtFirst = detail.filter((name) => !headers().includes(name));
    expect(hiddenAtFirst.length).toBeGreaterThan(0);
    // 時間のある詳しい列は、隠さない
    for (const name of detail.filter((n) => headers().includes(n))) {
      const index = headers().indexOf(name);
      const values = within(table)
        .getAllByRole("row")
        .slice(1)
        .map((row) => within(row).getAllByRole("cell")[index]?.textContent);
      expect(values.some((value) => value !== "")).toBe(true);
    }
    const toggle = screen.getByRole("button", { name: "すべての列を出す" });
    expect(toggle.closest("p")?.textContent).toContain(
      hiddenAtFirst.join("、"),
    );
    fireEvent.click(toggle);
    expect(headers()).toEqual(expect.arrayContaining(detail));
    fireEvent.click(screen.getByRole("button", { name: "時間の無い列を隠す" }));
    for (const name of hiddenAtFirst) {
      expect(headers()).not.toContain(name);
    }
  });

  it("AC-K79 自分で入れた日は、申請の種類を変えると空になり、入れ直す知らせが出る。最初の今日の日と、勤務表の「申請へ」から入れた日は残る", async () => {
    await renderWithDemoData("E004");
    fireEvent.click(screen.getByRole("button", { name: "申請" }));
    const date = () => screen.getByLabelText("対象の日") as HTMLInputElement;
    const kind = () => screen.getByLabelText("申請の種類") as HTMLSelectElement;
    const today = date().value;

    fireEvent.change(kind(), { target: { value: "remote" } });
    expect(date().value).toBe(today);

    fireEvent.change(date(), { target: { value: "2026-12-03" } });
    fireEvent.change(kind(), { target: { value: "overtime" } });
    expect(date().value).toBe("");
    expect(
      screen.getByText("申請の種類を変えたので、日を入れ直してください。"),
    ).toBeTruthy();
    fireEvent.change(date(), { target: { value: "2026-12-04" } });
    expect(
      screen.queryByText("申請の種類を変えたので、日を入れ直してください。"),
    ).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "勤務表" }));
    const [go] = screen.getAllByRole("button", { name: /の申請へ$/ });
    const prefilled =
      go?.getAttribute("aria-label")?.replace("の申請へ", "") ?? "";
    fireEvent.click(go!);
    fireEvent.change(kind(), { target: { value: "remote" } });
    expect(date().value).toBe(prefilled);
  });

  it("AC-K73 打刻修正の時刻は空で始まり、空のまま出すと、実際に働いた時刻が要ると欄のそばに出る。休憩は両方を申請する注意が出る", async () => {
    await renderWithDemoData("E004");
    fireEvent.click(screen.getByRole("button", { name: "申請" }));
    fireEvent.change(screen.getByLabelText("申請の種類"), {
      target: { value: "punchCorrection" },
    });
    const time = screen.getByLabelText("時刻") as HTMLInputElement;
    expect(time.value).toBe("");
    fireEvent.change(screen.getByLabelText("打刻の種類"), {
      target: { value: "breakStart" },
    });
    expect(time.value).toBe("");
    expect(screen.getByLabelText("休憩の打刻修正の注意").textContent).toContain(
      "1つの申請で両方を直せます",
    );
    fireEvent.change(screen.getByLabelText("理由（必須）"), {
      target: { value: "打刻を忘れたため" },
    });
    fireEvent.submit(time.closest("form")!);
    expect(time.getAttribute("aria-invalid")).toBe("true");
    expect(document.body.textContent).toContain(
      "打刻修正には、正しい打刻の種類と、実際に働いた時刻が必要です。",
    );
  });

  it("AC-K75 人事・労務のパスワードのタブに発行の欄が出て、選べるのはまだパスワードの無い従業員だけ", async () => {
    await renderWithDemoData("E002");
    fireEvent.click(screen.getByRole("button", { name: "パスワード" }));
    expect(
      screen.getByRole("heading", { name: "パスワードの発行" }),
    ).toBeTruthy();
    const target = screen.getByLabelText("従業員") as HTMLSelectElement;
    // デモの人はみなパスワードがあるので、人事・労務が選べる人はいない
    expect(within(target).queryByRole("option", { name: /E003/ })).toBeNull();
  });

  it("AC-D33 休憩開始を選ぶと休憩の終わりの時刻の欄が出て、始まりと終わりを1つの申請で出せる。休憩終了を選ぶと、休憩開始にすれば両方を直せると出る", async () => {
    await renderWithDemoData("E004");
    fireEvent.click(screen.getByRole("button", { name: "申請" }));
    fireEvent.change(screen.getByLabelText("申請の種類"), {
      target: { value: "punchCorrection" },
    });
    fireEvent.change(screen.getByLabelText("打刻の種類"), {
      target: { value: "breakEnd" },
    });
    expect(screen.queryByLabelText("休憩の終わりの時刻")).toBeNull();
    expect(screen.getByLabelText("休憩の打刻修正の注意").textContent).toContain(
      "打刻の種類を「休憩開始」にすると",
    );
    fireEvent.change(screen.getByLabelText("打刻の種類"), {
      target: { value: "breakStart" },
    });
    const date = screen.getByLabelText("対象の日") as HTMLInputElement;
    const yesterday = addDays(date.value, -1);
    fireEvent.change(date, { target: { value: yesterday } });
    fireEvent.change(screen.getByLabelText("時刻"), {
      target: { value: "12:00" },
    });
    fireEvent.change(screen.getByLabelText("休憩の終わりの時刻"), {
      target: { value: "13:00" },
    });
    fireEvent.change(screen.getByLabelText("理由（必須）"), {
      target: { value: "休憩の打刻を忘れたため" },
    });
    fireEvent.click(screen.getByRole("button", { name: "申請する" }));

    expect(document.body.textContent).toContain("申請しました。");
    const mine = screen.getByRole("list", { name: "自分の申請" });
    expect(mine.textContent).toContain("休憩の開始 12:00 休憩の終了 13:00");
  });

  it("AC-K74 18歳未満の印を付けて18歳になる日を空のまま保存すると、断って日の欄に誤りの印を付ける", async () => {
    await renderWithDemoData("E002");
    fireEvent.click(screen.getByRole("button", { name: "従業員" }));
    fireEvent.click(screen.getByRole("button", { name: "E005を変える" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "18歳未満の人" }));
    fireEvent.click(screen.getByRole("button", { name: "保存する" }));
    expect(
      await screen.findByText(/18歳未満の人は、18歳になる日を入れてください。/),
    ).toBeTruthy();
    expect(
      screen
        .getByLabelText("18歳になる日（18歳になったら空にし、印を外す）")
        .getAttribute("aria-invalid"),
    ).toBe("true");
  });

  it("AC-K74 新しい従業員の欄は、当てはまる人だけの項目を見出しと条件だけで閉じて出し、18歳未満と運転の業務は印で答えてもらう", async () => {
    await renderWithDemoData("E002");
    fireEvent.click(screen.getByRole("button", { name: "従業員" }));
    fireEvent.click(
      screen.getByRole("button", { name: "新しい従業員を登録する" }),
    );
    const disclosures = [
      ...document.querySelectorAll<HTMLDetailsElement>(
        "details.form-disclosure",
      ),
    ];
    expect(disclosures.length).toBeGreaterThanOrEqual(5);
    expect(disclosures.every((d) => !d.open)).toBe(true);
    expect(
      disclosures.map((d) => d.querySelector("summary")?.textContent ?? ""),
    ).toContain("休業や休職の期間（育児休業、介護休業、休職などの人）");
    expect(screen.getByRole("checkbox", { name: "18歳未満の人" })).toBeTruthy();
    expect(
      screen.getByRole("checkbox", { name: "自動車の運転の業務" }),
    ).toBeTruthy();
    expect(screen.queryByLabelText(/18歳になる日/)).toBeNull();
  });

  it("AC-K57 勤務表で手を打つ要る日は、日付の横に印が付き、行に色が付く。理由は同じ行の状態の列にある", async () => {
    await renderWithDemoData("E004");
    fireEvent.click(screen.getByRole("button", { name: "勤務表" }));

    const flagged = document.querySelectorAll("tr.needs-attention");
    expect(flagged.length).toBeGreaterThan(0);
    for (const row of flagged) {
      const cells = row.querySelectorAll("td");
      const flag = cells[0]?.querySelector(".day-flag");
      expect(flag?.textContent).toBe("要確認");
      // 状態の列は、右の端の操作の列の左。手を打つ要る印だけが注意の色になる
      const marks = [
        ...(cells[cells.length - 2]?.querySelectorAll(".day-mark-attention") ??
          []),
      ].map((mark) => mark.textContent);
      expect(marks.length).toBeGreaterThan(0);
      for (const mark of marks) {
        expect(mark).toMatch(
          /記録なし|打刻漏れ|休憩不足|長時間|申請なし|^申請より/,
        );
      }
    }
    // 遅刻や早退だけの知らせは、注意の色にしない
    for (const mark of document.querySelectorAll(".day-mark")) {
      if (/^(遅刻|早退)/.test(mark.textContent)) {
        expect(mark.className).toBe("day-mark");
      }
    }
    // 印の無い行の日付の欄は、日付と曜日だけ。年は読み上げに残す
    const plain = document.querySelector(
      "table.dense tbody tr:not(.needs-attention) td",
    );
    expect(plain?.querySelector(".sr-only")?.textContent).toMatch(
      /^\d{4}-\d{2}-\d{2}$/,
    );
    expect(plain?.querySelector("[aria-hidden]")?.textContent).toMatch(
      /^\d{1,2}\/\d{1,2}（[日月火水木金土]）$/,
    );
    expect(plain?.querySelector(".day-flag")).toBeNull();
  });

  it("AC-K108 勤務表の上の合計に要確認の日数が出て、押すと最初の要確認の日の行へ移る。要確認の日が無い月は0日と出て、押せない", async () => {
    await renderWithDemoData("E004");
    fireEvent.click(screen.getByRole("button", { name: "勤務表" }));
    const scrolled = vi.fn();
    Element.prototype.scrollIntoView = scrolled;

    const flagged = document.querySelectorAll("tr.needs-attention");
    fireEvent.click(
      screen.getByRole("button", {
        name: `要確認${flagged.length}日。最初の日へ動く`,
      }),
    );
    expect(scrolled).toHaveBeenCalledTimes(1);
    expect(scrolled.mock.contexts[0]).toBe(flagged[0]);
    // 続けて押した分で何かが決まらないよう、ボタンではなく行へ移る
    expect(document.activeElement).toBe(flagged[0]);

    fireEvent.change(screen.getByLabelText("月"), {
      target: { value: "2027-03" },
    });
    const totals = screen.getByLabelText("2027-03の合計");
    expect(
      within(totals).getByText("要確認").nextElementSibling?.textContent,
    ).toBe("0日");
    expect(within(totals).queryByRole("button")).toBeNull();
  });

  it("AC-K48 打刻の画面で、今日と今月の働いた時間が見え、今月の分は勤務表の合計と同じ", async () => {
    await renderWithDemoData("E004");

    const hours = screen.getByLabelText("働いた時間");
    expect(within(hours).getByText("今日の実労働")).toBeTruthy();
    const monthOnPunch =
      within(hours).getByText("今月の実労働").nextElementSibling?.textContent;
    expect(monthOnPunch).toMatch(/^\d+:\d\d$/);

    fireEvent.click(screen.getByRole("button", { name: "勤務表" }));
    const totals = screen.getByLabelText(/の合計$/);
    expect(
      within(totals).getByText("実労働").nextElementSibling?.textContent,
    ).toBe(monthOnPunch);
  });

  it("AC-K44 打刻した直後の少しの間は、打刻のボタンを押せず、二度押しで退勤が残らない", async () => {
    await renderWithDemoData();
    const now = Date.now();
    vi.useFakeTimers({
      toFake: ["Date", "setTimeout", "clearTimeout"],
      now,
    });

    fireEvent.click(screen.getByRole("button", { name: "出勤" }));
    const clockOut = screen.getByRole("button", { name: "退勤" });
    expect((clockOut as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(clockOut);
    const todays = screen.getByRole("list", { name: "今日の打刻" });
    expect(within(todays).queryByText(/退勤/)).toBeNull();

    act(() => vi.advanceTimersByTime(doublePressGuard));
    expect(
      (screen.getByRole("button", { name: "退勤" }) as HTMLButtonElement)
        .disabled,
    ).toBe(false);
  });

  it("AC-K51 打刻すると、打刻したことと、押せない間はその理由が文で出る", async () => {
    await renderWithDemoData();
    const now = Date.now();
    vi.useFakeTimers({
      toFake: ["Date", "setTimeout", "clearTimeout"],
      now,
    });

    fireEvent.click(screen.getByRole("button", { name: "出勤" }));
    expect(screen.getByRole("status").textContent).toBe("出勤を打刻しました。");
    const reason = "二度押しを防ぐため、少しの間ボタンを押せません。";
    expect(screen.getByText(reason)).toBeTruthy();

    act(() => vi.advanceTimersByTime(doublePressGuard));
    expect(screen.queryByText(reason)).toBeNull();
  });

  it("L-21 AC-K03 K-09 I-01 監査ログを保存できない時は、打刻も残さず、保存できなかったことを出す", async () => {
    const inner = createMemoryStore();
    let full = false;
    const store: CollectionStore = {
      ...inner,
      write: (name, items) => {
        if (full && name === "auditLogs") throw new StorageFullError();
        inner.write(name, items);
      },
    };
    render(<App store={store} />);
    await loadDemo();
    await loginAs("E010");
    const punches = () =>
      createCollectionRepositories(inner).punches.listByEmployee("E010");
    const before = punches();
    full = true;

    fireEvent.click(screen.getByRole("button", { name: "出勤" }));

    // 起きたこと、変更を戻したこと、データは消えていないこと、次にすることの4つを出す
    expect(screen.getByRole("alert").textContent).toMatch(
      /容量がいっぱいのため、この操作を保存できませんでした。この操作の変更は元に戻しました。それまでのデータは消えていません。.*「データ管理」の「JSONで書き出す」.*「容量が満ちた時」/,
    );
    const todays = screen.getByRole("list", { name: "今日の打刻" });
    expect(within(todays).queryByText(/出勤/)).toBeNull();
    expect(punches()).toEqual(before);
  });

  it("AC-K14 AC-K03 保存の容量がいっぱいでもログインでき、記録を残せなかったことと次にすることを出し、データ管理を開ける", async () => {
    const inner = createMemoryStore();
    let full = false;
    const store: CollectionStore = {
      ...inner,
      write: (name, items) => {
        if (full && name === "auditLogs") throw new StorageFullError();
        inner.write(name, items);
      },
    };
    render(<App store={store} />);
    await loadDemo();
    const logs = () => createCollectionRepositories(inner).auditLogs.list();
    const before = logs();
    full = true;

    await loginAs("E001");

    expect(screen.getByRole("alert").textContent).toMatch(
      /ログインの記録を残せませんでした。ログインはできています。それまでのデータは消えていません。.*「JSONで書き出す」.*「容量が満ちた時」/,
    );
    fireEvent.click(screen.getByRole("button", { name: "データ管理" }));
    expect(screen.getByRole("button", { name: "JSONで書き出す" })).toBeTruthy();

    // ほかの操作は、今までどおり保存できなかったことを出し、元に戻す
    fireEvent.click(screen.getByRole("button", { name: "打刻" }));
    fireEvent.click(screen.getByRole("button", { name: "出勤" }));
    expect(screen.getByRole("alert").textContent).toMatch(
      /保存できませんでした。この操作の変更は元に戻しました。それまでのデータは消えていません。/,
    );

    logoutNow();
    expect(screen.getByRole("heading", { name: "ログイン" })).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toMatch(
      /ログアウトの記録を残せませんでした。ログアウトはできています。/,
    );
    expect(logs()).toEqual(before);
  });

  it("AC-J04 I-01 画面でログインに失敗しても、失敗したことは監査ログに残る", async () => {
    const store = createMemoryStore();
    render(<App store={store} />);
    await loadDemo();

    fireEvent.change(screen.getByLabelText("従業員番号"), {
      target: { value: "E010" },
    });
    fireEvent.change(screen.getByLabelText("パスワード"), {
      target: { value: "wrong-password" },
    });
    fireEvent.click(screen.getByRole("button", { name: "ログイン" }));
    await screen.findByText("従業員番号かパスワードが違います。");

    expect(
      createCollectionRepositories(store).auditLogs.list().at(-1),
    ).toMatchObject({ action: "loginFailed", actorId: "E010" });
  });

  it("AC-J04 ログインに失敗した知らせは、次のログインを始めた時に消え、成功した後の画面に残らない", async () => {
    render(<App store={createMemoryStore()} />);
    await loadDemo();
    fireEvent.change(screen.getByLabelText("従業員番号"), {
      target: { value: "E010" },
    });
    fireEvent.change(screen.getByLabelText("パスワード"), {
      target: { value: "wrong-password" },
    });
    fireEvent.click(screen.getByRole("button", { name: "ログイン" }));
    await screen.findByText("従業員番号かパスワードが違います。");

    fireEvent.change(screen.getByLabelText("パスワード"), {
      target: { value: testPassword },
    });
    fireEvent.click(screen.getByRole("button", { name: "ログイン" }));

    // パスワードを確かめている間も、前の失敗の知らせは出さない
    expect(screen.queryByRole("alert")).toBeNull();
    await screen.findByRole("button", { name: "ログアウト" });
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("AC-J06 J-03 ログインの状態はタブの保存先から戻す。同じタブの読み直しでは保たれ、開き直したタブではログインし直す", async () => {
    /** タブごとの保存先（sessionStorage）の代わり */
    const tabStorage = () => {
      const items = new Map<string, string>();
      return {
        getItem: (key: string) => items.get(key) ?? null,
        setItem: (key: string, value: string) => void items.set(key, value),
        removeItem: (key: string) => void items.delete(key),
      } as unknown as Storage;
    };
    const store = createMemoryStore();
    const tab = tabStorage();
    const first = render(
      <App store={store} session={createStorageSession(tab)} />,
    );
    await loadDemo();
    await loginAs("E010");
    first.unmount();

    // 同じタブで読み直す
    const reloaded = render(
      <App store={store} session={createStorageSession(tab)} />,
    );
    expect(screen.getByRole("button", { name: "ログアウト" })).toBeTruthy();
    reloaded.unmount();

    // タブを閉じて開き直すと、タブの保存先は空から始まる
    render(<App store={store} session={createStorageSession(tabStorage())} />);
    expect(screen.getByRole("heading", { name: "ログイン" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "ログアウト" })).toBeNull();
  });

  it("システム管理者でログインすると、データ管理の画面を開ける", async () => {
    await renderWithDemoData();
    expect(screen.queryByRole("button", { name: "データ管理" })).toBeNull();

    await switchUser("E001");

    expect(screen.getByRole("button", { name: "データ管理" })).toBeTruthy();
  });
});

describe("申請と承認の画面", () => {
  it("AC-D26 上長が部下の代わりに残業を申請でき、承認のタブに代わりの申請と出て、従業員には選ぶ欄が出ない", async () => {
    await renderWithDemoData("E001");
    fireEvent.click(screen.getByRole("button", { name: "申請" }));
    fireEvent.change(screen.getByLabelText("誰の申請か"), {
      target: { value: "E010" },
    });
    fireEvent.change(screen.getByLabelText("理由"), {
      target: { value: "打刻を忘れた分" },
    });
    fireEvent.click(screen.getByRole("button", { name: "申請する" }));
    await screen.findByText(/さんの代わりに申請しました。/);
    // 代わりに申請した上長は承認できず、E010 にはほかの承認者がいないので、人事・労務が承認する
    expect(screen.queryByRole("button", { name: "承認（1件）" })).toBeNull();
    await switchUser("E002");
    fireEvent.click(screen.getByRole("button", { name: "承認（1件）" }));
    expect(screen.getByText(/が代わりに申請/)).toBeTruthy();

    await switchUser("E010");
    fireEvent.click(screen.getByRole("button", { name: "申請" }));
    expect(screen.queryByLabelText("誰の申請か")).toBeNull();
    expect(
      within(screen.getByRole("list", { name: "自分の申請" })).getByText(
        /さんが代わりに申請/,
      ),
    ).toBeTruthy();
  });

  it("AC-A13 人事・労務が勤務先の一覧を決めると、打刻の場所の名前で選べる", async () => {
    await renderWithDemoData("E002");
    fireEvent.click(screen.getByRole("button", { name: "会社のルール" }));
    fireEvent.click(screen.getByRole("button", { name: "勤務先" }));
    fireEvent.change(
      screen.getByLabelText(
        "勤務先の名前（1行に1つ、読点かカンマで区切ってもよい）",
      ),
      {
        target: { value: "駅前店\n西の現場" },
      },
    );
    fireEvent.click(
      screen.getByRole("button", { name: "勤務先の一覧を決める" }),
    );
    expect(screen.getByText("勤務先の一覧を決めました。")).toBeTruthy();

    await switchUser("E004");
    fireEvent.click(screen.getByRole("button", { name: "打刻" }));
    const place = screen.getByLabelText("場所の名前（任意）");
    expect(place.getAttribute("list")).toBe("work-site-options");
    const options = [
      ...document.querySelectorAll("#work-site-options option"),
    ].map((option) => option.getAttribute("value"));
    expect(options).toEqual(["駅前店", "西の現場"]);
  });

  it("AC-D29 残業を2段の承認にすると、上長の承認の後に上長の上長が承認して決まる", async () => {
    await renderWithDemoData("E002");
    fireEvent.click(screen.getByRole("button", { name: "会社のルール" }));
    fireEvent.click(screen.getByRole("button", { name: "休息と承認" }));
    fireEvent.click(screen.getByLabelText("残業を2段の承認にする"));
    fireEvent.click(screen.getByRole("button", { name: "2段の承認を決める" }));
    expect(
      screen.getByText("2段の承認にする申請の種類を決めました。"),
    ).toBeTruthy();

    await switchUser("E004");
    fireEvent.click(screen.getByRole("button", { name: "申請" }));
    fireEvent.change(screen.getByLabelText("時間"), { target: { value: "1" } });
    fireEvent.change(screen.getByLabelText("理由"), {
      target: { value: "締め" },
    });
    fireEvent.click(screen.getByRole("button", { name: "申請する" }));

    await switchUser("E003");
    fireEvent.click(screen.getByRole("button", { name: /^承認（/ }));
    const mine = within(screen.getByRole("list", { name: "承認待ちの申請" }))
      .getAllByRole("listitem")
      .find((item) => item.textContent?.includes("田中 翔太"))!;
    fireEvent.click(within(mine).getByRole("button", { name: "承認する" }));
    fireEvent.click(screen.getByRole("button", { name: "承認を確定する" }));
    expect(
      screen.getByText(
        "1段目を承認しました。2段目の承認者が承認すると決まります。",
      ),
    ).toBeTruthy();

    await switchUser("E004");
    fireEvent.click(screen.getByRole("button", { name: "申請" }));
    expect(
      within(screen.getByRole("list", { name: "自分の申請" })).getByText(
        /1段目は承認済み/,
      ),
    ).toBeTruthy();

    await switchUser("E001");
    fireEvent.click(screen.getByRole("button", { name: /^承認（/ }));
    const second = within(screen.getByRole("list", { name: "承認待ちの申請" }))
      .getAllByRole("listitem")
      .find((item) => item.textContent?.includes("田中 翔太"))!;
    expect(second.textContent).toContain("2段目の承認を待っています");
    fireEvent.click(within(second).getByRole("button", { name: "承認する" }));
    fireEvent.click(screen.getByRole("button", { name: "承認を確定する" }));
    expect(screen.getByText("承認しました。")).toBeTruthy();
  });

  it("AC-K106 自分の申請は、確かめてから取り消す。確かめの欄は1つだけ開き、取り消すのは確かめた1件だけ", async () => {
    await renderWithDemoData();
    fireEvent.click(screen.getByRole("button", { name: "申請" }));
    for (const date of ["2026-12-10", "2026-12-11"]) {
      fireEvent.change(screen.getByLabelText("対象の日"), {
        target: { value: date },
      });
      fireEvent.change(screen.getByLabelText("時間"), {
        target: { value: "1" },
      });
      fireEvent.change(screen.getByLabelText("理由"), {
        target: { value: "締め" },
      });
      fireEvent.click(screen.getByRole("button", { name: "申請する" }));
    }
    const rowOf = (date: string) =>
      within(screen.getByRole("list", { name: "自分の申請" }))
        .getAllByRole("listitem")
        .find((item) => item.textContent?.includes(date))!;
    const press = (date: string, name: string) =>
      fireEvent.click(within(rowOf(date)).getByRole("button", { name }));
    const confirms = () =>
      screen.queryAllByRole("button", { name: "取り消しを確定する" });

    press("2026-12-10", "取り消す");
    press("2026-12-11", "取り消す");
    expect(confirms()).toHaveLength(1);
    // キーボードの位置はボタンに移るので、どの申請かと、戻せないことを、読み上げの説明で伝える
    expect(descriptionOf(confirms()[0]!)).toMatch(
      /2026-12-11.*残業.*の申請を取り消します。取り消した申請は戻せません。/,
    );
    press("2026-12-11", "やめる");
    expect(confirms()).toHaveLength(0);
    expect(screen.queryByText("申請を取り消しました。")).toBeNull();

    press("2026-12-10", "取り消す");
    press("2026-12-10", "取り消しを確定する");
    expect(screen.getByText("申請を取り消しました。")).toBeTruthy();
    expect(rowOf("2026-12-10").textContent).not.toContain("承認待ち");
    expect(rowOf("2026-12-11").textContent).toContain("承認待ち");
  });

  it("AC-D36 自分の申請は、出したばかりの申請をいちばん上に出し、前の申請をたたむ", async () => {
    await renderWithDemoData("E002");
    fireEvent.click(screen.getByRole("button", { name: "申請" }));
    const itemsOf = (name: string) =>
      within(screen.getByRole("list", { name }))
        .getAllByRole("listitem")
        .map((item) => item.textContent);
    const olderCount = () =>
      Number(/\d+/.exec(screen.getByText(/^前の申請（/).textContent)![0]);
    expect(itemsOf("自分の申請")).toHaveLength(10);
    const before = olderCount();
    // 何件あるかを1行で出し、押すまで中身を見せない
    expect(
      screen
        .getByText(/^前の申請（/)
        .closest("details")!
        .hasAttribute("open"),
    ).toBe(false);

    // 対象の日がいちばん古くても、出したばかりなら上に出る
    fireEvent.change(screen.getByLabelText("対象の日"), {
      target: { value: "2026-12-01" },
    });
    fireEvent.change(screen.getByLabelText("時間"), {
      target: { value: "1" },
    });
    fireEvent.change(screen.getByLabelText("理由"), {
      target: { value: "締め" },
    });
    fireEvent.click(screen.getByRole("button", { name: "申請する" }));
    expect(itemsOf("自分の申請")[0]).toMatch(/^2026-12-01.*残業.*承認待ち/);
    expect(itemsOf("自分の申請")).toHaveLength(10);
    expect(olderCount()).toBe(before + 1);
  });

  it("AC-D37 申請が差し戻されると、本人の申請のタブに件数が出て、出し直すと消える", async () => {
    await renderWithDemoData();
    const nav = () =>
      within(screen.getByRole("navigation", { name: "画面の切り替え" }));
    const submit = () => {
      fireEvent.click(nav().getByRole("button", { name: /^申請/ }));
      fireEvent.change(screen.getByLabelText("対象の日"), {
        target: { value: "2026-12-10" },
      });
      fireEvent.change(screen.getByLabelText("時間"), {
        target: { value: "1" },
      });
      fireEvent.change(screen.getByLabelText("理由"), {
        target: { value: "締め" },
      });
      fireEvent.click(screen.getByRole("button", { name: "申請する" }));
    };
    submit();
    expect(nav().getByRole("button", { name: "申請" })).toBeTruthy();

    await switchUser("E001");
    fireEvent.click(screen.getByRole("button", { name: "承認（1件）" }));
    fireEvent.click(screen.getByRole("button", { name: "差し戻す" }));
    fireEvent.change(screen.getByLabelText("本人に伝えること（必須）"), {
      target: { value: "時間を直してください" },
    });
    fireEvent.click(screen.getByRole("button", { name: "差し戻しを確定する" }));
    // 差し戻した上長のタブには出さない
    expect(nav().getByRole("button", { name: "申請" })).toBeTruthy();

    await switchUser("E010");
    expect(
      nav().getByRole("button", { name: "申請（差し戻し1件）" }).textContent,
    ).toBe("申請");
    submit();
    expect(nav().getByRole("button", { name: "申請" })).toBeTruthy();
  });

  it("AC-D38 差し戻された申請から「直して出し直す」を押すと、前の中身と差し戻した人の文が出て、直して出すと前の申請が残る", async () => {
    await renderWithDemoData();
    fireEvent.click(screen.getByRole("button", { name: "申請" }));
    const change = (label: string, value: string) =>
      fireEvent.change(screen.getByLabelText(label), { target: { value } });
    const valueOf = (label: string) =>
      (screen.getByLabelText(label) as HTMLInputElement).value;
    const rows = () =>
      within(screen.getByRole("list", { name: "自分の申請" }))
        .getAllByRole("listitem")
        .map((row) => row.textContent);
    const press = (name: string) =>
      fireEvent.click(screen.getByRole("button", { name }));
    change("対象の日", "2026-12-10");
    change("時間", "2");
    change("分", "30");
    change("理由", "棚卸し");
    press("申請する");

    await switchUser("E001");
    press("承認（1件）");
    press("差し戻す");
    change("本人に伝えること（必須）", "日が違います");
    press("差し戻しを確定する");

    await switchUser("E010");
    press("申請（差し戻し1件）");
    expect(rows()[0]).toContain("さんから：日が違います");
    press("直して出し直す");
    const note = screen.getByRole("group", { name: "出し直す申請" });
    expect(document.activeElement).toBe(note);
    expect(note.textContent).toMatch(
      /残業を、直して出し直します。.*日が違います/,
    );
    expect(
      ["対象の日", "時間", "分", "理由"].map((label) => valueOf(label)),
    ).toEqual(["2026-12-10", "2", "30", "棚卸し"]);

    // やめると、欄は初めの形に戻り、押したボタンへ戻る
    press("出し直すのをやめる");
    expect(screen.queryByRole("group", { name: "出し直す申請" })).toBeNull();
    expect(valueOf("理由")).toBe("");
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "直して出し直す" }),
    );

    press("直して出し直す");
    change("対象の日", "2026-12-09");
    press("申請する");
    expect(screen.getByText("申請しました。")).toBeTruthy();
    expect(screen.queryByRole("group", { name: "出し直す申請" })).toBeNull();
    expect(screen.queryByRole("button", { name: "直して出し直す" })).toBeNull();
    expect(screen.getByRole("button", { name: "申請" })).toBeTruthy();
    const rowOf = (date: string) => rows().find((row) => row?.includes(date));
    expect(rowOf("2026-12-09")).toMatch(/残業.*承認待ち/);
    expect(rowOf("2026-12-10")).toMatch(/残業.*差し戻し/);
  });

  it("AC-D13 上長が承認待ちの申請を選んで、確かめてからまとめて承認する", async () => {
    await renderWithDemoData();
    fireEvent.click(screen.getByRole("button", { name: "申請" }));
    for (const date of ["2026-12-10", "2026-12-11"]) {
      fireEvent.change(screen.getByLabelText("対象の日"), {
        target: { value: date },
      });
      fireEvent.change(screen.getByLabelText("時間"), {
        target: { value: "1" },
      });
      fireEvent.change(screen.getByLabelText("理由"), {
        target: { value: "締め" },
      });
      fireEvent.click(screen.getByRole("button", { name: "申請する" }));
    }

    await switchUser("E001");
    fireEvent.click(screen.getByRole("button", { name: "承認（2件）" }));
    const bulk = screen.getByRole("button", {
      name: "選んだ0件をまとめて承認",
    });
    expect((bulk as HTMLButtonElement).disabled).toBe(true);
    screen
      .getAllByRole("checkbox", { name: "まとめて承認に選ぶ" })
      .forEach((box) => fireEvent.click(box));
    fireEvent.click(
      screen.getByRole("button", { name: "選んだ2件をまとめて承認" }),
    );
    fireEvent.click(
      screen.getByRole("button", { name: "まとめての承認を確定" }),
    );

    expect(screen.getByText("2件の申請を承認しました。")).toBeTruthy();
    expect(screen.getByText("承認待ちの申請はありません。")).toBeTruthy();
  });

  it("AC-D35 1件を判断すると、行のあった所に、だれのどの申請をどうしたかが出る。次に判断するか、絞りを変えると消える", async () => {
    await renderWithDemoData("E010");
    fireEvent.click(screen.getByRole("button", { name: "申請" }));
    for (const date of ["2026-12-09", "2026-12-10", "2026-12-11"]) {
      fireEvent.change(screen.getByLabelText("対象の日"), {
        target: { value: date },
      });
      fireEvent.change(screen.getByLabelText("時間"), {
        target: { value: "1" },
      });
      fireEvent.change(screen.getByLabelText("理由"), {
        target: { value: "締め" },
      });
      fireEvent.click(screen.getByRole("button", { name: "申請する" }));
    }
    await switchUser("E001");
    fireEvent.click(screen.getByRole("button", { name: "承認（3件）" }));
    const list = screen.getByRole("list", { name: "承認待ちの申請" });
    // 並びを、日付か、済んだことの文で書き出す
    const places = () =>
      [...list.querySelectorAll("li:not(.request-head)")].map((place) =>
        place.className === "decided-place"
          ? place.textContent
          : /2026-12-\d\d/.exec(place.textContent!)![0],
      );
    const [first, second, third] = places();
    const decide = (index: number, press: string, confirm: string) => {
      const card = within(list).getAllByRole("listitem")[index]!;
      fireEvent.click(within(card).getByRole("button", { name: press }));
      if (press === "差し戻す")
        fireEvent.change(
          within(card).getByLabelText("本人に伝えること（必須）"),
          { target: { value: "確かめてください" } },
        );
      fireEvent.click(within(card).getByRole("button", { name: confirm }));
    };

    decide(1, "承認する", "承認を確定する");
    expect(places()).toEqual([
      first,
      expect.stringMatching(
        new RegExp(`^加藤 恵：${second} 残業.*。承認しました。$`),
      ),
      third,
    ]);
    // 読み上げは、今までどおり上の知らせの欄で1回だけ。文の場所は、承認待ちの件数に数えない
    expect(screen.getAllByRole("status")[0]!.textContent).toBe(
      "承認しました。",
    );
    expect(within(list).getAllByRole("listitem")).toHaveLength(2);

    // 絞りを変えると、並びが変わるので文を消す
    const applicant = screen.getByLabelText("申請した人");
    for (const value of ["E010", ""])
      fireEvent.change(applicant, { target: { value } });
    expect(places()).toEqual([first, third]);
    // 隠していた上の文が出てきて、触っている欄をずらすことも無い（#690 のレビュー）
    expect(screen.getAllByRole("status")[0]!.textContent).toBe("");

    decide(1, "差し戻す", "差し戻しを確定する");
    expect(places()).toEqual([
      first,
      expect.stringMatching(
        new RegExp(`^加藤 恵：${third} 残業.*。差し戻しました。$`),
      ),
    ]);

    // 最後の1件でも、文は残る
    decide(0, "承認する", "承認を確定する");
    expect(places()).toEqual([expect.stringContaining(`${first} 残業`)]);
    expect(screen.getByText("承認待ちの申請はありません。")).toBeTruthy();
  });

  it("AC-D32 上長が申請の種類と人で絞り、表示中の申請をすべて選んでまとめて承認する。絞りで出さなくなった申請は選びから外れ、承認されない", async () => {
    const overtime = async (date: string) => {
      fireEvent.click(screen.getByRole("button", { name: "申請" }));
      fireEvent.change(screen.getByLabelText("対象の日"), {
        target: { value: date },
      });
      fireEvent.change(screen.getByLabelText("時間"), {
        target: { value: "1" },
      });
      fireEvent.change(screen.getByLabelText("理由"), {
        target: { value: "締め" },
      });
      fireEvent.click(screen.getByRole("button", { name: "申請する" }));
    };
    // E010 が2件、E021 が1件の残業を申請する。どちらも上長は E001
    await renderWithDemoData("E010");
    await overtime("2026-12-10");
    await overtime("2026-12-11");
    await switchUser("E021");
    await overtime("2026-12-10");

    await switchUser("E001");
    fireEvent.click(screen.getByRole("button", { name: "承認（3件）" }));
    const applicant = screen.getByLabelText("申請した人") as HTMLSelectElement;
    const optionOf = (id: string) =>
      [...applicant.options].find((o) => o.value === id)?.value ?? "";
    // E021 の申請を選んでから、E010 に絞ると、E021 の申請は選びから外れる
    fireEvent.change(applicant, { target: { value: optionOf("E021") } });
    fireEvent.click(
      screen.getByRole("checkbox", { name: "表示中の1件をすべて選ぶ" }),
    );
    fireEvent.change(applicant, { target: { value: optionOf("E010") } });
    expect(
      screen.getByRole("button", { name: "選んだ0件をまとめて承認" }),
    ).toBeTruthy();
    fireEvent.change(screen.getByLabelText("申請の種類"), {
      target: { value: "overtime" },
    });
    fireEvent.click(
      screen.getByRole("checkbox", { name: "表示中の2件をすべて選ぶ" }),
    );
    fireEvent.click(
      screen.getByRole("button", { name: "選んだ2件をまとめて承認" }),
    );
    fireEvent.click(
      screen.getByRole("button", { name: "まとめての承認を確定" }),
    );

    expect(screen.getByText("2件の申請を承認しました。")).toBeTruthy();
    // E021 の申請は承認されずに残り、絞りが外れて出る
    expect(
      within(screen.getByRole("list", { name: "承認待ちの申請" })).getAllByRole(
        "listitem",
      ),
    ).toHaveLength(1);
  });

  it("AC-D01 AC-D07 従業員が残業を申請すると、上長の承認のタブに件数が出て、承認できる", async () => {
    await renderWithDemoData();
    fireEvent.click(screen.getByRole("button", { name: "申請" }));
    fireEvent.change(screen.getByLabelText("時間"), {
      target: { value: "2" },
    });
    fireEvent.change(screen.getByLabelText("分"), {
      target: { value: "30" },
    });
    fireEvent.change(screen.getByLabelText("理由"), {
      target: { value: "締め" },
    });
    fireEvent.click(screen.getByRole("button", { name: "申請する" }));

    await switchUser("E001");
    fireEvent.click(screen.getByRole("button", { name: "承認（1件）" }));
    // 予定の時間は、時間と分で入れた合計が、承認する人に出る
    expect(screen.getByText(/残業（事前） 予定 2:30/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "承認する" }));
    fireEvent.click(screen.getByRole("button", { name: "承認を確定する" }));

    expect(screen.getByText("承認待ちの申請はありません。")).toBeTruthy();
    await switchUser("E010");
    fireEvent.click(screen.getByRole("button", { name: "申請" }));
    const mine = screen.getByRole("list", { name: "自分の申請" });
    expect(
      within(mine).getByText(/残業（事前） 予定 2:30：承認済み/),
    ).toBeTruthy();
  });

  it("AC-D24 上長は申請の理由と申請の日時を見て、確かめてから承認し、判断した申請を理由とともに後から見られる", async () => {
    await renderWithDemoData();
    fireEvent.click(screen.getByRole("button", { name: "申請" }));
    fireEvent.change(screen.getByLabelText("時間"), {
      target: { value: "1" },
    });
    fireEvent.change(screen.getByLabelText("理由"), {
      target: { value: "棚卸し" },
    });
    fireEvent.click(screen.getByRole("button", { name: "申請する" }));
    expect(
      within(screen.getByRole("list", { name: "自分の申請" })).getByText(
        /理由：棚卸し/,
      ),
    ).toBeTruthy();

    await switchUser("E001");
    fireEvent.click(screen.getByRole("button", { name: "承認（1件）" }));
    const pending = screen.getByRole("list", { name: "承認待ちの申請" });
    expect(within(pending).getByRole("listitem").textContent).toMatch(
      /理由：棚卸し申請 \d{4}-\d{2}-\d{2} \d{2}:\d{2}/,
    );

    // 押し間違えても、確かめの段でやめれば承認しない
    fireEvent.click(screen.getByRole("button", { name: "承認する" }));
    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole("button", { name: "承認を確定する" }),
      ),
    );
    fireEvent.click(screen.getByRole("button", { name: "やめる" }));
    expect(
      within(pending).getByRole("button", { name: "承認する" }),
    ).toBeTruthy();
    expect(screen.queryByText(/残業（事前） 予定 1:00：承認済み/)).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "承認する" }));
    fireEvent.click(screen.getByRole("button", { name: "承認を確定する" }));

    const history = screen.getByRole("list", { name: "判断した申請" });
    expect(
      within(history).getByText(
        /残業（事前） 予定 1:00：承認済み.*理由：棚卸し/,
      ),
    ).toBeTruthy();
  });

  it("AC-D24 差し戻すつもりで書きかけた文は、その申請を承認した時に、本人にも監査ログにも残らない", async () => {
    const store = createMemoryStore();
    render(<App store={store} />);
    await loadDemo();
    await loginAs("E010");
    fireEvent.click(screen.getByRole("button", { name: "申請" }));
    for (const date of ["2026-12-10", "2026-12-11"]) {
      fireEvent.change(screen.getByLabelText("対象の日"), {
        target: { value: date },
      });
      fireEvent.change(screen.getByLabelText("理由"), {
        target: { value: "締め" },
      });
      fireEvent.click(screen.getByRole("button", { name: "申請する" }));
    }
    await switchUser("E001");
    fireEvent.click(screen.getByRole("button", { name: "承認（2件）" }));
    const press = (index: number, name: string) =>
      fireEvent.click(
        within(
          within(
            screen.getByRole("list", { name: "承認待ちの申請" }),
          ).getAllByRole("listitem")[index]!,
        ).getByRole("button", { name }),
      );
    press(0, "差し戻す");
    fireEvent.change(screen.getByLabelText("本人に伝えること（必須）"), {
      target: { value: "認められません" },
    });
    // 別の申請の確かめを開いて畳んでから、書きかけた申請を承認する
    press(1, "承認する");
    press(1, "やめる");
    press(0, "承認する");
    press(0, "承認を確定する");
    const { requests, auditLogs } = createCollectionRepositories(store);
    const approved = requests
      .list()
      .find((r) => r.applicantId === "E010" && r.status === "approved");
    expect(approved?.decisionComment).toBe("");
    expect(JSON.stringify(auditLogs.list())).not.toContain("認められません");
  });

  it("AC-D24 判断した申請が多い時は、新しい順に20件を出し、さらに見るごとに20件ずつ足す", async () => {
    const store = createMemoryStore();
    await loadTestData(store, new Date());
    const decided = Array.from({ length: 25 }, (_, i) => ({
      id: `decided-${i}`,
      applicantId: "E010",
      kind: "overtime",
      targetDate: "2026-11-02",
      reason: `理由${i}`,
      correctedPunch: undefined,
      plannedMinutes: 60,
      status: "approved",
      requestedAt: "2026-11-01T00:00:00.000Z",
      deciderId: "E001",
      decidedAt: `2026-11-01T01:${String(i).padStart(2, "0")}:00.000Z`,
      decisionComment: "",
    }));
    store.write("requests", [...store.read("requests"), ...decided]);
    render(<App store={store} />);
    await loginAs("E001");
    fireEvent.click(screen.getByRole("button", { name: /^承認/ }));
    const items = () =>
      within(screen.getByRole("list", { name: "判断した申請" })).getAllByRole(
        "listitem",
      );
    const total = Number(
      /あなたが判断した申請（(\d+)件）/.exec(
        document.body.textContent ?? "",
      )?.[1],
    );

    expect(total).toBeGreaterThanOrEqual(25);
    expect(items()).toHaveLength(20);
    expect(items()[0]!.textContent).toMatch(/理由：理由24/);
    fireEvent.click(screen.getByRole("button", { name: "さらに20件を見る" }));
    expect(items()).toHaveLength(Math.min(total, 40));
  });

  it("L-16 AC-D08 従業員が振替休日を申請し、上長が承認すると、勤務表に「振替で出勤日」と「振替で休日」が出る", async () => {
    // 今日より後の日曜と、同じ週の出勤日を入れ替える
    const today = toBusinessDate(new Date());
    const sunday = addDays(today, 7 - weekdayOf(today));
    const workday = [1, 2, 3, 4, 5]
      .map((days) => addDays(sunday, days))
      .find(
        (date) =>
          dayTypeOf(date, defaultCompanySettings.calendar) === DayType.workday,
      )!;
    await renderWithDemoData();
    fireEvent.click(screen.getByRole("button", { name: "申請" }));
    fireEvent.change(screen.getByLabelText("申請の種類"), {
      target: { value: "holidaySwap" },
    });
    fireEvent.change(screen.getByLabelText("出勤日にする休日"), {
      target: { value: sunday },
    });
    fireEvent.change(screen.getByLabelText("休みにする出勤日"), {
      target: { value: workday },
    });
    fireEvent.click(screen.getByRole("button", { name: "申請する" }));
    const mine = screen.getByRole("list", { name: "自分の申請" });
    expect(
      within(mine).getByText(
        new RegExp(`${sunday} 振替休日 ${workday}と入れ替え：承認待ち`),
      ),
    ).toBeTruthy();

    await switchUser("E001");
    fireEvent.click(screen.getByRole("button", { name: "承認（1件）" }));
    expect(
      screen.getByText(new RegExp(`振替休日 ${workday}と入れ替え`)),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "承認する" }));
    fireEvent.click(screen.getByRole("button", { name: "承認を確定する" }));

    await switchUser("E010");
    fireEvent.click(screen.getByRole("button", { name: "勤務表" }));
    // 週が月をまたぐこともあるので、それぞれの日の月を開く
    const rowOf = (date: string) => {
      fireEvent.change(screen.getByLabelText("月"), {
        target: { value: date.slice(0, 7) },
      });
      return screen.getByRole("cell", { name: date }).closest("tr")!;
    };
    expect(
      within(rowOf(sunday)).getByText("出勤日（振替で出勤日）"),
    ).toBeTruthy();
    expect(
      within(rowOf(workday)).getByText("法定休日（振替で休日）"),
    ).toBeTruthy();
  });

  it("休暇は種類と単位を選んで申請し、自分の申請に出る", async () => {
    await renderWithDemoData();
    fireEvent.click(screen.getByRole("button", { name: "申請" }));
    fireEvent.change(screen.getByLabelText("申請の種類"), {
      target: { value: "leave" },
    });
    fireEvent.change(screen.getByLabelText("単位"), {
      target: { value: "morning" },
    });
    fireEvent.change(screen.getByLabelText("理由"), {
      target: { value: "通院" },
    });
    fireEvent.click(screen.getByRole("button", { name: "申請する" }));

    const mine = screen.getByRole("list", { name: "自分の申請" });
    expect(
      within(mine).getByText(/休暇（年次有給休暇、午前半休）：承認待ち/),
    ).toBeTruthy();
  });

  it("AC-D30 打刻修正の申請で年が6桁の日付を入れると、知らせの文が出て、申請は出ない", async () => {
    await renderWithDemoData("E004");
    fireEvent.click(screen.getByRole("button", { name: "申請" }));
    fireEvent.change(screen.getByLabelText("申請の種類"), {
      target: { value: "punchCorrection" },
    });
    fireEvent.change(screen.getByLabelText("対象の日"), {
      target: { value: "202612-12-14" },
    });
    // 時刻の欄は空で始まるので、実際に働いた時刻を入れる（AC-K73）
    fireEvent.change(screen.getByLabelText("時刻"), {
      target: { value: "09:00" },
    });
    fireEvent.change(screen.getByLabelText("理由（必須）"), {
      target: { value: "押し忘れ" },
    });
    fireEvent.click(screen.getByRole("button", { name: "申請する" }));

    // 日付の欄は年を4桁までにした（D-069、AC-K70）。上限を超える日付は、ブラウザーが知らせの文を出して送らせない
    const date = screen.getByLabelText("対象の日") as HTMLInputElement;
    expect(date.validity.rangeOverflow).toBe(true);
    expect(screen.queryByText(/申請しました/)).toBeNull();
  });

  it("L-51 AC-E38 AC-E41 子の看護等休暇は時間単位を選んで時間数を入れて申請でき、年次有給休暇は協定がある時に時間単位が出る", async () => {
    await renderWithDemoData("E007");
    fireEvent.click(screen.getByRole("button", { name: "申請" }));
    fireEvent.change(screen.getByLabelText("申請の種類"), {
      target: { value: "leave" },
    });
    // 試しのデータは時間単位の年休の協定を入れてある。協定の無い会社で出ないことは usecases の試験で見る
    expect(
      within(screen.getByLabelText("単位")).queryByRole("option", {
        name: "時間単位",
      }),
    ).toBeTruthy();
    fireEvent.change(screen.getByLabelText("休暇の種類"), {
      target: { value: "childCare" },
    });
    fireEvent.change(screen.getByLabelText("単位"), {
      target: { value: "hours" },
    });
    fireEvent.change(screen.getByLabelText("時間数（1時間ずつ）"), {
      target: { value: "2" },
    });
    fireEvent.change(screen.getByLabelText("理由"), {
      target: { value: "子の通院" },
    });
    fireEvent.click(screen.getByRole("button", { name: "申請する" }));

    const mine = screen.getByRole("list", { name: "自分の申請" });
    expect(
      within(mine).getByText(/休暇（子の看護等休暇、2時間）：承認待ち/),
    ).toBeTruthy();
  });

  it("L-51 AC-E42 申請の画面で子の看護等休暇を選ぶと、年休ではなく子の看護等休暇の残りが出る", async () => {
    await renderWithDemoData("E007");
    fireEvent.click(screen.getByRole("button", { name: "申請" }));
    fireEvent.change(screen.getByLabelText("申請の種類"), {
      target: { value: "leave" },
    });
    expect(screen.getByText(/年次有給休暇の今日の時点の残り/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText("休暇の種類"), {
      target: { value: "childCare" },
    });
    expect(screen.queryByText(/年次有給休暇の今日の時点の残り/)).toBeNull();
    expect(screen.getByLabelText("この休暇の残り").textContent).toMatch(
      /年度の残り：.*年度に\d+日/,
    );
  });

  it("AC-E44 夜勤の人の半休は、申請の選択肢でも、申請と承認の一覧でも「勤務の前半の半休」と出る", async () => {
    await renderWithDemoData("E009");
    fireEvent.click(screen.getByRole("button", { name: "申請" }));
    fireEvent.change(screen.getByLabelText("申請の種類"), {
      target: { value: "leave" },
    });
    const unit = screen.getByLabelText<HTMLSelectElement>("単位");
    const names = () => [...unit.options].map(({ text }) => text).slice(0, 3);
    // 早番（7時から16時）の日は昼をまたぐ
    fireEvent.change(screen.getByLabelText("対象の日"), {
      target: { value: "2026-12-21" },
    });
    expect(names()).toEqual(["全日", "午前半休", "午後半休"]);
    // 夜勤（22時から7時）の日
    fireEvent.change(screen.getByLabelText("対象の日"), {
      target: { value: "2026-12-20" },
    });
    expect(names()).toEqual(["全日", "勤務の前半の半休", "勤務の後半の半休"]);
    fireEvent.change(unit, { target: { value: "morning" } });
    fireEvent.change(screen.getByLabelText("理由"), {
      target: { value: "通院のため" },
    });
    fireEvent.click(screen.getByRole("button", { name: "申請する" }));
    const name = /年次有給休暇、勤務の前半の半休/;
    const mine = screen.getByRole("list", { name: "自分の申請" });
    expect((await within(mine).findAllByText(name)).length).toBeGreaterThan(0);

    await switchUser("E008");
    fireEvent.click(screen.getByRole("button", { name: /^承認/ }));
    expect(screen.getAllByText(name).length).toBeGreaterThan(0);
  });

  it("L-42 AC-F37 月80時間を超えた月の無い人にも、申請のタブに医師の面接指導の申出の入口の案内が出る", async () => {
    await renderWithDemoData("E004");
    fireEvent.click(screen.getByRole("button", { name: "申請" }));
    expect(
      screen.getByRole("heading", { name: "医師の面接指導の申出" }),
    ).toBeTruthy();
    expect(screen.getByText(/今は申し出られる月はありません/)).toBeTruthy();
  });

  it("L-14 AC-E41 人事・労務が時間単位の年休の協定を入れると、年次有給休暇を時間単位で申請できる", async () => {
    await renderWithDemoData("E002");
    fireEvent.click(screen.getByRole("button", { name: "会社のルール" }));
    fireEvent.click(screen.getByRole("button", { name: "休暇の種類" }));
    fireEvent.change(
      screen.getByLabelText("時間単位の年休の労使協定（名前か締結日）"),
      { target: { value: "時間単位年休の協定（2026-04-01締結）" } },
    );
    fireEvent.click(
      screen.getByRole("button", { name: "時間単位の年休の協定を決める" }),
    );
    expect(screen.getByText("時間単位の年休の協定を決めました。")).toBeTruthy();

    await switchUser("E007");
    fireEvent.click(screen.getByRole("button", { name: "申請" }));
    fireEvent.change(screen.getByLabelText("申請の種類"), {
      target: { value: "leave" },
    });
    fireEvent.change(screen.getByLabelText("単位"), {
      target: { value: "hours" },
    });
    fireEvent.change(screen.getByLabelText("時間数（1時間ずつ）"), {
      target: { value: "2" },
    });
    fireEvent.change(screen.getByLabelText("理由"), {
      target: { value: "通院" },
    });
    fireEvent.click(screen.getByRole("button", { name: "申請する" }));
    const mine = screen.getByRole("list", { name: "自分の申請" });
    expect(
      within(mine).getByText(/休暇（年次有給休暇、2時間）：承認待ち/),
    ).toBeTruthy();
  });

  it("L-51 AC-E36 対象の子がいる人の休暇のタブに、子の看護等休暇の年度の日数と残りが出る。対象のいない人には出ない", async () => {
    vi.setSystemTime(new Date("2026-12-18T10:00:00+09:00"));
    await renderWithDemoData("E007");
    fireEvent.click(screen.getByRole("button", { name: "休暇" }));

    expect(
      screen.getByRole("list", { name: "子の看護等休暇と介護休暇" })
        .textContent,
    ).toBe(
      "子の看護等休暇：2026-04-01から2027-03-31の年度に5日（対象1人、時間単位の1日は6時間）。残り5日（承認済みの予定を含む）",
    );
    cleanup();
    await renderWithDemoData("E004");
    fireEvent.click(screen.getByRole("button", { name: "休暇" }));
    expect(
      screen.queryByRole("list", { name: "子の看護等休暇と介護休暇" }),
    ).toBeNull();
  });

  it("L-22 AC-E05 人事は年次有給休暇の管理簿で、基準日、付与日数、取得日、取得日数を見られる", async () => {
    // 管理簿は取った日だけを載せる（D-024）。E007 の半休の日が過ぎた後にする
    vi.setSystemTime(new Date("2026-12-18T10:00:00+09:00"));
    await renderWithDemoData("E002");
    fireEvent.click(screen.getByRole("button", { name: "休暇" }));

    const ledger = screen.getByRole("table", { name: "年次有給休暇の管理簿" });
    const headers = within(ledger)
      .getAllByRole("columnheader")
      .map((cell) => cell.textContent);
    expect(headers).toEqual([
      "番号",
      "氏名",
      "基準日",
      "残り",
      "付与日数",
      "取得日",
      "取得日数",
      "この付与から使った日数",
      "時効で消えた日数",
    ]);
    const cellsOf = (name: RegExp) =>
      within(within(ledger).getByRole("row", { name }))
        .getAllByRole("cell")
        .map((cell) => cell.textContent);
    expect(cellsOf(/E007/)).toEqual([
      "E007",
      "山本 さくら",
      "2026-10-01",
      "9日",
      "10日",
      "2026-12-17（午前半休）、2026-12-18（午後半休）",
      "1日",
      "1日",
      "",
    ]);
    // 初めは今の基準日の分だけを出し、前の分は押すと出る（AC-E45）
    expect(
      within(ledger).queryByRole("row", { name: /E002.*2024-10-01/ }),
    ).toBeNull();
    fireEvent.click(screen.getByLabelText(/^前の基準日も出す（\d+件）$/));
    // 2024-10-01の付与は、期間の取得6日のほかに、次の基準日の後の取得にも使われた（D-058）
    const expired = cellsOf(/E002.*2024-10-01/);
    expect(expired[3]).toBe("0日");
    expect(expired.slice(6)).toEqual(["6日", "14日", "6日"]);
  });

  it("AC-E45 管理簿は、人ごとに今の基準日の1行を出し、番号か氏名で絞り込め、前の基準日の分も出せる", async () => {
    await renderWithDemoData("E002");
    fireEvent.click(screen.getByRole("button", { name: "休暇" }));
    const ledger = screen.getByRole("table", { name: "年次有給休暇の管理簿" });
    const ids = () =>
      within(ledger)
        .getAllByRole("row")
        .slice(1)
        .map((row) => row.querySelector("td")?.textContent);
    expect(ids().length).toBeGreaterThan(5);
    expect(new Set(ids()).size).toBe(ids().length);

    fireEvent.change(screen.getByLabelText("管理簿の検索（番号か氏名）"), {
      target: { value: "佐藤" },
    });
    expect(ids()).toEqual(["E002"]);
    // 前の基準日の分に使える残りがあることが、1行だけの時も分かる
    const remaining = () =>
      within(ledger).getAllByRole("row")[1]?.querySelectorAll("td")[3]
        ?.textContent;
    expect(remaining()).toBe("20日（ほかに前の分20日）");
    const past = screen.getByLabelText(/^前の基準日も出す（/);
    const count = Number(
      /（(\d+)件）/.exec(past.closest("label")?.textContent ?? "")?.[1],
    );
    expect(count).toBeGreaterThan(0);
    fireEvent.click(past);
    expect(ids()).toHaveLength(1 + count);
    // 前の分も出した時は、行ごとの残りだけにし、二重に数えない
    expect(within(ledger).queryByText(/ほかに前の分/)).toBeNull();
  });

  describe("AC-E47 全員の年5日の取得と残り", () => {
    const heading = "全員の年5日の取得と残り";
    const openLeave = async (id: string) => {
      vi.setSystemTime(new Date("2026-12-18T10:00:00+09:00"));
      await renderWithDemoData(id);
      fireEvent.click(screen.getByRole("button", { name: "休暇" }));
    };
    const rowOf = (name: RegExp) =>
      within(screen.getByRole("table", { name: heading })).getByRole("row", {
        name,
      });

    it("人事・労務の休暇のタブのいちばん上に、取った日数、あと何日、期限、残りが出て、足りない人だけと所属と氏名で絞れる", async () => {
      await openLeave("E002");
      const headings = screen
        .getAllByRole("heading", { level: 3 })
        .map(({ textContent }) => textContent);
      expect(headings.slice(0, 2)).toEqual([heading, "自分の休暇"]);
      const cells = within(rowOf(/山本 さくら/)).getAllByRole("cell");
      expect(cells.map(({ textContent }) => textContent)).toEqual([
        "山本 さくら",
        "開発",
        " 5日のうち1日",
        "あと4日",
        "2027-09-30まで",
        "9日",
        "なし",
        "時季指定へ",
      ]);
      expect(cells[2]!.querySelectorAll(".is-full")).toHaveLength(1);

      const count = () =>
        within(screen.getByRole("table", { name: heading })).getAllByRole("row")
          .length - 1;
      const everyone = count();
      const shortOnly = screen.getByLabelText(/^5日に足りない人だけ/);
      const short = Number(
        /（(\d+)人）/.exec(shortOnly.closest("label")!.textContent!)![1],
      );
      fireEvent.click(shortOnly);
      expect(count()).toBe(short);
      fireEvent.click(shortOnly);
      expect(count()).toBe(everyone);
      fireEvent.change(screen.getByLabelText("所属"), {
        target: { value: "人事" },
      });
      expect(count()).toBeLessThan(everyone);
      expect(rowOf(/佐藤 由美/)).toBeTruthy();
      fireEvent.change(screen.getByLabelText("全員の検索（番号か氏名）"), {
        target: { value: "E007" },
      });
      expect(screen.getByText("当てはまる人はいません。")).toBeTruthy();
    });

    it("「時季指定へ」を押すと、その人を選んだ「時季を指定する」の欄へ移る。書きかけの日と意見は、別の人に残さない", async () => {
      await openLeave("E002");
      const goTo = (name: string) =>
        fireEvent.click(
          screen.getByRole("button", { name: `${name}の時季指定へ` }),
        );
      const values = () =>
        ["時季を指定する従業員", "指定する日", "本人の意見"].map(
          (label) =>
            screen.getByLabelText<HTMLInputElement>(label, { exact: true })
              .value,
        );
      goTo("山本 さくら");
      // 続けて押した Enter が書きかけの指定を送らないよう、日の欄でなくまとまりに置く（D-091）
      expect(document.activeElement).toBe(
        screen.getByRole("group", { name: "時季を指定する" }),
      );
      expect(values()).toEqual(["E007", "", ""]);
      fireEvent.change(screen.getByLabelText("指定する日"), {
        target: { value: "2027-02-02" },
      });
      fireEvent.change(screen.getByLabelText("本人の意見"), {
        target: { value: "差し支えない" },
      });
      // 同じ人をもう一度押した時は、書きかけを残す
      goTo("山本 さくら");
      expect(values()).toEqual(["E007", "2027-02-02", "差し支えない"]);
      goTo("田中 翔太");
      expect(values()).toEqual(["E004", "", ""]);
      // 欄の中で人を替えた時も同じ
      fireEvent.change(screen.getByLabelText("本人の意見"), {
        target: { value: "差し支えない" },
      });
      fireEvent.change(screen.getByLabelText("時季を指定する従業員"), {
        target: { value: "E007" },
      });
      expect(values()).toEqual(["E007", "", ""]);
    });

    it("「時季指定へ」を押した所に来た別の物は、同じ所で続けて押しても受けない（D-091）", async () => {
      await openLeave("E002");
      const at = { clientX: 200, clientY: 700, detail: 1 };
      fireEvent.click(
        screen.getByRole("button", { name: "山本 さくらの時季指定へ" }),
        at,
      );
      const tab = screen.getByRole("button", { name: "パスワード" });
      fireEvent.click(tab, at);
      expect(screen.getByRole("heading", { level: 2 }).textContent).toBe(
        "休暇",
      );
      // ほかの所は、すぐに押せる
      fireEvent.click(tab, { ...at, clientY: 100 });
      expect(screen.getByRole("heading", { level: 2 }).textContent).toBe(
        "パスワード",
      );
    });

    it("50人より多い時は50人ずつ足し、足した初めの人へキーボードの位置が移る", async () => {
      vi.setSystemTime(new Date("2026-12-18T10:00:00+09:00"));
      const store = createMemoryStore();
      render(<App store={store} />);
      await loadDemo();
      const { employees } = createCollectionRepositories(store);
      const base = employees.list().find(({ id }) => id === "E007")!;
      for (let n = 0; n < 60; n += 1)
        employees.save({ ...base, id: `X${n}`, name: `量 ${n}` });
      await loginAs("E002");
      fireEvent.click(screen.getByRole("button", { name: "休暇" }));
      fireEvent.change(screen.getByLabelText("全員の検索（番号か氏名）"), {
        target: { value: "X" },
      });
      const rows = () =>
        within(screen.getByRole("table", { name: heading }))
          .getAllByRole("row")
          .slice(1);
      expect(rows()).toHaveLength(50);
      fireEvent.click(
        screen.getByRole("button", { name: "さらに10人を見る（残り10人）" }),
      );
      expect(rows()).toHaveLength(60);
      expect(document.activeElement).toBe(rows()[50]);
      expect(screen.queryByRole("button", { name: /^さらに/ })).toBeNull();
    });

    it("従業員の休暇のタブには出ない", async () => {
      await openLeave("E004");
      expect(screen.queryByRole("heading", { name: heading })).toBeNull();
      expect(screen.queryByRole("heading", { name: "自分の休暇" })).toBeNull();
    });
  });

  it("従業員の休暇の画面には管理簿が出ない", async () => {
    await renderWithDemoData();
    fireEvent.click(screen.getByRole("button", { name: "休暇" }));

    expect(screen.getByText(/年次有給休暇の今日の時点の残り/)).toBeTruthy();
    expect(
      screen.getByText(/年次有給休暇の承認済みの予定を引いた残り/),
    ).toBeTruthy();
    expect(
      screen.queryByRole("table", { name: "年次有給休暇の管理簿" }),
    ).toBeNull();
  });

  it("AC-K82 範囲の外の知らせは、対応していないことが分かる一文を出し、残りの説明は「くわしく」にたたむ", async () => {
    for (const item of outOfScopeItems) {
      if (item.short === undefined) continue;
      expect(item.short.length).toBeLessThan(item.text.length);
      expect(item.short).toMatch(/対応していません|扱いません/);
    }
    await renderWithDemoData("E002");
    fireEvent.click(screen.getByRole("button", { name: "36協定" }));
    const summary = screen.getByText(
      /範囲の外（労働安全衛生法第66条の8）：医師の面接指導の実施と結果の記録、産業医への情報の提供には、まだ対応していません。/,
    );
    expect(summary.closest("details")).toBeNull();
    const detail = screen
      .getAllByText(/勤怠では、時間の一覧と、申出と受付の日を残すまでです/)
      .find((e) =>
        e.textContent?.startsWith("医師の面接指導の実施と結果の記録、"),
      );
    expect((detail?.closest("details") as HTMLDetailsElement).open).toBe(false);
  });

  it("AC-F44 協定の内容を変えられない上長には、協定の内容の欄をたたんで出し、開けば見られる。人事・労務には開いて出す", async () => {
    await renderWithDemoData("E008");
    fireEvent.click(screen.getByRole("button", { name: "36協定" }));
    const start = screen.getByLabelText("起算月");
    const details = start.closest("details") as HTMLDetailsElement;
    expect(details).not.toBeNull();
    expect(details.open).toBe(false);
    expect(within(details).getByText("36協定の内容を見る")).toBeTruthy();
    cleanup();
  });

  it("AC-F45 人事・労務にも協定の内容の欄をたたんで出し、有効期間の終わりが空の時は開いて出す", async () => {
    await renderWithDemoData("E002");
    fireEvent.click(screen.getByRole("button", { name: "36協定" }));
    const details = screen
      .getByLabelText("起算月")
      .closest("details") as HTMLDetailsElement;
    expect(details.open).toBe(false);
    expect(
      within(details).getByText("36協定の内容を見る、変える"),
    ).toBeTruthy();
    fireEvent.change(screen.getByLabelText("有効期間の始まり"), {
      target: { value: "" },
    });
    fireEvent.change(screen.getByLabelText("有効期間の終わり"), {
      target: { value: "" },
    });
    fireEvent.click(screen.getByRole("button", { name: "36協定を登録する" }));
    await waitFor(() =>
      expect(
        (
          screen
            .getByLabelText("起算月")
            .closest("details") as HTMLDetailsElement
        ).open,
      ).toBe(true),
    );
  });

  it("L-04 上長は36協定の画面で部下の状況を見られ、月を選んで前の月も見られる", async () => {
    await renderWithDemoData("E008");
    fireEvent.click(screen.getByRole("button", { name: "36協定" }));
    fireEvent.change(screen.getByLabelText("月"), {
      target: { value: "2026-09" },
    });

    const table = screen.getByRole("table", {
      name: "2026-09の時間外と休日労働",
    });
    const row = within(table).getByRole("row", { name: /E011/ });
    expect(within(row).getByText("300:00")).toBeTruthy();
    expect(within(table).queryByRole("row", { name: /E004/ })).toBeNull();
    expect(
      screen.queryByRole("button", { name: "36協定を登録する" }),
    ).toBeNull();
  });

  it.each([
    ["人事・労務", "E002", true],
    ["上長", "E003", false],
    ["E003 の上長でもある経営者", "E001", false],
  ])(
    "L-41 AC-F07 月80時間を超えた時間を、36協定の画面で%s（%s）に出す：%s",
    async (_, viewerId, shown) => {
      await renderWithDemoData(viewerId);
      fireEvent.click(screen.getByRole("button", { name: "36協定" }));
      fireEvent.change(screen.getByLabelText("月"), {
        target: { value: "2026-03" },
      });

      const table = screen.getByRole("table", {
        name: "2026-03の時間外と休日労働",
      });
      // 試しのデータの E004 の3月は、週40時間を超えた時間が90時間
      const row = within(table).getByRole("row", { name: /E004/ });
      expect(
        within(table).queryByRole("columnheader", {
          name: "週40時間を超えた時間",
        }) !== null,
      ).toBe(shown);
      expect((row.textContent ?? "").includes("月80時間を超えています")).toBe(
        shown,
      );
    },
  );

  it("L-04 AC-F19 36協定の画面に、36協定の1か月は締めの期間と同じとみなすことと、その月の分の期間を出す", async () => {
    await renderWithDemoData("E002");
    fireEvent.click(screen.getByRole("button", { name: "36協定" }));
    fireEvent.change(screen.getByLabelText("月"), {
      target: { value: "2026-11" },
    });

    expect(
      screen.getByText(
        "36協定の「1か月」は、締めの期間と同じとみなして数えます。2026-11分は2026-11-01から2026-11-30です。",
      ),
    ).toBeTruthy();
  });

  it("L-04 L-12 AC-M01 人事は状況の一覧で、全員の承認待ちの件数と当てはまる人を見る", async () => {
    // 試しのデータの打刻修正の申請は12月18日のものなので、その後に読み込む
    vi.setSystemTime(new Date("2026-12-18T10:00:00+09:00"));
    await renderWithDemoData("E002");
    fireEvent.click(screen.getByRole("button", { name: "状況" }));
    fireEvent.click(screen.getByRole("button", { name: "気をつけること" }));

    const table = screen.getByRole("table", {
      name: /全員（31人）の気をつけること/,
    });
    const row = within(table).getByRole("row", { name: /承認待ちの申請/ });
    expect(within(row).getByText("7件")).toBeTruthy();
    expect(within(row).getByText(/田中 翔太（E004）/)).toBeTruthy();
    expect(
      screen.getByText(
        "この一覧は全員の分を数えます。承認のタブの件数は、あなたが承認できるものだけです。",
        { exact: false },
      ),
    ).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "締め" }));
    expect(screen.getByRole("table", { name: /締めの段階/ })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "所属ごと" }));
    expect(
      within(screen.getByRole("table", { name: /所属ごとの時間/ })).getByRole(
        "row",
        { name: /人事/ },
      ),
    ).toBeTruthy();
  });

  it("D-009 AC-M01 上長の承認のタブの件数は、状況の一覧の承認待ちの申請と月の確定を足したものと同じ", async () => {
    vi.setSystemTime(new Date("2026-12-18T10:00:00+09:00"));
    await renderWithDemoData("E003");
    expect(screen.getByRole("button", { name: "承認（2件）" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "状況" }));
    fireEvent.click(screen.getByRole("button", { name: "気をつけること" }));

    const table = screen.getByRole("table", {
      name: /あなたが承認する人（\d+人）の気をつけること/,
    });
    for (const label of ["承認待ちの申請", "承認待ちの月の確定"]) {
      const row = within(table).getByRole("row", { name: new RegExp(label) });
      expect(within(row).getByText("1件")).toBeTruthy();
    }
  });

  it("J-02 AC-M02 AC-M03 上長の状況の一覧には、自分が承認する部下の所属だけが出る", async () => {
    await renderWithDemoData("E008");
    fireEvent.click(screen.getByRole("button", { name: "状況" }));
    fireEvent.click(screen.getByRole("button", { name: "気をつけること" }));

    expect(
      screen.getByRole("table", {
        name: /あなたが承認する人（\d+人）の気をつけること/,
      }),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "所属ごと" }));
    const hours = screen.getByRole("table", { name: /所属ごとの時間/ });
    expect(within(hours).getByRole("row", { name: /店舗 2人/ })).toBeTruthy();
    expect(within(hours).queryByRole("row", { name: /開発/ })).toBeNull();
  });

  it("AC-M04 M-02 J-02 上長は今日の出勤の状況で、部下が勤務中か未出勤かを見る", async () => {
    const store = createMemoryStore();
    render(<App store={store} />);
    await loadDemo();
    // E008 の部下 E011 が、1時間前に出勤した形にする
    createCollectionRepositories(store).punches.append({
      id: "AC-M04-in",
      employeeId: "E011",
      kind: "clockIn",
      location: "office",
      punchedAt: new Date(Date.now() - 60 * 60 * 1000).toISOString(),
    });

    await loginAs("E008");
    fireEvent.click(screen.getByRole("button", { name: "状況" }));

    const table = screen.getByRole("table", {
      name: /あなたが承認する人の出勤の状況/,
    });
    const row = within(table).getByRole("row", { name: /吉田 美咲（E011）/ });
    expect(within(row).getByText("勤務中")).toBeTruthy();
    expect(within(table).queryByText(/E004/)).toBeNull();
  });

  it("J-02 AC-M02 承認する部下がいない従業員と監査には、状況のタブが出ない", async () => {
    await renderWithDemoData("E010");
    expect(screen.queryByRole("button", { name: "状況" })).toBeNull();
    await switchUser("E004");
    expect(screen.queryByRole("button", { name: "状況" })).toBeNull();
  });

  it("D-009 AC-F46 36協定の画面に、数える範囲と人数を出す。上長は直属の部下と代理で承認する人、人事は全員", async () => {
    // E033 は代理承認者ではない上長
    await renderWithDemoData("E033");
    fireEvent.click(screen.getByRole("button", { name: "36協定" }));
    expect(screen.getByText(/対象：直属の部下（\d人）/)).toBeTruthy();
    expect(screen.queryByText(/^代理（/)).toBeNull();

    // E003 は E008 の代理承認者。知らせの届く小林 亮（E009）も一覧に出る
    await switchUser("E003");
    fireEvent.click(screen.getByRole("button", { name: "36協定" }));
    expect(
      screen.getByText(/対象：直属の部下と、代理で承認する人（9人）/),
    ).toBeTruthy();
    const table = within(screen.getByRole("table"));
    const rowOf = (name: string) =>
      table.getByText(name).closest("tr")?.textContent;
    expect(rowOf("小林 亮")).toMatch(/代理（上長は.+）/);
    expect(rowOf("田中 翔太")).not.toMatch(/代理/);
    await switchUser("E002");
    fireEvent.click(screen.getByRole("button", { name: "36協定" }));
    expect(screen.getByText(/対象：全員（31人）/)).toBeTruthy();
  });

  it("AC-F47 AC-F46 「上長」の役割が無い代理承認者も36協定のタブを開け、代理で承認する人だけが出る。期間が過ぎるとタブが出ない", async () => {
    const store = createMemoryStore();
    render(<App store={store} />);
    await loadDemo();
    const { employees } = createCollectionRepositories(store);
    const delegateToE004 = (from: string, until: string) => {
      const manager = employees.list().find(({ id }) => id === "E008")!;
      employees.save({
        ...manager,
        delegateId: "E004",
        delegatePeriod: { from, until },
      });
    };
    delegateToE004("2020-01-01", "2099-12-31");
    await loginAs("E004");
    fireEvent.click(screen.getByRole("button", { name: "36協定" }));
    expect(screen.getByText(/対象：代理で承認する人（\d人）/)).toBeTruthy();
    const names = within(screen.getByRole("table"))
      .getAllByRole("row")
      .slice(1)
      .map((row) => row.textContent);
    expect(names.length).toBeGreaterThan(0);
    expect(names.every((text) => /代理（上長は中村 浩二）/.test(text))).toBe(
      true,
    );
    // 協定の内容は変えられない
    expect(
      screen.queryByRole("button", { name: "36協定を登録する", hidden: true }),
    ).toBeNull();

    delegateToE004("2020-01-01", "2020-01-31");
    await switchUser("E004");
    expect(screen.queryByRole("button", { name: "36協定" })).toBeNull();

    // 変えられる人事・労務には出る。上の「出ない」の探し方が合っていることの確かめ
    await switchUser("E002");
    fireEvent.click(screen.getByRole("button", { name: "36協定" }));
    expect(
      screen.getByRole("button", { name: "36協定を登録する", hidden: true }),
    ).toBeTruthy();
  });

  it("従業員には36協定のタブが出ない", async () => {
    await renderWithDemoData();

    expect(screen.queryByRole("button", { name: "36協定" })).toBeNull();
  });

  it("AC-K67 給与の担当は締めと出力の画面で書き出しだけができ、勤務表は全員を読める", async () => {
    await renderWithDemoData("E030");
    fireEvent.click(screen.getByRole("button", { name: "締めと出力" }));

    expect(
      screen.getByRole("table", {
        name: "2026-12分の給与向けの集計（時間は分）",
      }),
    ).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "給与向けのCSVを書き出す" }),
    ).toBeTruthy();
    expect(screen.queryAllByRole("button", { name: /を締める$/ })).toHaveLength(
      0,
    );
    expect(
      screen.queryByRole("checkbox", {
        name: "全員を締めた月だけ給与向けのCSVを書き出す",
      }),
    ).toBeNull();
    expect(
      screen.getByText(
        /締めと解除、締め日や書き出しの決まりは、人事・労務が行います/,
      ),
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: "従業員" })).toBeNull();
    // 設定は、CSVの列の並びと見出しだけを変えられる
    fireEvent.click(screen.getByRole("button", { name: "取り込みと設定" }));
    expect(
      screen.queryByRole("checkbox", {
        name: "全員を締めた月だけ給与向けのCSVを書き出す",
      }),
    ).toBeNull();
    expect(screen.queryByRole("button", { name: "締め日を決める" })).toBeNull();
    expect(screen.getByText("給与向けのCSVの列の並びと見出し")).toBeTruthy();
    // 割増の分は見られるが、1時間あたりの賃金は入れられない
    fireEvent.click(screen.getByRole("button", { name: "割増の分" }));
    expect(
      screen.getByRole("table", { name: "2026-12分の割増賃金の割増の分" }),
    ).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: "1時間あたりの賃金を登録する" }),
    ).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "勤務表" }));
    fireEvent.change(screen.getByLabelText("対象の人"), {
      target: { value: "E004" },
    });
    expect((screen.getByLabelText("対象の人") as HTMLSelectElement).value).toBe(
      "E004",
    );
  });

  it("L-20 AC-G04 人事は締めと出力の画面で、月の給与向けの集計を見てCSVを書き出せる", async () => {
    await renderWithDemoData("E002");
    fireEvent.click(screen.getByRole("button", { name: "締めと出力" }));

    const table = screen.getByRole("table", {
      name: "2026-12分の給与向けの集計（時間は分）",
    });
    expect(within(table).getByRole("row", { name: /E004/ })).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "給与向けのCSVを書き出す" }),
    ).toBeTruthy();
  });

  it("AC-G14 全員を締めた月だけ書き出す決まりにすると、締めていない人がいる月は確かめを出さずに理由を出す", async () => {
    await renderWithDemoData("E002");
    fireEvent.click(screen.getByRole("button", { name: "締めと出力" }));
    fireEvent.click(screen.getByRole("button", { name: "取り込みと設定" }));

    fireEvent.click(
      screen.getByRole("checkbox", {
        name: "全員を締めた月だけ給与向けのCSVを書き出す",
      }),
    );
    fireEvent.click(
      screen.getByRole("button", { name: "書き出しの決まりを決める" }),
    );
    expect(
      await screen.findByText(
        "全員を締めた月だけ給与向けのCSVを書き出すようにしました。",
      ),
    ).toBeTruthy();
    fireEvent.click(
      screen.getByRole("button", { name: "給与向けのCSVを書き出す" }),
    );
    expect(
      await screen.findByText(
        /全員を締めた月だけ給与向けのCSVを書き出す決まりです/,
      ),
    ).toBeTruthy();
    expect(screen.queryByRole("alert", { name: /未確定/ })).toBeNull();
  });

  it("AC-G16 人事は締めと出力の画面で、給与向けのCSVの列を外し、見出しを変え、並びを変えて決められる", async () => {
    await renderWithDemoData("E002");
    fireEvent.click(screen.getByRole("button", { name: "締めと出力" }));
    fireEvent.click(screen.getByRole("button", { name: "取り込みと設定" }));

    // jsdom は summary を押しても details を開かないので、開いた時と同じく open と toggle を起こす
    const details = screen
      .getByText("給与向けのCSVの列の並びと見出し")
      .closest("details")!;
    expect(
      screen.queryByRole("textbox", { name: "列「対象月」の見出し" }),
    ).toBeNull();
    details.open = true;
    fireEvent(details, new Event("toggle"));
    fireEvent.click(
      screen.getByRole("checkbox", { name: "列「氏名」を入れる" }),
    );
    fireEvent.change(
      screen.getByRole("textbox", { name: "列「従業員番号」の見出し" }),
      { target: { value: "社員コード" } },
    );
    fireEvent.click(screen.getByRole("button", { name: "列「対象月」を上へ" }));
    fireEvent.click(
      screen.getByRole("button", { name: "列の並びと見出しを決める" }),
    );
    expect(
      await screen.findByText(/列の並びと見出しを決めました/),
    ).toBeTruthy();
    expect(
      screen.getByRole("checkbox", { name: "列「氏名」を入れる" }),
    ).toHaveProperty("checked", false);
    // 外した列は後ろに回る
    const labels = screen
      .getAllByRole("textbox", { name: /^列「.*」の見出し$/ })
      .map((input) => (input as HTMLInputElement).value);
    expect(labels.slice(0, 3)).toEqual(["社員コード", "対象月", "出勤日数"]);
    expect(labels.at(-1)).toBe("氏名");
  });

  it("L-20 AC-G10 締めと出力の画面に、締めの流れと、CSVのすべての列の意味が出る", async () => {
    await renderWithDemoData("E002");
    fireEvent.click(screen.getByRole("button", { name: "締めと出力" }));

    // 段階ごとの人数と、だれを待つかが、流れの順に出る
    const stages = within(
      screen.getByRole("group", { name: "締めの段階で絞る" }),
    )
      .getAllByRole("button")
      .map((button) => button.textContent);
    expect(stages).toEqual([
      expect.stringMatching(/^すべて\d+人/),
      expect.stringMatching(/^未確定\d+人本人の確定を待つ$/),
      expect.stringMatching(/^本人が確定\d+人上長の承認を待つ$/),
      expect.stringMatching(/^上長が承認\d+人人事が締める$/),
      expect.stringMatching(/^締め済み\d+人締めが済んだ$/),
    ]);
    expect(screen.getByText("月の締めの流れ")).toBeTruthy();
    expect(screen.getByText(/の人の「締める」を押す/)).toBeTruthy();
    const notes = screen
      .getByText("給与向けのCSVの列の意味")
      .closest("details");
    payrollColumns.forEach(([label]) => {
      expect(within(notes as HTMLElement).getByText(label)).toBeTruthy();
    });
    expect(
      within(notes as HTMLElement).getByText(
        /法定外のうち、月60時間を超えた分/,
      ),
    ).toBeTruthy();
  });

  it("L-20 AC-G08 締めていない人がいる月は、押した時に未確定であることを警告し、確かめてから未確定のまま書き出す", async () => {
    const downloaded: string[] = [];
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(function (this: HTMLAnchorElement) {
        downloaded.push(this.download);
      });
    const createObjectURL = URL.createObjectURL;
    URL.createObjectURL = () => "blob:test";
    // 書き出しの1秒後に呼ばれる。jsdom には無いので、テストの後も何もしないものを置いておく
    URL.revokeObjectURL ??= () => undefined;
    try {
      await renderWithDemoData("E002");
      fireEvent.click(screen.getByRole("button", { name: "締めと出力" }));
      const csvButton = screen.getByRole("button", {
        name: "給与向けのCSVを書き出す",
      });

      fireEvent.click(csvButton);
      const warning = screen.getByRole("alert");
      expect(warning.textContent).toMatch(
        /2026-12分は、まだ締めていない人が\d+人います（E001、/,
      );
      expect(downloaded).toEqual([]);
      fireEvent.click(
        within(warning).getByRole("button", { name: "書き出さない" }),
      );
      expect(screen.queryByRole("alert")).toBeNull();
      expect(downloaded).toEqual([]);

      fireEvent.click(csvButton);
      fireEvent.click(
        within(screen.getByRole("alert")).getByRole("button", {
          name: "未確定のまま書き出す",
        }),
      );
      expect(downloaded).toEqual(["kynt-ai-payroll-2026-12-未確定.csv"]);
      expect(screen.queryByRole("alert")).toBeNull();
    } finally {
      click.mockRestore();
      URL.createObjectURL = createObjectURL;
    }
  });

  it("L-20 AC-G11 人事はCSVの時間の形を選べ、画面の表と書き出すファイルが選んだ形になる", async () => {
    const downloaded: string[] = [];
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(function (this: HTMLAnchorElement) {
        downloaded.push(this.download);
      });
    const createObjectURL = URL.createObjectURL;
    URL.createObjectURL = () => "blob:test";
    URL.revokeObjectURL ??= () => undefined;
    try {
      await renderWithDemoData("E002");
      fireEvent.click(screen.getByRole("button", { name: "締めと出力" }));
      const format = screen.getByRole("combobox", { name: "時間の形" });
      expect((format as HTMLSelectElement).value).toBe("minutes");

      fireEvent.change(format, { target: { value: "hoursMinutes" } });
      const table = screen.getByRole("table", {
        name: "2026-12分の給与向けの集計（時間は時:分）",
      });
      const e004 = within(table).getByRole("row", { name: /E004/ });
      const cells = within(e004).getAllByRole("cell");
      // 締めの状態と締めの2列は、氏名の隣にある（AC-G22）。その次が出勤日数、実労働（AC-G32）
      expect(cells[5]?.textContent).toMatch(/^\d+:\d{2}$/);
      expect(cells[4]?.textContent).toMatch(/^\d+$/);

      fireEvent.change(format, { target: { value: "decimalHours" } });
      expect(screen.getByText(/端数は切り上げます/)).toBeTruthy();
      fireEvent.click(
        screen.getByRole("button", { name: "給与向けのCSVを書き出す" }),
      );
      fireEvent.click(
        within(screen.getByRole("alert")).getByRole("button", {
          name: "未確定のまま書き出す",
        }),
      );
      expect(downloaded).toEqual([
        "kynt-ai-payroll-2026-12-未確定-時間の小数.csv",
      ]);
    } finally {
      click.mockRestore();
      URL.createObjectURL = createObjectURL;
    }
  });

  it("L-20 AC-G08 AC-G09 締めていない人がいる月は未確定と出し、使い始める前の月はCSVを出さない", async () => {
    await renderWithDemoData("E002");
    fireEvent.click(screen.getByRole("button", { name: "締めと出力" }));
    expect(screen.getByText(/締めていない人が\d+人います/)).toBeTruthy();

    fireEvent.change(screen.getByLabelText("対象月"), {
      target: { value: "2026-11" },
    });
    expect(
      screen.getByText(/2026-11分は、このシステムを使い始めた日/),
    ).toBeTruthy();
    fireEvent.click(
      screen.getByRole("button", { name: "給与向けのCSVを書き出す" }),
    );
    expect(
      screen.getAllByText(/給与向けのCSVは出せません/).length,
    ).toBeGreaterThan(1);
  });

  it("AC-K96 使い始める前の月は割増賃金の節をたたみ、案内と人ごとの締めの表はそのまま出す。使い始めた月はたたまない", async () => {
    await renderWithDemoData("E002");
    fireEvent.click(screen.getByRole("button", { name: "締めと出力" }));
    fireEvent.click(screen.getByRole("button", { name: "割増の分" }));
    const premiumFold = () =>
      screen
        .getByRole("heading", { name: /割増賃金/, hidden: true })
        .closest("details");
    expect(premiumFold()).toBeNull();

    fireEvent.change(screen.getByLabelText("対象月"), {
      target: { value: "2026-11" },
    });
    expect(premiumFold()?.open).toBe(false);
    expect(premiumFold()?.querySelector("summary")?.textContent).toBe(
      "割増賃金の分を開く（打刻の記録が無いため0）",
    );
    // 案内と人ごとの表は、たたまずに出す。前の月も締められる
    fireEvent.click(screen.getByRole("button", { name: "締めの状況" }));
    for (const shown of [
      screen.getByText(/2026-11分は、このシステムを使い始めた日/),
      screen.getByRole("table", { name: /^2026-11分の給与向けの集計/ }),
    ])
      expect(shown.closest("details")).toBeNull();
  });

  it("L-30 AC-C27 勤務表の上に、空いた欄と「記録なし」の意味が出る", async () => {
    await renderWithDemoData("E004");
    fireEvent.click(screen.getByRole("button", { name: "勤務表" }));

    expect(
      screen.getByText(
        /出勤日に打刻も休暇も無いまま過ぎた日は、状態の欄に「記録なし」と出ます/,
      ),
    ).toBeTruthy();
  });

  it("AC-G25 月の確定のカードに、勤務表と同じその月の合計が出る。深夜と休日は、時間のある時だけ出る", async () => {
    await renderWithDemoData("E007");
    for (const { id, name, night } of [
      { id: "E007", name: "山本 さくら", night: false },
      { id: "E004", name: "田中 翔太", night: true },
    ]) {
      if (id !== "E007") await switchUser(id);
      fireEvent.click(screen.getByRole("button", { name: "勤務表" }));
      const heading = screen.getByRole("heading", {
        name: "この月の合計と確定",
      });
      const totals = heading.parentElement!.querySelector("dl.totals")!;
      const totalOf = (label: string) =>
        [...totals.querySelectorAll("dt")].find(
          (dt) => dt.textContent === label,
        )!.nextElementSibling!.textContent!;
      const expected = ["実労働", "法定外", "深夜", "法定休日", "所定休日"]
        .map((label) => [label, totalOf(label)] as const)
        .filter(
          ([label, time]) =>
            ["実労働", "法定外"].includes(label) || !/^0:00/.test(time),
        )
        .map(([label, time]) => `${label} ${time}`)
        .join("、");
      // 深夜の無い人とある人の両方で確かめる
      expect(expected.includes("深夜")).toBe(night);
      fireEvent.click(
        screen.getByRole("button", { name: "この月の勤務表を確定する" }),
      );
      fireEvent.click(screen.getByRole("button", { name: "このまま確定する" }));

      await switchUser("E003");
      fireEvent.click(screen.getByRole("button", { name: /^承認/ }));
      const item = within(
        screen.getByRole("list", { name: "承認待ちの月の確定" }),
      )
        .getByText(new RegExp(`${name}：`))
        .closest("li")!;
      expect(within(item).getByText(expected)).toBeTruthy();
    }
  });

  it("AC-G26 上長が月の確定を差し戻す時は、確かめてから戻し、伝えることが本人の勤務表に出る。承認も差し戻しも、したことを文で出す", async () => {
    await renderWithDemoData("E004");
    const confirmMonth = () => {
      fireEvent.click(screen.getByRole("button", { name: "勤務表" }));
      fireEvent.click(
        screen.getByRole("button", { name: "この月の勤務表を確定する" }),
      );
      fireEvent.click(screen.getByRole("button", { name: "このまま確定する" }));
    };
    const card = () =>
      within(screen.getByRole("list", { name: "承認待ちの月の確定" }))
        .queryByText(/^田中 翔太：/)
        ?.closest("li");
    const press = (name: string) =>
      fireEvent.click(within(card()!).getByRole("button", { name }));
    confirmMonth();

    await switchUser("E003");
    fireEvent.click(screen.getByRole("button", { name: /^承認/ }));
    press("月の確定を差し戻す");
    // 押しただけでは戻らず、やめられる
    // 誤りではないので、赤い囲み（alert）にせず、読み上げではボタンの説明として読む（AC-G29）
    expect(screen.queryByRole("alert")).toBeNull();
    expect(
      screen.getByRole("button", {
        name: "差し戻しを確定する",
        description: /未確定に戻します/,
      }),
    ).toBeTruthy();
    press("やめる");
    expect(
      screen.queryByRole("button", { name: "差し戻しを確定する" }),
    ).toBeNull();
    expect(card()).toBeTruthy();

    press("月の確定を差し戻す");
    const comment = screen.getByLabelText("本人に伝えること（任意）");
    expect(document.activeElement).toBe(comment);
    // 初めに移るのは書く欄なので、だれに見えるかを、書く前に読み上げる（AC-G29）
    expect(
      screen.getByRole("textbox", {
        name: "本人に伝えること（任意）",
        description: /未確定に戻します.*人事・労務など）にも出ます。/,
      }),
    ).toBe(comment);
    fireEvent.change(comment, {
      target: { value: "10日の退勤を直してください" },
    });
    // 欄を出した後に同じボタンをもう一度押しても、書いた文は消えない
    press("月の確定を差し戻す");
    expect((comment as HTMLTextAreaElement).value).toBe(
      "10日の退勤を直してください",
    );
    press("差し戻しを確定する");
    expect(card()).toBeUndefined();
    expect(
      await screen.findByText(
        /^田中 翔太さんの2026-12分の確定を差し戻しました/,
      ),
    ).toBeTruthy();

    await switchUser("E004");
    fireEvent.click(screen.getByRole("button", { name: "勤務表" }));
    const note = screen.getByRole("note", { name: "差し戻し" });
    expect(note.textContent).toMatch(/^鈴木 健一さんが.+に差し戻しました。/);
    expect(note.textContent).toContain(
      "伝えること：10日の退勤を直してください",
    );
    confirmMonth();
    expect(screen.queryByRole("note", { name: "差し戻し" })).toBeNull();

    await switchUser("E003");
    fireEvent.click(screen.getByRole("button", { name: /^承認/ }));
    press("月の確定を承認する");
    fireEvent.change(screen.getByLabelText("直さないまま進める理由（必須）"), {
      target: { value: "本人に確かめた" },
    });
    press("このまま承認する");
    expect(
      await screen.findByText("田中 翔太さんの2026-12分の確定を承認しました。"),
    ).toBeTruthy();
  });

  it("AC-G01 AC-G12 本人が勤務表で確定し、上長が承認し、人事が締める。期間の途中なので、どの段でも知らせを見てから進める", async () => {
    await renderWithDemoData("E004");
    fireEvent.click(screen.getByRole("button", { name: "勤務表" }));
    fireEvent.click(
      screen.getByRole("button", { name: "この月の勤務表を確定する" }),
    );
    // 期間の途中なので、確定の前に知らせが出る。AC-G12
    expect(screen.getByRole("alert").textContent).toContain(
      "まだ終わっていません",
    );
    fireEvent.click(screen.getByRole("button", { name: "このまま確定する" }));
    expect(screen.getByText("締めの状態：本人が確定")).toBeTruthy();

    await switchUser("E003");
    fireEvent.click(screen.getByRole("button", { name: /^承認/ }));
    const closes = screen.getByRole("list", { name: "承認待ちの月の確定" });
    const item = within(closes)
      .getByText(/田中 翔太：2026-12分/)
      .closest("li")!;
    // 承認の前に、要確認の日の数と中身がカードに出る（AC-G21）
    expect(item.textContent).toMatch(/要確認の日が\d+日あります（.+\d+日/);
    fireEvent.click(
      within(item).getByRole("button", { name: "月の確定を承認する" }),
    );
    // 要確認の日が残るので、理由を書かないと承認できない（AC-G19）
    fireEvent.click(
      within(item).getByRole("button", { name: "このまま承認する" }),
    );
    expect(
      screen.getByText(/直さないまま承認を進める理由を書いてください/),
    ).toBeTruthy();
    fireEvent.change(
      within(item).getByLabelText("直さないまま進める理由（必須）"),
      { target: { value: "打刻漏れは本人に確かめ、来月に直す" } },
    );
    fireEvent.click(
      within(item).getByRole("button", { name: "このまま承認する" }),
    );

    await switchUser("E002");
    fireEvent.click(screen.getByRole("button", { name: "締めと出力" }));
    // 知らせのある人は、まとめて締められず、表で1人ずつ確かめる（AC-G22）
    expect(
      screen.getByText(/知らせのある1人は、表で1人ずつ確かめて締めます/),
    ).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: /人をまとめて締める$/ }),
    ).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "E004を締める" }));
    // 締める前の確かめは、セルの中ではなく、その人の下の行に出る（AC-G22）
    expect(
      screen
        .getByRole("button", { name: "このまま締める" })
        .closest("tr")
        ?.classList.contains("close-warning-row"),
    ).toBe(true);
    fireEvent.change(screen.getByLabelText("直さないまま進める理由（必須）"), {
      target: { value: "上長が確かめた" },
    });
    fireEvent.click(screen.getByRole("button", { name: "このまま締める" }));
    const row = within(
      screen.getByRole("table", { name: /分の給与向けの集計/ }),
    ).getByRole("row", { name: /E004/ });
    expect(within(row).getByText("締め済み")).toBeTruthy();
  });

  it("AC-G28 上長が、知らせの無い月を、合計を並べて確かめてからまとめて承認する。知らせのある月は入らない", async () => {
    const store = createMemoryStore();
    render(<App store={store} />);
    await loadDemo();
    const { monthlyCloses } = createCollectionRepositories(store);
    const source = monthlyCloses.list().find((c) => c.employeeId === "E005")!;
    await loginAs("E003");
    fireEvent.click(screen.getByRole("button", { name: /^承認/ }));
    // 1件だけの時は、1件ずつの承認と同じ回数なので出さない
    expect(screen.queryByRole("button", { name: /合計を見て/ })).toBeNull();
    logoutNow();
    // E006 は同じ月、E007 は期間の途中の月
    for (const [employeeId, month] of [
      ["E006", "2026-11"],
      ["E007", "2026-12"],
    ] as const)
      monthlyCloses.save({
        ...source,
        id: `${employeeId}-${month}`,
        employeeId,
        month,
      });

    await loginAs("E003");
    fireEvent.click(screen.getByRole("button", { name: /^承認/ }));
    expect(screen.getByText(/知らせのある1件は、下で1件ずつ/)).toBeTruthy();
    fireEvent.click(
      screen.getByRole("button", {
        name: "知らせの無い2件の合計を見てまとめて承認",
      }),
    );
    const box = screen.getByRole("group", { name: "まとめて承認する月" });
    // 押したボタンは消えるので、キーボードの位置は、読む一覧の欄に移る
    expect(document.activeElement).toBe(box);
    const cards = screen.getByRole("list", { name: "承認待ちの月の確定" });
    const rows = within(box).getAllByRole("listitem");
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      const [name, , totals] = row.textContent!.split("：");
      // カードと同じ合計を並べる
      const card = within(cards).getByText(
        `${name}：2026-11分の勤務表を確定しました`,
      );
      expect(card.nextElementSibling!.textContent).toBe(totals);
    }
    fireEvent.click(
      within(box).getByRole("button", { name: "2件の月の承認を確定する" }),
    );

    expect(screen.getByText("2件の月の確定を承認しました。")).toBeTruthy();
    const stageOf = (id: string) =>
      monthlyCloses.list().find((c) => c.employeeId === id)?.stage;
    expect(["E005", "E006", "E007"].map(stageOf)).toEqual([
      "approved",
      "approved",
      "confirmed",
    ]);
  });

  it("AC-G30 差し戻しの途中の人の月は、まとめての承認に入れず、文も残す", async () => {
    const store = createMemoryStore();
    render(<App store={store} />);
    await loadDemo();
    const { monthlyCloses } = createCollectionRepositories(store);
    const source = monthlyCloses.list().find((c) => c.employeeId === "E005")!;
    for (const employeeId of ["E006", "E007"])
      monthlyCloses.save({
        ...source,
        id: `${employeeId}-2026-11`,
        employeeId,
      });
    await loginAs("E003");
    fireEvent.click(screen.getByRole("button", { name: /^承認/ }));
    const card = within(
      within(screen.getByRole("list", { name: "承認待ちの月の確定" }))
        .getByText(/^渡辺 拓也：/)
        .closest("li")!,
    );
    // 書いている間は、上の文と件数を変えない（書いている欄を動かさない）。まとめての欄を開く時に外す
    const hint = () => screen.getByText(/要確認の日が無い月が/).textContent;
    const before = hint();
    fireEvent.click(card.getByRole("button", { name: "月の確定を差し戻す" }));
    fireEvent.change(card.getByLabelText("本人に伝えること（任意）"), {
      target: { value: "10日の退勤を直してください" },
    });
    expect(hint()).toBe(before);
    fireEvent.click(
      screen.getByRole("button", {
        name: "知らせの無い3件の合計を見てまとめて承認",
      }),
    );
    expect(
      screen.getByText(
        /要確認の日が無い月が3件あります。.*差し戻しの途中の1件は入れていません。$/,
      ),
    ).toBeTruthy();
    const box = screen.getByRole("group", { name: "まとめて承認する月" });
    expect(box.textContent).not.toContain("渡辺 拓也");
    fireEvent.click(
      within(box).getByRole("button", { name: "2件の月の承認を確定する" }),
    );
    const stageOf = (id: string) =>
      monthlyCloses.list().find((c) => c.employeeId === id)?.stage;
    expect(["E005", "E006", "E007"].map(stageOf)).toEqual([
      "approved",
      "confirmed",
      "approved",
    ]);
    // 書きかけた文は残っている
    fireEvent.click(card.getByRole("button", { name: "月の確定を差し戻す" }));
    expect(
      card.getByLabelText<HTMLTextAreaElement>("本人に伝えること（任意）")
        .value,
    ).toBe("10日の退勤を直してください");

    // 残りが1件なら、まとめての欄は出ない（AC-G28）
    fireEvent.click(card.getByRole("button", { name: "やめる" }));
    expect(screen.queryByText(/要確認の日が無い月が/)).toBeNull();
    // 「やめる」で文が消えると、一覧に入る
    monthlyCloses.save({ ...source, id: "E011-2026-11", employeeId: "E011" });
    fireEvent.click(card.getByRole("button", { name: "月の確定を差し戻す" }));
    fireEvent.click(card.getByRole("button", { name: "やめる" }));
    expect(
      screen.getByRole("button", {
        name: "知らせの無い2件の合計を見てまとめて承認",
      }),
    ).toBeTruthy();
    expect(screen.queryByText(/差し戻しの途中/)).toBeNull();
  });

  it("AC-G30 まとめての欄を開いた後に増えた月を、差し戻しの途中と数えない", async () => {
    const store = createMemoryStore();
    render(<App store={store} />);
    await loadDemo();
    const { monthlyCloses } = createCollectionRepositories(store);
    const source = monthlyCloses.list().find((c) => c.employeeId === "E005")!;
    const add = (employeeId: string) =>
      monthlyCloses.save({
        ...source,
        id: `${employeeId}-2026-11`,
        employeeId,
      });
    add("E006");
    await loginAs("E003");
    fireEvent.click(screen.getByRole("button", { name: /^承認/ }));
    fireEvent.click(
      screen.getByRole("button", {
        name: "知らせの無い2件の合計を見てまとめて承認",
      }),
    );
    // 別のタブで、もう1人が確定した
    add("E007");
    fireEvent(window, new StorageEvent("storage"));
    expect(
      await screen.findByText(/要確認の日が無い月が3件あります。/),
    ).toBeTruthy();
    expect(screen.queryByText(/差し戻しの途中/)).toBeNull();
    expect(
      screen.getByRole("button", { name: "2件の月の承認を確定する" }),
    ).toBeTruthy();
  });

  it("AC-G28 まとめて承認する途中で承認できない月があれば、その月と理由を出し、ほかの月は承認する", async () => {
    const store = createMemoryStore();
    render(<App store={store} />);
    await loadDemo();
    const { monthlyCloses } = createCollectionRepositories(store);
    const source = monthlyCloses.list().find((c) => c.employeeId === "E005")!;
    monthlyCloses.save({ ...source, id: "E006-2026-11", employeeId: "E006" });
    await loginAs("E003");
    fireEvent.click(screen.getByRole("button", { name: /^承認/ }));
    fireEvent.click(
      screen.getByRole("button", {
        name: "知らせの無い2件の合計を見てまとめて承認",
      }),
    );
    // 確かめの欄を開いた後に、保存だけが未確定に変わった（画面の読み直しが間に合わない時）
    monthlyCloses.save({ ...source, stage: "open" });
    fireEvent.click(
      screen.getByRole("button", { name: "2件の月の承認を確定する" }),
    );

    expect(
      screen.getByText(
        /^1件の月の確定を承認しました。承認できなかった月：伊藤 大輔さんの2026-11分（.*未確定.*）$/,
      ),
    ).toBeTruthy();
    const stageOf = (id: string) =>
      monthlyCloses.list().find((c) => c.employeeId === id)?.stage;
    expect(["E005", "E006"].map(stageOf)).toEqual(["open", "approved"]);
  });

  it("AC-G22 人事が、上長の承認した人のうち締める前の知らせの無い人を、確かめてからまとめて締める", async () => {
    // 試しのデータで、E005 は 2026-11 分を確定している。上長の E003 が承認する
    await renderWithDemoData("E003");
    fireEvent.click(screen.getByRole("button", { name: /^承認/ }));
    const closes = screen.getByRole("list", { name: "承認待ちの月の確定" });
    const item = within(closes)
      .getByText(/2026-11分/)
      .closest("li")!;
    fireEvent.click(
      within(item).getByRole("button", { name: "月の確定を承認する" }),
    );
    // 知らせの無い月も、確かめてから承認する（AC-K104、D-091）
    expect(item.textContent).toContain(
      "伊藤 大輔さんの2026-11分を承認します。",
    );
    fireEvent.click(
      within(item).getByRole("button", { name: "月の承認を確定する" }),
    );

    await switchUser("E002");
    fireEvent.click(screen.getByRole("button", { name: "締めと出力" }));
    fireEvent.change(screen.getByLabelText("対象月"), {
      target: { value: "2026-11" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "知らせの無い1人をまとめて締める" }),
    );
    const bulk = screen.getByRole("group", { name: "まとめて締める" });
    expect(bulk.textContent).toContain("E005の2026-11分を締めます");
    fireEvent.click(
      within(bulk).getByRole("button", { name: "まとめての締めを確定" }),
    );
    expect(screen.getByText("1人の2026-11分を締めました。")).toBeTruthy();
    // まとめて締める人がいない時は、ボタンを出さない
    expect(
      screen.queryByRole("button", { name: /人をまとめて締める$/ }),
    ).toBeNull();
  });

  it("L-20 AC-G01 上長がいない E001 が確定すると、人事の E002 の承認のタブに件数が出て、承認できる", async () => {
    await renderWithDemoData("E001");
    fireEvent.click(screen.getByRole("button", { name: "勤務表" }));
    fireEvent.click(
      screen.getByRole("button", { name: "この月の勤務表を確定する" }),
    );
    // 期間の途中なので、確定の前に知らせが出る。AC-G12
    expect(screen.getByRole("alert").textContent).toContain(
      "まだ終わっていません",
    );
    fireEvent.click(screen.getByRole("button", { name: "このまま確定する" }));
    expect(screen.getByText("締めの状態：本人が確定")).toBeTruthy();

    await switchUser("E002");
    fireEvent.click(screen.getByRole("button", { name: "承認（1件）" }));
    const closes = screen.getByRole("list", { name: "承認待ちの月の確定" });
    const item = within(closes)
      .getByText(/高橋 誠：2026-12分/)
      .closest("li")!;
    fireEvent.click(
      within(item).getByRole("button", { name: "月の確定を承認する" }),
    );
    fireEvent.change(
      within(item).getByLabelText("直さないまま進める理由（必須）"),
      { target: { value: "本人に確かめた" } },
    );
    fireEvent.click(
      within(item).getByRole("button", { name: "このまま承認する" }),
    );
    expect(screen.getByText("承認待ちの月の確定はありません。")).toBeTruthy();
  });

  it("AC-J02 従業員には、承認、締め、マスタ、監査ログの画面が出ない", async () => {
    await renderWithDemoData("E004");

    ["承認", "締めと出力", "データ管理", "監査ログ", "36協定"].forEach((name) =>
      expect(
        screen.queryByRole("button", { name: new RegExp(`^${name}`) }),
      ).toBeNull(),
    );
  });

  it("AC-C34、AC-C35 勤務表で、その人の勤務形態の時間の数え方と根拠を見られる", async () => {
    await renderWithDemoData("E005");
    fireEvent.click(screen.getByRole("button", { name: "勤務表" }));
    fireEvent.click(screen.getByText("この勤務表の時間の数え方と根拠"));

    const table = screen.getByRole("table", { name: "時間の数え方と根拠" });
    const row = within(table).getByRole("row", { name: /^法定外/ });
    expect(row.textContent).toContain("総枠");
    expect(row.textContent).toContain("第32条の3");
    expect(row.textContent).toContain("L-08");
  });

  it("AC-G15 本人が月の確定を押すと、確定の前に何が起きるかを出し、やめると確定しない（不具合 D-035）", async () => {
    await renderWithDemoData("E004");
    fireEvent.click(screen.getByRole("button", { name: "勤務表" }));
    fireEvent.click(
      screen.getByRole("button", { name: "この月の勤務表を確定する" }),
    );
    expect(screen.getByRole("alert").textContent).toContain(
      "勤務表を確定し、上長に出します。",
    );
    fireEvent.click(screen.getByRole("button", { name: "やめる" }));

    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByText("締めの状態：本人が確定")).toBeNull();
    expect(
      screen.getByRole("button", { name: "この月の勤務表を確定する" }),
    ).toBeTruthy();
  });

  it("AC-G29 期間が終わり、要確認の日が無い月の本人の確定は、確かめを誤りと同じ赤い囲みにしない", async () => {
    // 試しのデータの E006 の11月は、要確認の日が無い
    await renderWithDemoData("E006");
    fireEvent.click(screen.getByRole("button", { name: "勤務表" }));
    fireEvent.change(screen.getByLabelText("月"), {
      target: { value: "2026-11" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "この月の勤務表を確定する" }),
    );
    expect(screen.queryByRole("alert")).toBeNull();
    const proceed = screen.getByRole("button", {
      name: "確定する",
      description: /^2026-11分の勤務表を確定し、上長に出します。/,
    });
    // 押したボタンは消えるので、キーボードの位置は進めるボタンに移る（AC-K32）
    expect(document.activeElement).toBe(proceed);
    fireEvent.click(proceed);
    expect(screen.getByText("締めの状態：本人が確定")).toBeTruthy();
  });

  const attentionGuide = () => {
    const guide = screen.getByRole("region", {
      name: "要確認の日と、すること",
    });
    const items = [...guide.querySelectorAll(":scope > ul > li")];
    expect(items.length).toBeGreaterThan(0);
    items.forEach((item) => {
      expect(item.textContent).toMatch(/（\d+日）：/);
      expect(item.textContent).toContain("すること：");
    });
    const fold = guide.querySelector("details") as HTMLDetailsElement;
    // もう一方がすることも、たたんだ所に種類の数だけある
    expect(fold.open).toBe(false);
    expect(fold.querySelectorAll("li")).toHaveLength(items.length);
    return {
      text: items.map((item) => item.textContent).join(""),
      summary: fold.querySelector("summary")?.textContent,
      folded: fold.querySelector("ul")?.textContent,
    };
  };
  const selfStep = "申請のタブの「打刻修正」で、退勤の時刻を足します。";
  const managerStep = "本人に打刻修正を申請してもらい、承認します。";

  it("AC-K61 AC-K95 自分の勤務表では、要確認の印の種類ごとの日数と自分がすることを先に出し、上長と人事・労務の分はたたむ", async () => {
    vi.setSystemTime(new Date("2026-12-18T10:00:00+09:00"));
    await renderWithDemoData("E004");
    fireEvent.click(screen.getByRole("button", { name: "勤務表" }));
    const { text, summary, folded } = attentionGuide();
    expect(text).toContain(selfStep);
    expect(text).not.toContain(managerStep);
    expect(summary).toBe("上長と人事・労務がすること");
    expect(folded).toContain(managerStep);
  });

  it("AC-K95 上長が部下の勤務表を見る時は、上長がすることを先に出し、本人の分はたたむ", async () => {
    vi.setSystemTime(new Date("2026-12-18T10:00:00+09:00"));
    await renderWithDemoData("E003");
    fireEvent.click(screen.getByRole("button", { name: "勤務表" }));
    fireEvent.change(screen.getByLabelText("対象の人"), {
      target: { value: "E004" },
    });
    const { text, summary, folded } = attentionGuide();
    expect(text).toContain(managerStep);
    expect(text).not.toContain(selfStep);
    expect(summary).toBe("本人がすること");
    expect(folded).toContain(selfStep);
  });

  it("AC-F28 AC-F29 人事が36協定の有効期間を登録でき、切れた協定は知らせに出る", async () => {
    await renderWithDemoData("E002");
    fireEvent.click(screen.getByRole("button", { name: "36協定" }));
    fireEvent.change(screen.getByLabelText("有効期間の始まり"), {
      target: { value: "2025-01-01" },
    });
    fireEvent.change(screen.getByLabelText("有効期間の終わり"), {
      target: { value: "2025-12-31" },
    });
    fireEvent.click(screen.getByRole("button", { name: "36協定を登録する" }));

    expect(
      await screen.findAllByText(/36協定の有効期間が2025-12-31で切れています/),
    ).toBeTruthy();
    expect(
      (screen.getByLabelText("有効期間の終わり") as HTMLInputElement).value,
    ).toBe("2025-12-31");
    expect(
      screen.getAllByText(/36協定の有効期間が2025-12-31で切れています/).length,
    ).toBeGreaterThan(0);
  });

  it("AC-J01 上長は勤務表で、自分と部下だけを選べる", async () => {
    await renderWithDemoData("E008");
    fireEvent.click(screen.getByRole("button", { name: "勤務表" }));

    const select = screen.getByLabelText("対象の人");
    expect(
      within(select)
        .getAllByRole("option")
        .map((o) => o.getAttribute("value")),
    ).toEqual(["E008", "E009", "E011"]);
    fireEvent.change(select, { target: { value: "E009" } });
    expect(
      screen.queryByRole("button", { name: "この月の勤務表を確定する" }),
    ).toBeNull();
  });

  it("L-32 AC-I08 監査は監査ログのタブで、月を選んで修正と違いの多い人の一覧を見られる", async () => {
    await renderWithDemoData("E010");
    fireEvent.click(screen.getByRole("button", { name: "監査ログ" }));

    const month = (screen.getByLabelText("対象月") as HTMLInputElement).value;
    const table = screen.queryByRole("table", {
      name: `${month}分の、修正と違いの多い人`,
    });
    const empty = screen.queryByText(
      `${month}分に、修正や違いのある人はいません。`,
    );
    expect(table ?? empty).not.toBeNull();
    if (table) {
      expect(
        within(table)
          .getAllByRole("columnheader")
          .map((cell) => cell.textContent),
      ).toEqual([
        "番号",
        "氏名",
        "打刻修正（件）",
        "申請との違い（日）",
        "パソコンとの差（日）",
      ]);
    }
  });

  it("AC-I02、AC-I03 監査は監査ログを人で絞って見られ、直す操作や消す操作はない", async () => {
    await renderWithDemoData("E010");
    fireEvent.click(screen.getByRole("button", { name: "監査ログ" }));
    fireEvent.change(screen.getByLabelText("操作した人"), {
      target: { value: "E010" },
    });

    const table = screen.getByRole("table", { name: "監査ログの検索の結果" });
    expect(
      within(table).getAllByRole("row", { name: /ログイン/ }),
    ).toHaveLength(1);
    expect(
      screen.queryByRole("button", { name: /直す|消す|削除|編集/ }),
    ).toBeNull();
    expect(
      screen.getByRole("button", { name: "監査ログをCSVで書き出す" }),
    ).toBeTruthy();
  });

  it("AC-I02 当てはまるログが多い時は、件数はすべてで出し、表は新しい順に500件ずつ出す（QA-01）", async () => {
    const store = createMemoryStore();
    await loadTestData(store, new Date());
    const today = new Date().toISOString();
    const many = Array.from({ length: 1100 }, (_, i) => ({
      id: `many-${i}`,
      actorId: "E001",
      action: "punch",
      targetId: `p-${i}`,
      occurredAt: today,
      detail: `多い${i}`,
    }));
    store.write("auditLogs", [...store.read("auditLogs"), ...many]);
    render(<App store={store} />);
    await loginAs("E010");
    fireEvent.click(screen.getByRole("button", { name: "監査ログ" }));
    fireEvent.change(screen.getByLabelText("操作した人"), {
      target: { value: "E001" },
    });
    const rows = () =>
      within(
        screen.getByRole("table", { name: "監査ログの検索の結果" }),
      ).getAllByRole("row").length - 1;

    const total = Number(
      /^(\d+)件$/.exec(screen.getByText(/^\d+件$/).textContent ?? "")?.[1],
    );
    expect(total).toBeGreaterThanOrEqual(1100);
    expect(rows()).toBe(500);
    expect(screen.getByText(/新しい順に500件を表に出しています/)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "続きの500件を出す" }));
    expect(rows()).toBe(1000);
    fireEvent.click(
      screen.getByRole("button", { name: `続きの${total - 1000}件を出す` }),
    );
    expect(rows()).toBe(total);
    expect(screen.queryByRole("button", { name: /続きの/ })).toBeNull();

    // 条件を変えると、最初の500件に戻る
    fireEvent.change(screen.getByLabelText("操作した人"), {
      target: { value: "" },
    });
    expect(rows()).toBe(500);
  });

  it("AC-I06 AC-K94 監査が監査ログの書き換えの確かめを開いて確かめると、跡が無いことと最後の印が出て、確かめたことも残る", async () => {
    await renderWithDemoData("E010");
    fireEvent.click(screen.getByRole("button", { name: "監査ログ" }));
    // 結果を先に出すため、説明とボタンはたたんである。AC-K94
    const check = screen.getByText("書き換えの確かめ");
    expect(check.closest("details")?.open).toBe(false);
    fireEvent.click(check);
    fireEvent.click(
      screen.getByRole("button", { name: "監査ログの書き換えを確かめる" }),
    );

    expect(
      await screen.findByText(
        /件を確かめました。書き換えと削除の跡はありません。/,
      ),
    ).toBeTruthy();
    expect(screen.getByText(/最後の記録の印：/)).toBeTruthy();
    const table = screen.getByRole("table", { name: "監査ログの検索の結果" });
    expect(
      within(table).getAllByRole("row", { name: /監査ログの確かめ/ }),
    ).toHaveLength(1);
  });

  it("AC-I07 AC-I09 システム管理者が理由と承認を書いて休暇の種類を足すと、ルールの変更だけに絞った監査ログに理由と承認が出る", async () => {
    await renderWithDemoData("E001");
    fireEvent.click(screen.getByRole("button", { name: "会社のルール" }));
    fireEvent.click(screen.getByRole("button", { name: "休暇の種類" }));
    // 理由と承認の欄は、使う時だけ開く。書いたことは、閉じていても見出しで分かる（AC-I09）
    const summary = () =>
      screen.getByText(/^休暇の種類の変更の理由と承認（/, {
        selector: "summary",
      });
    expect(summary().closest("details")?.open).toBe(false);
    expect(summary().textContent).toContain("任意");
    fireEvent.change(screen.getByLabelText("休暇の種類の変更の理由"), {
      target: { value: "制度を足す" },
    });
    expect(summary().textContent).toContain("記入あり");
    fireEvent.change(screen.getByLabelText("休暇の種類の変更の承認"), {
      target: { value: "社長の決裁" },
    });
    fireEvent.change(screen.getByLabelText("足す休暇の名前（必須）"), {
      target: { value: "リフレッシュ休暇" },
    });
    fireEvent.click(screen.getByRole("button", { name: "休暇の種類を足す" }));
    expect(
      (screen.getByLabelText("休暇の種類の変更の理由") as HTMLInputElement)
        .value,
    ).toBe("");

    fireEvent.click(screen.getByRole("button", { name: "監査ログ" }));
    fireEvent.click(screen.getByLabelText(/会社のルールの変更だけ/));
    const table = screen.getByRole("table", { name: "監査ログの検索の結果" });
    const rows = within(table).getAllByRole("row").slice(1);
    expect(rows.length).toBeGreaterThan(0);
    rows.forEach((row) =>
      expect(row.textContent).toMatch(
        /36協定の変更|締め日の変更|休日の変更|休暇の種類の変更|勤務形態の/,
      ),
    );
    expect(rows[0]?.textContent).toContain("制度を足す（承認：社長の決裁）");
  });

  it("従業員には締めと出力のタブが出ない", async () => {
    await renderWithDemoData();

    expect(screen.queryByRole("button", { name: "締めと出力" })).toBeNull();
  });

  it("上長のいない従業員には承認のタブが出ない", async () => {
    await renderWithDemoData();

    expect(screen.queryByRole("button", { name: /^承認/ })).toBeNull();
  });

  it("ログインの前に、紹介ページへのリンクが出る", () => {
    render(<App store={createMemoryStore()} />);

    const link = screen.getByRole("link", { name: "kynt-ai のくわしい紹介" });
    expect(link.getAttribute("href")).toBe(import.meta.env.BASE_URL);
  });

  it("ログインの前に、誰の困りごとを解くか、AIに任せる流れ、始め方、試しのデータへの道が出る", () => {
    render(<App store={createMemoryStore()} />);

    const welcome = screen.getByRole("region", {
      name: "AIが運用し、自社に合わせて変えてくれる勤怠管理です",
    });
    const lists = within(welcome).getAllByRole("list");
    expect(lists).toHaveLength(3);
    for (const list of lists) {
      expect(within(list).getAllByRole("listitem")).toHaveLength(3);
    }
    // ログインの欄は紹介より先に出す
    const signIn = document.getElementById("sign-in");
    expect(
      signIn &&
        signIn.compareDocumentPosition(welcome) &
          Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    const discussions = within(welcome).getByRole("link", {
      name: "Discussions",
    });
    expect(discussions.getAttribute("href")).toBe(
      "https://github.com/goataka/kynt-ai/discussions",
    );
    const releases = within(welcome).getByRole("link", {
      name: "版ごとに変わったこと（リリース情報）",
    });
    expect(releases.getAttribute("href")).toMatch(/about\/releases\/$/);
    const guide = within(welcome).getByRole("link", {
      name: "役割ごとに5分で試す",
      hidden: true,
    });
    expect(guide.getAttribute("href")).toBe(
      `${import.meta.env.BASE_URL}#guide`,
    );
    const accounts = within(welcome).getByRole("table", {
      name: /役割ごとの番号/,
      hidden: true,
    });
    for (const id of ["E001", "E002", "E003", "E004", "E010"]) {
      expect(within(accounts).getByText(id)).toBeTruthy();
    }
    expect(within(welcome).getByText("kynt-demo")).toBeTruthy();
  });

  it("ログインの前は、始め方を画面のはじめに出し、実証版の知らせは画面のいちばん下の1行だけにする", () => {
    render(<App store={createMemoryStore()} />);

    const signIn = document.getElementById("sign-in");
    expect(signIn?.textContent).not.toMatch(/実証版/);
    const notices = screen.getAllByText(/実証版です。/);
    expect(notices).toHaveLength(1);
    expect(notices[0]?.closest("footer")).toBeTruthy();
  });

  it("画面の上で、リリース版と開発版を切り替えられ、今の版が分かる", () => {
    render(<App store={createMemoryStore()} />);
    const switcher = screen.getByRole("group", { name: "版の切り替え" });
    expect(switcher.closest("header")).toBeTruthy();
    expect(
      within(switcher)
        .getByRole("link", { name: "リリース版" })
        .getAttribute("aria-current"),
    ).toBe("page");
    expect(
      within(switcher)
        .getByRole("link", { name: "開発版" })
        .getAttribute("href"),
    ).toMatch(/preview\/app\/$/);
  });

  it("AC-K41 タブが多い人には、タブを使う場面のまとまりの名前を添え、タブが少ない人には添えない", async () => {
    await renderWithDemoData("E002");
    const nav = screen.getByRole("navigation", { name: "画面の切り替え" });
    const groups = within(nav).getAllByRole("group");
    const names = groups.map(
      (g) =>
        document.getElementById(g.getAttribute("aria-labelledby") ?? "")
          ?.textContent,
    );
    expect(names).toEqual(
      expect.arrayContaining(["自分の勤務", "部下とチーム", "会社の設定"]),
    );
    expect(
      within(screen.getByRole("group", { name: "会社の設定" })).getByRole(
        "button",
        { name: "従業員" },
      ),
    ).toBeTruthy();
    expect(
      within(screen.getByRole("group", { name: "自分の勤務" })).getByRole(
        "button",
        { name: "打刻" },
      ),
    ).toBeTruthy();
    cleanup();

    await renderWithDemoData("E004");
    const onlyGroup = within(
      screen.getByRole("navigation", { name: "画面の切り替え" }),
    ).getAllByRole("group");
    expect(onlyGroup).toHaveLength(1);
    expect(screen.queryByText("自分の勤務")).toBeNull();
    expect(screen.getByRole("button", { name: "打刻" })).toBeTruthy();
  });

  it("AC-K55 下の帯には、だれでも毎日使う4つと「その他」を置き、その他で残りの画面を開き、ログアウトできる", async () => {
    await renderWithDemoData("E002");
    const nav = screen.getByRole("navigation", { name: "画面の切り替え" });
    const onBar = within(nav)
      .getAllByRole("button")
      .filter(
        (b) =>
          !b.classList.contains("tab-secondary") &&
          !b.classList.contains("tab-more"),
      )
      .map((b) => b.textContent);
    expect(onBar).toEqual(expect.arrayContaining(["打刻", "勤務表", "申請"]));
    expect(onBar).toHaveLength(4);
    const more = within(nav).getByRole("button", { name: "その他" });
    expect(more.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(more);
    expect(nav.className).toContain("more-open");
    fireEvent.click(within(nav).getByRole("button", { name: "従業員" }));
    expect(nav.className).not.toContain("more-open");
    expect(
      screen.getByRole("heading", { level: 2, name: /従業員/ }),
    ).toBeTruthy();
    cleanup();

    // 画面が5つの従業員も、5つ目は「その他」。パスワードと、名前、会社の名前、ログアウトは、その中にある（AC-K86）
    await renderWithDemoData("E004");
    const own = screen.getByRole("navigation", { name: "画面の切り替え" });
    expect(
      within(own).getByRole("button", { name: "パスワード" }).classList,
    ).toContain("tab-secondary");
    expect(
      within(own).queryByRole("button", { name: "ログアウト" }),
    ).toBeNull();
    fireEvent.click(within(own).getByRole("button", { name: "その他" }));
    expect(own.querySelector(".signed-in-name")?.textContent).toMatch(
      /（従業員）$/,
    );
    expect(own.querySelector(".company-name")?.textContent).toBeTruthy();
    fireEvent.click(within(own).getByRole("button", { name: "ログアウト" }));
    expect(screen.getByRole("heading", { name: "ログイン" })).toBeTruthy();
    // 入り直した時は、開いた一覧のままにしない
    await loginAs("E004");
    expect(
      screen.getByRole("navigation", { name: "画面の切り替え" }).className,
    ).not.toContain("more-open");
  });

  it("AC-K40 ログインの後は入口を出さず、紹介ページと、開いているタブの使い方へのリンクを出す", async () => {
    render(<App store={createMemoryStore()} />);
    await loadDemo();
    await loginAs("E004");

    expect(
      screen.queryByRole("link", {
        name: "版ごとに変わったこと（リリース情報）",
      }),
    ).toBeNull();
    expect(
      screen.getByRole("link", { name: "kynt-ai の紹介と試し方" }),
    ).toBeTruthy();
    const manualLink = () =>
      screen.getByRole("link", {
        name: "この画面の使い方（機能リファレンス）",
      });
    expect(manualLink().getAttribute("href")).toBe(
      `/manual/feature-reference/#${encodeURIComponent("打刻")}`,
    );
    fireEvent.click(screen.getByRole("button", { name: "勤務表" }));
    expect(manualLink().getAttribute("href")).toBe(
      `/manual/feature-reference/#${encodeURIComponent("勤務表")}`,
    );
  });

  it("打刻の画面に、押し間違えた時の直し方と、まだ打刻していないことが出る", async () => {
    render(<App store={createMemoryStore()} />);
    await loadDemo();
    await loginAs("E004");

    expect(
      screen.getByText(/押し間違えは、申請のタブの「打刻修正」で直します/),
    ).toBeTruthy();
    const todays = screen.getByRole("list", { name: "今日の打刻" });
    const emptyShown =
      screen.queryByText("今日はまだ打刻していません。") !== null;
    expect(emptyShown).toBe(todays.children.length === 0);
  });

  it("AC-K07 ログインの前も、どのタブでも実証版の表示が出る", async () => {
    const notice = /^実証版です。/;
    render(<App store={createMemoryStore()} />);
    expect(screen.getByText(notice)).toBeTruthy();
    await loadDemo();
    await loginAs("E001");

    const tabButtons = screen
      .getAllByRole("button")
      .filter((button) => button.hasAttribute("aria-pressed"));
    expect(tabButtons.length).toBeGreaterThan(5);
    for (const button of tabButtons) {
      fireEvent.click(button);
      expect(screen.getByText(notice)).toBeTruthy();
    }
    // すべてのタブを描くので、CI の遅い runner では5秒を超えることがある
  }, 20_000);

  it("AC-H21 人事が前もって異動を入れると、一覧に適用日と行き先が出る", async () => {
    await renderWithDemoData("E002");
    fireEvent.click(screen.getByRole("button", { name: "従業員" }));
    fireEvent.click(screen.getByRole("button", { name: "E009を変える" }));
    fireEvent.change(screen.getByLabelText("異動の適用日"), {
      target: { value: "2027-04-01" },
    });
    fireEvent.change(screen.getByLabelText("異動先の部署"), {
      target: { value: "開発" },
    });
    fireEvent.change(screen.getByLabelText("異動の後の上長"), {
      target: { value: "E003" },
    });
    fireEvent.click(screen.getByRole("button", { name: "保存する" }));

    await screen.findByText(/E009を変えました/);
    const list = screen.getByRole("table", { name: "従業員の一覧" });
    expect(within(list).getByText("2027-04-01から開発へ異動")).toBeTruthy();
  });

  it("AC-H01 H-01 人事が従業員を登録し、システム管理者がパスワードを発行すると、その人がログインできる", async () => {
    await renderWithDemoData("E002");
    fireEvent.click(screen.getByRole("button", { name: "従業員" }));
    fireEvent.click(
      screen.getByRole("button", { name: "新しい従業員を登録する" }),
    );
    fireEvent.change(screen.getByLabelText("従業員の番号（必須）"), {
      target: { value: "E012" },
    });
    fireEvent.change(screen.getByLabelText("従業員の氏名（必須）"), {
      target: { value: "試験 新人" },
    });
    fireEvent.change(screen.getByLabelText("直属の上長"), {
      target: { value: "E003" },
    });
    fireEvent.change(screen.getByLabelText("入社日（必須）"), {
      target: { value: "2026-12-01" },
    });
    fireEvent.change(screen.getByLabelText("最初の勤務形態（必須）"), {
      target: { value: "W01" },
    });
    fireEvent.click(screen.getByRole("button", { name: "保存する" }));

    await screen.findByText(/E012を登録しました/);
    const list = screen.getByRole("table", { name: "従業員の一覧" });
    expect(within(list).getByText("試験 新人")).toBeTruthy();

    await switchUser("E001");
    fireEvent.click(screen.getByRole("button", { name: "パスワード" }));
    // AC-K34 発行するのは仮のパスワードで、本人が決め直すことが画面に出る
    expect(
      screen.getByText(/最初のログインに使う仮のパスワードです/),
    ).toBeTruthy();
    fireEvent.change(screen.getByLabelText("従業員", { selector: "select" }), {
      target: { value: "E012" },
    });
    fireEvent.change(screen.getByLabelText("発行するパスワード"), {
      target: { value: "shinjin-2026" },
    });
    fireEvent.click(screen.getByRole("button", { name: "発行する" }));
    await screen.findByText("E012 のパスワードを発行しました。");

    logoutNow();
    await loginAs("E012", "shinjin-2026");
    expect(screen.getByText(/試験 新人/)).toBeTruthy();

    // AC-K34 発行されたパスワードは仮のもので、本人が決め直すまでほかの画面は出ない
    expect(
      screen.getByRole("heading", { name: "自分のパスワードを決める" }),
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: "出勤" })).toBeNull();
    fireEvent.change(screen.getByLabelText("発行されたパスワード"), {
      target: { value: "shinjin-2026" },
    });
    fireEvent.change(screen.getByLabelText("新しいパスワード（8文字以上）"), {
      target: { value: "jibun-no-2026" },
    });
    fireEvent.click(screen.getByRole("button", { name: "パスワードを決める" }));
    await waitFor(() =>
      expect(
        screen.queryByRole("heading", { name: "自分のパスワードを決める" }),
      ).toBeNull(),
    );

    logoutNow();
    await loginAs("E012", "jibun-no-2026");
    expect(screen.getByRole("button", { name: "出勤" })).toBeTruthy();
  });

  it("AC-H04 H-01 従業員には従業員の管理のタブが出ない", async () => {
    await renderWithDemoData("E004");

    expect(screen.queryByRole("button", { name: "従業員" })).toBeNull();
  });

  it("AC-H04 H-01 J-01 上長にも従業員の管理のタブが出ない", async () => {
    await renderWithDemoData("E003");

    expect(screen.getByRole("button", { name: "勤務表" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "従業員" })).toBeNull();
  });

  it("L-32 AC-A09 AC-A10 人事は締めと出力のタブでパソコンの記録を読み込め、差のある日に勤務表で印が付く", async () => {
    await renderWithDemoData("E002");
    fireEvent.click(screen.getByRole("button", { name: "締めと出力" }));
    fireEvent.click(screen.getByRole("button", { name: "取り込みと設定" }));
    const file = new File(
      ["番号,日付,ログオン,ログオフ\r\nE002,2026-12-01,07:30,\r\n"],
      "pc.csv",
      { type: "text/csv" },
    );
    fireEvent.change(screen.getByLabelText("パソコンの記録のCSVを読み込む"), {
      target: { files: [file] },
    });

    expect(
      await screen.findByText("パソコンの記録を1件読み込みました。"),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "勤務表" }));
    expect(await screen.findAllByText(/パソコンとの差/)).not.toHaveLength(0);
  });

  it("L-04 AC-F33 人事は36協定のタブで予告する割合を決められる。初めは80%", async () => {
    await renderWithDemoData("E002");
    fireEvent.click(screen.getByRole("button", { name: "36協定" }));
    const input = screen.getByRole("spinbutton", {
      name: "予告する割合（上限の%）",
    }) as HTMLInputElement;
    expect(input.value).toBe("80");

    fireEvent.change(input, { target: { value: "70" } });
    fireEvent.click(screen.getByRole("button", { name: "36協定を登録する" }));

    expect(await screen.findByText(/月の上限の7割に届く人は/)).toBeTruthy();
  });

  it("AC-K84 勤務表の申請へなどのボタンは、パソコンでは右の端の操作の列に、狭い幅では日付の欄に出る", async () => {
    await renderWithDemoData("E004");
    const cellOfRequest = () => {
      const [request] = screen.getAllByRole("button", { name: /の申請へ$/ });
      return request?.closest("td")?.className;
    };
    fireEvent.click(screen.getByRole("button", { name: "勤務表" }));
    expect(cellOfRequest()).toBe("action-column");
    expect(screen.getByRole("columnheader", { name: "操作" })).toBeTruthy();

    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query === "(max-width: 60rem)",
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));
    try {
      fireEvent.click(screen.getByRole("button", { name: "申請" }));
      fireEvent.click(screen.getByRole("button", { name: "勤務表" }));
      expect(cellOfRequest()).toBe("day-cell");
      expect(screen.queryByRole("columnheader", { name: "操作" })).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("AC-G24 締めと出力を開くと締めの表が出て、締め日と書き出しの設定は「取り込みと設定」にあり、今の締め日と書き出しの決まりが文で出る", async () => {
    await renderWithDemoData("E002");
    fireEvent.click(screen.getByRole("button", { name: "締めと出力" }));
    expect(
      screen.getByRole("table", { name: /分の給与向けの集計/ }),
    ).toBeTruthy();
    expect(screen.queryByRole("combobox", { name: /^締め日/ })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "取り込みと設定" }));
    expect(
      screen.getByText(
        "今の設定：締め日は月末、給与向けのCSVは締めていない月も未確定で書き出せる",
      ),
    ).toBeTruthy();
    const day = screen.getByRole("combobox", { name: /^締め日/ });
    expect(day.closest("details")).toBeNull();
    // 対象月は、どの切り替えの先でも選べる
    expect(screen.getByLabelText("対象月")).toBeTruthy();
  });

  it("AC-G31 締めの段階を押すと、その段階の人だけが表に出て、いない時は「すべてを見る」で戻れる", async () => {
    await renderWithDemoData("E002");
    fireEvent.click(screen.getByRole("button", { name: "締めと出力" }));
    fireEvent.change(screen.getByLabelText("対象月"), {
      target: { value: "2026-11" },
    });
    const stage = (name: RegExp) =>
      within(screen.getByRole("group", { name: "締めの段階で絞る" })).getByRole(
        "button",
        { name },
      );
    const table = () =>
      within(screen.getByRole("table", { name: /分の給与向けの集計/ }));
    // 見出しの行と、人がいる時の合計の行（AC-G32）を除く
    const people = () => Math.max(table().getAllByRole("row").length - 2, 0);
    const all = people();
    expect(stage(/^すべて/).textContent).toContain(`${all}人`);
    expect(stage(/^すべて/).getAttribute("aria-pressed")).toBe("true");

    fireEvent.click(stage(/^締め済み/));
    expect(people()).toBe(1);
    expect(table().getByRole("row", { name: /E004/ })).toBeTruthy();
    // 絞っても、段階ごとの人数は会社の全員で数える
    expect(stage(/^すべて/).textContent).toContain(`${all}人`);

    fireEvent.click(stage(/^上長が承認/));
    expect(people()).toBe(0);
    expect(screen.getByText("当てはまる人はいません。")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "すべてを見る" }));
    expect(people()).toBe(all);
  });

  it("AC-K11 AC-G32 理由を書かずに締めの解除を確定すると、理由の欄に誤りの印と文が付く。同じ人のボタンをもう一度押しても、書いた理由は消えない", async () => {
    await renderWithDemoData("E002");
    fireEvent.click(screen.getByRole("button", { name: "締めと出力" }));
    fireEvent.change(screen.getByLabelText("対象月"), {
      target: { value: "2026-11" },
    });
    const open = () =>
      fireEvent.click(
        screen.getByRole("button", { name: "E004の締めを解除する" }),
      );
    open();
    const reason =
      screen.getByLabelText<HTMLTextAreaElement>("E004の解除の理由（必須）");
    expect(reason.getAttribute("aria-invalid")).toBeNull();
    fireEvent.click(
      screen.getByRole("button", { name: "締めの解除を確定する" }),
    );
    expect(reason.getAttribute("aria-invalid")).toBe("true");
    const described = (reason.getAttribute("aria-describedby") ?? "")
      .split(" ")
      .map((id) => document.getElementById(id)?.textContent ?? "")
      .join("");
    // 何が起きるかの文と、誤りの文の両方を読む
    expect(described).toContain("未確定に戻り");
    expect(described).toContain("締めを解除する理由を書いてください。");

    fireEvent.change(reason, { target: { value: "数字の直し" } });
    open();
    expect(
      screen.getByLabelText<HTMLTextAreaElement>("E004の解除の理由（必須）")
        .value,
    ).toBe("数字の直し");
  });

  it("AC-G32 締めの表は、主な列と合計の行を出し、段階で絞ると合計も変わる。「すべての列」でCSVと同じ列が出る", async () => {
    await renderWithDemoData("E002");
    fireEvent.click(screen.getByRole("button", { name: "締めと出力" }));
    fireEvent.change(screen.getByLabelText("対象月"), {
      target: { value: "2026-11" },
    });
    const table = () =>
      within(screen.getByRole("table", { name: /分の給与向けの集計/ }));
    const headers = () =>
      table()
        .getAllByRole("columnheader")
        .map(({ textContent }) => textContent);
    const total = (name: RegExp) =>
      within(table().getByRole("rowheader", { name }).closest("tr")!)
        .getAllByRole("cell")
        .map(({ textContent }) => textContent);
    expect(headers()).toEqual([
      "従業員番号",
      "氏名",
      "締めの状態",
      "締め",
      "出勤日数",
      "実労働",
      "法定外",
      "うち60時間超",
      "深夜",
      "法定休日",
      "所定休日",
      "有休取得日数",
      "欠勤日数",
      "記録なし日数",
    ]);
    const all = total(/^合計$/);
    expect(all[0]).toMatch(/^\d+人$/);
    fireEvent.click(
      within(screen.getByRole("group", { name: "締めの段階で絞る" })).getByRole(
        "button",
        { name: /^締め済み/ },
      ),
    );
    // 1人だけにすると、合計はその人の数と同じになる
    const one = within(table().getByRole("row", { name: /E004/ }))
      .getAllByRole("cell")
      .slice(4)
      .map(({ textContent }) => textContent);
    expect(total(/^合計$/)[0]).toBe("1人");
    expect(total(/^合計$/).slice(2)).toEqual(one);
    expect(all.slice(2)).toHaveLength(one.length);

    fireEvent.change(screen.getByRole("combobox", { name: "列" }), {
      target: { value: "all" },
    });
    expect(headers().filter((name) => !/^締め/.test(name ?? ""))).toEqual(
      payrollColumns.map(([label]) => label),
    );
  });

  it("AC-G32 締めの解除は、その人の行の下で、だれのどの月かを確かめ、理由を書いてから行う", async () => {
    await renderWithDemoData("E002");
    fireEvent.click(screen.getByRole("button", { name: "締めと出力" }));
    fireEvent.change(screen.getByLabelText("対象月"), {
      target: { value: "2026-11" },
    });
    const reopen = () =>
      fireEvent.click(
        screen.getByRole("button", { name: "E004の締めを解除する" }),
      );
    const proceed = () =>
      fireEvent.click(
        screen.getByRole("button", { name: "締めの解除を確定する" }),
      );
    reopen();
    expect(
      screen.getByText(/田中 翔太さんの2026-11分の締めを解除します/),
    ).toBeTruthy();
    // 理由が無いと、解除できない
    proceed();
    expect(screen.getByRole("alert").textContent).toContain("理由");
    expect(
      screen.getByRole("button", { name: "E004の締めを解除する" }),
    ).toBeTruthy();
    // やめると、書いた理由は残さない
    fireEvent.change(screen.getByLabelText("E004の解除の理由（必須）"), {
      target: { value: "打刻の直し" },
    });
    fireEvent.click(screen.getByRole("button", { name: "やめる" }));
    reopen();
    const reason =
      screen.getByLabelText<HTMLTextAreaElement>("E004の解除の理由（必須）");
    expect(reason.value).toBe("");
    fireEvent.change(reason, { target: { value: "打刻の直し" } });
    proceed();
    expect(
      screen.getByText("E004の2026-11分の締めを解除しました。"),
    ).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: "E004の締めを解除する" }),
    ).toBeNull();
  });

  it("AC-K62 人事は会社のルールのタブで会社のルールの設定ファイルを読み込め、休息の時間の欄が読み込んだ値になる", async () => {
    await renderWithDemoData("E002");
    fireEvent.click(screen.getByRole("button", { name: "会社のルール" }));
    fireEvent.click(screen.getByRole("button", { name: "設定ファイル" }));
    const file = new File(
      [
        JSON.stringify({
          format: "kynt-ai-rules",
          version: 1,
          restIntervalMinutes: 540,
        }),
      ],
      "rules.json",
      { type: "application/json" },
    );
    fireEvent.change(screen.getByLabelText("読み込む設定ファイル"), {
      target: { files: [file] },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "設定ファイルを読み込む" }),
    );

    expect(
      await screen.findByText(
        "設定ファイルから、勤務間インターバルを変えました。勤怠の記録は変えていません。",
      ),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "休息と承認" }));
    const input = screen.getByRole("spinbutton", {
      name: "休息の時間（時間）",
    }) as HTMLInputElement;
    expect(input.value).toBe("9");
  });

  it("L-50 AC-C21 人事は会社のルールのタブで勤務間インターバルの休息の時間を決められる。初めは11時間", async () => {
    await renderWithDemoData("E002");
    fireEvent.click(screen.getByRole("button", { name: "会社のルール" }));
    fireEvent.click(screen.getByRole("button", { name: "休息と承認" }));
    const input = screen.getByRole("spinbutton", {
      name: "休息の時間（時間）",
    }) as HTMLInputElement;
    expect(input.value).toBe("11");

    fireEvent.change(input, { target: { value: "9" } });
    fireEvent.click(screen.getByRole("button", { name: "休息の時間を決める" }));

    expect(
      await screen.findByText("勤務間インターバルを9時間にしました。"),
    ).toBeTruthy();
  });

  it("AC-K88 会社のルールの所定休日の曜日は、横に並べて折り返す欄にまとめる", async () => {
    await renderWithDemoData("E002");
    fireEvent.click(screen.getByRole("button", { name: "会社のルール" }));
    const group = screen.getByRole("group", { name: "所定休日の曜日" });
    expect(group.className).toBe("weekday-choices");
    expect(within(group).getAllByRole("checkbox")).toHaveLength(6);

    // 従業員の登録の欄の「この人の所定休日の曜日」も同じ並びにする
    fireEvent.click(screen.getByRole("button", { name: "従業員" }));
    fireEvent.click(
      screen.getByRole("button", { name: "新しい従業員を登録する" }),
    );
    fireEvent.click(
      screen.getByRole("checkbox", { name: /会社と違う曜日に休む/ }),
    );
    expect(
      screen.getByRole("group", { name: "この人の所定休日の曜日" }).className,
    ).toBe("weekday-choices");
  });

  it("AC-K87 従業員のタブで、CSVの書き出しと読み込みは一覧の後ろにたたんで置き、登録は一覧の前に残す", async () => {
    await renderWithDemoData("E002");
    fireEvent.click(screen.getByRole("button", { name: "従業員" }));
    const table = screen.getByRole("table", { name: "従業員の一覧" });
    const add = screen.getByRole("button", { name: "新しい従業員を登録する" });
    const summary = screen.getByText("CSVで書き出す、読み込む");
    const details = summary.closest("details") as HTMLDetailsElement;
    expect(details.open).toBe(false);
    const follows = (a: Node, b: Node) =>
      (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
    expect(follows(add, table)).toBe(true);
    expect(follows(table, details)).toBe(true);
    expect(
      details.contains(
        screen.getByRole("button", { name: "従業員をCSVで書き出す" }),
      ),
    ).toBe(true);
  });

  it("AC-K87 登録が1人の時はCSVの欄が開いていて、CSVで人を足した後も開いたまま結果が見える", async () => {
    const store = createMemoryStore();
    render(<App store={store} />);
    fireEvent.change(screen.getByLabelText("会社の名前（必須）"), {
      target: { value: "試し商店" },
    });
    fireEvent.change(screen.getByLabelText("管理者の番号（必須）"), {
      target: { value: "A001" },
    });
    fireEvent.change(screen.getByLabelText("管理者の氏名（必須）"), {
      target: { value: "試し 管理" },
    });
    fireEvent.change(screen.getByLabelText(/管理者のパスワード/), {
      target: { value: "kanri-2026" },
    });
    fireEvent.click(screen.getByRole("button", { name: "登録して始める" }));
    await waitFor(() =>
      expect(
        screen.queryByRole("button", { name: "登録して始める" }),
      ).toBeNull(),
    );
    fireEvent.click(
      within(
        screen.getByRole("navigation", { name: "画面の切り替え" }),
      ).getByRole("button", { name: "従業員" }),
    );
    const details = screen
      .getByText("CSVで書き出す、読み込む")
      .closest("details") as HTMLDetailsElement;
    expect(details.open).toBe(true);

    const [admin] = createCollectionRepositories(store).employees.list();
    if (admin === undefined) throw new Error("管理者が無い");
    const csv = toEmployeeCsv([
      admin,
      {
        ...admin,
        id: "A002",
        name: "試し 社員",
        roles: ["employee"],
        managerId: "A001",
      },
    ]);
    fireEvent.change(screen.getByLabelText("従業員のCSVを読み込む"), {
      target: {
        files: [new File([csv], "employees.csv", { type: "text/csv" })],
      },
    });
    const result = await within(details).findByText(/^CSVから1人を登録し/);
    expect(details.open).toBe(true);
    expect(details.contains(result)).toBe(true);
  });

  it("AC-K89 承認のタブの件数は丸の数字で出し、読み上げの名前は「承認（N件）」のまま", async () => {
    await renderWithDemoData("E003");
    const tab = screen.getByRole("button", { name: /^承認（\d+件）$/ });
    const count = tab.querySelector(".tab-count");
    expect(count?.getAttribute("aria-hidden")).toBe("true");
    // 見える文字は「承認」だけ（数字は CSS で出す）なので、読み上げの名前に含まれる（WCAG 2.5.3）
    expect(tab.textContent).toBe("承認");
    expect(
      screen.getByRole("button", {
        name: `承認（${count?.getAttribute("data-count")}件）`,
      }),
    ).toBe(tab);
  });

  it("AC-K90 シフトの表の日付の欄は年を分けて置き、スマートフォンの幅で隠せる", async () => {
    await renderWithDemoData("E003");
    fireEvent.click(screen.getByRole("button", { name: "シフト" }));
    const table = document.querySelector("table.shift-table");
    expect(table).not.toBeNull();
    const year = table?.querySelector("tbody td .date-year");
    expect(year?.textContent).toMatch(/^\d{4}-$/);
  });

  it("AC-B43 シフトの表の日付に、勤務表と同じ形で曜日が出る", async () => {
    await renderWithDemoData("E003");
    fireEvent.click(screen.getByRole("button", { name: "シフト" }));
    fireEvent.change(screen.getByLabelText("月"), {
      target: { value: "2026-12" },
    });
    const dates = [
      ...document.querySelectorAll("table.shift-table tbody td:first-child"),
    ].map((cell) => cell.textContent);
    expect(dates).toHaveLength(31);
    expect(dates.slice(0, 7)).toEqual([
      "2026-12-01（火）",
      "2026-12-02（水）",
      "2026-12-03（木）",
      "2026-12-04（金）",
      "2026-12-05（土）",
      "2026-12-06（日）",
      "2026-12-07（月）",
    ]);
  });

  it("AC-K83 休日や休息、承認の段などを決めるタブは「会社のルール」という名前で、見出しも同じ", async () => {
    await renderWithDemoData("E002");
    fireEvent.click(screen.getByRole("button", { name: "会社のルール" }));
    expect(
      screen.getByRole("heading", { level: 2, name: "会社のルール" }),
    ).toBeTruthy();
    const headings = () =>
      screen
        .getAllByRole("heading", { level: 3 })
        .map(({ textContent }) => textContent);
    const views = within(
      screen.getByRole("group", { name: "会社のルールの切り替え" }),
    );
    // 初めに休日が出て、ほかの設定は切り替えた先にだけ出る（AC-K111）
    for (const [view, names] of [
      ["休日", ["休日の決まり", "祝日と会社の休日"]],
      ["休暇の種類", ["休暇の種類", "時間単位の年休"]],
      ["休息と承認", ["勤務間インターバル", "2段の承認"]],
      ["勤務先", ["勤務先の一覧"]],
      ["設定ファイル", ["会社のルールの設定ファイル"]],
    ] as const) {
      if (view !== "休日")
        fireEvent.click(views.getByRole("button", { name: view }));
      expect(headings()).toEqual(names);
    }
  });

  it("AC-K111 書きかけの欄は切り替えても消えず、外す前の確かめは畳む。休日は月ごとに、日の順に並ぶ", async () => {
    vi.setSystemTime(new Date("2026-12-18T10:00:00+09:00"));
    await renderWithDemoData("E002");
    fireEvent.click(screen.getByRole("button", { name: "会社のルール" }));
    const views = within(
      screen.getByRole("group", { name: "会社のルールの切り替え" }),
    );
    const show = (name: string) =>
      fireEvent.click(views.getByRole("button", { name }));
    const list = () => screen.getByRole("list", { name: "2026年の休日" });
    const dates = () =>
      within(list())
        .getAllByRole("button", { name: /を外す$/ })
        .map((button) => button.getAttribute("aria-label") ?? "");
    fireEvent.change(screen.getByLabelText("足す休日"), {
      target: { value: "2026-12-01" },
    });
    fireEvent.click(screen.getByRole("button", { name: "休日を足す" }));
    expect(dates()).toContain("2026-12-01を外す");
    expect(dates()).toEqual(dates().toSorted());
    const months = [...list().querySelectorAll(".holiday-month")].map(
      ({ textContent }) => textContent,
    );
    expect(new Set(months).size).toBe(months.length);
    expect(months.at(-1)).toBe("12月");

    fireEvent.click(screen.getByRole("button", { name: "2026-12-01を外す" }));
    show("休暇の種類");
    fireEvent.change(screen.getByLabelText("足す休暇の名前（必須）"), {
      target: { value: "リフレ" },
    });
    show("休日");
    expect(
      screen.queryByRole("button", { name: "外すのを確定する" }),
    ).toBeNull();
    show("休暇の種類");
    expect(
      (screen.getByLabelText("足す休暇の名前（必須）") as HTMLInputElement)
        .value,
    ).toBe("リフレ");
  });

  it("AC-H10 AC-E14 H-03 E-05 人事が会社の休日と休暇の種類を足せる", async () => {
    await renderWithDemoData("E002");
    fireEvent.click(screen.getByRole("button", { name: "会社のルール" }));

    fireEvent.change(screen.getByLabelText("足す休日"), {
      target: { value: "2026-12-28" },
    });
    fireEvent.click(screen.getByRole("button", { name: "休日を足す" }));
    expect(
      within(screen.getByRole("list", { name: "2026年の休日" })).getByRole(
        "button",
        { name: "2026-12-28を外す" },
      ),
    ).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "休暇の種類" }));
    fireEvent.change(screen.getByLabelText("足す休暇の名前（必須）"), {
      target: { value: "リフレッシュ休暇" },
    });
    fireEvent.click(screen.getByRole("button", { name: "休暇の種類を足す" }));
    expect(
      within(screen.getByRole("list", { name: "休暇の種類" })).getByRole(
        "button",
        { name: "リフレッシュ休暇を外す" },
      ),
    ).toBeTruthy();

    // 確かめの欄は1つだけ開き、確かめた1つだけを外す（AC-K106）
    const press = (name: string) =>
      fireEvent.click(screen.getByRole("button", { name }));
    press("リフレッシュ休暇を外す");
    expect(
      descriptionOf(screen.getByRole("button", { name: "外すのを確定する" })),
    ).toBe("リフレッシュ休暇を休暇の種類から外します。");
    press("外すのを確定する");
    expect(screen.getByText("リフレッシュ休暇を外しました。")).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: "リフレッシュ休暇を外す" }),
    ).toBeNull();

    press("休日");
    press("2026-12-28を外す");
    press("2026-12-29を外す");
    expect(
      screen.getByRole("button", { name: "2026-12-28を外す" }),
    ).toBeTruthy();
    expect(
      descriptionOf(screen.getByRole("button", { name: "外すのを確定する" })),
    ).toBe("2026-12-29を会社の休日から外します。");
    press("外すのを確定する");
    expect(screen.getByText("2026-12-29を休日から外しました。")).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "2026-12-28を外す" }),
    ).toBeTruthy();
  });

  it("L-02 L-14 AC-B28 新しい勤務形態は、9時から18時、休憩60分で始まり、週の所定労働日数は空で、入れないと保存できない", async () => {
    await renderWithDemoData("E002");
    fireEvent.click(screen.getByRole("button", { name: "勤務形態" }));
    fireEvent.click(
      screen.getByRole("button", { name: "新しい勤務形態を足す" }),
    );
    const value = (label: string) =>
      (screen.getByLabelText(label) as HTMLInputElement).value;
    expect(value("始業（無ければ空）")).toBe("09:00");
    expect(value("終業（無ければ空）")).toBe("18:00");
    expect(value("休憩（分）")).toBe("60");
    expect(value("週の所定労働日数")).toBe("");
    fireEvent.change(screen.getByLabelText("勤務形態の番号（必須）"), {
      target: { value: "W11" },
    });
    fireEvent.change(screen.getByLabelText("勤務形態の名前（必須）"), {
      target: { value: "パート" },
    });
    fireEvent.click(screen.getByRole("button", { name: "勤務形態を保存する" }));
    expect((await screen.findByRole("alert")).textContent).toContain(
      "週の所定労働日数は1日から7日までにしてください。",
    );
  });

  it("AC-B09 AC-B10 B-01 B-09 人事が勤務形態を足し、従業員に適用日を付けて変更を足せる", async () => {
    await renderWithDemoData("E002");
    fireEvent.click(screen.getByRole("button", { name: "勤務形態" }));
    fireEvent.click(
      screen.getByRole("button", { name: "新しい勤務形態を足す" }),
    );
    // 新しい勤務形態は週の所定労働日数を入れる（D-028）
    fireEvent.change(screen.getByLabelText("週の所定労働日数"), {
      target: { value: "5" },
    });
    fireEvent.change(screen.getByLabelText("勤務形態の番号（必須）"), {
      target: { value: "W10" },
    });
    fireEvent.change(screen.getByLabelText("勤務形態の名前（必須）"), {
      target: { value: "短時間（5時間）" },
    });
    fireEvent.change(screen.getByLabelText("1日の所定労働時間（分）"), {
      target: { value: "300" },
    });
    // 初めの値は9時から18時、休憩60分。5時間に合わせて終業を15時にする
    fireEvent.change(screen.getByLabelText("終業（無ければ空）"), {
      target: { value: "15:00" },
    });
    fireEvent.click(screen.getByRole("button", { name: "勤務形態を保存する" }));
    await screen.findByText("W10 短時間（5時間）を保存しました。");

    fireEvent.click(screen.getByRole("button", { name: "従業員" }));
    fireEvent.click(screen.getByRole("button", { name: "E007を変える" }));
    fireEvent.change(screen.getByLabelText("適用日（締めの期間の初日）"), {
      target: { value: "2027-01-01" },
    });
    fireEvent.change(screen.getByLabelText("変更後の勤務形態"), {
      target: { value: "W10" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "勤務形態の変更を足す" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "保存する" }));

    await screen.findByText("E007を変えました。");
  });
});

describe("未確定に戻した時の知らせ", () => {
  it("L-20 AC-G17 人事が確定した月のある人の入社日を変えると、保存したその場で未確定に戻した月の数が出る", async () => {
    await renderWithDemoData("E002");
    fireEvent.click(screen.getByRole("button", { name: "従業員" }));
    fireEvent.click(screen.getByRole("button", { name: "E005を変える" }));
    fireEvent.change(screen.getByLabelText("入社日（必須）"), {
      target: { value: "2024-05-01" },
    });
    fireEvent.click(screen.getByRole("button", { name: "保存する" }));
    expect(
      await screen.findByText(
        "E005を変えました。確定や承認をした月のうち1件を未確定に戻しました。本人の確定と上長の承認をやり直してください。",
      ),
    ).toBeTruthy();
  });
});

describe("休業と休職の期間の画面", () => {
  it("L-11 AC-E24 人事が従業員のタブで休職の期間を足すと、勤務表の状態の欄に休職と出て、記録なしが出ない", async () => {
    await renderWithDemoData("E002");
    fireEvent.click(screen.getByRole("button", { name: "従業員" }));
    fireEvent.click(screen.getByRole("button", { name: "E001を変える" }));
    fireEvent.click(
      screen.getByRole("button", { name: "休業や休職の期間を足す" }),
    );
    fireEvent.change(screen.getByLabelText("1件目の種類"), {
      target: { value: "leaveOfAbsence" },
    });
    fireEvent.change(screen.getByLabelText("1件目の始まりの日（必須）"), {
      target: { value: "2026-12-01" },
    });
    fireEvent.click(screen.getByRole("button", { name: "保存する" }));
    await screen.findByText("E001を変えました。");

    fireEvent.click(screen.getByRole("button", { name: "勤務表" }));
    fireEvent.change(screen.getByLabelText("対象の人"), {
      target: { value: "E001" },
    });
    expect((await screen.findAllByText("休職")).length).toBeGreaterThan(0);
    expect(screen.queryByText(/^記録なし/)).toBeNull();
  });
});

describe("シフトとフレックスと管理監督者の画面", () => {
  it("L-64 AC-B38 上長がシフトの画面でオンコールの待機の日に印を付けて保存すると、勤務表に待機の日数が出る", async () => {
    await renderWithDemoData("E008");
    fireEvent.click(screen.getByRole("button", { name: "シフト" }));
    fireEvent.change(screen.getByLabelText("月"), {
      target: { value: "2026-12" },
    });
    fireEvent.click(screen.getByLabelText("2026-12-05のオンコールの待機"));
    fireEvent.click(screen.getByLabelText("2026-12-06のオンコールの待機"));
    fireEvent.click(screen.getByRole("button", { name: "シフトを保存する" }));
    await screen.findByText(/12のシフトを保存しました（2日を変えました）。/);

    fireEvent.click(screen.getByRole("button", { name: "勤務表" }));
    fireEvent.change(screen.getByLabelText("対象の人"), {
      target: { value: "E009" },
    });
    fireEvent.change(screen.getByLabelText("月"), {
      target: { value: "2026-12" },
    });
    expect(screen.getByText("2日（12-05、12-06）")).toBeTruthy();
  });

  it("AC-B41 上長が曜日ごとの勤務パターンを月にまとめて入れ、入っている割り当てを変える時は確かめてから入れる", async () => {
    await renderWithDemoData("E008");
    fireEvent.click(screen.getByRole("button", { name: "シフト" }));
    fireEvent.change(screen.getByLabelText("月"), {
      target: { value: "2027-01" },
    });
    fireEvent.change(screen.getByLabelText("2027-01-04の勤務パターン"), {
      target: { value: "P2" },
    });
    fireEvent.change(screen.getByLabelText("月曜"), {
      target: { value: "P1" },
    });
    fireEvent.click(
      screen.getByRole("button", {
        name: "曜日ごとのパターンをこの月に入れる",
      }),
    );
    // 2027-01-04（月曜）は遅番を入れていたので、変える前に確かめる
    expect(screen.getByRole("alert").textContent).toMatch(
      /そのうち1日は入っている割り当てを変えます/,
    );
    fireEvent.click(screen.getByRole("button", { name: "変えて入れる" }));
    expect(
      (screen.getByLabelText("2027-01-04の勤務パターン") as HTMLSelectElement)
        .value,
    ).toBe("P1");
    expect(
      (screen.getByLabelText("2027-01-11の勤務パターン") as HTMLSelectElement)
        .value,
    ).toBe("P1");
    expect(
      (screen.getByLabelText("2027-01-05の勤務パターン") as HTMLSelectElement)
        .value,
    ).toBe("");
    expect(screen.getByLabelText("まとめて入れた結果").textContent).toContain(
      "まだ保存していません",
    );
  });

  it("AC-B42 上長が繰り返す日数を選んで周期を月に入れ、次の月は前の月の終わりの続きから繰り返す", async () => {
    await renderWithDemoData("E008");
    fireEvent.click(screen.getByRole("button", { name: "シフト" }));
    fireEvent.change(screen.getByLabelText("月"), {
      target: { value: "2027-01" },
    });
    const selects = () =>
      screen.getAllByLabelText(
        /^\d{4}-\d{2}-\d{2}の勤務パターン$/,
      ) as HTMLSelectElement[];
    const first = selects();
    // 4日の周期（早番、遅番、休み、休み）を最初の4日に入れる
    const cycle = ["P1", "P2", "", ""];
    cycle.forEach((value, index) =>
      fireEvent.change(first[index] as HTMLSelectElement, {
        target: { value },
      }),
    );
    fireEvent.change(screen.getByLabelText("繰り返す日数"), {
      target: { value: "4" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "最初の4日を、残りの日に繰り返す" }),
    );
    const january = selects().map((select) => select.value);
    january.forEach((value, index) => expect(value).toBe(cycle[index % 4]));
    fireEvent.click(screen.getByRole("button", { name: "シフトを保存する" }));

    // 次の月は、前の月の終わりの4日の続きから繰り返す
    fireEvent.change(screen.getByLabelText("月"), {
      target: { value: "2027-02" },
    });
    fireEvent.change(screen.getByLabelText("繰り返す日数"), {
      target: { value: "4" },
    });
    fireEvent.click(
      screen.getByRole("button", {
        name: "前の月の終わりの4日の続きで、この月を繰り返す",
      }),
    );
    const february = selects().map((select) => select.value);
    february.forEach((value, index) =>
      expect(value).toBe(cycle[(january.length + index) % 4]),
    );
  });

  it("AC-B05 上長がシフトの部下に日ごとの勤務パターンを割り当て、勤務表に出る", async () => {
    await renderWithDemoData("E008");
    fireEvent.click(screen.getByRole("button", { name: "シフト" }));
    fireEvent.change(screen.getByLabelText("月"), {
      target: { value: "2026-12" },
    });
    expect(
      within(screen.getByLabelText("対象の人"))
        .getAllByRole("option")
        .map((o) => o.getAttribute("value")),
    ).toEqual(["E009"]);
    fireEvent.change(screen.getByLabelText("2026-12-03の勤務パターン"), {
      target: { value: "P2" },
    });
    fireEvent.click(screen.getByRole("button", { name: "シフトを保存する" }));
    await screen.findByText(/12のシフトを保存しました（1日を変えました）。/);

    fireEvent.click(screen.getByRole("button", { name: "勤務表" }));
    fireEvent.change(screen.getByLabelText("対象の人"), {
      target: { value: "E009" },
    });
    fireEvent.change(screen.getByLabelText("月"), {
      target: { value: "2026-12" },
    });
    const [row] = screen.getAllByRole("row", { name: /^2026-12-03 / });
    expect(row && within(row).getByText("遅番（13:00から22:00）")).toBeTruthy();
  });

  it("AC-B44 人事がシフトを開くと、全員の1か月の表に人数と注意が出て、氏名と注意のある日から、その人の割り当てへ動く", async () => {
    await renderWithDemoData("E002");
    fireEvent.click(screen.getByRole("button", { name: "シフト" }));
    fireEvent.change(screen.getByLabelText("月"), {
      target: { value: "2026-12" },
    });
    const table = screen.getByRole("grid", { name: "2026-12の全員の表" });
    const people = within(table).getAllByRole("button");
    expect(people.length).toBeGreaterThan(1);
    // 氏名の列と、31日
    const counts = within(
      within(table).getByRole("row", { name: /^入っている人数/ }),
    ).getAllByRole("gridcell");
    expect(counts).toHaveLength(31);

    fireEvent.click(people[1]!);
    const target = screen.getByLabelText<HTMLSelectElement>("対象の人");
    expect(document.activeElement).toBe(target);
    expect(target.selectedOptions[0]?.textContent).toContain(
      people[1]?.textContent,
    );

    const [warning] = screen.getAllByRole("button", {
      name: /　12\/\d+（.）$/,
    });
    const day = /12\/(\d+)/.exec(warning?.textContent ?? "")?.[1] ?? "";
    fireEvent.click(warning!);
    expect(document.activeElement).toBe(
      screen.getByLabelText(`2026-12-${day.padStart(2, "0")}の勤務パターン`),
    );

    // 所属で絞ると、その所属の人だけが表に出る
    const group = screen.getByLabelText<HTMLSelectElement>("表に出す人");
    const option = [...group.options].at(-1)!;
    fireEvent.change(group, { target: { value: option.value } });
    expect(within(table).getAllByRole("button")).toHaveLength(
      Number(/（(\d+)人）/.exec(option.textContent ?? "")?.[1]),
    );
  });

  it("AC-K21 AC-B44 ほかのタブでシフトを保存すると、開いている全員の表の人数も変わる", async () => {
    localStorage.clear();
    const appStorage = scopedStorage(localStorage, releaseKeyPrefix);
    render(<App store={createLocalStorageStore(appStorage)} />);
    await loadDemo();
    await loginAs("E002");
    fireEvent.click(screen.getByRole("button", { name: "シフト" }));
    fireEvent.change(screen.getByLabelText("月"), {
      target: { value: "2027-02" },
    });
    const countOn = (day: number) =>
      within(
        within(
          screen.getByRole("grid", { name: "2027-02の全員の表" }),
        ).getByRole("row", { name: /^入っている人数/ }),
      ).getAllByRole("gridcell")[day - 1]?.textContent;
    expect(countOn(3)).toBe("0");

    createCollectionRepositories(
      createLocalStorageStore(appStorage),
    ).shiftAssignments.save({
      id: "E009:2027-02-03",
      employeeId: "E009",
      date: "2027-02-03",
      patternId: "P1",
    });
    fireEvent(
      window,
      new StorageEvent("storage", {
        key: `${releaseKeyPrefix}${storageKey("shiftAssignments")}`,
      }),
    );
    expect(countOn(3)).toBe("1");
    localStorage.clear();
  });

  it("AC-B44 50人を超えて表に出していない人の注意も、注意のある日に出る", async () => {
    localStorage.clear();
    const appStorage = scopedStorage(localStorage, releaseKeyPrefix);
    render(<App store={createLocalStorageStore(appStorage)} />);
    await loadDemo();
    const repositories = createCollectionRepositories(
      createLocalStorageStore(appStorage),
    );
    const base = repositories.employees.list().find(({ id }) => id === "E009");
    if (!base) throw new Error("E009 がいない");
    for (let n = 1; n <= 51; n++) {
      const id = `T${String(n).padStart(3, "0")}`;
      repositories.employees.save({ ...base, id, name: `試し ${id}` });
    }
    // 51人目だけに、遅番の次の日の早番（休息が9時間）を入れる
    for (const [date, patternId] of [
      ["2027-02-03", "P2"],
      ["2027-02-04", "P1"],
    ] as const)
      repositories.shiftAssignments.save({
        id: `T051:${date}`,
        employeeId: "T051",
        date,
        patternId,
      });
    await loginAs("E002");
    fireEvent.click(screen.getByRole("button", { name: "シフト" }));
    fireEvent.change(screen.getByLabelText("月"), {
      target: { value: "2027-02" },
    });
    const table = screen.getByRole("grid", { name: "2027-02の全員の表" });
    expect(within(table).queryByText("試し T051")).toBeNull();
    expect(
      screen.getByRole("button", { name: /^続きの人を出す/ }),
    ).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "試し T051　2/4（木）" }),
    ).toBeTruthy();
    localStorage.clear();
  });

  it("AC-B45 全員の表のセルから勤務パターンを選び、2人の変更を1回で保存する。ほかの画面へ移っても消えず、捨てる時は確かめる", async () => {
    await renderWithDemoData("E002");
    const open = () =>
      fireEvent.click(screen.getByRole("button", { name: "シフト" }));
    open();
    fireEvent.change(screen.getByLabelText("月"), {
      target: { value: "2027-01" },
    });
    const cellOf = (name: string, day: number) =>
      within(
        within(screen.getByRole("grid")).getByRole("row", {
          name: new RegExp(`^${name}`),
        }),
      ).getAllByRole("gridcell")[day - 1]!;
    const pick = (name: string, day: number, pattern: RegExp | string) => {
      fireEvent.click(cellOf(name, day));
      fireEvent.click(
        within(screen.getByRole("dialog")).getByRole("button", {
          name: pattern,
        }),
      );
    };
    expect(
      screen.queryByRole("button", { name: "シフトを保存する" }),
    ).toBeNull();
    pick("小林 亮", 12, /早番/);
    // 選ぶと閉じ、続けて入れられるよう、次の日のセルへ移る
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(cellOf("小林 亮", 13));
    pick("中島 結衣", 12, /夜勤/);
    expect(cellOf("小林 亮", 12).textContent).toContain("保存していません");
    // 1人ずつ割り当てる欄にも、同じ変更が出る
    expect(
      screen.getByLabelText<HTMLSelectElement>("2027-01-12の勤務パターン")
        .selectedOptions[0]?.textContent,
    ).toMatch(/^早番/);
    expect(screen.getByText("保存していない変更：2人の2日")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "打刻" }));
    open();
    fireEvent.change(screen.getByLabelText("月"), {
      target: { value: "2027-01" },
    });
    expect(screen.getByText("保存していない変更：2人の2日")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "シフトを保存する" }));
    await screen.findByText(
      "2人の2027-01のシフトを保存しました（2日を変えました）。",
    );
    expect(screen.queryByText(/^保存していない変更/)).toBeNull();
    expect(cellOf("小林 亮", 12).textContent).toMatch(/^早番/);

    // 元の値に戻した日は、変更に数えず、月を変えても知らせない
    pick("小林 亮", 14, /遅番/);
    pick("小林 亮", 14, "なし");
    expect(screen.queryByText(/^保存していない変更/)).toBeNull();
    const monthField = screen.getByLabelText("月");
    fireEvent.change(monthField, { target: { value: "2027-02" } });
    expect(screen.queryByText(/保存していないシフトの変更/)).toBeNull();
    fireEvent.change(monthField, { target: { value: "2027-01" } });

    pick("小林 亮", 12, "なし");
    fireEvent.change(monthField, { target: { value: "2027-02" } });
    expect(
      screen.getByText("2027-01に、保存していないシフトの変更があります。"),
    ).toBeTruthy();
    fireEvent.change(monthField, { target: { value: "2027-01" } });
    fireEvent.click(screen.getByRole("button", { name: "変更を捨てる" }));
    fireEvent.click(screen.getByRole("button", { name: "1日の変更を捨てる" }));
    expect(cellOf("小林 亮", 12).textContent).toMatch(/^早番/);
    expect(screen.queryByText(/^保存していない変更/)).toBeNull();
  });

  it("AC-B45 全員の表は、矢印のキーで動き、Enter で選ぶ欄を開き、Esc で押したセルへ戻る", async () => {
    await renderWithDemoData("E002");
    fireEvent.click(screen.getByRole("button", { name: "シフト" }));
    const cells = () =>
      within(screen.getByRole("grid"))
        .getAllByRole("gridcell")
        .filter((cell) => cell.tabIndex >= -1 && cell.hasAttribute("tabindex"));
    // Tab で止まるのは1つのセルだけ
    expect(cells().filter((cell) => cell.tabIndex === 0)).toHaveLength(1);
    const first = cells()[0] as HTMLTableCellElement;
    first.focus();
    fireEvent.keyDown(first, { key: "ArrowRight" });
    expect(document.activeElement).toBe(first.nextElementSibling);
    fireEvent.keyDown(document.activeElement!, { key: "ArrowDown" });
    const below = document.activeElement as HTMLTableCellElement;
    expect(below.cellIndex).toBe(2);
    expect(below.closest("tr")).toBe(first.closest("tr")?.nextElementSibling);
    fireEvent.keyDown(below, { key: "Enter" });
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(below);
  });

  it("L-50 AC-C39 上長が遅番の次の日に早番を割り当てると、休息の注意が出て、保存はできる", async () => {
    await renderWithDemoData("E008");
    fireEvent.click(screen.getByRole("button", { name: "シフト" }));
    fireEvent.change(screen.getByLabelText("月"), {
      target: { value: "2026-12" },
    });
    const options = within(
      screen.getByLabelText("2026-12-06の勤務パターン"),
    ).getAllByRole("option");
    const valueOf = (label: string) =>
      options
        .find((o) => o.textContent?.startsWith(label))
        ?.getAttribute("value") ?? "";
    fireEvent.change(screen.getByLabelText("2026-12-06の勤務パターン"), {
      target: { value: valueOf("遅番") },
    });
    fireEvent.change(screen.getByLabelText("2026-12-07の勤務パターン"), {
      target: { value: valueOf("早番") },
    });
    expect(
      screen.getByRole("note", { name: "2026-12-07の休息の注意" }).textContent,
    ).toMatch(/会社の休息の時間（11時間0分）より短い/);
    expect(
      screen.queryByRole("note", { name: "2026-12-06の休息の注意" }),
    ).toBeNull();
    // 試しのデータの20日の夜勤と21日の早番は、休息が0時間
    expect(
      screen.getByRole("note", { name: "2026-12-21の休息の注意" }).textContent,
    ).toMatch(/0時間0分しか空いていません/);
    fireEvent.click(screen.getByRole("button", { name: "シフトを保存する" }));
    await screen.findByText(/12のシフトを保存しました/);
  });

  it("L-54 AC-F38 上長が18歳未満の人に夜勤を割り当てると、組む時点で注意が出て、保存はできる", async () => {
    const store = createMemoryStore();
    render(<App store={store} />);
    await loadDemo();
    const { employees } = createCollectionRepositories(store);
    const target = employees.list().find(({ id }) => id === "E009");
    if (!target) throw new Error("E009 がいません");
    employees.save({ ...target, adultDate: "2027-07-15" });
    await loginAs("E008");
    fireEvent.click(screen.getByRole("button", { name: "シフト" }));
    fireEvent.change(screen.getByLabelText("月"), {
      target: { value: "2026-12" },
    });
    const options = within(
      screen.getByLabelText("2026-12-08の勤務パターン"),
    ).getAllByRole("option");
    const nightValue =
      options
        .find((o) => o.textContent?.startsWith("夜勤"))
        ?.getAttribute("value") ?? "";
    expect(
      screen.queryByRole("note", { name: "2026-12-08の18歳未満の注意" }),
    ).toBeNull();
    fireEvent.change(screen.getByLabelText("2026-12-08の勤務パターン"), {
      target: { value: nightValue },
    });
    expect(
      screen.getByRole("note", { name: "2026-12-08の18歳未満の注意" })
        .textContent,
    ).toMatch(/深夜の労働はさせられません（労働基準法第60条、第61条）/);
    fireEvent.click(screen.getByRole("button", { name: "シフトを保存する" }));
    await screen.findByText(/12のシフトを保存しました/);
  });

  it("L-52 AC-F40 運転の業務の印がある人の勤務表に、改善基準告示の1か月の拘束時間が出て、印の無い人には出ない", async () => {
    await renderWithDemoData("E035");
    fireEvent.click(screen.getByRole("button", { name: "勤務表" }));
    expect(
      screen.getByRole("heading", { name: "改善基準告示（トラックの運転者）" }),
    ).toBeTruthy();
    expect(
      screen.getByLabelText("改善基準告示の1か月の拘束時間").textContent,
    ).toMatch(/1か月の拘束時間.*原則の284時間/);
    fireEvent.click(screen.getByRole("button", { name: "ログアウト" }));
    await loginAs("E004");
    fireEvent.click(screen.getByRole("button", { name: "勤務表" }));
    expect(
      screen.queryByRole("heading", {
        name: "改善基準告示（トラックの運転者）",
      }),
    ).toBeNull();
  });

  it("L-52 AC-F41 人事が運転する車をバスにすると、勤務表にトラックの基準は出ず、まだ対応していないと出る", async () => {
    await renderWithDemoData("E002");
    fireEvent.click(screen.getByRole("button", { name: "従業員" }));
    fireEvent.click(screen.getByRole("button", { name: "E035を変える" }));
    fireEvent.change(screen.getByLabelText("運転する車"), {
      target: { value: "bus" },
    });
    fireEvent.click(screen.getByRole("button", { name: "保存する" }));
    await screen.findByText("E035を変えました。");

    fireEvent.click(screen.getByRole("button", { name: "勤務表" }));
    fireEvent.change(screen.getByLabelText("対象の人"), {
      target: { value: "E035" },
    });
    expect(
      screen.queryByRole("heading", {
        name: "改善基準告示（トラックの運転者）",
      }),
    ).toBeNull();
    expect(screen.queryByLabelText("改善基準告示の1か月の拘束時間")).toBeNull();
    expect(
      screen.getByText(
        /まだ対応していません。トラックの運転者とは上限が違うため、ここでは比べません/,
      ),
    ).toBeTruthy();
  });

  it("AC-B05 人事が勤務形態に勤務パターンを足すと、一覧に出る", async () => {
    await renderWithDemoData("E002");
    fireEvent.click(screen.getByRole("button", { name: "勤務形態" }));
    fireEvent.click(screen.getByRole("button", { name: "W06を変える" }));
    fireEvent.click(screen.getByRole("button", { name: "勤務パターンを足す" }));
    fireEvent.change(screen.getByLabelText("P4の名前"), {
      target: { value: "中番" },
    });
    fireEvent.change(screen.getByLabelText("P4の始業"), {
      target: { value: "10:00" },
    });
    fireEvent.change(screen.getByLabelText("P4の終業"), {
      target: { value: "19:00" },
    });
    expect(
      within(screen.getByRole("group", { name: "勤務パターン P4" })).getByText(
        "所定労働時間：480分",
      ),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "勤務形態を保存する" }));

    await screen.findByText(/W06 .*を保存しました。/);
    expect(screen.getByText(/中番（10:00から19:00）/)).toBeTruthy();
  });

  it("L-08 AC-C38 フレックスの人の勤務表に、清算期間の総枠までの残りが出て、ほかの人には出ない", async () => {
    await renderWithDemoData("E005");
    fireEvent.click(screen.getByRole("button", { name: "勤務表" }));
    const totals = screen.getByLabelText("フレックスの総枠までの残り");
    expect(within(totals).getByText("清算期間の総枠")).toBeTruthy();
    expect(within(totals).getByText("総枠までの残り")).toBeTruthy();
    cleanup();
    await renderWithDemoData("E004");
    fireEvent.click(screen.getByRole("button", { name: "勤務表" }));
    expect(screen.queryByLabelText("フレックスの総枠までの残り")).toBeNull();
  });

  it("AC-B05 シフトの画面は、従業員には出ない", async () => {
    await renderWithDemoData("E004");
    expect(screen.queryByRole("button", { name: "シフト" })).toBeNull();
  });

  it("AC-B06 人事がフレックスにコアタイムを付けて登録できる", async () => {
    await renderWithDemoData("E002");
    fireEvent.click(screen.getByRole("button", { name: "勤務形態" }));
    fireEvent.click(
      screen.getByRole("button", { name: "新しい勤務形態を足す" }),
    );
    // 新しい勤務形態は週の所定労働日数を入れる（D-028）
    fireEvent.change(screen.getByLabelText("週の所定労働日数"), {
      target: { value: "5" },
    });
    fireEvent.change(screen.getByLabelText("勤務形態の番号（必須）"), {
      target: { value: "W11" },
    });
    fireEvent.change(screen.getByLabelText("勤務形態の名前（必須）"), {
      target: { value: "フレックス（コアあり）" },
    });
    fireEvent.change(screen.getByLabelText("種類"), {
      target: { value: "flex" },
    });
    fireEvent.change(screen.getByLabelText("コアタイムの開始"), {
      target: { value: "10:00" },
    });
    fireEvent.change(screen.getByLabelText("コアタイムの終了"), {
      target: { value: "15:00" },
    });
    fireEvent.click(screen.getByRole("button", { name: "勤務形態を保存する" }));

    await screen.findByText("W11 フレックス（コアあり）を保存しました。");
    const row = screen.getByRole("row", { name: /^W11 / });
    expect(within(row).getByText("コアタイム 10:00から15:00")).toBeTruthy();
  });

  it("L-08 AC-B29 人事がフレックスの清算期間を3か月にして登録できる", async () => {
    await renderWithDemoData("E002");
    fireEvent.click(screen.getByRole("button", { name: "勤務形態" }));
    fireEvent.click(
      screen.getByRole("button", { name: "新しい勤務形態を足す" }),
    );
    fireEvent.change(screen.getByLabelText("勤務形態の番号（必須）"), {
      target: { value: "W11" },
    });
    fireEvent.change(screen.getByLabelText("勤務形態の名前（必須）"), {
      target: { value: "フレックス（3か月）" },
    });
    fireEvent.change(screen.getByLabelText("種類"), {
      target: { value: "flex" },
    });
    fireEvent.change(screen.getByLabelText("週の所定労働日数"), {
      target: { value: "5" },
    });
    fireEvent.change(screen.getByLabelText("清算期間の月数"), {
      target: { value: "3" },
    });
    fireEvent.change(screen.getByLabelText("清算期間の起算の月"), {
      target: { value: "2027-01" },
    });
    fireEvent.click(screen.getByRole("button", { name: "勤務形態を保存する" }));

    await screen.findByText("W11 フレックス（3か月）を保存しました。");
    const row = screen.getByRole("row", { name: /^W11 / });
    expect(
      within(row).getByText("コアタイムなし、清算期間3か月（2027-01から）"),
    ).toBeTruthy();
  });

  it("L-13 AC-B32 人事が1年単位の変形を対象期間12か月で登録できる", async () => {
    await renderWithDemoData("E002");
    fireEvent.click(screen.getByRole("button", { name: "勤務形態" }));
    fireEvent.click(
      screen.getByRole("button", { name: "新しい勤務形態を足す" }),
    );
    fireEvent.change(screen.getByLabelText("勤務形態の番号（必須）"), {
      target: { value: "W12" },
    });
    fireEvent.change(screen.getByLabelText("勤務形態の名前（必須）"), {
      target: { value: "1年単位の変形" },
    });
    fireEvent.change(screen.getByLabelText("種類"), {
      target: { value: "variableYearly" },
    });
    fireEvent.change(screen.getByLabelText("週の所定労働日数"), {
      target: { value: "5" },
    });
    expect(
      screen.getByText(/休憩を引いた時間で、10時間までです。/),
    ).toBeTruthy();
    fireEvent.change(screen.getByLabelText("対象期間の月数"), {
      target: { value: "12" },
    });
    fireEvent.change(screen.getByLabelText("対象期間の起算の月"), {
      target: { value: "2027-04" },
    });
    fireEvent.click(screen.getByRole("button", { name: "勤務形態を保存する" }));

    await screen.findByText("W12 1年単位の変形を保存しました。");
    const row = screen.getByRole("row", { name: /^W12 / });
    expect(within(row).getByText(/対象期間12か月（2027-04から）/)).toBeTruthy();
  });
  it("AC-G06 本人が勤務表を印刷用に開くと、番号、氏名、月、日ごとの時間、月の合計、締めの状態が出て、ボタンと入力欄は無い", async () => {
    await renderWithDemoData("E004");
    fireEvent.click(screen.getByRole("button", { name: "勤務表" }));
    fireEvent.click(screen.getByRole("button", { name: "印刷用に開く" }));

    const sheet = screen.getByRole("region", { name: "印刷用の勤務表" });
    const valueOf = (term: string) =>
      within(sheet).getByText(term).nextElementSibling?.textContent;
    expect(valueOf("従業員番号")).toBe("E004");
    expect(valueOf("氏名")).toBeTruthy();
    expect(valueOf("締めの状態")).toBeTruthy();
    expect(valueOf("集計期間")).toMatch(/^\d{4}-\d{2}-\d{2}から/);
    const headers = within(sheet)
      .getAllByRole("columnheader")
      .map((cell) => cell.textContent);
    expect(headers).toEqual(
      expect.arrayContaining([
        "日付",
        "出勤",
        "退勤",
        "休憩",
        "実労働",
        "法定外",
      ]),
    );
    expect(within(sheet).getByLabelText("月の合計")).toBeTruthy();
    expect(within(sheet).queryAllByRole("button")).toEqual([]);
    expect(within(sheet).queryAllByRole("textbox")).toEqual([]);
    expect(within(sheet).queryAllByRole("combobox")).toEqual([]);

    fireEvent.click(screen.getByRole("button", { name: "勤務表に戻る" }));
    expect(screen.getByRole("button", { name: "印刷用に開く" })).toBeTruthy();
  });

  it.each(["E003", "E002"])(
    "AC-G06 上長と人事の %s は、対象の人の勤務表を印刷用に開ける",
    async (id) => {
      await renderWithDemoData(id);
      fireEvent.click(screen.getByRole("button", { name: "勤務表" }));
      fireEvent.change(screen.getByLabelText("対象の人"), {
        target: { value: "E004" },
      });
      fireEvent.click(screen.getByRole("button", { name: "印刷用に開く" }));

      const sheet = screen.getByRole("region", { name: "印刷用の勤務表" });
      expect(
        within(sheet).getByText("従業員番号").nextElementSibling?.textContent,
      ).toBe("E004");
    },
  );

  it("AC-B08 AC-E28 管理監督者の勤務表に、年次有給休暇の今日の時点の残りと、承認済みの予定を引いた残りが出る", async () => {
    await renderWithDemoData("E003");
    fireEvent.click(screen.getByRole("button", { name: "勤務表" }));
    expect(screen.getByText(/^勤務形態：管理監督者/)).toBeTruthy();
    for (const label of [
      "年休の今日の時点の残り",
      "年休の承認済みの予定を引いた残り",
    ]) {
      const term = screen.getByText(label);
      expect(term.nextElementSibling?.textContent).toMatch(/^\d+(\.\d+)?日$/);
    }
  });
});

describe("まだ対応していない法令の項目の表示", () => {
  it("L-13 L-14 L-16 L-24 L-42 L-51 L-52 後に回した法令の項目を、ログインの後の画面にまだ対応していない項目として出す", async () => {
    await renderWithDemoData("E004");
    const items = within(
      screen.getByRole("list", { name: "まだ対応していない法令の項目" }),
    ).getAllByRole("listitem");
    expect(items.map((item) => item.textContent?.split("：")[0])).toEqual([
      "労働基準法第32条の2、第32条の4",
      "労働基準法第35条",
      "労働基準法第107条",
      "労働安全衛生法第66条の8",
      "育児・介護休業法",
      "自動車運転者の労働時間等の改善のための基準（改善基準告示）",
    ]);
  });

  it.each([
    ["L-24", "従業員", "労働者名簿は作りません。"],
    ["L-13", "勤務形態", "1年単位の特定期間、妊産婦が請求した時の扱い"],
    ["L-42", "36協定", "範囲の外（労働安全衛生法第66条の8）：医師の面接指導"],
  ])("%s 人事が%sの画面でまだ対応していないと分かる", async (_, tab, text) => {
    await renderWithDemoData("E002");
    fireEvent.click(screen.getByRole("button", { name: tab }));
    expect(
      screen.getByText((content) => content.includes(text), {
        selector: "p",
      }),
    ).toBeTruthy();
  });
});

describe("権限と監査ログの画面（受け入れ基準の補強）", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("AC-B13 AC-J02 従業員の権限だけの人には、勤務形態と会社のルールのタブが出ない", async () => {
    await renderWithDemoData("E004");

    ["勤務形態", "会社のルール", "従業員"].forEach((name) =>
      expect(screen.queryByRole("button", { name })).toBeNull(),
    );
  });

  it("AC-I03 L-21 システム管理者が試しのデータで置き換えても、前の監査ログが残り、置き換えたことも残る", async () => {
    await renderWithDemoData("E001");
    fireEvent.click(screen.getByRole("button", { name: "データ管理" }));

    fireEvent.click(
      screen.getByRole("button", { name: "試しのデータで置き換える" }),
    );
    fireEvent.click(
      screen.getByRole("button", { name: "試しのデータに置き換える" }),
    );
    fireEvent.click(await screen.findByRole("button", { name: "監査ログ" }));

    const table = await screen.findByRole("table", {
      name: "監査ログの検索の結果",
    });
    await waitFor(() =>
      expect(
        within(table).getAllByRole("row", { name: /試しのデータへの置き換え/ }),
      ).toHaveLength(1),
    );
    expect(
      within(table).getAllByRole("row", { name: /ログイン/ }),
    ).toHaveLength(1);
  });
});

describe("JSONの読み込みの前の確かめ", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  const chooseFile = () => {
    const input = screen.getByLabelText(/JSONを読み込む/);
    const file = new File(["{"], "backup.json", { type: "application/json" });
    fireEvent.change(input, { target: { files: [file] } });
  };

  it("AC-K02 確かめで取り消すと、読み込まない", async () => {
    await renderWithDemoData("E001");
    fireEvent.click(screen.getByRole("button", { name: "データ管理" }));

    chooseFile();

    expect(screen.getByRole("alert").textContent).toContain(
      "「backup.json」で今のデータを置き換えます",
    );
    // 試しのデータは管理者が1人なので、2人目の確かめを求めない。AC-K65
    expect(
      screen.queryByRole("group", { name: "ほかのシステム管理者の確かめ" }),
    ).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "やめる" }));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("AC-K02 確かめで進めると、読み込む", async () => {
    await renderWithDemoData("E001");
    fireEvent.click(screen.getByRole("button", { name: "データ管理" }));

    chooseFile();
    fireEvent.click(
      screen.getByRole("button", { name: "読み込んで置き換える" }),
    );

    // 中身が壊れたJSONなので、読み込んだ結果の誤りが出る
    expect(await screen.findByRole("alert")).toBeTruthy();
  });

  it("AC-K35 L-21 自社で登録した後は、消す操作と置き換える操作が出ず、理由が出る", async () => {
    render(<App store={createMemoryStore()} />);
    fireEvent.change(screen.getByLabelText("会社の名前（必須）"), {
      target: { value: "試し商店" },
    });
    fireEvent.change(screen.getByLabelText("管理者の番号（必須）"), {
      target: { value: "A001" },
    });
    fireEvent.change(screen.getByLabelText("管理者の氏名（必須）"), {
      target: { value: "試し 管理" },
    });
    fireEvent.change(screen.getByLabelText(/管理者のパスワード/), {
      target: { value: "kanri-2026" },
    });
    fireEvent.click(screen.getByRole("button", { name: "登録して始める" }));
    await waitFor(() =>
      expect(
        screen.queryByRole("button", { name: "登録して始める" }),
      ).toBeNull(),
    );
    fireEvent.click(screen.getByRole("button", { name: "データ管理" }));

    expect(
      screen.queryByRole("button", { name: "データを消して自社で始める" }),
    ).toBeNull();
    expect(
      screen.queryByRole("button", { name: "試しのデータで置き換える" }),
    ).toBeNull();
    expect(screen.getByText(/労働基準法第109条/)).toBeTruthy();
  });

  it("AC-K35 AC-K59 試しのデータを消すと、自社の登録の画面に戻る。確かめを出した時は確かめの欄に位置が移る", async () => {
    await renderWithDemoData("E001");
    fireEvent.click(screen.getByRole("button", { name: "データ管理" }));

    fireEvent.click(
      screen.getByRole("button", { name: "データを消して自社で始める" }),
    );
    const proceed = screen.getByRole("button", { name: "すべて消して始める" });
    await waitFor(() =>
      expect(document.activeElement).toBe(proceed.closest('[role="alert"]')),
    );
    fireEvent.click(proceed);

    expect(
      await screen.findByRole("button", { name: "登録して始める" }),
    ).toBeTruthy();
  });
});

describe("ホームの知らせと、退職した人のログインの状態", () => {
  const dayMs = 24 * 60 * 60 * 1000;
  /** 帯に出さない知らせもあるので、お知らせの欄を開いて全部を読む */
  const noticesText = () => {
    fireEvent.click(
      screen.getByRole("button", { name: /^お知らせ( \d+件)?$/ }),
    );
    const dialog = screen.getByRole("dialog", { name: "お知らせ" });
    const text = dialog.textContent ?? "";
    fireEvent.click(within(dialog).getByRole("button", { name: "閉じる" }));
    return text;
  };

  it("AC-K85 知らせが1件の時は箇条書きの印を付けず、打刻修正のボタンは日付を読み上げの名前にだけ入れる", async () => {
    const store = createMemoryStore();
    render(<App store={store} />);
    await loadDemo();
    const clockedInAt = new Date(Date.now() - 2 * dayMs);
    createCollectionRepositories(store).punches.append({
      id: "AC-K85-clockIn",
      employeeId: "E010",
      kind: "clockIn",
      location: "office",
      punchedAt: clockedInAt.toISOString(),
    });
    const date = toBusinessDate(clockedInAt);

    await loginAs("E010");
    const region = screen.getByRole("region", { name: "お知らせ" });
    const list = region.querySelector("ul") as HTMLUListElement;
    expect(list.children).toHaveLength(1);
    expect(list.className).toBe("single");
    const button = within(region).getByRole("button", {
      name: `${date}の打刻修正を申請する`,
    });
    expect(button.textContent).toBe("打刻修正を申請する");
  });

  it("AC-K50 本人の打刻漏れの知らせから、その日の退勤の打刻修正を1回で開ける", async () => {
    const store = createMemoryStore();
    render(<App store={store} />);
    await loadDemo();
    const clockedInAt = new Date(Date.now() - 2 * dayMs);
    createCollectionRepositories(store).punches.append({
      id: "AC-K50-clockIn",
      employeeId: "E010",
      kind: "clockIn",
      location: "office",
      punchedAt: clockedInAt.toISOString(),
    });
    const date = toBusinessDate(clockedInAt);

    await loginAs("E010");
    fireEvent.click(
      screen.getByRole("button", { name: `${date}の打刻修正を申請する` }),
    );

    const valueOf = (label: string) =>
      (screen.getByLabelText(label) as HTMLInputElement | HTMLSelectElement)
        .value;
    expect(valueOf("申請の種類")).toBe("punchCorrection");
    expect(valueOf("対象の日")).toBe(date);
    expect(valueOf("打刻の種類")).toBe("clockOut");
  });

  it.each([
    ["ログインし直した後", async () => switchUser("E010")],
    [
      "申請のタブを開き直した後",
      async () => {
        fireEvent.click(screen.getByRole("button", { name: "勤務表" }));
      },
    ],
  ])(
    "AC-K50 知らせから開いた打刻修正は、%s、ふつうの申請で開く",
    async (_, again) => {
      const store = createMemoryStore();
      render(<App store={store} />);
      await loadDemo();
      const clockedInAt = new Date(Date.now() - 2 * dayMs);
      createCollectionRepositories(store).punches.append({
        id: "AC-K50-clockIn",
        employeeId: "E010",
        kind: "clockIn",
        location: "office",
        punchedAt: clockedInAt.toISOString(),
      });
      const date = toBusinessDate(clockedInAt);
      await loginAs("E010");
      fireEvent.click(
        screen.getByRole("button", { name: `${date}の打刻修正を申請する` }),
      );

      await again();
      fireEvent.click(screen.getByRole("button", { name: "申請" }));

      expect(
        (screen.getByLabelText("申請の種類") as HTMLSelectElement).value,
      ).toBe("overtime");
    },
  );

  it("L-32 AC-C14 前の日までの打刻漏れは、本人と承認者のホームに知らせが出る", async () => {
    const store = createMemoryStore();
    render(<App store={store} />);
    await loadDemo();
    // 試しのデータの E010 には12月の打刻が無い。2日前に出勤だけを打刻した形にする
    const clockedInAt = new Date(Date.now() - 2 * dayMs);
    createCollectionRepositories(store).punches.append({
      id: "AC-C14-clockIn",
      employeeId: "E010",
      kind: "clockIn",
      location: "office",
      punchedAt: clockedInAt.toISOString(),
    });
    const date = toBusinessDate(clockedInAt);
    const expected = `${date}の出勤の打刻があり、退勤の打刻がありません（打刻漏れ）`;

    await loginAs("E010");
    // 本人には、本人に向けた書き方で出す（AC-K50）
    expect(noticesText()).toContain(
      `${date}の退勤の打刻がありません（打刻漏れ）`,
    );

    await switchUser("E001");
    expect(noticesText()).toContain(expected);

    await switchUser("E004");
    expect(noticesText()).not.toContain(expected);
  });

  it("AC-H03 J-03 退職日を過ぎた人は、ログインの状態を戻さず、ログインの画面に戻す", async () => {
    const store = createMemoryStore();
    await loadTestData(store, new Date());
    const repositories = createCollectionRepositories(store);
    const e010 = repositories.employees.list().find((e) => e.id === "E010")!;
    repositories.employees.save({
      ...e010,
      retireDate: toBusinessDate(new Date(Date.now() - dayMs)),
    });
    const session = createMemorySession();
    session.set("E010");

    render(<App store={store} session={session} />);

    expect(screen.getByRole("button", { name: "ログイン" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "ログアウト" })).toBeNull();
    await waitFor(() => expect(session.get()).toBeUndefined());
  });

  it("AC-H03 J-03 退職日の当日までは、ログインの状態を戻す", async () => {
    const store = createMemoryStore();
    await loadTestData(store, new Date());
    const repositories = createCollectionRepositories(store);
    const e010 = repositories.employees.list().find((e) => e.id === "E010")!;
    repositories.employees.save({
      ...e010,
      retireDate: toBusinessDate(new Date()),
    });
    const session = createMemorySession();
    session.set("E010");

    render(<App store={store} session={session} />);

    expect(screen.getByRole("button", { name: "ログアウト" })).toBeTruthy();
    expect(session.get()).toBe("E010");
  });
});

describe("ログインしたままの画面の退職日（受け入れ確認2の補強）", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("AC-H03 J-03 ログインしたまま退職日の翌日になると、次に画面を操作した時にログインの画面に戻る", async () => {
    const dayMs = 24 * 60 * 60 * 1000;
    const store = createMemoryStore();
    await loadTestData(store, new Date());
    const repositories = createCollectionRepositories(store);
    const e010 = repositories.employees.list().find((e) => e.id === "E010")!;
    repositories.employees.save({
      ...e010,
      retireDate: toBusinessDate(new Date()),
    });
    const session = createMemorySession();
    session.set("E010");
    render(<App store={store} session={session} />);
    expect(screen.getByRole("button", { name: "ログアウト" })).toBeTruthy();

    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + dayMs);
    fireEvent.click(screen.getByRole("button", { name: "勤務表" }));

    expect(screen.getByRole("button", { name: "ログイン" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "ログアウト" })).toBeNull();
    await waitFor(() => expect(session.get()).toBeUndefined());
  });
});

describe("開いたまま日付が変わった時", () => {
  afterEach(() => vi.useRealTimers());

  it("AC-K22 前の日に退勤を忘れたまま開いていた画面も、タブに戻ると今日の打刻と押せるボタンが今日のものになる", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2027-01-05T09:00:00+09:00"));
    await renderWithDemoData();
    fireEvent.click(screen.getByRole("button", { name: "出勤" }));
    const todays = () =>
      within(screen.getByRole("list", { name: "今日の打刻" })).queryAllByRole(
        "listitem",
      );
    expect(todays()).toHaveLength(1);
    expect(screen.queryByRole("button", { name: "出勤" })).toBeNull();

    vi.setSystemTime(new Date("2027-01-06T08:30:00+09:00"));
    fireEvent(document, new Event("visibilitychange"));

    await waitFor(() => expect(todays()).toHaveLength(0));
    expect(screen.getByRole("button", { name: "出勤" })).toBeTruthy();
  });
});

describe("開いたまま日付が変わった時（1分ごととウィンドウを選んだ時）", () => {
  afterEach(() => vi.useRealTimers());

  const openYesterday = async () => {
    vi.setSystemTime(new Date("2027-01-05T09:00:00+09:00"));
    await renderWithDemoData();
    fireEvent.click(screen.getByRole("button", { name: "出勤" }));
    expect(todaysPunches()).toHaveLength(1);
    vi.setSystemTime(new Date("2027-01-06T08:30:00+09:00"));
  };
  const todaysPunches = () =>
    within(screen.getByRole("list", { name: "今日の打刻" })).queryAllByRole(
      "listitem",
    );

  it("AC-K22 タブを替えずに開いたままでも、1分ごとに日付を確かめて、今日の打刻と押せるボタンを今日のものにする", async () => {
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
    await openYesterday();

    act(() => vi.advanceTimersByTime(60_000));

    expect(todaysPunches()).toHaveLength(0);
    expect(screen.getByRole("button", { name: "出勤" })).toBeTruthy();
  });

  it("AC-K22 ほかのウィンドウから戻って選んだ時も、日付を確かめて読み直す", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    await openYesterday();

    fireEvent(window, new Event("focus"));

    await waitFor(() => expect(todaysPunches()).toHaveLength(0));
  });
});

describe("キーボードと読み上げの位置", () => {
  it("AC-K09 ログインした直後は移らず、タブを押すとその画面の見出しへ移る", async () => {
    await renderWithDemoData("E004");
    expect(document.activeElement?.tagName).not.toBe("H2");

    fireEvent.click(screen.getByRole("button", { name: "勤務表" }));

    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole("heading", { level: 2, name: "勤務表" }),
      ),
    );
  });

  it("打刻すると、押したボタンは押せなくなり、今日の打刻の見出しへ移る", async () => {
    await renderWithDemoData("E010");

    fireEvent.click(screen.getByRole("button", { name: "出勤" }));

    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole("heading", { level: 3, name: "今日の打刻" }),
      ),
    );
  });

  it("AC-K10 誤りになると、誤りの文へ移る", async () => {
    render(<App store={createMemoryStore()} />);
    await loadDemo();
    fireEvent.change(screen.getByLabelText("従業員番号"), {
      target: { value: "E004" },
    });
    fireEvent.change(screen.getByLabelText("パスワード"), {
      target: { value: "wrong-password" },
    });
    fireEvent.click(screen.getByRole("button", { name: "ログイン" }));

    const alert = await screen.findByRole("alert");
    await waitFor(() => expect(document.activeElement).toBe(alert));
  });

  it("AC-K31 済んだことを知らせる欄は、文が無い時も画面にあり、保存すると済んだことの文が入る", async () => {
    await renderWithDemoData("E002");
    fireEvent.click(screen.getByRole("button", { name: "会社のルール" }));
    const status = screen.getByRole("status");
    expect(status.textContent).toBe("");

    const holiday = `${new Date().getFullYear()}-07-07`;
    fireEvent.change(screen.getByLabelText("足す休日"), {
      target: { value: holiday },
    });
    fireEvent.click(screen.getByRole("button", { name: "休日を足す" }));

    // 欄は置き換わらず、同じ欄に文が入る（読み上げは、文と一緒に足された欄を知らせないことがある）
    expect(screen.getByRole("status")).toBe(status);
    expect(status.textContent).toBe(`${holiday}を休日に足しました。`);
  });

  it("AC-K32 押したボタンが消えると、キーボードと読み上げの位置は中の画面の見出しへ戻る", async () => {
    await renderWithDemoData("E002");
    fireEvent.click(screen.getByRole("button", { name: "会社のルール" }));
    const holiday = `${new Date().getFullYear()}-07-07`;
    fireEvent.change(screen.getByLabelText("足す休日"), {
      target: { value: holiday },
    });
    fireEvent.click(screen.getByRole("button", { name: "休日を足す" }));
    const remove = screen.getByRole("button", { name: `${holiday}を外す` });
    remove.focus();

    fireEvent.click(remove);
    // 確かめるまで外さない。押したボタンは消え、キーボードの位置は確かめのボタンへ移る（AC-K106）
    expect(
      screen.getByText(`${holiday}を会社の休日から外します。`),
    ).toBeTruthy();
    const confirm = screen.getByRole("button", { name: "外すのを確定する" });
    expect(document.activeElement).toBe(confirm);
    expect(descriptionOf(confirm)).toBe(`${holiday}を会社の休日から外します。`);
    fireEvent.click(confirm);

    expect(
      screen.queryByRole("button", { name: `${holiday}を外す` }),
    ).toBeNull();
    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole("heading", { level: 2, name: "会社のルール" }),
      ),
    );
    expect(screen.getByRole("status").textContent).toBe(
      `${holiday}を休日から外しました。`,
    );
  });
});

describe("従業員の管理の一覧", () => {
  it("AC-K53 番号か氏名か所属で絞り込め、行のボタンは番号を繰り返さずに読み上げで人が分かる", async () => {
    await renderWithDemoData("E002");
    fireEvent.click(screen.getByRole("button", { name: "従業員" }));
    const table = screen.getByRole("table", { name: "従業員の一覧" });
    const all = within(table).getAllByRole("row").length - 1;

    fireEvent.change(screen.getByLabelText("一覧を絞り込む"), {
      target: { value: "E007" },
    });
    const rows = within(table).getAllByRole("row").slice(1);
    expect(rows).toHaveLength(1);
    expect(screen.getByText(`${all}人のうち1人`)).toBeTruthy();
    const change = within(rows[0] as HTMLElement).getByRole("button", {
      name: "E007を変える",
    });
    expect(change.textContent).toBe("変える");
  });

  describe("AC-H22 予定と期限、在籍、変える欄", () => {
    const openEmployees = async (count = 0) => {
      vi.setSystemTime(new Date("2026-12-18T10:00:00+09:00"));
      const store = createMemoryStore();
      render(<App store={store} />);
      await loadDemo();
      const { employees } = createCollectionRepositories(store);
      const find = (id: string) =>
        employees.list().find((employee) => employee.id === id)!;
      employees.save({
        ...find("E005"),
        transfer: {
          effectiveDate: "2027-01-01",
          department: "営業",
          managerId: "E001",
        },
      });
      employees.save({ ...find("E009"), retireDate: "2026-12-10" });
      for (let n = 0; n < count; n += 1)
        employees.save({ ...find("E006"), id: `X${n}`, name: `量 ${n}` });
      await loginAs("E002");
      fireEvent.click(screen.getByRole("button", { name: "従業員" }));
    };
    const rows = () =>
      within(screen.getByRole("table", { name: "従業員の一覧" }))
        .getAllByRole("row")
        .slice(1);
    const rowOf = (id: string) =>
      rows().find((row) => row.textContent.includes(id));

    it("変えるボタンの隣に、これから変わることが出て、上長は氏名で出る。予定のある人だけに絞れる", async () => {
      await openEmployees();
      const cells = [...rowOf("E005")!.children].map((c) => c.textContent);
      expect(cells.slice(0, 5)).toEqual([
        "伊藤 大輔 E005",
        "変える",
        "2027-01-01から営業へ異動",
        "開発",
        "鈴木 健一",
      ]);
      const only = screen.getByLabelText(/^予定や期限のある人だけ/);
      const count = Number(
        /（(\d+)人）/.exec(only.closest("label")!.textContent)![1],
      );
      expect(count).toBeLessThan(rows().length);
      fireEvent.click(only);
      expect(rows()).toHaveLength(count);
      expect(rowOf("E005")).toBeTruthy();
    });

    it("初めは在籍中の人だけを出し、退職した人は選ぶと退職日とともに出る。すべての列には入社日と代理承認者もある", async () => {
      await openEmployees();
      expect(rowOf("E009")).toBeUndefined();
      fireEvent.change(screen.getByLabelText("在籍"), {
        target: { value: "retired" },
      });
      expect(rows()).toHaveLength(1);
      expect(rowOf("E009")!.textContent).toContain("2026-12-10");
      const headers = () =>
        screen.getAllByRole("columnheader").map((h) => h.textContent);
      expect(headers()).not.toContain("代理承認者");
      fireEvent.click(screen.getByLabelText("すべての列を出す"));
      expect(headers()).toEqual(
        expect.arrayContaining(["入社日", "代理承認者", "退職日"]),
      );
    });

    it("「変える」を押すと開いた欄へ移り、やめると押したボタンへ戻る", async () => {
      await openEmployees();
      const change = screen.getByRole("button", { name: "E005を変える" });
      fireEvent.click(change);
      expect(document.activeElement).toBe(
        screen.getByRole("form", { name: "伊藤 大輔の変更" }),
      );
      fireEvent.click(screen.getByRole("button", { name: "やめる" }));
      expect(document.activeElement).toBe(change);
    });

    it("50人より多い時は50人ずつ足し、足した初めの人へキーボードの位置が移る", async () => {
      await openEmployees(60);
      fireEvent.change(screen.getByLabelText("一覧を絞り込む"), {
        target: { value: "量" },
      });
      expect(rows()).toHaveLength(50);
      fireEvent.click(
        screen.getByRole("button", { name: "さらに10人を見る（残り10人）" }),
      );
      expect(rows()).toHaveLength(60);
      expect(document.activeElement).toBe(rows()[50]);
    });
  });
});

describe("打刻修正の働く場所", () => {
  it("AC-K49 AC-K52 打刻修正の承認で、直す後の時刻と並べて、その日の今の打刻が見え、申請ごとの承認のボタンは副の見た目", async () => {
    render(<App store={createMemoryStore()} />);
    await loadDemo();
    await loginAs("E010");
    fireEvent.click(screen.getByRole("button", { name: "申請" }));
    fireEvent.change(screen.getByLabelText("申請の種類"), {
      target: { value: "punchCorrection" },
    });
    fireEvent.change(screen.getByLabelText("対象の日"), {
      target: {
        value: toBusinessDate(new Date(Date.now() - 24 * 60 * 60 * 1000)),
      },
    });
    // 時刻の欄は空で始まるので、実際に働いた時刻を入れる（AC-K73）
    fireEvent.change(screen.getByLabelText("時刻"), {
      target: { value: "09:00" },
    });
    fireEvent.change(screen.getByLabelText(/^理由/), {
      target: { value: "出勤を押し忘れた" },
    });
    fireEvent.click(screen.getByRole("button", { name: "申請する" }));
    await screen.findByText("申請しました。");

    await switchUser("E001");
    fireEvent.click(screen.getByRole("button", { name: /^承認（/ }));
    const item = within(screen.getByRole("list", { name: "承認待ちの申請" }))
      .getByText(/加藤 恵：.*打刻修正 出勤 \d\d:\d\d/)
      .closest("li") as HTMLElement;
    expect(
      within(item).getByText(
        /^今の出勤の打刻：(\d\d:\d\d(、\d\d:\d\d)*|なし)$/,
      ),
    ).toBeTruthy();
    // 目には、前と後を並べて出す（AC-K49）
    expect(item.querySelector(".request-detail")?.textContent).toMatch(
      /^出勤 (\d\d:\d\d(、\d\d:\d\d)*|なし) → 09:00/,
    );

    // 申請ごとの承認のボタンは副の見た目にし、確かめる時だけ主の見た目にする（AC-K52）
    const approve = within(item).getByRole("button", { name: "承認する" });
    expect(approve.classList.contains("primary")).toBe(false);
    fireEvent.click(approve);
    expect(
      within(item)
        .getByRole("button", { name: "承認を確定する" })
        .classList.contains("primary"),
    ).toBe(true);
  });

  it("AC-D19 打刻を足す打刻修正で、働く場所にテレワークを選んで申請できる", async () => {
    const store = createMemoryStore();
    render(<App store={store} />);
    await loadDemo();
    await loginAs("E010");
    fireEvent.click(screen.getByRole("button", { name: "申請" }));
    fireEvent.change(screen.getByLabelText("申請の種類"), {
      target: { value: "punchCorrection" },
    });
    const yesterday = toBusinessDate(
      new Date(Date.now() - 24 * 60 * 60 * 1000),
    );
    fireEvent.change(screen.getByLabelText("対象の日"), {
      target: { value: yesterday },
    });
    fireEvent.change(screen.getByLabelText("働く場所"), {
      target: { value: "remote" },
    });
    // 時刻の欄は空で始まるので、実際に働いた時刻を入れる（AC-K73）
    fireEvent.change(screen.getByLabelText("時刻"), {
      target: { value: "09:00" },
    });
    fireEvent.change(screen.getByLabelText(/^理由/), {
      target: { value: "自宅で働いた日の出勤を押し忘れた" },
    });
    fireEvent.click(screen.getByRole("button", { name: "申請する" }));

    await screen.findByText("申請しました。");
    const corrections = createCollectionRepositories(store)
      .requests.list()
      .filter((r) => r.applicantId === "E010" && r.correctedPunch);
    expect(corrections.map((r) => r.correctedPunch?.location)).toEqual([
      "remote",
    ]);
  });
});

describe("代理承認者の承認待ち", () => {
  it("L-04 AC-D18 AC-D07 上長も代理承認者もいない E001 の申請は、人事の E002 の承認のタブに件数とともに出て、承認できる", async () => {
    await renderWithDemoData("E001");
    fireEvent.click(screen.getByRole("button", { name: "申請" }));
    fireEvent.change(screen.getByLabelText("時間"), {
      target: { value: "1" },
    });
    fireEvent.change(screen.getByLabelText("理由"), {
      target: { value: "締め" },
    });
    fireEvent.click(screen.getByRole("button", { name: "申請する" }));
    // 本人は自分の申請を承認できない
    expect(screen.queryByRole("button", { name: /^承認（/ })).toBeNull();

    await switchUser("E002");
    fireEvent.click(screen.getByRole("button", { name: "承認（1件）" }));
    expect(screen.getByText(/^高橋 誠：/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "承認する" }));
    fireEvent.click(screen.getByRole("button", { name: "承認を確定する" }));

    expect(screen.getByText("承認待ちの申請はありません。")).toBeTruthy();
  });

  it("AC-D02 AC-D07 上長に代理承認者がいる人の申請は、代理承認者の承認のタブに件数とともに出て、関係のない上長には出ない", async () => {
    // E011 の上長は E008、E008 の代理承認者は E003
    await renderWithDemoData("E011");
    fireEvent.click(screen.getByRole("button", { name: "申請" }));
    fireEvent.change(screen.getByLabelText("時間"), {
      target: { value: "1" },
    });
    fireEvent.change(screen.getByLabelText("理由"), {
      target: { value: "棚卸し" },
    });
    fireEvent.click(screen.getByRole("button", { name: "申請する" }));
    await screen.findByText("申請しました。");

    for (const approverId of ["E003", "E008"]) {
      await switchUser(approverId);
      fireEvent.click(screen.getByRole("button", { name: /^承認（\d+件）$/ }));
      const pending = screen.getByRole("list", { name: "承認待ちの申請" });
      expect(
        within(pending).getByText(/吉田 美咲：.*残業（事前） 予定 1:00/),
      ).toBeTruthy();
    }

    await switchUser("E001");
    fireEvent.click(screen.getByRole("button", { name: /^承認/ }));
    expect(screen.queryByText(/吉田 美咲：/)).toBeNull();
  });
});

describe("打刻を置き換える打刻修正の働く場所", () => {
  it("AC-D19 置き換える打刻を選ぶと、働く場所は元の打刻の場所から始まり、選び直せる", async () => {
    const store = createMemoryStore();
    render(<App store={store} />);
    await loadDemo();
    const yesterday = toBusinessDate(
      new Date(Date.now() - 24 * 60 * 60 * 1000),
    );
    createCollectionRepositories(store).punches.append({
      id: "remote-clockIn",
      employeeId: "E010",
      kind: "clockIn",
      location: "remote",
      punchedAt: new Date(`${yesterday}T09:00:00+09:00`).toISOString(),
    });
    await loginAs("E010");
    fireEvent.click(screen.getByRole("button", { name: "申請" }));
    fireEvent.change(screen.getByLabelText("申請の種類"), {
      target: { value: "punchCorrection" },
    });
    fireEvent.change(screen.getByLabelText("対象の日"), {
      target: { value: yesterday },
    });
    const location = () =>
      (screen.getByLabelText("働く場所") as HTMLSelectElement).value;
    expect(location()).toBe("office");

    fireEvent.change(screen.getByLabelText("置き換える打刻"), {
      target: { value: "remote-clockIn" },
    });
    expect(location()).toBe("remote");

    fireEvent.change(screen.getByLabelText("働く場所"), {
      target: { value: "office" },
    });
    expect(location()).toBe("office");
  });
});

describe("置き換える打刻を選んだ後で、対象の日を変えた時（D-105）", () => {
  it("AC-D17 前の日の打刻は置き換えず、画面の「なし（打刻を足す）」のとおりに申請する", async () => {
    const store = createMemoryStore();
    render(<App store={store} />);
    await loadDemo();
    const dayBefore = (days: number) =>
      toBusinessDate(new Date(Date.now() - days * 24 * 60 * 60 * 1000));
    const { punches } = createCollectionRepositories(store);
    for (const days of [2, 1]) {
      const date = dayBefore(days);
      for (const [kind, time] of [
        ["clockIn", "09:00"],
        ["clockOut", "20:00"],
      ] as const) {
        punches.append({
          id: `${days}-${kind}`,
          employeeId: "E010",
          kind,
          location: "office",
          punchedAt: new Date(`${date}T${time}:00+09:00`).toISOString(),
        });
      }
    }
    await loginAs("E010");
    fireEvent.click(screen.getByRole("button", { name: "申請" }));
    const change = (label: string, value: string) =>
      fireEvent.change(screen.getByLabelText(label), { target: { value } });
    change("申請の種類", "punchCorrection");
    change("対象の日", dayBefore(1));
    change("置き換える打刻", "1-clockOut");
    change("対象の日", dayBefore(2));
    expect(
      (screen.getByLabelText("置き換える打刻") as HTMLSelectElement).value,
    ).toBe("");
    expect(
      (
        screen.getByLabelText(
          "次の日の打刻（0時を越えた退勤など）",
        ) as HTMLInputElement
      ).checked,
    ).toBe(false);
    change("時刻", "19:30");
    change("理由（必須）", "退勤の押し間違い");
    fireEvent.click(screen.getByRole("button", { name: "申請する" }));

    expect(
      createCollectionRepositories(store)
        .requests.list()
        .find((r) => r.applicantId === "E010" && r.kind === "punchCorrection")
        ?.correctedPunch,
    ).toEqual({
      kind: "clockOut",
      location: "office",
      punchedAt: new Date(`${dayBefore(2)}T19:30:00+09:00`).toISOString(),
    });
  });
});

describe("承認で未確定に戻る月の知らせ（新-71）", () => {
  it("AC-G20 確定した月を変える申請は、承認の前に未確定に戻ることを知らせ、承認すると未確定に戻る", async () => {
    const store = createMemoryStore();
    render(<App store={store} />);
    await loadDemo();
    const month = toBusinessDate(new Date()).slice(0, 7);
    createCollectionRepositories(store).monthlyCloses.save({
      id: monthlyCloseIdOf("E004", month),
      employeeId: "E004",
      month,
      stage: "confirmed",
      updatedAt: new Date().toISOString(),
      updatedBy: "E004",
    });
    await loginAs("E004");
    fireEvent.click(screen.getByRole("button", { name: "申請" }));
    fireEvent.change(screen.getByLabelText("時間"), { target: { value: "1" } });
    fireEvent.change(screen.getByLabelText("理由"), {
      target: { value: "締め" },
    });
    fireEvent.click(screen.getByRole("button", { name: "申請する" }));

    await switchUser("E003");
    fireEvent.click(screen.getByRole("button", { name: /^承認（/ }));
    const mine = within(screen.getByRole("list", { name: "承認待ちの申請" }))
      .getAllByRole("listitem")
      .find((item) => item.textContent?.includes("田中 翔太"))!;
    const notice = `承認すると、${month}（本人が確定）が未確定に戻り、本人の確定と上長の承認をやり直すことになります。`;
    // 目には短い印、くわしい文は読み上げと、承認を確かめる欄に出す
    expect(within(mine).getByText(notice).className).toBe("");
    expect(
      within(mine).getByText(`${Number(month.slice(5))}月分が未確定に戻る`)
        .className,
    ).toContain("day-mark-attention");
    fireEvent.click(within(mine).getByRole("button", { name: "承認する" }));
    const confirming = screen.getByRole("button", { name: "承認を確定する" });
    expect(confirming.closest(".request-confirm")?.textContent).toContain(
      notice,
    );
    fireEvent.click(screen.getByRole("button", { name: "承認を確定する" }));
    expect(screen.getByText("承認しました。")).toBeTruthy();
    expect(
      createCollectionRepositories(store)
        .monthlyCloses.list()
        .find((c) => c.employeeId === "E004" && c.month === month)?.stage,
    ).toBe("open");
  });
});

describe("0時を越えた退勤（新-54）", () => {
  it("AC-C41 0時を越えた退勤は、出勤した日の行と打刻修正と申請の一覧に「翌」を付けて出し、翌日の時刻で直せる", async () => {
    const store = createMemoryStore();
    render(<App store={store} />);
    await loadDemo();
    const day = toBusinessDate(new Date(Date.now() - 3 * 24 * 60 * 60 * 1000));
    const nextDay = toBusinessDate(
      new Date(Date.now() - 2 * 24 * 60 * 60 * 1000),
    );
    const punches = createCollectionRepositories(store).punches;
    punches.append({
      id: "night-clockIn",
      employeeId: "E010",
      kind: "clockIn",
      location: "office",
      punchedAt: new Date(`${day}T22:00:00+09:00`).toISOString(),
    });
    punches.append({
      id: "night-clockOut",
      employeeId: "E010",
      kind: "clockOut",
      location: "office",
      punchedAt: new Date(`${nextDay}T00:30:00+09:00`).toISOString(),
    });
    await loginAs("E010");

    fireEvent.click(screen.getByRole("button", { name: "勤務表" }));
    fireEvent.change(screen.getByLabelText("月"), {
      target: { value: day.slice(0, 7) },
    });
    const row = screen
      .getAllByRole("row")
      .find((r) => r.textContent?.includes(day));
    expect(row?.textContent).toContain("翌00:30");

    fireEvent.click(screen.getByRole("button", { name: "申請" }));
    fireEvent.change(screen.getByLabelText("申請の種類"), {
      target: { value: "punchCorrection" },
    });
    fireEvent.change(screen.getByLabelText("対象の日"), {
      target: { value: day },
    });
    const replaced = screen.getByLabelText("置き換える打刻");
    expect(
      within(replaced).getByRole("option", { name: /翌00:30 退勤/ }),
    ).toBeTruthy();
    fireEvent.change(replaced, { target: { value: "night-clockOut" } });
    const nextDayBox = screen.getByLabelText(
      "次の日の打刻（0時を越えた退勤など）",
    ) as HTMLInputElement;
    expect(nextDayBox.checked).toBe(true);
    fireEvent.change(screen.getByLabelText("時刻"), {
      target: { value: "01:00" },
    });
    fireEvent.change(screen.getByLabelText("理由（必須）"), {
      target: { value: "退勤の押し忘れ" },
    });
    fireEvent.click(screen.getByRole("button", { name: "申請する" }));

    const mine = screen.getByRole("list", { name: "自分の申請" });
    expect(mine.textContent).toContain("退勤 翌01:00");
    const request = createCollectionRepositories(store)
      .requests.list()
      .find((r) => r.applicantId === "E010" && r.kind === "punchCorrection");
    expect(request?.correctedPunch?.punchedAt).toBe(
      new Date(`${nextDay}T01:00:00+09:00`).toISOString(),
    );
  });

  it("AC-C42 夜勤の退勤と休憩の打刻修正は、時刻を入れるだけで次の日になり、入る勤務の日が分かる", async () => {
    const store = createMemoryStore();
    render(<App store={store} />);
    await loadDemo();
    const dayBefore = (days: number) =>
      toBusinessDate(new Date(Date.now() - days * 24 * 60 * 60 * 1000));
    const day = dayBefore(3);
    const nextDay = dayBefore(2);
    createCollectionRepositories(store).punches.append({
      id: "night-clockIn",
      employeeId: "E010",
      kind: "clockIn",
      location: "office",
      punchedAt: new Date(`${day}T22:00:00+09:00`).toISOString(),
    });
    await loginAs("E010");
    fireEvent.click(screen.getByRole("button", { name: "申請" }));
    const change = (label: string, value: string) =>
      fireEvent.change(screen.getByLabelText(label), { target: { value } });
    change("申請の種類", "punchCorrection");
    change("対象の日", day);
    change("打刻の種類", "clockOut");
    change("時刻", "06:00");
    const box = screen.getByLabelText(
      "次の日の打刻（0時を越えた退勤など）",
    ) as HTMLInputElement;
    expect(box.checked).toBe(true);
    expect(
      screen.getByRole("status", { name: "直す打刻の日" }).textContent,
    ).toBe(`${nextDay} 06:00 の退勤です。${day} の勤務に入ります。`);

    // 出勤の打刻が無い日は、無いことが分かる
    change("対象の日", dayBefore(6));
    expect(
      screen.getByRole("status", { name: "直す打刻の日" }).textContent,
    ).toBe(`${dayBefore(6)} には出勤の打刻がありません。`);
    // 出勤も忘れて、出勤の打刻修正を先に申請した時は、承認待ちなら承認待ちと出し、承認されたら何も出さない
    const { requests } = createCollectionRepositories(store);
    const correction = {
      id: "forgotten-clockIn",
      applicantId: "E010",
      kind: "punchCorrection",
      targetDate: dayBefore(6),
      reason: "打刻忘れ",
      status: "pending",
      requestedAt: new Date(`${dayBefore(5)}T09:00:00+09:00`).toISOString(),
      correctedPunch: {
        kind: "clockIn",
        location: "office",
        punchedAt: new Date(`${dayBefore(6)}T09:00:00+09:00`).toISOString(),
        replacesPunchId: undefined,
      },
      deciderId: undefined,
      decidedAt: undefined,
      decisionComment: "",
    } as const;
    requests.save(correction);
    change("対象の日", dayBefore(6));
    change("時刻", "18:00");
    expect(
      screen.getByRole("status", { name: "直す打刻の日" }).textContent,
    ).toBe(`${dayBefore(6)} の出勤の打刻修正は、まだ承認されていません。`);
    requests.save({
      ...correction,
      status: "approved",
      deciderId: "E001",
      decidedAt: new Date(`${dayBefore(5)}T10:00:00+09:00`).toISOString(),
    });
    change("時刻", "18:05");
    expect(screen.queryByRole("status", { name: "直す打刻の日" })).toBeNull();
    change("対象の日", day);

    // 0時の前に始まり、0時の後に終わる休憩は、終わりだけが次の日になる
    change("打刻の種類", "breakStart");
    change("時刻", "23:45");
    change("休憩の終わりの時刻", "00:45");
    expect(box.checked).toBe(false);
    const note = () =>
      screen.queryByRole("status", { name: "直す打刻の日" })?.textContent;
    expect(note()).toBe(`休憩の終わりは ${nextDay} 00:45 です。`);
    // 終わりの時刻の打ち間違いは、次の日にせず、今までどおり断る
    change("休憩の終わりの時刻", "23:15");
    expect(note()).toBeUndefined();
    change("理由（必須）", "休憩の押し忘れ");
    fireEvent.click(screen.getByRole("button", { name: "申請する" }));
    expect(screen.getByRole("alert").textContent).toContain(
      "休憩の始まりより後の時刻",
    );
    change("休憩の終わりの時刻", "00:45");
    change("理由（必須）", "休憩の押し忘れ");
    fireEvent.click(screen.getByRole("button", { name: "申請する" }));
    const request = createCollectionRepositories(store)
      .requests.list()
      .find(
        (r) =>
          r.applicantId === "E010" &&
          r.kind === "punchCorrection" &&
          r.id !== correction.id,
      );
    expect([
      request?.correctedPunch?.punchedAt,
      request?.breakEndPunch?.punchedAt,
    ]).toEqual([
      new Date(`${day}T23:45:00+09:00`).toISOString(),
      new Date(`${nextDay}T00:45:00+09:00`).toISOString(),
    ]);
  });
});

describe("誤りのある欄（使いやすさの見直し2）", () => {
  const invalidFields = () =>
    Array.from(document.querySelectorAll('[aria-invalid="true"]'));

  it("AC-K11 本人に伝えることを書かずに差し戻すと、欄は開いたままで、その欄に誤りの印を付け、誤りの文と結び付ける", async () => {
    await renderWithDemoData();
    fireEvent.click(screen.getByRole("button", { name: "申請" }));
    fireEvent.change(screen.getByLabelText("理由"), {
      target: { value: "締め" },
    });
    fireEvent.click(screen.getByRole("button", { name: "申請する" }));
    await switchUser("E001");
    fireEvent.click(screen.getByRole("button", { name: "承認（1件）" }));

    // 書く欄は、差し戻す時だけ開く。開いただけでは戻さない（AC-K104）
    const label = "本人に伝えること（必須）";
    expect(screen.queryByLabelText(label)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "差し戻す" }));
    expect(document.activeElement).toBe(screen.getByLabelText(label));
    expect(screen.queryByRole("alert")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "差し戻しを確定する" }));

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toBe(
      "差し戻す時は、本人に伝えることを書いてください。",
    );
    const comment = screen.getByLabelText(label);
    expect(comment.getAttribute("aria-invalid")).toBe("true");
    expect(comment.getAttribute("aria-describedby")).toContain(alert.id);
    expect(invalidFields()).toEqual([comment]);

    fireEvent.change(comment, { target: { value: "日を確かめてください" } });
    fireEvent.click(screen.getByRole("button", { name: "差し戻しを確定する" }));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(invalidFields()).toEqual([]);
  });

  it("AC-K10 同じ誤りを続けて出しても、そのたびに誤りの文まで画面と位置が移る（D-099）", async () => {
    await renderWithDemoData();
    fireEvent.click(screen.getByRole("button", { name: "パスワード" }));
    const scrolled = vi.fn();
    Element.prototype.scrollIntoView = scrolled;
    const change = screen.getByRole("button", { name: "変える" });
    for (const times of [1, 2, 3]) {
      change.focus();
      fireEvent.click(change);
      const alert = await screen.findByRole("alert");
      await waitFor(() =>
        expect(document.activeElement, `${times}回目`).toBe(alert),
      );
      expect(scrolled).toHaveBeenCalledTimes(times);
      expect(scrolled.mock.contexts.at(-1)).toBe(alert);
    }
  });

  it("AC-K11 今のパスワードが違う時は、今のパスワードの欄にだけ誤りの印を付ける", async () => {
    await renderWithDemoData();
    fireEvent.click(screen.getByRole("button", { name: "パスワード" }));
    fireEvent.change(screen.getByLabelText("今のパスワード"), {
      target: { value: "wrong-password" },
    });
    fireEvent.change(screen.getByLabelText(/新しいパスワード/), {
      target: { value: "kinmu-2026" },
    });
    fireEvent.click(screen.getByRole("button", { name: "変える" }));

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toBe("今のパスワードが違います。");
    expect(invalidFields()).toEqual([screen.getByLabelText("今のパスワード")]);
  });

  it("AC-K11 休暇の種類の名前が空なら、名前の欄に誤りの印を付け、直して足すと印が消える", async () => {
    await renderWithDemoData("E002");
    fireEvent.click(screen.getByRole("button", { name: "会社のルール" }));
    fireEvent.click(screen.getByRole("button", { name: "休暇の種類" }));

    fireEvent.click(screen.getByRole("button", { name: "休暇の種類を足す" }));
    expect(screen.getByRole("alert").textContent).toBe(
      "休暇の種類の名前を入れてください。",
    );
    const name = screen.getByLabelText("足す休暇の名前（必須）");
    expect(invalidFields()).toEqual([name]);

    fireEvent.change(name, { target: { value: "リフレッシュ休暇" } });
    fireEvent.click(screen.getByRole("button", { name: "休暇の種類を足す" }));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(invalidFields()).toEqual([]);
  });

  it("AC-K11 従業員の登録で複数の欄に誤りがあれば、その全ての欄に印を付け、直して保存すると消える", async () => {
    await renderWithDemoData("E002");
    fireEvent.click(screen.getByRole("button", { name: "従業員" }));
    fireEvent.click(
      screen.getByRole("button", { name: "新しい従業員を登録する" }),
    );
    fireEvent.change(screen.getByLabelText("従業員の番号（必須）"), {
      target: { value: "E012" },
    });
    const hireDate = screen.getByLabelText("入社日（必須）");
    const retireDate = screen.getByLabelText("退職日（無ければ空）");
    fireEvent.change(hireDate, { target: { value: "2026-12-01" } });
    fireEvent.change(retireDate, { target: { value: "2026-11-30" } });
    fireEvent.change(screen.getByLabelText("最初の勤務形態（必須）"), {
      target: { value: "W01" },
    });
    fireEvent.click(screen.getByRole("button", { name: "保存する" }));

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toBe(
      "E012：氏名を入れてください。\nE012：退職日は入社日より後にしてください。",
    );
    const name = screen.getByLabelText("従業員の氏名（必須）");
    expect(invalidFields()).toEqual([name, hireDate, retireDate]);
    for (const field of invalidFields()) {
      expect(field.getAttribute("aria-describedby")).toBe(alert.id);
    }
    // 誤りの無い欄は、補足だけを結び付けたままにする
    expect(
      screen
        .getByLabelText("従業員の番号（必須）")
        .getAttribute("aria-describedby"),
    ).toBe("employee-id-hint");

    fireEvent.change(name, { target: { value: "試験 新人" } });
    fireEvent.change(retireDate, { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "保存する" }));
    await screen.findByText(/E012を登録しました/);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(invalidFields()).toEqual([]);
  });

  it("L-54 AC-F27 人事が18歳になる日を入れると、フレックスの人に法令違反の知らせが出る", async () => {
    await renderWithDemoData("E002");
    fireEvent.click(screen.getByRole("button", { name: "従業員" }));
    fireEvent.click(screen.getByRole("button", { name: "E005を変える" }));
    // 18歳未満かは印で答え、印を付けると18歳になる日の欄が出る（AC-K74）
    fireEvent.click(screen.getByRole("checkbox", { name: "18歳未満の人" }));
    fireEvent.change(
      screen.getByLabelText("18歳になる日（18歳になったら空にし、印を外す）"),
      { target: { value: "2027-06-01" } },
    );
    fireEvent.click(screen.getByRole("button", { name: "保存する" }));
    await screen.findByText(/^E005を変えました。/);

    expect(
      (await screen.findAllByText(/18歳未満で、勤務形態がフレックス/)).length,
    ).toBeGreaterThan(0);
  });

  it("AC-K11 従業員の勤務形態の変更の適用日が誤りなら、その変更の行を囲み、外すボタンに誤りの文を結び付ける", async () => {
    await renderWithDemoData("E002");
    fireEvent.click(screen.getByRole("button", { name: "従業員" }));
    fireEvent.click(screen.getByRole("button", { name: "E007を変える" }));
    fireEvent.change(screen.getByLabelText("適用日（締めの期間の初日）"), {
      target: { value: "2027-01-15" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "勤務形態の変更を足す" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "保存する" }));

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toBe(
      "E007：勤務形態の適用日は締めの期間の初日にしてください。2027-01-15 なら 2027-01-01 です。",
    );
    const remove = screen.getByRole("button", {
      name: "2027-01-15からの変更を外す",
    });
    expect(remove.getAttribute("aria-describedby")).toBe(alert.id);
    expect(remove.closest("li")?.className).toBe("invalid-entry");

    fireEvent.click(remove);
    fireEvent.click(screen.getByRole("button", { name: "保存する" }));
    await screen.findByText("E007を変えました。");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(document.querySelector(".invalid-entry")).toBeNull();
  });

  it("AC-K11 L-02 勤務形態の登録で名前と休憩が誤りなら、その2つの欄に印を付け、直して保存すると消える", async () => {
    await renderWithDemoData("E002");
    fireEvent.click(screen.getByRole("button", { name: "勤務形態" }));
    fireEvent.click(
      screen.getByRole("button", { name: "新しい勤務形態を足す" }),
    );
    // 新しい勤務形態は週の所定労働日数を入れる（D-028）
    fireEvent.change(screen.getByLabelText("週の所定労働日数"), {
      target: { value: "5" },
    });
    fireEvent.change(screen.getByLabelText("勤務形態の番号（必須）"), {
      target: { value: "W10" },
    });
    fireEvent.change(screen.getByLabelText("1日の所定労働時間（分）"), {
      target: { value: "420" },
    });
    fireEvent.change(screen.getByLabelText("始業（無ければ空）"), {
      target: { value: "09:00" },
    });
    const end = screen.getByLabelText("終業（無ければ空）");
    fireEvent.change(end, { target: { value: "16:30" } });
    const breakMinutes = screen.getByLabelText("休憩（分）");
    fireEvent.change(breakMinutes, { target: { value: "30" } });
    fireEvent.click(screen.getByRole("button", { name: "勤務形態を保存する" }));

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toBe(
      "名前を入れてください。\n420分働く日は、休憩を45分以上にしてください（労働基準法第34条）。",
    );
    const name = screen.getByLabelText("勤務形態の名前（必須）");
    expect(invalidFields()).toEqual([name, breakMinutes]);
    expect(breakMinutes.getAttribute("aria-describedby")).toBe(
      `minutes-hint ${alert.id}`,
    );

    fireEvent.change(name, { target: { value: "早番" } });
    fireEvent.change(end, { target: { value: "17:00" } });
    fireEvent.change(breakMinutes, { target: { value: "60" } });
    fireEvent.click(screen.getByRole("button", { name: "勤務形態を保存する" }));
    await screen.findByText("W10 早番を保存しました。");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(invalidFields()).toEqual([]);
  });

  it("AC-K11 足す休日の日付が空のまま押すと、何も起きないままにせず、理由を出す", async () => {
    await renderWithDemoData("E002");
    fireEvent.click(screen.getByRole("button", { name: "会社のルール" }));

    fireEvent.click(screen.getByRole("button", { name: "休日を足す" }));

    expect(screen.getByRole("alert").textContent).toBe(
      "足す休日の日付を入れてください。",
    );
    expect(invalidFields()).toEqual([screen.getByLabelText("足す休日")]);
  });
});

describe("基準日の出勤率の画面", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("L-11 AC-E10 人事が休暇のタブで8割未満の出勤率を入れると、管理簿に付与なしと出る", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-14T03:00:00Z"));
    await renderWithDemoData("E002");
    fireEvent.click(screen.getByRole("button", { name: "休暇" }));
    fireEvent.change(screen.getByLabelText("従業員"), {
      target: { value: "E010" },
    });
    fireEvent.change(screen.getByLabelText("基準日"), {
      target: { value: "2026-10-01" },
    });
    fireEvent.change(screen.getByLabelText("全労働日（日）"), {
      target: { value: "245" },
    });
    fireEvent.change(screen.getByLabelText("出勤した日（日）"), {
      target: { value: "184" },
    });
    fireEvent.click(screen.getByRole("button", { name: "出勤率を登録する" }));

    expect(
      await screen.findByText("E010の2026-10-01の出勤率を登録しました。"),
    ).toBeTruthy();
    expect(
      within(
        screen.getByRole("table", { name: "年次有給休暇の管理簿" }),
      ).getByText("0日（出勤率75%が8割未満のため付与なし）"),
    ).toBeTruthy();
  });
});

describe("医師の面接指導の申出の画面", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("L-42 AC-F30 AC-F31 AC-F32 本人が申請のタブで申し出て、人事が36協定のタブで受け付ける", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-03T03:00:00Z"));
    await renderWithDemoData("E003");
    fireEvent.click(screen.getByRole("button", { name: "申請" }));
    fireEvent.click(
      screen.getByRole("button", { name: "2026-11分の面接指導を申し出る" }),
    );
    expect(
      await screen.findByText(
        "2026-11分の医師の面接指導を申し出ました。人事・労務が受け付けます。",
      ),
    ).toBeTruthy();
    expect(
      within(
        screen.getByRole("list", { name: "自分の面接指導の申出" }),
      ).getByText(/人事・労務の受付待ち/),
    ).toBeTruthy();
    // AC-F32：申出の事実が監査ログに残り、システム管理者と監査役も見られることを本人に出す
    expect(screen.getByText(/システム管理者と監査役も見られます/)).toBeTruthy();

    await switchUser("E002");
    fireEvent.click(screen.getByRole("button", { name: "36協定" }));
    fireEvent.click(
      screen.getByRole("button", { name: "E003の申出を受け付ける" }),
    );

    // 申出の日と受け付けた日が、どちらも2026-12-03
    expect(
      await screen.findAllByRole("cell", { name: "2026-12-03" }),
    ).toHaveLength(2);
    expect(
      screen.queryByRole("button", { name: "E003の申出を受け付ける" }),
    ).toBeNull();
  });

  it("L-63 AC-C40 人事は36協定のタブで裁量労働の人の措置を記録して一覧で見られ、上長のタブには出ない", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-25T03:00:00Z"));
    await renderWithDemoData("E002");
    fireEvent.click(screen.getByRole("button", { name: "36協定" }));

    fireEvent.change(screen.getByLabelText("措置を行った日"), {
      target: { value: "2026-12-20" },
    });
    fireEvent.change(screen.getByLabelText("裁量労働の人"), {
      target: { value: "E040" },
    });
    fireEvent.change(screen.getByLabelText("措置の種類"), {
      target: { value: "doctorInterview" },
    });
    fireEvent.click(screen.getByRole("button", { name: "措置を記録する" }));

    expect(
      await screen.findByText("2026-12-20の医師の面接指導を記録しました。"),
    ).toBeTruthy();
    const table = screen.getByRole("table", {
      name: "健康・福祉確保措置の記録",
    });
    expect(within(table).getByRole("row", { name: /E040/ })).toBeTruthy();
  });

  it("AC-C40 上長の36協定のタブには、措置の記録が出ない", async () => {
    await renderWithDemoData("E008");
    fireEvent.click(screen.getByRole("button", { name: "36協定" }));
    expect(
      screen.queryByRole("heading", {
        name: "裁量労働の人の健康・福祉確保措置の記録",
      }),
    ).toBeNull();
  });
});

describe("1か月単位の変形と36協定の1か月の画面（受け入れ確認3の補強）", () => {
  /** 試しのデータで、E011 の勤務形態を1か月単位の変形（W91）にして開く */
  async function renderWithVariable(id: string) {
    const store = createMemoryStore();
    await loadTestData(store, new Date());
    const repositories = createCollectionRepositories(store);
    repositories.workStyles.save({
      id: "W91",
      name: "変形（店舗）",
      kind: "variableMonthly",
      scheduledMinutes: 480,
      deemedMinutes: 0,
      patterns: [
        {
          id: "L",
          name: "長い日",
          startTime: "08:00",
          endTime: "19:00",
          breakMinutes: 60,
        },
      ],
    });
    const e011 = repositories.employees.list().find((e) => e.id === "E011")!;
    repositories.employees.save({ ...e011, workStyleId: "W91" });
    render(<App store={store} />);
    await loginAs(id);
  }

  it("L-13 AC-B17 上長がシフトの画面で変形の部下を選ぶと、総枠と所定の合計が出て、総枠を超える割り当ては保存しない", async () => {
    // まだ始まっていない31日の期間にする
    const month = "2030-01";
    const dates = Array.from(
      { length: 18 },
      (_, i) => `${month}-${String(i + 1).padStart(2, "0")}`,
    );
    await renderWithVariable("E008");
    fireEvent.click(screen.getByRole("button", { name: "シフト" }));
    fireEvent.change(screen.getByLabelText("月"), {
      target: { value: month },
    });
    fireEvent.change(screen.getByLabelText("対象の人"), {
      target: { value: "E011" },
    });
    const note = () =>
      screen.getByRole("note", { name: "総枠と所定の合計" }).textContent;
    expect(note()).toBe("総枠177時間8分、選んでいる所定の合計0時間0分。");

    dates.forEach((date) =>
      fireEvent.change(screen.getByLabelText(`${date}の勤務パターン`), {
        target: { value: "L" },
      }),
    );
    expect(note()).toBe(
      "総枠177時間8分、選んでいる所定の合計180時間0分。総枠を超えているので保存できません。",
    );
    fireEvent.click(screen.getByRole("button", { name: "シフトを保存する" }));

    expect(screen.getByRole("alert").textContent).toBe(
      "所定の合計180時間0分が、総枠の177時間8分を超えます（労働基準法第32条の2）。",
    );
    expect(screen.queryByText(/のシフトを保存しました/)).toBeNull();
  });

  it("L-04 AC-F19 20日締めの会社では、36協定の画面の1月分は12月21日から1月20日と出る", async () => {
    const store = createMemoryStore();
    await loadTestData(store, new Date());
    const { settings } = createCollectionRepositories(store);
    settings.save({ ...settings.get(), closingDay: 20 });
    render(<App store={store} />);
    await loginAs("E002");
    fireEvent.click(screen.getByRole("button", { name: "36協定" }));
    fireEvent.change(screen.getByLabelText("月"), {
      target: { value: "2027-01" },
    });

    expect(
      screen.getByText(
        "36協定の「1か月」は、締めの期間と同じとみなして数えます。2027-01分は2026-12-21から2027-01-20です。",
      ),
    ).toBeTruthy();
  });
  it("L-13 AC-B25 シフトの画面で法定休日に勤務パターンを割り当てると、その日は法定休日の労働として数えると出る", async () => {
    // 2030-01-06 は日曜（法定休日）、07 は月曜
    await renderWithVariable("E008");
    fireEvent.click(screen.getByRole("button", { name: "シフト" }));
    fireEvent.change(screen.getByLabelText("月"), {
      target: { value: "2030-01" },
    });
    fireEvent.change(screen.getByLabelText("対象の人"), {
      target: { value: "E011" },
    });
    const noteOn = (date: string) =>
      screen.queryByRole("note", { name: `${date}の法定休日の注意` });
    expect(noteOn("2030-01-06")).toBeNull();

    ["2030-01-06", "2030-01-07"].forEach((date) =>
      fireEvent.change(screen.getByLabelText(`${date}の勤務パターン`), {
        target: { value: "L" },
      }),
    );

    expect(noteOn("2030-01-06")?.textContent).toBe(
      "この日は法定休日です。この日に働いた時間は、法定休日の労働として数えます（労働基準法第35条）。",
    );
    expect(noteOn("2030-01-07")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "シフトを保存する" }));
    await screen.findByText(
      /2030-01のシフトを保存しました（2日を変えました）。/,
    );
  });

  it("L-13 AC-B27 シフトの画面で変形の人の区分は、選んでいる割り当てで出勤日と所定休日になる。法定休日は法定休日のまま", async () => {
    // 2030-01-05 は土曜（所定休日）、06 は日曜（法定休日）、07 は月曜
    await renderWithVariable("E008");
    fireEvent.click(screen.getByRole("button", { name: "シフト" }));
    fireEvent.change(screen.getByLabelText("月"), {
      target: { value: "2030-01" },
    });
    fireEvent.change(screen.getByLabelText("対象の人"), {
      target: { value: "E011" },
    });
    const dayTypeOn = (date: string) =>
      screen.getByLabelText(`${date}の勤務パターン`).closest("tr")?.cells[1]
        ?.textContent;
    expect(dayTypeOn("2030-01-05")).toBe("所定休日");
    expect(dayTypeOn("2030-01-07")).toBe("所定休日");

    ["2030-01-05", "2030-01-06", "2030-01-07"].forEach((date) =>
      fireEvent.change(screen.getByLabelText(`${date}の勤務パターン`), {
        target: { value: "L" },
      }),
    );

    expect(dayTypeOn("2030-01-05")).toBe("出勤日");
    expect(dayTypeOn("2030-01-06")).toBe("法定休日");
    expect(dayTypeOn("2030-01-07")).toBe("出勤日");
  });

  it("L-16 AC-D23 振替の申請で、休みにする日に今日を選ぶと、その日が法定休日になり働いた時間は法定休日の労働になると出る", async () => {
    const today = toBusinessDate(new Date());
    const sunday = addDays(today, 7 - weekdayOf(today));
    await renderWithDemoData();
    fireEvent.click(screen.getByRole("button", { name: "申請" }));
    fireEvent.change(screen.getByLabelText("申請の種類"), {
      target: { value: "holidaySwap" },
    });
    fireEvent.change(screen.getByLabelText("出勤日にする休日"), {
      target: { value: sunday },
    });
    const note = () =>
      screen.queryByRole("note", { name: "休みにする日の注意" });

    fireEvent.change(screen.getByLabelText("休みにする出勤日"), {
      target: { value: addDays(today, 1) },
    });
    expect(note()).toBeNull();
    fireEvent.change(screen.getByLabelText("休みにする出勤日"), {
      target: { value: today },
    });
    expect(note()?.textContent).toBe(
      `休みにする日（${today}）は今日か過ぎた日です。承認されると、この日は法定休日になり、この日に働いた時間は法定休日の労働として数えます。`,
    );
  });
});

describe("年次有給休暇の時季指定の画面", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("AC-E43 人事の休暇のタブで、計画的付与の欄はたたんで出し、5日に足りない人がいる時は時季指定のきまりを出す", async () => {
    await renderWithDemoData("E002");
    fireEvent.click(screen.getByRole("button", { name: "休暇" }));
    const plan = screen
      .getByLabelText("計画的付与の日")
      .closest("details") as HTMLDetailsElement;
    expect(plan.open).toBe(false);
    expect(within(plan).getByText("計画的付与を見る、入れる")).toBeTruthy();
    expect(
      screen.getByRole("heading", { name: "年次有給休暇の計画的付与" }),
    ).toBeTruthy();
    const rule = screen.getByText(
      /^年10日以上付与された人が基準日から1年に5日/,
    );
    expect(rule.closest("details")).toBeNull();
  });

  it("L-66 AC-E40 人事が休暇のタブで計画的付与を入れると、これからの計画的付与と本人の休暇に出る", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-14T03:00:00Z"));
    await renderWithDemoData("E002");
    fireEvent.click(screen.getByRole("button", { name: "休暇" }));
    fireEvent.change(screen.getByLabelText("計画的付与の日"), {
      target: { value: "2026-12-22" },
    });
    fireEvent.change(
      screen.getByLabelText("元になった労使協定（名前か締結日）"),
      { target: { value: "2026年度 計画年休の協定" } },
    );
    fireEvent.click(screen.getByLabelText("E009 小林 亮に入れる"));
    fireEvent.click(
      screen.getByRole("button", { name: "選んだ人に計画的付与を入れる" }),
    );

    expect(
      await screen.findByText(
        "1人の2026-12-22を、計画的付与の年次有給休暇にしました。",
      ),
    ).toBeTruthy();
    expect(
      within(
        screen.getByRole("list", { name: "これからの計画的付与" }),
      ).getByText(/E009の2026-12-22.*2026年度 計画年休の協定/),
    ).toBeTruthy();

    await switchUser("E009");
    fireEvent.click(screen.getByRole("button", { name: "休暇" }));
    expect(
      within(screen.getByRole("list", { name: "取得した休暇" })).getByText(
        /2026-12-22.*計画的付与/,
      ),
    ).toBeTruthy();
  });

  it("L-12 AC-E30 人事が休暇のタブで時季を指定すると、これからの時季指定と本人の休暇に出る", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-14T03:00:00Z"));
    await renderWithDemoData("E002");
    fireEvent.click(screen.getByRole("button", { name: "休暇" }));
    expect(
      within(
        screen.getByRole("list", { name: "時季指定で取らせる日数" }),
      ).getByText(/E007.*あと4日/),
    ).toBeTruthy();
    fireEvent.change(screen.getByLabelText("時季を指定する従業員"), {
      target: { value: "E007" },
    });
    fireEvent.change(screen.getByLabelText("指定する日"), {
      target: { value: "2027-02-02" },
    });
    fireEvent.change(screen.getByLabelText("本人の意見を聞いた日"), {
      target: { value: "2026-12-14" },
    });
    fireEvent.change(screen.getByLabelText("本人の意見"), {
      target: { value: "2月の初めを希望" },
    });
    fireEvent.click(screen.getByRole("button", { name: "時季を指定する" }));

    expect(
      await screen.findByText(
        "E007の2027-02-02を、年次有給休暇の日に指定しました。",
      ),
    ).toBeTruthy();
    expect(
      within(
        screen.getByRole("list", { name: "これからの時季指定" }),
      ).getByText(/E007の2027-02-02.*2月の初めを希望/),
    ).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "E007の2027-02-02の指定を取り消す" }),
    ).toBeTruthy();

    await switchUser("E007");
    fireEvent.click(screen.getByRole("button", { name: "休暇" }));
    expect(
      within(screen.getByRole("list", { name: "取得した休暇" })).getByText(
        /2027-02-02.*使用者の時季指定/,
      ),
    ).toBeTruthy();
  });
});

describe("割増賃金の割増の分の画面", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("L-06 AC-C31 人事が締めと出力のタブで1時間あたりの賃金を入れると、その月の割増の分が出る", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-31T03:00:00Z"));
    await renderWithDemoData("E002");
    fireEvent.click(screen.getByRole("button", { name: "締めと出力" }));
    fireEvent.click(screen.getByRole("button", { name: "割増の分" }));
    fireEvent.change(screen.getByLabelText("賃金を入れる従業員"), {
      target: { value: "E009" },
    });
    fireEvent.change(screen.getByLabelText("1時間あたりの賃金（円）"), {
      target: { value: "2000" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "1時間あたりの賃金を登録する" }),
    );

    expect(
      await screen.findByText("E009の1時間あたりの賃金を2000円にしました。"),
    ).toBeTruthy();
    const row = within(
      screen.getByRole("table", { name: "2026-12分の割増賃金の割増の分" }),
    )
      .getByText("E009")
      .closest("tr")!;
    expect(within(row).getByText("23,900円")).toBeTruthy();
  });

  it("AC-C43 割増の分の表には賃金を入れた人だけを出し、未登録の人は人数と名前を別に出す", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-31T03:00:00Z"));
    await renderWithDemoData("E002");
    fireEvent.click(screen.getByRole("button", { name: "締めと出力" }));
    fireEvent.click(screen.getByRole("button", { name: "割増の分" }));
    const table = () =>
      screen.queryByRole("table", { name: "2026-12分の割増賃金の割増の分" });
    const options = within(
      screen.getByLabelText("賃金を入れる従業員"),
    ).getAllByRole("option");
    const people = options.length;
    const missing = options.filter((o) =>
      o.textContent?.endsWith("（未登録）"),
    ).length;
    expect(missing).toBeGreaterThan(0);
    expect(missing).toBeLessThan(people);
    // 見出しの1行と、賃金を入れた人の行だけ
    expect(within(table()!).getAllByRole("row")).toHaveLength(
      1 + people - missing,
    );
    expect(within(table()!).queryByText("E009")).toBeNull();
    const list = screen
      .getByText(`1時間あたりの賃金が未登録の人（${missing}人）`)
      .closest("details")!;
    expect(list.textContent).toContain("E009");

    const record = async (id: string, value: string) => {
      fireEvent.change(screen.getByLabelText("賃金を入れる従業員"), {
        target: { value: id },
      });
      fireEvent.change(screen.getByLabelText("1時間あたりの賃金（円）"), {
        target: { value },
      });
      fireEvent.click(
        screen.getByRole("button", { name: "1時間あたりの賃金を登録する" }),
      );
      await screen.findByText(new RegExp(`^${id}の1時間あたりの賃金を`));
    };
    // 入れると表に出て、未登録から外れる
    await record("E009", "2000");
    expect(within(table()!).getByText("E009")).toBeTruthy();
    expect(list.textContent).not.toContain("E009");
    // 全員の賃金を消すと、表の代わりに、入れた人がいないことを出す
    for (const row of within(table()!).getAllByRole("row").slice(1)) {
      await record(row.querySelector("td")!.textContent!, "");
    }
    expect(table()).toBeNull();
    expect(
      screen.getByText("この月に1時間あたりの賃金のある人は、まだいません。"),
    ).toBeTruthy();
  });

  it("AC-C43 締めた月を見ながら賃金を入れると、未登録から外れ、この月の表に出ないことが分かる", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-31T03:00:00Z"));
    const store = createMemoryStore();
    render(<App store={store} />);
    await loadDemo();
    // 賃金が無いまま締めた月。締めの処理が残す形にする
    createCollectionRepositories(store).monthlyCloses.save({
      id: monthlyCloseIdOf("E004", "2026-12"),
      employeeId: "E004",
      month: "2026-12",
      stage: "closed",
      updatedAt: "2026-12-31T02:00:00.000Z",
      updatedBy: "E002",
      hourlyWage: null,
    });
    await loginAs("E002");
    fireEvent.click(screen.getByRole("button", { name: "締めと出力" }));
    fireEvent.click(screen.getByRole("button", { name: "割増の分" }));
    const option = () =>
      within(screen.getByLabelText("賃金を入れる従業員")).getByRole("option", {
        name: /^E004 /,
      }).textContent;
    const peopleOf = (label: RegExp) =>
      screen.queryByText(label)?.closest("details")?.textContent ?? "";
    expect(option()).toMatch(/（未登録）$/);
    expect(peopleOf(/^1時間あたりの賃金が未登録の人/)).toContain("E004");
    expect(peopleOf(/^締めた後に賃金を入れたため/)).toBe("");

    fireEvent.change(screen.getByLabelText("賃金を入れる従業員"), {
      target: { value: "E004" },
    });
    fireEvent.change(screen.getByLabelText("1時間あたりの賃金（円）"), {
      target: { value: "2000" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "1時間あたりの賃金を登録する" }),
    );
    await screen.findByText("E004の1時間あたりの賃金を2000円にしました。");
    expect(option()).not.toContain("未登録");
    expect(peopleOf(/^1時間あたりの賃金が未登録の人/)).not.toContain("E004");
    expect(
      peopleOf(/^締めた後に賃金を入れたため、この月の表に出ない人（1人）$/),
    ).toContain("E004 田中 翔太");
    // 締めた月の金額は変えない（D-059）
    expect(
      within(
        screen.getByRole("table", { name: "2026-12分の割増賃金の割増の分" }),
      ).queryByText("E004"),
    ).toBeNull();
  });
});

describe("この端末でログインしたままにする（PURE の P-1）", () => {
  const memoryStorage = () => {
    const values = new Map<string, string>();
    return {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
      removeItem: (key: string) => values.delete(key),
    } as unknown as Storage;
  };

  it("AC-K78 従業員だけの人は選べて、タブを開き直してもログインしたまま。上長、人事・労務、管理の人には出さない", async () => {
    const store = createMemoryStore();
    const device = memoryStorage();
    const { unmount } = render(
      <App
        store={store}
        session={createStorageSession(memoryStorage(), device)}
      />,
    );
    await loadDemo();
    const remember = () =>
      screen.queryByRole("checkbox", {
        name: "この端末でログインしたままにする",
      });
    for (const id of ["E001", "E002", "E003"]) {
      fireEvent.change(screen.getByLabelText("従業員番号"), {
        target: { value: id },
      });
      expect(remember()).toBeNull();
    }
    fireEvent.change(screen.getByLabelText("従業員番号"), {
      target: { value: "E004" },
    });
    fireEvent.click(remember()!);
    await loginAs("E004");
    unmount();

    // タブを閉じて開き直すと、タブごとの保存先は空になるが、端末に残したログインで続く
    render(
      <App
        store={store}
        session={createStorageSession(memoryStorage(), device)}
      />,
    );
    expect(
      await screen.findByRole("button", { name: "ログアウト" }),
    ).toBeTruthy();
    logoutNow();
    cleanup();

    render(
      <App
        store={store}
        session={createStorageSession(memoryStorage(), device)}
      />,
    );
    expect(screen.getByLabelText("従業員番号")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "ログアウト" })).toBeNull();
  });

  it("AC-K78 開き直した時は監査ログに残し、後から上長になった人は描画の前にログインの画面に戻る", async () => {
    const store = createMemoryStore();
    const device = memoryStorage();
    const { unmount } = render(
      <App
        store={store}
        session={createStorageSession(memoryStorage(), device)}
      />,
    );
    await loadDemo();
    fireEvent.change(screen.getByLabelText("従業員番号"), {
      target: { value: "E004" },
    });
    fireEvent.click(
      screen.getByRole("checkbox", {
        name: "この端末でログインしたままにする",
      }),
    );
    await loginAs("E004");
    unmount();

    render(
      <App
        store={store}
        session={createStorageSession(memoryStorage(), device)}
      />,
    );
    await screen.findByRole("button", { name: "ログアウト" });
    const repositories = createCollectionRepositories(store);
    expect(
      repositories.auditLogs
        .list()
        .filter((log) => log.action === "login")
        .at(-1)?.detail,
    ).toBe("端末に残したログインで開いた");
    cleanup();

    // E005 の上長を E004 にすると、E004 は上長になる
    const e005 = repositories.employees.list().find(({ id }) => id === "E005")!;
    repositories.employees.save({ ...e005, managerId: "E004" });
    render(
      <App
        store={store}
        session={createStorageSession(memoryStorage(), device)}
      />,
    );
    expect(screen.queryByRole("button", { name: "ログアウト" })).toBeNull();
    expect(screen.getByLabelText("従業員番号")).toBeTruthy();
  });

  it("AC-K78 本人が自分のパスワードを変えても、端末に残したログインは続く", async () => {
    const store = createMemoryStore();
    const device = memoryStorage();
    const { unmount } = render(
      <App
        store={store}
        session={createStorageSession(memoryStorage(), device)}
      />,
    );
    await loadDemo();
    fireEvent.change(screen.getByLabelText("従業員番号"), {
      target: { value: "E004" },
    });
    fireEvent.click(
      screen.getByRole("checkbox", {
        name: "この端末でログインしたままにする",
      }),
    );
    await loginAs("E004");
    fireEvent.click(screen.getByRole("button", { name: "パスワード" }));
    fireEvent.change(screen.getByLabelText("今のパスワード"), {
      target: { value: testPassword },
    });
    fireEvent.change(screen.getByLabelText(/^新しいパスワード/), {
      target: { value: "new-pass-2026" },
    });
    fireEvent.click(screen.getByRole("button", { name: "変える" }));
    await screen.findByText("パスワードを変えました。");
    unmount();

    render(
      <App
        store={store}
        session={createStorageSession(memoryStorage(), device)}
      />,
    );
    expect(
      await screen.findByRole("button", { name: "ログアウト" }),
    ).toBeTruthy();
  });
});

describe("36協定の状況の並びと絞り込み（PURE の P-12）", () => {
  it("AC-F43 知らせの重い順、時間の長い順に並び、人数が出て、知らせのある人だけに絞れ、番号順にも戻せる", async () => {
    await renderWithDemoData("E002");
    fireEvent.click(screen.getByRole("button", { name: "36協定" }));
    const table = screen.getByRole("table", { name: /の時間外と休日労働$/ });
    const rows = () =>
      within(table)
        .getAllByRole("row")
        .slice(1)
        .map((row) =>
          within(row)
            .getAllByRole("cell")
            .map((cell) => cell.textContent ?? ""),
        );
    const level = (cells: string[]) => {
      const alert = cells.at(-1) ?? "";
      return alert.includes("上限超過") ? 2 : alert === "なし" ? 0 : 1;
    };
    const levels = rows().map(level);
    // 試しのデータには、予告か上限超過の人と、知らせの無い人の両方がいる
    expect(levels).toContain(0);
    expect(levels.some((l) => l > 0)).toBe(true);
    expect([...levels].sort((a, b) => b - a)).toEqual(levels);
    const summary = screen.getByText(
      /^上限超過 \d+人、予告などほかの知らせ \d+人$/,
    );
    expect(summary.textContent).toBe(
      `上限超過 ${levels.filter((l) => l === 2).length}人、予告などほかの知らせ ${levels.filter((l) => l === 1).length}人`,
    );

    fireEvent.click(
      screen.getByRole("checkbox", { name: "知らせのある人だけ" }),
    );
    expect(rows().every((cells) => level(cells) > 0)).toBe(true);
    fireEvent.click(
      screen.getByRole("checkbox", { name: "知らせのある人だけ" }),
    );

    fireEvent.change(screen.getByLabelText("並び"), {
      target: { value: "id" },
    });
    const ids = rows().map((cells) => cells[0] ?? "");
    expect([...ids].sort()).toEqual(ids);
  });
});

describe("状況の一覧の当てはまる人（PURE の P-13）", () => {
  it("AC-M08 当てはまる人は1人1行で出し、6人以上は初めの5人と残りの人数を出し、表の下の操作ですべての人を出せる", async () => {
    vi.setSystemTime(new Date("2026-12-18T10:00:00+09:00"));
    await renderWithDemoData("E002");
    fireEvent.click(screen.getByRole("button", { name: "状況" }));
    fireEvent.click(screen.getByRole("button", { name: "締め" }));
    const table = screen.getByRole("table", { name: /の締めの段階$/ });
    const peopleCells = () =>
      within(table)
        .getAllByRole("row")
        .slice(1)
        .map((row) => {
          const [, count, people] = within(row).getAllByRole("cell");
          return {
            n: Number((count?.textContent ?? "").replace("人", "")),
            people: people as HTMLElement,
          };
        });
    // 人の欄は「なし」か1人1行で、読点でつながった文は無い。6人以上は5人と残りの人数
    for (const { n, people } of peopleCells()) {
      if (n === 0) {
        expect(people.textContent).toBe("なし");
        continue;
      }
      expect(people.textContent).not.toContain("、");
      const lines = within(people).getAllByRole("listitem");
      if (n > 5) {
        expect(lines.length).toBe(6);
        expect(lines.at(-1)?.textContent).toBe(`ほか${n - 5}人`);
      } else {
        expect(lines.length).toBe(n);
      }
    }
    // 試しのデータには、6人以上の段階がある
    expect(peopleCells().some(({ n }) => n > 5)).toBe(true);

    fireEvent.click(
      screen.getByRole("button", { name: "締めの段階の、すべての人を出す" }),
    );
    for (const { n, people } of peopleCells()) {
      if (n > 0) {
        expect(within(people).getAllByRole("listitem").length).toBe(n);
      }
    }
    expect(
      screen.getByRole("button", { name: "締めの段階の、人を5人までにする" }),
    ).toBeTruthy();
  });

  describe("AC-M09 今日の出勤の状況の、1人1行の表", () => {
    const rows = () =>
      within(screen.getByRole("table", { name: /の出勤の状況$/ }))
        .getAllByRole("row")
        .slice(1)
        .map((row) => row.textContent ?? "");
    const openStatus = async () => {
      vi.setSystemTime(new Date("2026-12-18T11:00:00+09:00"));
      await renderWithDemoData("E002");
      fireEvent.click(screen.getByRole("button", { name: "状況" }));
    };

    it("始業を過ぎても打刻の無い人が、表の初めに並ぶ", async () => {
      await openStatus();
      const marked = rows().map((text) => text.includes("始業を過ぎた"));
      const count = marked.filter(Boolean).length;
      expect(count).toBeGreaterThan(0);
      expect(marked.slice(0, count).every(Boolean)).toBe(true);
      expect(rows()).toHaveLength(31);
    });

    it("人数を押すとその状況の人だけになり、もう一度押すと戻る。番号、氏名、所属でも絞れる", async () => {
      await openStatus();
      const filter = within(
        screen.getByRole("group", { name: "今の状況で絞る" }),
      );
      const notYet = filter.getByRole("button", { name: /^未出勤/ });
      const count = Number(notYet.textContent?.match(/\d+/)?.[0]);
      fireEvent.click(notYet);
      expect(notYet.getAttribute("aria-pressed")).toBe("true");
      expect(rows()).toHaveLength(count);
      expect(rows().every((text) => text.includes("未出勤"))).toBe(true);
      fireEvent.click(notYet);
      expect(rows()).toHaveLength(31);

      fireEvent.change(screen.getByLabelText("所属"), {
        target: { value: "店舗" },
      });
      expect(rows().length).toBeGreaterThan(1);
      expect(rows().every((text) => text.includes("店舗"))).toBe(true);
      fireEvent.change(screen.getByLabelText("番号か氏名"), {
        target: { value: "E011" },
      });
      expect(rows()).toHaveLength(1);
      fireEvent.change(screen.getByLabelText("番号か氏名"), {
        target: { value: "いない人" },
      });
      expect(screen.getByText("当てはまる人はいません。")).toBeTruthy();
    });

    it("前の日から続く勤務の出勤には「前日」が付く", async () => {
      vi.setSystemTime(new Date("2026-12-18T03:00:00+09:00"));
      const store = createMemoryStore();
      render(<App store={store} />);
      await loadDemo();
      const { employees, punches } = createCollectionRepositories(store);
      const base = employees.list().find(({ id }) => id === "E034")!;
      employees.save({ ...base, id: "N1", name: "夜勤の人" });
      punches.append({
        id: "AC-M09-night",
        employeeId: "N1",
        kind: "clockIn",
        location: "office",
        punchedAt: "2026-12-17T22:00:00+09:00",
      });
      await loginAs("E002");
      fireEvent.click(screen.getByRole("button", { name: "状況" }));
      expect(rows().find((text) => text.includes("N1"))).toContain("前日22:00");
    });

    it("50人より多い時は50人ずつ足し、足した初めの人へキーボードの位置が移る", async () => {
      vi.setSystemTime(new Date("2026-12-18T11:00:00+09:00"));
      const store = createMemoryStore();
      render(<App store={store} />);
      await loadDemo();
      const { employees } = createCollectionRepositories(store);
      const base = employees.list().find(({ id }) => id === "E004")!;
      for (let n = 0; n < 60; n += 1)
        employees.save({ ...base, id: `X${n}`, name: `量 ${n}` });
      await loginAs("E002");
      fireEvent.click(screen.getByRole("button", { name: "状況" }));
      fireEvent.change(screen.getByLabelText("番号か氏名"), {
        target: { value: "X" },
      });
      expect(rows()).toHaveLength(50);
      fireEvent.click(
        screen.getByRole("button", { name: "さらに10人を見る（残り10人）" }),
      );
      expect(rows()).toHaveLength(60);
      expect(document.activeElement?.textContent).toBe(rows()[50]);
      expect(screen.queryByRole("button", { name: /^さらに/ })).toBeNull();
    });
  });

  it("AC-K92 休暇の画面で「休暇を申請する」を押すと、種類が休暇の申請の欄が今日の日で開く", async () => {
    vi.setSystemTime(new Date("2026-12-18T10:00:00+09:00"));
    await renderWithDemoData("E004");
    fireEvent.click(screen.getByRole("button", { name: "休暇" }));
    // 取った休暇が無い人には、中身の無い見出しを出さない
    expect(screen.queryByRole("heading", { name: "取得した休暇" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "休暇を申請する" }));
    expect(screen.getByRole("heading", { name: "申請" })).toBeTruthy();
    expect(
      (screen.getByLabelText("申請の種類") as HTMLSelectElement)
        .selectedOptions[0]?.textContent,
    ).toBe("休暇");
    expect((screen.getByLabelText("対象の日") as HTMLInputElement).value).toBe(
      "2026-12-18",
    );
    expect(screen.getByLabelText("休暇の種類")).toBeTruthy();
  });

  it("AC-K92 取得した休暇は今の付与の日からの分を先に出し、前の分は件数を出してたたむ", async () => {
    vi.setSystemTime(new Date("2026-12-18T10:00:00+09:00"));
    await renderWithDemoData("E002");
    fireEvent.click(screen.getByRole("button", { name: "休暇" }));
    const earlier = screen.getByRole("list", {
      name: "前に取得した休暇",
      hidden: true,
    });
    const fold = earlier.closest("details") as HTMLDetailsElement;
    expect(fold.open).toBe(false);
    const dates = within(earlier)
      .getAllByRole("listitem", { hidden: true })
      .map((item) => (item.textContent ?? "").slice(0, 10));
    expect(fold.querySelector("summary")?.textContent).toBe(
      `2026-10-01より前の分（${dates.length}件）`,
    );
    // 一覧から消える休暇は無い
    expect(dates).toContain("2023-11-01");
    expect(dates.at(-1)).toBe("2026-08-13");
  });

  it("AC-K92 日付の順と違う順に申請した休暇も、日付の順にどちらかの一覧に1回だけ出し、今日より後の休暇には（予定）が付く", async () => {
    vi.setSystemTime(new Date("2026-12-18T10:00:00+09:00"));
    const store = createMemoryStore();
    render(<App store={store} />);
    await loadDemo();
    const { requests } = createCollectionRepositories(store);
    const sample = requests
      .list()
      .find(
        (r) =>
          r.applicantId === "E002" &&
          r.kind === "leave" &&
          r.status === "approved",
      )!;
    // 付与の日（2026-10-01）より後の休暇を先に、前の休暇を後に申請した
    ["2026-12-25", "2026-10-09", "2026-09-18"].forEach((targetDate, i) =>
      requests.save({ ...sample, id: `K92-${i}`, targetDate }),
    );
    await loginAs("E002");
    fireEvent.click(screen.getByRole("button", { name: "休暇" }));
    const textsOf = (name: string) =>
      within(screen.getByRole("list", { name, hidden: true }))
        .getAllByRole("listitem", { hidden: true })
        .map((item) => item.textContent ?? "");
    const recent = textsOf("取得した休暇");
    const earlier = textsOf("前に取得した休暇");
    const datesOf = (texts: string[]) => texts.map((t) => t.slice(0, 10));
    for (const dates of [datesOf(recent), datesOf(earlier)]) {
      expect(dates).toEqual(dates.toSorted());
      expect(new Set(dates).size).toBe(dates.length);
    }
    expect(datesOf(recent)).toEqual(
      expect.arrayContaining(["2026-10-09", "2026-12-25"]),
    );
    expect(datesOf(recent).every((date) => date >= "2026-10-01")).toBe(true);
    expect(datesOf(earlier).at(-1)).toBe("2026-09-18");
    // 付いた印は、今日より後の休暇だけ
    expect(recent.filter((t) => t.includes("（予定）")).length).toBe(
      datesOf(recent).filter((date) => date > "2026-12-18").length,
    );
    expect(recent.at(-1)).toContain("（予定）");
  });

  // 開いている間は元の画面も隠れて残るので、勤務表の中だけを見る
  const timesheetTarget = () => {
    const panel = within(screen.getByRole("region", { name: "勤務表" }));
    return {
      person: (panel.getByLabelText("対象の人") as HTMLSelectElement).value,
      month: (panel.getByLabelText("月") as HTMLInputElement).value,
    };
  };
  const openTabOf = (name: string | RegExp) =>
    fireEvent.click(
      within(
        screen.getByRole("navigation", { name: "画面の切り替え" }),
      ).getByRole("button", { name }),
    );

  it("AC-K91 状況の一覧で人の名前を押すと、その人のその月の勤務表が開き、戻ると同じ月と押した名前に戻る", async () => {
    vi.setSystemTime(new Date("2026-12-18T10:00:00+09:00"));
    await renderWithDemoData("E003");
    // 月をまたいでから、先月の分を見る
    vi.setSystemTime(new Date("2027-01-04T10:00:00+09:00"));
    openTabOf("状況");
    fireEvent.click(screen.getByRole("button", { name: "気をつけること" }));
    fireEvent.change(screen.getByLabelText("月"), {
      target: { value: "2026-12" },
    });
    const items = () =>
      screen.getByRole("table", { name: /の気をつけること$/ });
    fireEvent.click(
      within(items()).getAllByRole("button", {
        name: "田中 翔太（E004）",
      })[0] as HTMLElement,
    );
    expect(timesheetTarget()).toEqual({ person: "E004", month: "2026-12" });

    fireEvent.click(screen.getByRole("button", { name: "状況に戻る" }));
    expect((screen.getByLabelText("月") as HTMLInputElement).value).toBe(
      "2026-12",
    );
    expect(document.activeElement).toBe(
      within(items()).getAllByRole("button", { name: "田中 翔太（E004）" })[0],
    );
    // タブから開き直した時は、いつもの自分の今月から始まり、戻る操作は出ない
    openTabOf("勤務表");
    expect(timesheetTarget()).toEqual({ person: "E003", month: "2027-01" });
    expect(screen.queryByRole("button", { name: "状況に戻る" })).toBeNull();
  });

  it("AC-K91 「すべての人を出す」で出した6人目の名前から開いて戻ると、出したままで、その表のその名前に戻る", async () => {
    vi.setSystemTime(new Date("2026-12-18T10:00:00+09:00"));
    await renderWithDemoData("E002");
    openTabOf("状況");
    fireEvent.click(screen.getByRole("button", { name: "締め" }));
    fireEvent.click(
      screen.getByRole("button", { name: "締めの段階の、すべての人を出す" }),
    );
    const names = () =>
      within(screen.getByRole("table", { name: /の締めの段階$/ })).getAllByRole(
        "button",
      );
    const sixth = names()[5] as HTMLElement;
    fireEvent.click(sixth);
    fireEvent.click(screen.getByRole("button", { name: "状況に戻る" }));
    expect(names().length).toBe(31);
    expect(document.activeElement).toBe(names()[5]);
    expect(document.activeElement).toBe(sixth);
  });

  it("AC-K91 前の月を見ている時に今日の出勤の状況の名前を押すと、今月の勤務表が開き、戻ると前の月のまま", async () => {
    vi.setSystemTime(new Date("2026-12-18T10:00:00+09:00"));
    await renderWithDemoData("E003");
    openTabOf("状況");
    fireEvent.click(screen.getByRole("button", { name: "気をつけること" }));
    fireEvent.change(screen.getByLabelText("月"), {
      target: { value: "2026-11" },
    });
    fireEvent.click(screen.getByRole("button", { name: "今日" }));
    fireEvent.click(
      within(screen.getByRole("table", { name: /の出勤の状況$/ })).getByRole(
        "button",
        { name: "田中 翔太（E004）" },
      ),
    );
    expect(timesheetTarget()).toEqual({ person: "E004", month: "2026-12" });
    fireEvent.click(screen.getByRole("button", { name: "状況に戻る" }));
    fireEvent.click(screen.getByRole("button", { name: "気をつけること" }));
    expect((screen.getByLabelText("月") as HTMLInputElement).value).toBe(
      "2026-11",
    );
  });

  it("AC-K91 名前から開いた勤務表で勤務表のタブを押すと、自分の今月から開き直し、戻るボタンも消える", async () => {
    vi.setSystemTime(new Date("2026-12-18T10:00:00+09:00"));
    await renderWithDemoData("E003");
    openTabOf(/^承認/);
    fireEvent.click(
      screen.getByRole("button", {
        name: "伊藤 大輔の2026-11の勤務表を見る",
      }),
    );
    openTabOf("勤務表");
    expect(timesheetTarget()).toEqual({ person: "E003", month: "2026-12" });
    expect(screen.queryByRole("button", { name: "承認に戻る" })).toBeNull();
  });

  it("AC-K91 承認の月の確定で「勤務表を見る」を押すと、確定した人のその月の勤務表が開き、承認に戻れる", async () => {
    vi.setSystemTime(new Date("2026-12-18T10:00:00+09:00"));
    await renderWithDemoData("E003");
    openTabOf(/^承認/);
    fireEvent.click(
      screen.getByRole("button", {
        name: "伊藤 大輔の2026-11の勤務表を見る",
      }),
    );
    expect(timesheetTarget()).toEqual({ person: "E005", month: "2026-11" });
    fireEvent.click(screen.getByRole("button", { name: "承認に戻る" }));
    expect(screen.getByRole("heading", { name: "承認" })).toBeTruthy();
    expect(document.activeElement?.textContent).toBe("勤務表を見る");
  });

  it.each([
    ["E002", "36協定", /の時間外と休日労働$/],
    ["E002", "締めと出力", /分の給与向けの集計/],
    ["E010", "監査ログ", /の、修正と違いの多い人$/],
  ])(
    "AC-K91 %s が%sの表で人の名前を押すと、その人の勤務表が開く",
    async (id, tabName, table) => {
      vi.setSystemTime(new Date("2026-12-18T10:00:00+09:00"));
      await renderWithDemoData(id);
      openTabOf(tabName);
      fireEvent.click(
        within(screen.getByRole("table", { name: table })).getByRole("button", {
          name: "田中 翔太",
        }),
      );
      expect(timesheetTarget()).toEqual({ person: "E004", month: "2026-12" });
      expect(
        screen.getByRole("button", { name: `${tabName}に戻る` }),
      ).toBeTruthy();
    },
  );
});

describe("先月の残りの知らせ", () => {
  const nextMonth = () =>
    vi.setSystemTime(new Date("2027-01-04T10:00:00+09:00"));
  const heading = (name: string) => screen.getByRole("heading", { name });

  it("AC-K93 従業員が月初に勤務表を開くと、先月が確定していないことが出て、その月を開いて確定できる", async () => {
    vi.setSystemTime(new Date("2026-12-28T10:00:00+09:00"));
    await renderWithDemoData("E005");
    fireEvent.click(screen.getByRole("button", { name: "勤務表" }));
    // 今月を使い始めた会社では、使い始める前の月を知らせない
    expect(screen.queryByRole("button", { name: /を開く$/ })).toBeNull();

    nextMonth();
    fireEvent.click(screen.getByRole("button", { name: "打刻" }));
    fireEvent.click(screen.getByRole("button", { name: "勤務表" }));
    expect(
      screen.getByText("2026年12月の勤務表は、まだ確定していません。"),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "2026年12月を開く" }));
    expect(screen.getByLabelText<HTMLInputElement>("月").value).toBe("2026-12");
    expect(
      screen.queryByRole("button", { name: "2026年12月を開く" }),
    ).toBeNull();
    expect(document.activeElement).toBe(heading("勤務表"));

    fireEvent.click(
      screen.getByRole("button", { name: "この月の勤務表を確定する" }),
    );
    // 要確認の日が残る月は、確かめてから進む
    const proceed = screen.queryByRole("button", {
      name: /^(このまま)?確定する$/,
    });
    if (proceed) fireEvent.click(proceed);
    fireEvent.click(screen.getByRole("button", { name: "次の月" }));
    expect(
      screen.queryByText("2026年12月の勤務表は、まだ確定していません。"),
    ).toBeNull();
  });

  it("AC-K93 AC-G26 先月が差し戻されている時は、今月を開いた時の知らせに、差し戻されていることが出る", async () => {
    vi.setSystemTime(new Date("2026-12-28T10:00:00+09:00"));
    await renderWithDemoData("E005");
    fireEvent.click(screen.getByRole("button", { name: "勤務表" }));
    fireEvent.click(
      screen.getByRole("button", { name: "この月の勤務表を確定する" }),
    );
    fireEvent.click(
      screen.getByRole("button", { name: /^(このまま)?確定する$/ }),
    );
    await switchUser("E003");
    nextMonth();
    fireEvent.click(screen.getByRole("button", { name: /^承認/ }));
    const card = within(
      screen.getByRole("list", { name: "承認待ちの月の確定" }),
    )
      .getByText(/^伊藤 大輔：2026-12/)
      .closest("li")!;
    fireEvent.click(
      within(card).getByRole("button", { name: "月の確定を差し戻す" }),
    );
    // 何も書かなくても差し戻せる
    fireEvent.click(
      within(card).getByRole("button", { name: "差し戻しを確定する" }),
    );
    await switchUser("E005");
    fireEvent.click(screen.getByRole("button", { name: "勤務表" }));
    expect(
      screen.getByText("2026年12月の勤務表は、差し戻されています。"),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "2026年12月を開く" }));
    expect(
      screen.getByRole("note", { name: "差し戻し" }).textContent,
    ).not.toContain("伝えること");
  });

  it("AC-K93 人事・労務が月初に締めと出力を開くと、先月を締めていない人数が出て、その月を開ける", async () => {
    vi.setSystemTime(new Date("2026-12-28T10:00:00+09:00"));
    await renderWithDemoData("E002");
    nextMonth();
    fireEvent.click(screen.getByRole("button", { name: "締めと出力" }));
    expect(
      screen.getByText(/^2026年12月は、締めていない人が\d+人います。$/),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "2026年12月を開く" }));
    expect(screen.getByLabelText<HTMLInputElement>("対象月").value).toBe(
      "2026-12",
    );
    expect(document.activeElement).toBe(heading("締めと出力"));
  });
});
