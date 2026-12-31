import { CollectionName } from "../data/collection-store";
import { loadTestData } from "../demo/test-data";
import { workedRestLabel } from "../domain/attendance-flags";
import {
  childCareLeaveTypeId,
  familyCareLeaveTypeId,
} from "../domain/family-leave";
import { LeaveUnit, type LeaveDetail } from "../domain/leave";
import { PunchKind, WorkLocation, type Punch } from "../domain/punch";
import type { AttendanceRequest } from "../domain/request";
import { usesPatterns } from "../domain/work-style";
import { noticesFor } from "./notices";
import { createTestDependencies } from "./test-dependencies";
import { attentionByDateOf, workStyleOf } from "./timesheet";
import { unrestedLeavesOf } from "./unrested-leave";

/**
 * L-11 L-12 AC-E51 AC-E52 休みの種類、働き方、その日の動きの全部の組み合わせで、印、知らせ、一覧が出るかの表（D-111、D-112）
 * 同じ種類の見落としが3回続いたので、1つずつ足すのでなく、組み合わせをここで一度に確かめる
 * 対象外にした組み合わせとその根拠は docs/records/defects/D-112.md の表
 */
const day = "2026-12-22";
const before = "2026-12-21";
const swappedDay = "2026-12-24";

type Rest = Readonly<{
  kind: "leave" | "compensatoryLeave";
  leave?: LeaveDetail;
}>;
const annual = (unit: LeaveDetail["unit"], hours?: number): Rest => ({
  kind: "leave",
  leave: {
    typeId: "annual",
    unit,
    ...(hours === undefined ? {} : { hours, dayHours: 8 }),
  },
});
const family = (
  typeId: string,
  unit: LeaveDetail["unit"],
  hours?: number,
): Rest => ({
  kind: "leave",
  leave: { typeId, unit, ...(hours === undefined ? {} : { hours }) },
});
const { full, morning, afternoon, hours } = LeaveUnit;

/** 休みと、合わせて何分休むはずか。480分（所定）以上は1日の休み */
const rests: readonly (readonly [string, number, readonly Rest[]])[] = [
  ["全日の年休", 480, [annual(full)]],
  ["午前半休", 240, [annual(morning)]],
  ["午後半休", 240, [annual(afternoon)]],
  ["午前半休と午後半休", 480, [annual(morning), annual(afternoon)]],
  ["時間単位1時間", 60, [annual(hours, 1)]],
  ["時間単位2時間", 120, [annual(hours, 2)]],
  ["午前半休と時間単位2時間", 360, [annual(morning), annual(hours, 2)]],
  ["午前半休と時間単位4時間", 480, [annual(morning), annual(hours, 4)]],
  ["看護等の全日", 480, [family(childCareLeaveTypeId, full)]],
  ["看護等の午前半休", 240, [family(childCareLeaveTypeId, morning)]],
  ["看護等の2時間", 120, [family(childCareLeaveTypeId, hours, 2)]],
  ["介護の全日", 480, [family(familyCareLeaveTypeId, full)]],
  ["介護の午後半休", 240, [family(familyCareLeaveTypeId, afternoon)]],
  ["介護の2時間", 120, [family(familyCareLeaveTypeId, hours, 2)]],
  [
    "午前半休の年休と、看護等の午後半休",
    480,
    [annual(morning), family(childCareLeaveTypeId, afternoon)],
  ],
  ["代休", 480, [{ kind: "compensatoryLeave" }]],
];

/** 勤務。休憩は「/」で書く。時刻は前の日の0時からの時間で書き、24を足すとその日になる */
type Move = Readonly<{
  /** 出勤、休憩の始まりと終わり、退勤。前の日は -24 から 0、その日は 0 から */
  shifts: readonly (readonly number[])[];
  /** 休憩でなく、中抜けとして打刻する */
  away?: true;
  /** 9時から18時（休憩1時間）の中で働いた分から、休憩の打刻の足りない分を引いたもの。手で数えた値 */
  inHours: number;
  /** 1日の休みの日の見え方 */
  whole: "worked" | "overnight" | undefined;
}>;
const moves: Readonly<Record<string, Move>> = {
  働かない: { shifts: [], inHours: 0, whole: undefined },
  "所定を全部（9時から18時）": {
    shifts: [[9, 12, 13, 18]],
    inHours: 480,
    whole: "worked",
  },
  所定を全部で休憩の打刻なし: {
    shifts: [[9, 18]],
    inHours: 480,
    whole: "worked",
  },
  "昼に退勤して、また出勤し、所定を全部": {
    shifts: [
      [9, 12],
      [13, 18],
    ],
    inHours: 480,
    whole: "worked",
  },
  "2時間の中抜けと、休憩の打刻なし": {
    shifts: [[9, 12, 14, 18]],
    away: true,
    inHours: 360,
    whole: "worked",
  },
  "20分遅れて、終業まで": {
    shifts: [[9 + 1 / 3, 12, 13, 18]],
    inHours: 460,
    whole: "worked",
  },
  "早く来て、所定を全部、遅くまで": {
    shifts: [[7, 12, 13, 22]],
    inHours: 480,
    whole: "worked",
  },
  "早く来て、昼まで（7時から12時）": {
    shifts: [[7, 12]],
    inHours: 120,
    whole: "worked",
  },
  "午後だけ（13時から18時）": {
    shifts: [[13, 18]],
    inHours: 240,
    whole: "worked",
  },
  "午後と残業（14時から23時）": {
    shifts: [[14, 23]],
    inHours: 180,
    whole: "worked",
  },
  "休むはずの半日の、ちょうど半分まで（11時から18時）": {
    shifts: [[11, 12, 13, 18]],
    inHours: 360,
    whole: "worked",
  },
  "休むはずの半日の、半分より多く（10時半から18時）": {
    shifts: [[10.5, 12, 13, 18]],
    inHours: 390,
    whole: "worked",
  },
  "2時間早く終える（9時から16時）": {
    shifts: [[9, 12, 13, 16]],
    inHours: 360,
    whole: "worked",
  },
  "1時間早く終える（9時から17時）": {
    shifts: [[9, 12, 13, 17]],
    inHours: 420,
    whole: "worked",
  },
  "1時間早く終えて、休憩の打刻なし": {
    shifts: [[9, 17]],
    inHours: 420,
    whole: "worked",
  },
  "30分早く終える（9時から17時半）": {
    shifts: [[9, 12, 13, 17.5]],
    inHours: 450,
    whole: "worked",
  },
  "所定の前だけ（5時から8時半）": {
    shifts: [[5, 8.5]],
    inHours: 0,
    whole: "worked",
  },
  "所定の後だけ（19時から23時）": {
    shifts: [[19, 23]],
    inHours: 0,
    whole: "worked",
  },
  前の日の残業が0時を過ぎる: {
    shifts: [[-11, 0.5]],
    inHours: 0,
    whole: "overnight",
  },
  "前の日の残業が0時を過ぎて、午後だけ働く": {
    shifts: [
      [-11, 0.5],
      [13, 18],
    ],
    inHours: 240,
    whole: "worked",
  },
  "前の日から、次の日の17時まで続く": {
    shifts: [[-11, 17]],
    inHours: 420,
    whole: "overnight",
  },
};

const kindsOf = (shift: readonly number[]) =>
  shift.map((_, index) =>
    index === 0
      ? PunchKind.clockIn
      : index === shift.length - 1
        ? PunchKind.clockOut
        : index % 2 === 1
          ? PunchKind.breakStart
          : PunchKind.breakEnd,
  );

type Hours = readonly [string, string];

/** 1人を選び、休みと打刻を入れ替えて、出方を読む。hours は休む日、beforeHours は前の日の勤務パターン。swapped は、休む日が振替で出勤日にした日 */
async function start(
  employeeId: string,
  hours?: Hours,
  { beforeHours = hours, swapped = false } = {},
) {
  const { dependencies, store, setNow } = createTestDependencies(
    "2026-12-10T00:00:00Z",
  );
  await loadTestData(store, new Date("2026-12-10T00:00:00Z"));
  setNow("2026-12-24T00:00:00Z");
  const { employees, requests, shiftAssignments, workStyles } =
    dependencies.repositories;
  const employee = employees.list().find((e) => e.id === employeeId)!;
  const style = workStyleOf(dependencies, employee, day);
  if (hours && beforeHours) {
    // 振替の時は、休みにする日だけに割り当てる
    const times: readonly (readonly [string, Hours])[] = swapped
      ? [[swappedDay, hours]]
      : [
          [before, beforeHours],
          [day, hours],
        ];
    workStyles.save({
      ...style,
      patterns: [
        ...(style.patterns ?? []),
        ...times.map(([date, [startTime, endTime]]) => ({
          id: date,
          name: date,
          startTime,
          endTime,
          breakMinutes: 60,
        })),
      ],
    });
    for (const [date] of times) {
      shiftAssignments.save({
        id: `${employeeId}:${date}`,
        employeeId,
        date,
        patternId: date,
        workStyleId: style.id,
      });
    }
  }
  const own = requests
    .list()
    .filter((r) => r.applicantId !== employeeId || r.targetDate < before);
  const punches = store
    .read<Punch>(CollectionName.punches)
    .filter((p) => p.employeeId !== employeeId || p.punchedAt < before);
  const midnight = Date.parse(`${day}T00:00:00+09:00`);
  return (units: readonly Rest[], move: Pick<Move, "shifts" | "away">) => {
    const approved = (id: string, detail: object) =>
      ({
        id,
        applicantId: employeeId,
        targetDate: day,
        reason: "私用",
        status: "approved",
        submittedAt: "2026-12-10T00:00:00.000Z",
        ...detail,
      }) as unknown as AttendanceRequest;
    store.write(CollectionName.requests, [
      ...own,
      ...units.map((unit, index) => approved(`rest-${index}`, unit)),
      ...(swapped
        ? [approved("swap", { kind: "holidaySwap", swapDate: swappedDay })]
        : []),
    ]);
    store.write(CollectionName.punches, [
      ...punches,
      ...move.shifts.flatMap((shift, s) =>
        shift.map((hour, index) => ({
          id: `punch-${s}-${index}`,
          employeeId,
          kind: kindsOf(shift)[index]!,
          punchedAt: new Date(
            midnight + Math.round(hour * 60) * 60_000,
          ).toISOString(),
          location: WorkLocation.office,
          ...(move.away && kindsOf(shift)[index] === PunchKind.breakStart
            ? { away: true }
            : {}),
        })),
      ),
    ]);
    const causes = unrestedLeavesOf(dependencies, employee, before).map(
      ({ cause }) => cause,
    );
    const marked = (
      attentionByDateOf(dependencies, employee, "2026-12").get(day) ?? []
    ).includes(workedRestLabel);
    // 承認者と人事・労務にも同じ知らせが出ることは unrested-leave.test.ts で見る
    const told = noticesFor(dependencies, employee).filter(
      (n) =>
        n.employeeId === employeeId && n.message.includes(`の日（${day}）`),
    ).length;
    return { causes, marked, told };
  };
}

/** 決まりから、出るはずのものを求める。1日の休みは働けば出し、1日に満たない休みは、休むはずの時間の半分より多く働いた時に出す */
function expectedOf(
  restMinutes: number,
  { inHours, whole }: Move,
  hasSetHours: boolean,
) {
  if (restMinutes >= 480) return whole;
  return hasSetHours && inHours > 480 - restMinutes / 2 ? "partly" : undefined;
}

const daytime = ["09:00", "18:00"] as const;

describe.each([
  ["固定時間", "E010", undefined, true],
  ["シフト", "E009", daytime, true],
  ["1か月単位の変形", "E036", daytime, true],
  ["1年単位の変形", "E025", daytime, true],
  ["フレックス", "E005", undefined, false],
  ["裁量労働", "E006", undefined, false],
  ["管理監督者", "E003", undefined, false],
] as const)(
  "L-11 L-12 AC-E51 AC-E52 %s",
  (_, employeeId, pattern, setHours) => {
    it("休みの種類と、その日の動きの全部の組み合わせで、勤務表の印、本人への知らせ、一覧がそろって出る", async () => {
      const see = await start(employeeId, pattern);
      const actual: Record<string, unknown> = {};
      const expected: Record<string, unknown> = {};
      for (const [rest, minutes, units] of rests) {
        for (const [name, move] of Object.entries(moves)) {
          const cause = expectedOf(minutes, move, setHours);
          const count = cause === undefined ? 0 : units.length;
          expected[`${rest}、${name}`] = {
            causes: Array.from({ length: count }, () => cause),
            marked: cause !== undefined,
            told: count,
          };
          actual[`${rest}、${name}`] = see(units, move);
        }
      }
      expect(actual).toEqual(expected);
    });
  },
);

it("L-11 L-12 AC-E51 AC-E52 夜勤（22時から翌7時）の日の休みも、所定の時間帯の中で働けば出る。0時を過ぎて出勤した時も見る", async () => {
  const see = await start("E009", ["22:00", "07:00"]);
  const [, , wholeUnits] = rests[0]!;
  const [, , halfUnits] = rests[1]!;
  const causesOf = (units: readonly Rest[], ...shifts: number[][]) =>
    see(units, { shifts }).causes;
  expect(causesOf(wholeUnits, [22, 26, 27, 31])).toEqual(["worked"]);
  // 0時半に出勤すると、次の日の勤務になる
  expect(causesOf(wholeUnits, [24.5, 27, 28, 31])).toEqual(["worked"]);
  // 次の日の朝番に早く来ただけ
  expect(causesOf(wholeUnits, [30.5, 36])).toEqual([]);
  // 前の日の夜勤が、この日の朝に終わる
  expect(causesOf(wholeUnits, [-2, 2, 3, 7])).toEqual([]);

  expect(causesOf(halfUnits, [22, 26, 27, 31])).toEqual(["partly"]);
  // 勤務の後半だけ働く
  expect(causesOf(halfUnits, [27, 31])).toEqual([]);
  // 30分だけ遅れる
  expect(causesOf(halfUnits, [22.5, 26, 27, 31])).toEqual(["partly"]);
  // 前半を休み、0時15分に出勤
  expect(causesOf(halfUnits, [24.25, 31])).toEqual([]);
});

it("L-11 L-12 AC-E51 前の日の夜勤が延びて、日中の勤務パターンの休みの日の、所定の時間帯の半分より多く働くと出る", async () => {
  const see = await start("E009", daytime, { beforeHours: ["22:00", "07:00"] });
  const [, , units] = rests[0]!;
  const causesUntil = (end: number) =>
    see(units, { shifts: [[-2, 2, 3, end]] }).causes;
  expect(causesUntil(7)).toEqual([]);
  expect(causesUntil(13)).toEqual([]);
  expect(causesUntil(15)).toEqual(["worked"]);
});

it("L-11 L-12 AC-E52 シフトと変形の人が、振替で出勤する日の休みは、代わりに休みにした日の勤務パターンで見る", async () => {
  for (const employeeId of ["E009", "E036"]) {
    const see = await start(employeeId, daytime, { swapped: true });
    const [, , half] = rests[1]!;
    expect(see(half, moves["所定を全部（9時から18時）"]!).causes).toEqual([
      "partly",
    ]);
    expect(see(half, moves["午後だけ（13時から18時）"]!).causes).toEqual([]);
  }
});

it("L-11 L-12 AC-E52 どの勤務形態の種類も、上の表のどれかに入っている", async () => {
  const { dependencies, store } = createTestDependencies(
    "2026-12-10T00:00:00Z",
  );
  await loadTestData(store, new Date("2026-12-10T00:00:00Z"));
  const kinds = new Set(
    dependencies.repositories.workStyles.list().map(({ kind }) => kind),
  );
  expect(kinds.size).toBe(7);
  expect([...kinds].filter(usesPatterns)).toHaveLength(3);
});
