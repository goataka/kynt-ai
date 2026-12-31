import { loadTestData } from "../demo/test-data";
import { AbsenceKind } from "../domain/absence";
import { workedRestLabel } from "../domain/attendance-flags";
import { attentionGuidesOf } from "../domain/attention-guide";
import { addDays } from "../domain/calendar";
import {
  childCareLeaveTypeId,
  familyCareLeaveTypeId,
} from "../domain/family-leave";
import { LeaveUnit } from "../domain/leave";
import {
  patternScheduledMinutesOf,
  usesPatterns,
  WorkStyleKind,
} from "../domain/work-style";
import { PunchKind, WorkLocation } from "../domain/punch";
import { assignmentDeadlineOf } from "../domain/variable-yearly";
import type { Dependencies } from "./dependencies";
import { saveEmployee } from "./employees";
import { leaveSummaryOf } from "./leave";
import { allUnrestedLeavesOf } from "./unrested-leave";
import { noticesFor, rankedNoticesFor } from "./notices";
import { recordPunch } from "./punch";
import { decideRequest, submitRequest } from "./requests";
import { saveCalendar } from "./settings";
import { shiftBulkPreviewOf } from "./shift-bulk";
import { saveShiftEdits } from "./shift-team";
import { saveShiftMonth, shiftMonthOf, type ShiftMonthInput } from "./shifts";
import { createTestDependencies } from "./test-dependencies";
import { attentionByDateOf } from "./timesheet";

/** 試しのデータ。2026-12-10 9時（日本） */
async function setup() {
  const { dependencies, store } = createTestDependencies(
    "2026-12-10T00:00:00Z",
  );
  await loadTestData(store, new Date("2026-12-10T00:00:00Z"));
  return dependencies;
}

const find = (dependencies: Dependencies, id: string) =>
  dependencies.repositories.employees.list().find((e) => e.id === id)!;

function submitLeave(
  dependencies: Dependencies,
  applicantId: string,
  targetDate: string,
  typeId = "annual",
) {
  return submitRequest(dependencies, {
    applicantId,
    kind: "leave",
    targetDate,
    reason: "私用",
    correctedPunch: undefined,
    leave: { typeId, unit: LeaveUnit.full },
  });
}

function approve(dependencies: Dependencies, requestId: string) {
  const request = dependencies.repositories.requests
    .list()
    .find(({ id }) => id === requestId)!;
  decideRequest(dependencies, {
    requestId,
    deciderId: find(dependencies, request.applicantId).managerId!,
    decision: "approved",
    comment: "",
  });
}

/** 平日の全部に、いちばん短い勤務パターンを入れる（変形の総枠に収めるため）。except の日は空ける */
function weekdaysOf(
  dependencies: Dependencies,
  employeeId: string,
  month: string,
  ...except: string[]
): ShiftMonthInput {
  const { days, patterns } = shiftMonthOf(
    dependencies,
    find(dependencies, employeeId),
    month,
  );
  const [shortest] = patterns.toSorted(
    (a, b) => patternScheduledMinutesOf(a) - patternScheduledMinutesOf(b),
  );
  return {
    employeeId,
    month,
    patternIds: Object.fromEntries(
      days
        .filter(({ date }) => {
          const weekday = new Date(date).getUTCDay();
          return weekday !== 0 && weekday !== 6 && !except.includes(date);
        })
        .map(({ date }) => [date, shortest!.id]),
    ),
  };
}

const month = "2027-03";
const leaveDay = "2027-03-10";

describe.each([
  ["シフト", "E009"],
  ["1か月単位の変形", "E036"],
  ["1年単位の変形", "E025"],
])("L-11 L-12 AC-B46 %sの人の割り当て（D-110）", (_, employeeId) => {
  async function withLeave() {
    const dependencies = await setup();
    approve(dependencies, submitLeave(dependencies, employeeId, leaveDay).id);
    return { dependencies, hr: find(dependencies, "E002") };
  }
  const assignedOf = (dependencies: Dependencies) =>
    shiftMonthOf(
      dependencies,
      find(dependencies, employeeId),
      month,
    ).days.filter(({ patternId }) => patternId !== "").length;

  it("割り当ての前に承認された年次有給休暇の日を空けた1か月は、1人の月、全員の表、まとめて入れる確かめのどれでも、理由を示して入らない", async () => {
    const { dependencies, hr } = await withLeave();
    const input = weekdaysOf(dependencies, employeeId, month, leaveDay);
    const reason = `${leaveDay}（年次有給休暇）は、${find(dependencies, employeeId).name}さんの承認された休みの日です。その日に勤務パターンを割り当ててください。`;

    expect(() => saveShiftMonth(dependencies, hr, input)).toThrow(reason);
    expect(
      saveShiftEdits(dependencies, hr, month, {
        [employeeId]: { patternIds: input.patternIds, onCall: {} },
      }),
    ).toEqual({
      saved: [],
      failed: [{ employeeId, reason: expect.stringContaining(reason) }],
    });
    const preview = shiftBulkPreviewOf(
      dependencies,
      hr,
      find(dependencies, employeeId),
      month,
      input.patternIds,
      [employeeId],
    );
    expect(preview[0]?.reason).toContain(reason);
    expect(assignedOf(dependencies)).toBe(0);
  });

  it("年次有給休暇の日にも割り当てれば入り、その後でその日だけを外すことはできない。1か月の全部を外すことはできる", async () => {
    const { dependencies, hr } = await withLeave();
    const input = weekdaysOf(dependencies, employeeId, month);
    saveShiftMonth(dependencies, hr, input);
    const all = assignedOf(dependencies);

    expect(() =>
      saveShiftMonth(dependencies, hr, {
        employeeId,
        month,
        patternIds: { [leaveDay]: "" },
      }),
    ).toThrow("その日に勤務パターンを割り当ててください。");
    expect(assignedOf(dependencies)).toBe(all);
    // 休みの日でない日は、今までどおり外せる
    saveShiftMonth(dependencies, hr, {
      employeeId,
      month,
      patternIds: { "2027-03-11": "" },
    });
    expect(assignedOf(dependencies)).toBe(all - 1);

    saveShiftMonth(dependencies, hr, {
      employeeId,
      month,
      patternIds: Object.fromEntries(
        Object.keys(input.patternIds).map((date) => [date, ""]),
      ),
    });
    expect(assignedOf(dependencies)).toBe(0);
  });

  it("承認待ちの年次有給休暇では止めない。空けた後は、承認の時に断る", async () => {
    const dependencies = await setup();
    const { id } = submitLeave(dependencies, employeeId, leaveDay);
    saveShiftMonth(
      dependencies,
      find(dependencies, "E002"),
      weekdaysOf(dependencies, employeeId, month, leaveDay),
    );
    expect(() => approve(dependencies, id)).toThrow("休日なので");
  });

  it("前の版で休日に承認された年次有給休暇は、ほかの日の割り当てを止めない", async () => {
    const dependencies = await setup();
    const hr = find(dependencies, "E002");
    const { id } = submitLeave(dependencies, employeeId, leaveDay);
    saveShiftMonth(
      dependencies,
      hr,
      weekdaysOf(dependencies, employeeId, month, leaveDay),
    );
    const { requests } = dependencies.repositories;
    requests.save({
      ...requests.list().find((r) => r.id === id)!,
      status: "approved",
    });
    saveShiftMonth(dependencies, hr, {
      employeeId,
      month,
      patternIds: { "2027-03-11": "" },
    });
    expect(
      allUnrestedLeavesOf(dependencies).filter(
        ({ employee }) => employee.id === employeeId,
      ),
    ).toEqual([expect.objectContaining({ date: leaveDay, cause: "shift" })]);
  });
});

describe.each([
  ["1か月単位の変形", "E036"],
  ["1年単位の変形", "E025"],
])(
  "L-11 AC-E49 AC-B46 %sの人の、割り当ての無い月（D-110）",
  (_, employeeId) => {
    const sunday = "2027-03-14";

    it("法定休日の年次有給休暇は、割り当ての前でも申請できない。前の版で承認された分は、割り当てを止めず、一覧に出る", async () => {
      const dependencies = await setup();
      const hr = find(dependencies, "E002");
      expect(() => submitLeave(dependencies, employeeId, sunday)).toThrow(
        `${sunday}は休日なので、`,
      );
      const { id } = submitLeave(dependencies, employeeId, leaveDay);
      const { requests } = dependencies.repositories;
      const saved = requests.list().find((r) => r.id === id)!;
      requests.save({ ...saved, targetDate: sunday });
      expect(() => approve(dependencies, id)).toThrow("休日なので");
      requests.save({ ...saved, status: "approved", targetDate: sunday });

      saveShiftMonth(
        dependencies,
        hr,
        weekdaysOf(dependencies, employeeId, month),
      );
      expect(allUnrestedLeavesOf(dependencies)).toEqual([
        expect.objectContaining({ date: sunday, cause: "legalHoliday" }),
      ]);
      // 割り当てても休日のままなので、割り当てるようには書かない
      const [notice] = noticesFor(dependencies, hr).filter(({ message }) =>
        message.includes(sunday),
      );
      expect(notice?.message).toContain("法定休日です。");
      expect(notice?.message).not.toContain("シフトのタブで");
    });

    it("割り当てが1日も無いまま、割り当てを変えられる期限を過ぎると、承認された年次有給休暇の日を知らせ、新しい申請は断る", async () => {
      const { dependencies, store, setNow } = createTestDependencies(
        "2026-12-10T00:00:00Z",
      );
      await loadTestData(store, new Date("2026-12-10T00:00:00Z"));
      approve(dependencies, submitLeave(dependencies, employeeId, leaveDay).id);
      const deadline = assignmentDeadlineOf(
        shiftMonthOf(dependencies, find(dependencies, employeeId), month).style,
        month,
        "2027-03-01",
      )!;
      const listed = () =>
        allUnrestedLeavesOf(dependencies).map(({ date }) => date);
      setNow(`${deadline}T03:00:00Z`);
      expect(listed()).toEqual([]);
      setNow(`${addDays(deadline, 1)}T03:00:00Z`);
      expect(listed()).toEqual([leaveDay]);
      expect(() => submitLeave(dependencies, employeeId, "2027-03-11")).toThrow(
        "休日なので",
      );
    });
  },
);

it("AC-E49 シフトの人は、期限が無いので、割り当てが1日も無い月は始まっても申請できる", async () => {
  const { dependencies, store, setNow } = createTestDependencies(
    "2026-12-10T00:00:00Z",
  );
  await loadTestData(store, new Date("2026-12-10T00:00:00Z"));
  approve(dependencies, submitLeave(dependencies, "E009", leaveDay).id);
  setNow("2027-03-05T03:00:00Z");
  expect(allUnrestedLeavesOf(dependencies)).toEqual([]);
  expect(submitLeave(dependencies, "E009", "2027-03-11").status).toBe(
    "pending",
  );
});

describe("L-11 L-12 AC-E51 休暇の日に働いた時の印と知らせ（D-111）", () => {
  const day = "2026-12-22";
  /** その日の9時から18時まで（休憩1時間）打刻する */
  async function workOn(
    dependencies: Dependencies,
    setNow: (now: string) => void,
    employeeId: string,
  ) {
    for (const [time, kind] of [
      ["00:00", PunchKind.clockIn],
      ["03:00", PunchKind.breakStart],
      ["04:00", PunchKind.breakEnd],
      ["09:00", PunchKind.clockOut],
    ] as const) {
      setNow(`${day}T${time}:00Z`);
      recordPunch(dependencies, {
        employeeId,
        kind,
        location: WorkLocation.office,
      });
    }
    setNow("2026-12-23T00:00:00Z");
  }
  async function start() {
    const context = createTestDependencies("2026-12-10T00:00:00Z");
    await loadTestData(context.store, new Date("2026-12-10T00:00:00Z"));
    return context;
  }
  const marksOf = (dependencies: Dependencies, employeeId: string) =>
    attentionByDateOf(
      dependencies,
      find(dependencies, employeeId),
      "2026-12",
    ).get(day) ?? [];
  const about = (
    dependencies: Dependencies,
    viewerId: string,
    employeeId: string,
  ) =>
    noticesFor(dependencies, find(dependencies, viewerId))
      .filter(
        (n) =>
          n.employeeId === employeeId && n.message.includes("働いています"),
      )
      .map(({ message }) => message);

  it.each(["E004", "E009", "E036"])(
    "全日の年次有給休暇の日に働くと、勤務表の要確認、本人と承認者と人事・労務のお知らせ、一覧に出る（%s）",
    async (employeeId) => {
      const { dependencies, setNow } = await start();
      approve(dependencies, submitLeave(dependencies, employeeId, day).id);
      expect(marksOf(dependencies, employeeId)).not.toContain(workedRestLabel);
      await workOn(dependencies, setNow, employeeId);

      expect(marksOf(dependencies, employeeId)).toContain(workedRestLabel);
      const { managerId } = find(dependencies, employeeId);
      for (const viewerId of ["E002", managerId!, employeeId]) {
        expect(about(dependencies, viewerId, employeeId)).toEqual([
          expect.stringContaining(
            `は、承認された年次有給休暇の日（${day}）に働いています。残りが減り、年5日にも数えたままです。休んだことにならないので、`,
          ),
        ]);
      }
      expect(allUnrestedLeavesOf(dependencies)).toEqual([
        expect.objectContaining({ date: day, cause: "worked" }),
      ]);
    },
  );

  /** 前の日の13時から、次の日の end（日本の時刻）まで打刻する */
  function workOvernight(
    dependencies: Dependencies,
    setNow: (now: string) => void,
    employeeId: string,
    start: string,
    end: string,
  ) {
    for (const [at, kind] of [
      [`2026-12-21T${start}:00+09:00`, PunchKind.clockIn],
      [`${day}T${end}:00+09:00`, PunchKind.clockOut],
    ] as const) {
      setNow(at);
      recordPunch(dependencies, {
        employeeId,
        kind,
        location: WorkLocation.office,
      });
    }
    setNow("2026-12-23T00:00:00Z");
  }
  /** 21日と22日の勤務パターンを、時刻で決めて入れる */
  function assign(
    dependencies: Dependencies,
    employeeId: string,
    times: Readonly<Record<string, readonly [string, string]>>,
  ) {
    const { shiftAssignments, workStyles } = dependencies.repositories;
    const { style } = shiftMonthOf(
      dependencies,
      find(dependencies, employeeId),
      "2026-12",
    );
    const patterns = Object.entries(times).map(
      ([date, [startTime, endTime]]) => ({
        id: `T${date}`,
        name: `${startTime}から`,
        startTime,
        endTime,
        breakMinutes: 60,
      }),
    );
    workStyles.save({
      ...style,
      patterns: [...(style.patterns ?? []), ...patterns],
    });
    Object.keys(times).forEach((date) =>
      shiftAssignments.save({
        id: `${employeeId}:${date}`,
        employeeId,
        date,
        patternId: `T${date}`,
        workStyleId: style.id,
      }),
    );
  }
  const daytime = ["09:00", "18:00"] as const;
  const night = ["22:00", "07:00"] as const;

  it.each([
    ["固定時間", "E010"],
    ["フレックス", "E005"],
    ["シフト", "E009"],
    ["1か月単位の変形", "E036"],
    ["1年単位の変形", "E025"],
  ])(
    "%sの人の、日中の勤務の残業が0時を過ぎて休暇の日にかかると、同じ印、お知らせ、一覧に出る。0時ちょうどまでなら出ない",
    async (_, employeeId) => {
      for (const [end, shown] of [
        ["00:00", false],
        ["00:30", true],
        ["05:00", true],
      ] as const) {
        const { dependencies, setNow } = await start();
        const { kind } = shiftMonthOf(
          dependencies,
          find(dependencies, employeeId),
          "2026-12",
        ).style;
        if (usesPatterns(kind)) {
          assign(dependencies, employeeId, {
            "2026-12-21": daytime,
            [day]: daytime,
          });
        }
        approve(dependencies, submitLeave(dependencies, employeeId, day).id);
        workOvernight(dependencies, setNow, employeeId, "13:00", end);

        expect(
          marksOf(dependencies, employeeId).includes(workedRestLabel),
        ).toBe(shown);
        expect(allUnrestedLeavesOf(dependencies)).toEqual(
          shown
            ? [expect.objectContaining({ date: day, cause: "overnight" })]
            : [],
        );
        expect(
          noticesFor(dependencies, find(dependencies, "E002")).filter(
            ({ message }) =>
              message.includes(
                `は、前の日の勤務が0時を過ぎて、承認された年次有給休暇の日（${day}）まで続いています。残りが減り、年5日にも数えたままです。`,
              ),
          ),
        ).toHaveLength(shown ? 1 : 0);
      }
    },
  );

  it.each([
    ["前の日が夜勤", night, daytime, false],
    ["休む日が夜勤", daytime, night, false],
    [
      "前の日のパターンが0時ちょうどに終わる",
      ["15:00", "00:00"],
      daytime,
      true,
    ],
  ] as const)("%sの時の、0時を過ぎた勤務", async (_, before, own, shown) => {
    const { dependencies, setNow } = await start();
    assign(dependencies, "E009", { "2026-12-21": before, [day]: own });
    approve(dependencies, submitLeave(dependencies, "E009", day).id);
    workOvernight(dependencies, setNow, "E009", before[0], "02:00");
    expect(marksOf(dependencies, "E009").includes(workedRestLabel)).toBe(shown);
    expect(allUnrestedLeavesOf(dependencies)).toHaveLength(shown ? 1 : 0);
  });

  it("前の日が前の月でも、残業が0時を過ぎると出る。代休、子の看護等休暇、介護休暇も同じで、半休1つの日は出ない", async () => {
    const { dependencies, setNow } = await start();
    const { requests, settings } = dependencies.repositories;
    // 21日で締めて、21日と22日を別の月にする
    settings.save({ ...settings.get(), closingDay: 21 });
    const { id } = submitLeave(dependencies, "E010", day);
    const saved = {
      ...requests.list().find((r) => r.id === id)!,
      status: "approved" as const,
    };
    workOvernight(dependencies, setNow, "E010", "13:00", "01:00");
    const causes = () =>
      allUnrestedLeavesOf(dependencies).map(({ cause }) => cause);
    for (const typeId of [
      "annual",
      childCareLeaveTypeId,
      familyCareLeaveTypeId,
    ]) {
      requests.save({ ...saved, leave: { typeId, unit: LeaveUnit.full } });
      expect(causes()).toEqual(["overnight"]);
    }
    requests.save({
      ...saved,
      leave: { typeId: "annual", unit: LeaveUnit.afternoon },
    });
    expect(causes()).toEqual([]);
    const { leave: _, ...compensatory } = saved;
    requests.save({ ...compensatory, kind: "compensatoryLeave" });
    expect(causes()).toEqual(["overnight"]);
  });

  it("AC-E52 代休の日に働いた時も出る。半休と時間単位の日に所定を全部働くと、単位を添えて出る。承認待ちの休暇の日は出ない（D-112）", async () => {
    const { dependencies, setNow } = await start();
    const { requests } = dependencies.repositories;
    const { id } = submitLeave(dependencies, "E004", day);
    const saved = requests.list().find((r) => r.id === id)!;
    await workOn(dependencies, setNow, "E004");
    expect(marksOf(dependencies, "E004")).not.toContain(workedRestLabel);

    const lossOf = {
      annual: "残りが減り、年5日にも数えたままです。",
      family: "残りが減ったままです。",
    };
    for (const [leave, label, loss, recount] of [
      [
        { typeId: "annual", unit: LeaveUnit.morning },
        "年次有給休暇（午前半休）",
        lossOf.annual,
        "その分を除いて残りと年5日を数え、足りなければ別の日に取ってもらいます。",
      ],
      [
        { typeId: "annual", unit: LeaveUnit.hours, hours: 2, dayHours: 8 },
        "年次有給休暇（2時間）",
        lossOf.family,
        "その分を除いて残りを数えます。",
      ],
      [
        { typeId: childCareLeaveTypeId, unit: LeaveUnit.hours, hours: 2 },
        "子の看護等休暇（2時間）",
        lossOf.family,
        "その分を除いて残りを数えます。",
      ],
    ] as const) {
      requests.save({ ...saved, status: "approved", leave });
      expect(marksOf(dependencies, "E004")).toContain(workedRestLabel);
      expect(allUnrestedLeavesOf(dependencies)).toEqual([
        expect.objectContaining({ date: day, label, cause: "partly" }),
      ]);
      const { managerId } = find(dependencies, "E004");
      for (const viewerId of ["E002", managerId!, "E004"]) {
        expect(about(dependencies, viewerId, "E004")).toEqual([
          expect.stringContaining(
            `は、承認された${label}の日（${day}）に、休むはずの時間の半分より多く働いています。${loss}本人に、休めた時間を確かめてください。休めていない時は、人事・労務が、${recount}`,
          ),
        ]);
      }
    }

    const { leave: _, ...compensatory } = saved;
    requests.save({
      ...compensatory,
      status: "approved",
      kind: "compensatoryLeave",
    });
    expect(marksOf(dependencies, "E004")).toContain(workedRestLabel);
    expect(about(dependencies, "E002", "E004")).toEqual([
      expect.stringContaining(
        `承認された代休の日（${day}）に働いています。代休を使ったことになったままです。`,
      ),
    ]);
  });

  it("印には、起きたことと、本人と上長と人事・労務がすることが付く", () => {
    expect(
      attentionGuidesOf(new Map([[day, [workedRestLabel]]])),
    ).toMatchObject([{ label: workedRestLabel, days: 1 }]);
  });
});

it.each([
  ["子の看護等休暇", childCareLeaveTypeId],
  ["介護休暇", familyCareLeaveTypeId],
])("AC-B46 %sの日も、割り当てを空けられない", async (label, typeId) => {
  const dependencies = await setup();
  const { requests } = dependencies.repositories;
  const { id } = submitLeave(dependencies, "E009", leaveDay);
  const saved = requests.list().find((r) => r.id === id)!;
  requests.save({
    ...saved,
    status: "approved",
    leave: { ...saved.leave!, typeId },
  });
  expect(() =>
    saveShiftMonth(
      dependencies,
      find(dependencies, "E002"),
      weekdaysOf(dependencies, "E009", month, leaveDay),
    ),
  ).toThrow(`${leaveDay}（${label}）は、`);
});

it("AC-B46 代休の日も、割り当てを空けられない。会社が決めた休暇の日は空けられる", async () => {
  const dependencies = await setup();
  const { requests } = dependencies.repositories;
  const { id } = submitLeave(dependencies, "E009", leaveDay);
  const { leave: _, ...saved } = requests.list().find((r) => r.id === id)!;
  const hr = find(dependencies, "E002");
  const input = weekdaysOf(dependencies, "E009", month, leaveDay);
  requests.save({ ...saved, status: "approved", kind: "compensatoryLeave" });
  expect(() => saveShiftMonth(dependencies, hr, input)).toThrow(
    `${leaveDay}（代休）は、`,
  );
  requests.save({
    ...saved,
    status: "approved",
    kind: "leave",
    leave: { typeId: "condolence", unit: LeaveUnit.full },
  });
  expect(saveShiftMonth(dependencies, hr, input)).toBeGreaterThan(0);
});

describe("L-11 L-12 AC-E50 承認の後に、割り当てのほかの変更で休日になった日の知らせ（D-110）", () => {
  const day = "2026-12-22";
  async function withLeave() {
    const dependencies = await setup();
    approve(dependencies, submitLeave(dependencies, "E004", day).id);
    return { dependencies, hr: find(dependencies, "E002") };
  }
  const about = (dependencies: Dependencies, viewerId: string) =>
    noticesFor(dependencies, find(dependencies, viewerId))
      .filter(
        ({ employeeId, message }) =>
          employeeId === "E004" && message.includes("休日になっています"),
      )
      .map(({ message }) => message);

  it("会社の休日を足すと、本人、承認者、人事・労務に知らせ、一覧に出る。休日を外すと消える", async () => {
    const { dependencies, hr } = await withLeave();
    expect(about(dependencies, "E002")).toEqual([]);
    const { calendar } = dependencies.repositories.settings.get();
    saveCalendar(dependencies, hr, {
      ...calendar,
      holidays: [...calendar.holidays, day],
    });
    for (const viewerId of ["E002", "E003", "E004"]) {
      expect(about(dependencies, viewerId)).toEqual([
        expect.stringContaining(
          `の承認された年次有給休暇の日（${day}）が、休日になっています。残りが減り、年5日にも数えたままです。`,
        ),
      ]);
    }
    expect(about(dependencies, "E005")).toEqual([]);
    expect(allUnrestedLeavesOf(dependencies)).toContainEqual(
      expect.objectContaining({ date: day, cause: "calendar" }),
    );
    saveCalendar(dependencies, hr, calendar);
    expect(about(dependencies, "E002")).toEqual([]);
  });

  it("その人の休日の曜日を変えて休みの日になった時も知らせる", async () => {
    const { dependencies } = await withLeave();
    const before = find(dependencies, "E004");
    // 2026-12-22 は火曜。締めた月のある人の曜日は画面では変えられないので、保存した形にする
    dependencies.repositories.employees.save({
      ...before,
      holidayWeekdays: {
        legalHolidayWeekday: 0,
        scheduledHolidayWeekdays: [2],
      },
    });
    expect(about(dependencies, "E002")).toHaveLength(1);
    dependencies.repositories.employees.save(before);
    expect(about(dependencies, "E002")).toEqual([]);
  });

  it.each(Object.values(AbsenceKind))(
    "L-11 AC-E50 申出の前に決まっていた年次有給休暇の日が、後から休業や休職（%s）の期間に入っても、誤りとは知らせない（平3.12.20 基発712号）",
    async (kind) => {
      const { dependencies, hr } = await withLeave();
      const remaining = () =>
        leaveSummaryOf(dependencies, find(dependencies, "E004")).planned
          .remaining;
      const before = remaining();
      saveEmployee(dependencies, hr, {
        ...find(dependencies, "E004"),
        absencePeriods: [{ kind, from: "2026-12-21", until: "2027-03-31" }],
      });
      expect(about(dependencies, "E002")).toEqual([]);
      expect(allUnrestedLeavesOf(dependencies)).toEqual([]);
      // 取ったものとして数えたまま
      expect(remaining()).toBe(before);
    },
  );

  it("シフトの人が固定時間に変わり、割り当てで出勤日だった日曜が休日になった時も知らせる", async () => {
    const dependencies = await setup();
    const sunday = "2027-03-14";
    const hr = find(dependencies, "E002");
    const { patterns } = shiftMonthOf(
      dependencies,
      find(dependencies, "E009"),
      month,
    );
    saveShiftMonth(dependencies, hr, {
      employeeId: "E009",
      month,
      patternIds: { [sunday]: patterns[0]!.id },
    });
    approve(dependencies, submitLeave(dependencies, "E009", sunday).id);
    expect(allUnrestedLeavesOf(dependencies)).toEqual([]);
    const employee = find(dependencies, "E009");
    saveEmployee(dependencies, hr, {
      ...employee,
      workStyleChanges: [{ from: "2027-03-01", workStyleId: "W01" }],
    });
    expect(allUnrestedLeavesOf(dependencies)).toEqual([
      expect.objectContaining({ date: sunday, cause: "calendar" }),
    ]);
  });

  it("締め日を変えて、割り当ての無かった月の休暇の日が、割り当てのある期間に入った時も知らせ、承認者をシフトのタブへ進める", async () => {
    const dependencies = await setup();
    const hr = find(dependencies, "E002");
    approve(dependencies, submitLeave(dependencies, "E009", leaveDay).id);
    saveShiftMonth(dependencies, hr, {
      employeeId: "E009",
      month: "2027-02",
      patternIds: weekdaysOf(dependencies, "E009", "2027-02").patternIds,
    });
    expect(allUnrestedLeavesOf(dependencies)).toEqual([]);
    // 2027-02-16 から 2027-03-15 までが1つの期間になる
    const { settings } = dependencies.repositories;
    settings.save({ ...settings.get(), closingDay: 15 });
    expect(allUnrestedLeavesOf(dependencies)).toEqual([
      expect.objectContaining({ date: leaveDay, cause: "shift" }),
    ]);
    const managerId = find(dependencies, "E009").managerId!;
    expect(
      rankedNoticesFor(dependencies, find(dependencies, managerId)),
    ).toContainEqual(
      expect.objectContaining({
        employeeId: "E009",
        kind: "leaveShift",
        legal: true,
      }),
    );
  });

  it("前の月より前の分は知らせず、一覧にだけ出す。数え直しはしない", async () => {
    const dependencies = await setup();
    const { requests } = dependencies.repositories;
    const { id } = submitLeave(dependencies, "E004", day);
    const before = leaveSummaryOf(dependencies, find(dependencies, "E004"));
    requests.save({
      ...requests.list().find((r) => r.id === id)!,
      status: "approved",
      targetDate: "2026-10-18",
    });
    expect(about(dependencies, "E002")).toEqual([]);
    expect(allUnrestedLeavesOf(dependencies)).toEqual([
      expect.objectContaining({ date: "2026-10-18", label: "年次有給休暇" }),
    ]);
    expect(
      leaveSummaryOf(dependencies, find(dependencies, "E004")).balance
        .remaining,
    ).toBe(before.balance.remaining - 1);
  });
});

it("L-11 L-12 AC-E50 全部の勤務形態の全員で、休暇の日を会社の休日にすると、割り当てで働く日を決める人のほかは、全員を知らせる", async () => {
  const dependencies = await setup();
  const { requests, settings } = dependencies.repositories;
  const { id } = submitLeave(dependencies, "E004", leaveDay);
  const saved = requests.list().find((r) => r.id === id)!;
  const hr = find(dependencies, "E002");
  const people = dependencies.repositories.employees
    .list()
    .filter(
      (e) => e.retireDate === undefined && e.absencePeriods === undefined,
    );
  const kindOf = (employeeId: string) =>
    shiftMonthOf(dependencies, find(dependencies, employeeId), month).style
      .kind;
  people.forEach((e) => {
    if (usesPatterns(kindOf(e.id))) {
      saveShiftMonth(dependencies, hr, weekdaysOf(dependencies, e.id, month));
    }
    requests.save({
      ...saved,
      id: `leave-${e.id}`,
      applicantId: e.id,
      status: "approved",
    });
  });
  const listed = () =>
    allUnrestedLeavesOf(dependencies)
      .filter(({ date }) => date === leaveDay)
      .map(({ employee }) => employee.id);
  expect(listed()).toEqual([]);

  const { calendar } = settings.get();
  saveCalendar(dependencies, hr, {
    ...calendar,
    holidays: [...calendar.holidays, leaveDay],
  });
  const expected = people.filter(({ id: who }) => !usesPatterns(kindOf(who)));
  expect(listed()).toEqual(expected.map(({ id: who }) => who));
  // 7つの勤務形態の全部を試した
  expect(new Set(people.map(({ id: who }) => kindOf(who)))).toEqual(
    new Set(Object.values(WorkStyleKind)),
  );
});
