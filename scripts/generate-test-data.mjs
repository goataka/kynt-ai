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
}));

// 番号、氏名、所属、上長、代理承認者、勤務形態、権限、入社日
const employees = [
  ["E001", "試験 一郎", "経営", null, null, "W05", ["admin"], "2015-04-01"],
  ["E002", "試験 花子", "人事", "E001", null, "W01", ["hr"], "2018-04-01"],
  ["E003", "試験 次郎", "開発", "E001", null, "W05", ["manager"], "2016-04-01"],
  ["E004", "試験 三郎", "開発", "E003", null, "W01", [], "2024-04-01"],
  ["E005", "試験 四郎", "開発", "E003", null, "W03", [], "2022-10-01"],
  ["E006", "試験 五郎", "開発", "E003", null, "W04", [], "2020-04-01"],
  ["E007", "試験 桜", "開発", "E003", null, "W02", [], "2026-04-01"],
  [
    "E008",
    "試験 六郎",
    "店舗",
    "E001",
    "E003",
    "W05",
    ["manager"],
    "2017-04-01",
  ],
  ["E009", "試験 七郎", "店舗", "E008", null, "W06", [], "2025-04-01"],
  ["E010", "試験 梅", "経営", "E001", null, "W01", ["auditor"], "2019-04-01"],
  ["E011", "試験 竹", "店舗", "E008", null, "W01", [], "2021-04-01"],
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

const data = {
  format: "kynt-ai-test-data",
  description:
    "kynt-ai の試しのデータ。人と会社はすべて架空。設計は docs/requirements/test-data.md",
  collections: { workStyles, employees, punches, requests },
};

writeFileSync(output, `${JSON.stringify(data, null, 2)}\n`);
console.log(
  `${employees.length}人、打刻${punches.length}件、申請${requests.length}件を書いた`,
);
