// 試しのデータのJSONを作る。docs/requirements/test-data.md の設計に合わせる
// 使い方：node scripts/generate-test-data.mjs
// 人と会社はすべて架空。パスワードはJSONに入れず、読み込む時に発行する
import { writeFileSync } from "node:fs";

const output = new URL("../src/demo/test-data.json", import.meta.url);

const workStyles = [
  ["W01", "固定時間", "fixed", 480, 0],
  ["W02", "短時間", "fixed", 360, 0],
  ["W03", "フレックス", "flex", 480, 0],
  ["W04", "裁量労働", "discretionary", 480, 540],
  ["W05", "管理監督者", "manager", 480, 0],
  ["W06", "シフト", "shift", 480, 0],
].map(([id, name, kind, scheduledMinutes, deemedMinutes]) => ({
  id,
  name,
  kind,
  scheduledMinutes,
  deemedMinutes,
  // AC-B05：シフトの勤務パターン。test-data.md の W06
  ...(kind === "shift" && {
    patterns: [
      ["P1", "早番", "07:00", "16:00"],
      ["P2", "遅番", "13:00", "22:00"],
      ["P3", "夜勤", "22:00", "07:00"],
    ].map(([patternId, patternName, startTime, endTime]) => ({
      id: patternId,
      name: patternName,
      startTime,
      endTime,
      breakMinutes: 60,
    })),
  }),
  // AC-B06：フレックスのコアタイム
  ...(kind === "flex" && { coreStartTime: "11:00", coreEndTime: "15:00" }),
}));

// 番号、氏名、所属、上長、代理承認者、勤務形態、権限、入社日
const employees = [
  [
    "E001",
    "高橋 誠",
    "経営",
    null,
    null,
    "W05",
    ["admin", "executive"],
    "2015-04-01",
  ],
  ["E002", "佐藤 由美", "人事", "E001", null, "W01", ["hr"], "2018-04-01"],
  ["E003", "鈴木 健一", "開発", "E001", null, "W05", ["manager"], "2016-04-01"],
  ["E004", "田中 翔太", "開発", "E003", null, "W01", [], "2024-04-01"],
  ["E005", "伊藤 大輔", "開発", "E003", null, "W03", [], "2022-10-01"],
  ["E006", "渡辺 拓也", "開発", "E003", null, "W04", [], "2020-04-01"],
  ["E007", "山本 さくら", "開発", "E003", null, "W02", [], "2026-04-01"],
  [
    "E008",
    "中村 浩二",
    "店舗",
    "E001",
    "E003",
    "W05",
    ["manager"],
    "2017-04-01",
  ],
  ["E009", "小林 亮", "店舗", "E008", null, "W06", [], "2025-04-01"],
  ["E010", "加藤 恵", "経営", "E001", null, "W01", ["auditor"], "2019-04-01"],
  ["E011", "吉田 美咲", "店舗", "E008", null, "W01", [], "2021-04-01"],
].map(
  ([
    id,
    name,
    department,
    managerId,
    delegateId,
    workStyleId,
    roles,
    hireDate,
  ]) => ({
    id,
    name,
    department,
    ...(managerId ? { managerId } : {}),
    ...(delegateId ? { delegateId } : {}),
    roles: ["employee", ...roles],
    hireDate,
    workStyleId,
  }),
);

const instant = (date, time) =>
  new Date(`${date}T${time}:00+09:00`).toISOString();
const nextDay = (date) => {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
};

const punches = [];
/** 出勤、休憩、退勤。時刻が出勤より前なら翌日とする */
function shift(employeeId, date, start, end, rest) {
  const dateOf = (time) => (time < start ? nextDay(date) : date);
  const add = (kind, time) =>
    punches.push({
      id: `T-${employeeId}-${date}-${kind}`,
      employeeId,
      kind,
      location: "office",
      punchedAt: instant(dateOf(time), time),
    });
  add("clockIn", start);
  if (rest) {
    add("breakStart", rest[0]);
    add("breakEnd", rest[1]);
  }
  if (end) add("clockOut", end);
}

const dates = (from, to) => {
  const list = [];
  for (let d = from; d <= to; d = nextDay(d)) list.push(d);
  return list;
};
const addDaysTo = (date, count) => {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + count);
  return d.toISOString().slice(0, 10);
};
const weekday = (date) => new Date(`${date}T00:00:00Z`).getUTCDay();
const isWeekday = (date) => weekday(date) >= 1 && weekday(date) <= 5;

const lunch = ["12:00", "13:00"];
// AC-C01
shift("E004", "2026-12-01", "09:00", "20:00", lunch);
// AC-C02
shift("E007", "2026-12-01", "09:00", "18:00", lunch);
// AC-C03：24:00は翌日の0:00として打刻する
shift("E004", "2026-12-02", "13:00", "00:00", ["17:00", "18:00"]);
// AC-C04
shift("E009", "2026-12-02", "22:00", "07:00", ["05:00", "06:00"]);
// AC-C05：月曜から金曜に各8時間、土曜に4時間
for (const date of dates("2026-12-07", "2026-12-11")) {
  shift("E004", date, "09:00", "18:00", lunch);
}
shift("E004", "2026-12-12", "09:00", "13:00");
// AC-C06
shift("E009", "2026-12-13", "10:00", "15:00", lunch);
// AC-C16、AC-C17
shift("E009", "2026-12-19", "22:00", "07:00", ["05:00", "06:00"]);
shift("E009", "2026-12-20", "22:00", "07:00", ["05:00", "06:00"]);
// AC-C08
shift("E004", "2026-12-14", "09:00", "16:30", ["12:00", "12:30"]);
// AC-C14：出勤のみ
shift("E004", "2026-12-15", "09:00", null);
// AC-C15：残業の申請1時間、実績2時間
shift("E004", "2026-12-16", "09:00", "20:00", lunch);
// AC-C11
shift("E003", "2026-12-16", "09:00", "23:00", lunch);
// AC-C12：実際に11時間
shift("E006", "2026-12-16", "09:00", "21:00", lunch);
// AC-D01、AC-D05：承認待ちの打刻修正の元の日
shift("E004", "2026-12-17", "09:00", "18:00", lunch);
// AC-E03：午前半休の日は午後だけ、午後半休の日は午前だけ働く
shift("E007", "2026-12-17", "13:00", "16:00", null);
shift("E007", "2026-12-18", "09:00", "12:00", null);
// AC-K08：実労働16時間30分。入力に上限を設けない
shift("E009", "2026-12-22", "06:00", "23:30", lunch);
// AC-F01：平日に毎日2時間の残業
for (const date of dates("2026-12-01", "2026-12-24").filter(isWeekday)) {
  shift("E011", date, "09:00", "20:00", lunch);
}

const request = (id, applicantId, kind, targetDate, reason, extra = {}) => ({
  id,
  applicantId,
  kind,
  targetDate,
  reason,
  status: "pending",
  requestedAt: instant(targetDate, "08:30"),
  decisionComment: "",
  ...extra,
});

const requests = [
  // AC-C15：残業の申請1時間。実績の2時間と食い違う
  {
    ...request(
      "T-R001",
      "E004",
      "overtime",
      "2026-12-16",
      "1時間の残業。月末の資料の準備",
      { plannedMinutes: 60 },
    ),
    status: "approved",
    deciderId: "E003",
    decidedAt: instant("2026-12-16", "10:00"),
  },
  // AC-D01、AC-D05：承認待ちの打刻修正。退勤を18:30に直す
  request(
    "T-R002",
    "E004",
    "punchCorrection",
    "2026-12-17",
    "退勤の打刻が早すぎた",
    {
      correctedPunch: {
        kind: "clockOut",
        location: "office",
        punchedAt: instant("2026-12-17", "18:30"),
        replacesPunchId: "T-E004-2026-12-17-clockOut",
      },
      requestedAt: instant("2026-12-18", "09:00"),
    },
  ),
  // AC-E03：承認済みの午前半休と午後半休
  ...[
    ["T-R003", "2026-12-17", "morning", "通院のため"],
    ["T-R004", "2026-12-18", "afternoon", "私用のため"],
  ].map(([id, date, unit, reason]) => ({
    ...request(id, "E007", "leave", date, reason, {
      leave: { typeId: "annual", unit },
      requestedAt: instant("2026-12-10", "09:00"),
    }),
    status: "approved",
    deciderId: "E003",
    decidedAt: instant("2026-12-10", "12:00"),
  })),
];

// AC-E08、AC-E09：E002 の前の年の取得。2022年と2023年の付与分を2024-10-01までに使い切り、2024年の付与分から6日と8日を取る
// 祝日を避ける
const pastHolidays = ["2023-11-03", "2023-11-23", "2024-07-15", "2026-08-11"];
const leaveDates = (from, count) =>
  dates(from, nextDay(addDaysTo(from, 60)))
    .filter((date) => isWeekday(date) && !pastHolidays.includes(date))
    .slice(0, count);
const pastLeaves = [
  ...leaveDates("2023-11-01", 16),
  ...leaveDates("2024-07-01", 18),
  ...leaveDates("2025-03-03", 6),
  ...leaveDates("2026-08-03", 8),
].map((date, i) => ({
  ...request(
    `T-R1${String(i + 1).padStart(2, "0")}`,
    "E002",
    "leave",
    date,
    "私用のため",
    {
      leave: { typeId: "annual", unit: "full" },
      requestedAt: instant(date, "08:30"),
    },
  ),
  status: "approved",
  deciderId: "E001",
  decidedAt: instant(date, "09:00"),
}));
requests.push(...pastLeaves);

// 11月以前の時間の合計。労働時間は、週40時間の枠に法定外と法定休日を足した時間とする
const daysOfMonth = (month) => {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
};
const frameOf = (month) => Math.floor((40 * 60 * daysOfMonth(month)) / 7);
const monthlyRecord = (
  employeeId,
  month,
  overtimeHours,
  holidayHours,
  extraHours = 0,
) => ({
  id: `${employeeId}-${month}`,
  employeeId,
  month,
  legalOvertimeMinutes: overtimeHours * 60,
  legalHolidayMinutes: holidayHours * 60,
  workingMinutes:
    frameOf(month) + (overtimeHours + holidayHours + extraHours) * 60,
});
const monthlyRecords = [
  // AC-F04、AC-F07
  monthlyRecord("E004", "2026-03", 80, 10),
  // AC-F05、AC-F11
  monthlyRecord("E004", "2026-04", 65, 10),
  // AC-F03、AC-F06 の前提
  ...["2026-04", "2026-05", "2026-06", "2026-07", "2026-08", "2026-09"].map(
    (m) => monthlyRecord("E011", m, 50, 0),
  ),
  // AC-F12 の前提
  ...["2026-10", "2026-11"].map((m) => monthlyRecord("E011", m, 30, 0)),
  // AC-F13、AC-F07：管理監督者の、週40時間を超えた時間が90時間
  monthlyRecord("E003", "2026-10", 0, 0, 90),
];

// AC-G01、AC-G02：11月分は、E004 が締め済み、E005 が本人の確定まで
const monthlyClose = (employeeId, stage, updatedBy, date) => ({
  id: `${employeeId}-2026-11`,
  employeeId,
  month: "2026-11",
  stage,
  updatedAt: instant(date, "10:00"),
  updatedBy,
});
const monthlyCloses = [
  monthlyClose("E004", "closed", "E002", "2026-12-03"),
  monthlyClose("E005", "confirmed", "E005", "2026-12-01"),
];

// AC-B05：E009 の12月のシフト。打刻のある夜勤の日と、これからの日
const shiftAssignments = [
  ["2026-12-02", "P3"],
  ["2026-12-19", "P3"],
  ["2026-12-20", "P3"],
  ["2026-12-21", "P1"],
  ["2026-12-22", "P1"],
  ["2026-12-23", "P2"],
  ["2026-12-24", "P2"],
].map(([date, patternId]) => ({
  id: `E009:${date}`,
  employeeId: "E009",
  date,
  patternId,
}));

const data = {
  format: "kynt-ai-test-data",
  description:
    "kynt-ai の試しのデータ。人と会社はすべて架空。設計は docs/requirements/test-data.md",
  collections: {
    workStyles,
    employees,
    punches,
    requests,
    monthlyRecords,
    monthlyCloses,
    shiftAssignments,
  },
};

writeFileSync(output, `${JSON.stringify(data, null, 2)}\n`);
console.log(
  `${employees.length}人、打刻${punches.length}件、申請${requests.length}件、月の合計${monthlyRecords.length}件を書いた`,
);
