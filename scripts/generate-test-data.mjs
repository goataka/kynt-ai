// 試しのデータのJSONを作る。docs/requirements/test-data.md の設計に合わせる
// 使い方：node scripts/generate-test-data.mjs。JSON は手で直さず、必ずこれで作る
// 人と会社はすべて架空。パスワードはJSONに入れず、読み込む時に発行する
import { writeFileSync } from "node:fs";

// 書き先を渡すと、そこへ書く（中身とスクリプトの食い違いを見る試験で使う）
const output =
  process.argv[2] ?? new URL("../src/demo/test-data.json", import.meta.url);

/** 決まった時間で働く勤務形態の始業と終業 */
const fixedTimes = {
  W01: ["09:00", "18:00"],
  W02: ["10:00", "17:00"],
  W30: ["10:00", "17:00"],
  W04: ["09:00", "18:00"],
  W05: ["09:00", "18:00"],
};

const workStyles = [
  ["W01", "固定時間", "fixed", 480, 0],
  ["W02", "短時間", "fixed", 360, 0],
  ["W03", "フレックス", "flex", 480, 0],
  ["W04", "裁量労働", "discretionary", 480, 540],
  ["W05", "管理監督者", "manager", 480, 0],
  ["W06", "シフト", "shift", 480, 0],
  ["W07", "1か月単位の変形", "variableMonthly", 480, 0],
  ["W08", "1年単位の変形", "variableYearly", 480, 0],
  ["W09", "フレックス（3か月清算）", "flex", 480, 0],
  ["W30", "週3日の短時間", "fixed", 360, 0],
].map(([id, name, kind, scheduledMinutes, deemedMinutes]) => ({
  id,
  name,
  kind,
  scheduledMinutes,
  deemedMinutes,
  // AC-B37：決まった時間で働く勤務形態の始業、終業、休憩。所定と合わせる（不具合 D-033）
  ...(fixedTimes[id] && {
    startTime: fixedTimes[id][0],
    endTime: fixedTimes[id][1],
    breakMinutes: 60,
  }),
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
  // 1か月単位の変形の勤務パターン。長い日、短い日、ふつうの日。test-data.md の W07
  ...(kind === "variableMonthly" && {
    patterns: [
      ["V1", "長い日", "09:00", "20:00"],
      ["V2", "短い日", "09:00", "15:00"],
      ["V3", "ふつうの日", "09:00", "18:00"],
    ].map(([patternId, patternName, startTime, endTime]) => ({
      id: patternId,
      name: patternName,
      startTime,
      endTime,
      breakMinutes: 60,
    })),
  }),
  // 1年単位の変形の勤務パターン。1日10時間まで。対象期間は12月から3か月。test-data.md の W08
  ...(kind === "variableYearly" && {
    patterns: [
      ["Y1", "長い日", "09:00", "19:00"],
      ["Y2", "短い日", "09:00", "16:00"],
      ["Y3", "ふつうの日", "09:00", "18:00"],
    ].map(([patternId, patternName, startTime, endTime]) => ({
      id: patternId,
      name: patternName,
      startTime,
      endTime,
      breakMinutes: 60,
    })),
    variablePeriodMonths: 3,
    variablePeriodStartMonth: "2026-12",
  }),
  // AC-B06：フレックスのコアタイム
  ...(kind === "flex" && { coreStartTime: "11:00", coreEndTime: "15:00" }),
  // AC-B29：清算期間3か月のフレックス。12月から2月まで
  ...(id === "W09" && {
    flexSettlementMonths: 3,
    flexSettlementStartMonth: "2026-12",
  }),
  // AC-E18：週3日の短時間。年次有給休暇は比例付与になる
  ...(id === "W30" && { weeklyWorkDays: 3 }),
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

// 子の看護等休暇を試せるように、短時間で働く山本さんに対象の子を1人入れる（要件 E-10）。人数だけで、子の情報は持たない
employees.find(({ id }) => id === "E007").childCareCount = 1;

const instant = (date, time) =>
  new Date(`${date}T${time}:00+09:00`).toISOString();
const nextDay = (date) => {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
};

const punches = [];
/** 出勤、休憩、退勤。時刻が出勤より前なら翌日とする */
function shift(employeeId, date, start, end, rest, location = "office") {
  const dateOf = (time) => (time < start ? nextDay(date) : date);
  const add = (kind, time) =>
    punches.push({
      id: `T-${employeeId}-${date}-${kind}`,
      employeeId,
      kind,
      location,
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
  // AC-F30：管理監督者の11月の週40時間を超えた時間が90時間。12月に医師の面接指導を申し出られる（L-42）
  monthlyRecord("E003", "2026-11", 0, 0, 90),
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

// 実際の会社に近づけるための人と勤怠。受け入れ基準の場面（E001 から E011）には触れない
// 番号は E021 から E040。テストで足す人（E012 から E014）とぶつけない
const staff = [
  // 営業
  ["E021", "松本 隆", "営業", "E001", "W05", ["manager"], "2014-04-01"],
  ["E022", "井上 美穂", "営業", "E021", "W01", [], "2019-04-01"],
  ["E023", "木村 拓真", "営業", "E021", "W01", [], "2021-04-01"],
  ["E024", "林 千尋", "営業", "E021", "W03", [], "2020-10-01"],
  ["E025", "斎藤 健太", "営業", "E021", "W08", [], "2023-04-01"],
  ["E026", "清水 彩", "営業", "E021", "W02", [], "2022-06-01"],
  ["E027", "山口 直樹", "営業", "E021", "W01", [], "2018-04-01"],
  ["E028", "森 優子", "営業", "E021", "W01", [], "2025-04-01"],
  // 管理（総務と経理）
  ["E029", "池田 和也", "管理", "E001", "W05", ["manager"], "2012-04-01"],
  ["E030", "橋本 真理子", "管理", "E029", "W01", ["payroll"], "2016-04-01"],
  ["E031", "阿部 修", "管理", "E029", "W01", [], "2019-10-01"],
  ["E032", "石川 葵", "管理", "E029", "W30", [], "2024-04-01"],
  // 店舗（2つ目の店）
  ["E033", "山崎 剛", "店舗", "E001", "W05", ["manager"], "2013-04-01"],
  ["E034", "中島 結衣", "店舗", "E033", "W06", [], "2023-04-01"],
  ["E035", "前田 陽介", "店舗", "E033", "W06", [], "2024-10-01"],
  ["E036", "藤田 舞", "店舗", "E033", "W07", [], "2022-04-01"],
  ["E037", "後藤 涼", "店舗", "E033", "W02", [], "2025-10-01"],
  // 開発
  ["E038", "岡田 智也", "開発", "E003", "W09", [], "2021-04-01"],
  ["E039", "長谷川 香織", "開発", "E003", "W01", [], "2023-10-01"],
  ["E040", "村上 大樹", "開発", "E003", "W04", [], "2019-04-01"],
];
for (const [
  id,
  name,
  department,
  managerId,
  workStyleId,
  roles,
  hireDate,
] of staff) {
  employees.push({
    id,
    name,
    department,
    managerId,
    roles: ["employee", ...roles],
    hireDate,
    workStyleId,
  });
}

// 従業員の画面の項目を、どれかの人で試せるようにする（test-data.md の「機能ごとの試し」）。
// 受け入れ基準の場面（E001 から E011）には触れない。日付は読み込む月に合わせてずれる
const staffDetails = {
  // 代理承認者の期間（AC-D28）：営業の上長に代わって、管理の上長が期間の間だけ承認する
  // 読み込んだ月のどの日でも試せるよう、前の月の終わりから次の月の終わりまでにする。日付は読み込む月に合わせて週の単位でずれるため、
  // 始まりを7日前に、終わりを次の月の末にしておけば、ずれた後も読み込んだ月の全部を覆う（レビューの気づき、#472）
  E021: {
    delegateId: "E029",
    delegatePeriod: { from: "2026-11-24", until: "2027-01-31" },
  },
  // 育児休業（AC-E24）：来月から休む。休業の期間の日は記録なしにならない
  E022: {
    absencePeriods: [
      { kind: "childcare", from: "2027-01-04", until: "2027-06-30" },
    ],
  },
  // 勤務形態の変更（AC-B11）：来月から短時間に変わる
  E023: { workStyleChanges: [{ from: "2027-01-01", workStyleId: "W02" }] },
  // 有期の契約（AC-E39）：今の契約は来月末まで。3回更新しているので、満了の前に予告が要る
  E026: {
    fixedTermContract: {
      since: "2023-06-01",
      until: "2027-01-31",
      renewals: 3,
    },
  },
  // 前もって入れた異動（AC-H21。再来月から管理へ）と、割増賃金の元の1時間あたりの賃金（AC-C31）。金額は架空
  E027: {
    transfer: {
      effectiveDate: "2027-02-01",
      department: "管理",
      managerId: "E029",
    },
    hourlyWage: 2100,
  },
  // 退職の予定（AC-H03）：年度末で退職する。人ごとの休日の曜日（AC-H19）：水曜と日曜に休み、土曜に働く
  E028: {
    retireDate: "2027-03-31",
    holidayWeekdays: { legalHolidayWeekday: 0, scheduledHolidayWeekdays: [3] },
  },
  // 介護休暇の対象の家族（AC-E33）。人数だけで、家族の情報は持たない
  E030: { familyCareCount: 1 },
  // 社会保険に入っていない短時間の人（AC-F36）。週3日（月、水、金）に働き、ほかの曜日は休み
  E032: {
    shortTimeUninsured: true,
    holidayWeekdays: {
      legalHolidayWeekday: 0,
      scheduledHolidayWeekdays: [2, 4, 6],
    },
  },
  // 自動車の運転の業務（AC-F22）：店の配送を受け持つ。運転する車はトラック（AC-F40）
  E035: { driver: true, driverVehicle: "truck" },
  // 18歳未満のアルバイト（AC-F25）：高校生。18歳になる日は来年の夏
  E037: { adultDate: "2027-07-15" },
  // ほかの会社の時間の申告（AC-C37）：管理モデルを使わない副業の人
  E038: {
    otherEmployerHours: [
      { month: "2026-11", minutes: 900 },
      { month: "2026-12", minutes: 600 },
    ],
  },
  // 副業・兼業の管理モデル（AC-H16）：自社が先に契約し、週末にほかの会社でも働く。金額は架空
  E039: {
    secondJob: {
      order: "first",
      ownLimitHours: 30,
      otherLimitHours: 20,
      from: "2026-10-01",
    },
    hourlyWage: 1800,
  },
};
for (const [id, details] of Object.entries(staffDetails)) {
  Object.assign(
    employees.find((e) => e.id === id),
    details,
  );
}

/** 毎回同じ並びになる、0 以上 1 未満の数 */
function seeded(text) {
  let n = [...text].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
  return () => {
    n = (n * 1103515245 + 12345) >>> 0;
    return n / 2 ** 32;
  };
}
const clock = (minutes) =>
  `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

// 休んだ日。承認済みの年次有給休暇で、打刻は入れない
const staffLeaves = [
  ["E023", "2026-12-04", "full"],
  ["E027", "2026-12-11", "full"],
  ["E030", "2026-12-08", "full"],
  ["E039", "2026-12-15", "full"],
  ["E031", "2026-12-18", "full"],
];
const onLeave = (id, date) =>
  staffLeaves.some(([e, d]) => e === id && d === date);
staffLeaves.forEach(([id, date, unit], i) => {
  const managerId = staff.find(([e]) => e === id)[3];
  requests.push({
    ...request(
      `T-R2${String(i + 1).padStart(2, "0")}`,
      id,
      "leave",
      date,
      "私用のため",
      {
        leave: { typeId: "annual", unit },
        requestedAt: instant(addDaysTo(date, -7), "09:00"),
      },
    ),
    status: "approved",
    deciderId: managerId,
    decidedAt: instant(addDaysTo(date, -7), "12:00"),
  });
});

// 申請の種類ごとに、どれかの人で試せるようにする（test-data.md の「機能ごとの試し」）
// 休日出勤（承認済み、土曜の12日に働いた）と、その代休の申請（承認待ち）
requests.push(
  {
    ...request("T-R401", "E027", "holidayWork", "2026-12-12", "展示会の準備", {
      plannedMinutes: 240,
      requestedAt: instant("2026-12-10", "09:00"),
    }),
    status: "approved",
    deciderId: "E021",
    decidedAt: instant("2026-12-10", "12:00"),
  },
  request(
    "T-R402",
    "E027",
    "compensatoryLeave",
    "2026-12-25",
    "12日の休日出勤の代休",
    {
      sourceRequestId: "T-R401",
      requestedAt: instant("2026-12-14", "09:00"),
    },
  ),
  // 振替（承認待ち）：土曜の26日に働き、月曜の28日を休みにする
  request("T-R403", "E023", "holidaySwap", "2026-12-26", "棚卸しのため", {
    swapDate: "2026-12-28",
    requestedAt: instant("2026-12-15", "09:00"),
  }),
  // 在宅勤務と直行直帰（承認待ち）
  request("T-R404", "E028", "remote", "2026-12-21", "資料作りに集中するため", {
    requestedAt: instant("2026-12-16", "09:00"),
  }),
  request(
    "T-R405",
    "E039",
    "direct",
    "2026-12-22",
    "お客さまの会社で打ち合わせ",
    {
      requestedAt: instant("2026-12-19", "09:00"),
    },
  ),
);
shift("E027", "2026-12-12", "10:00", "14:00");

// 平日の打刻。出勤と退勤は人ごとに少しずつずれ、残業は月に十数時間まで
const officeDays = dates("2026-12-01", "2026-12-24").filter(isWeekday);
// 働き方ごとに1か月の勤怠を見せる人（test-data.md の「働き方ごとの試し」）は、下で別に作る
const styleShowcase = ["E021", "E024", "E031", "E040"];
for (const [id, , , , workStyleId] of staff) {
  if (["W06", "W07", "W08"].includes(workStyleId)) continue;
  if (styleShowcase.includes(id)) continue;
  const random = seeded(id);
  // E028 は水曜と日曜に休み、土曜に働く（人ごとの休日の曜日）
  // E032 は月、水、金だけ働く（週3日の短時間）
  const workDays =
    id === "E028"
      ? dates("2026-12-01", "2026-12-24").filter((d) =>
          [1, 2, 4, 5, 6].includes(weekday(d)),
        )
      : id === "E032"
        ? officeDays.filter((d) => [1, 3, 5].includes(weekday(d)))
        : officeDays;
  for (const date of workDays) {
    if (onLeave(id, date)) continue;
    // E030 の12月10日は退勤の打ち忘れ。直す申請が上長の承認を待つ
    if (id === "E030" && date === "2026-12-10") {
      shift(id, date, "08:52", null, lunch);
      continue;
    }
    const r = random();
    if (workStyleId === "W02" || workStyleId === "W30") {
      const start = 9 * 60 + 30 + Math.floor(random() * 3) * 5;
      // 短時間勤務（E026）は、所定6時間を超える日を入れる。9日は所定外だけ、16日は8時間を超えて法定外も付く
      const extra =
        id === "E026" && date === "2026-12-09"
          ? 60
          : id === "E026" && date === "2026-12-16"
            ? 180
            : 0;
      shift(id, date, clock(start), clock(start + 7 * 60 + extra), lunch);
      continue;
    }
    const base =
      workStyleId === "W03" || workStyleId === "W09"
        ? 8 * 60 + 30 + Math.floor(random() * 10) * 10
        : workStyleId === "W04"
          ? 9 * 60 + 30 + Math.floor(random() * 6) * 10
          : 8 * 60 + 40 + Math.floor(random() * 5) * 5;
    const overtime =
      workStyleId === "W05"
        ? 60 + Math.floor(r * 4) * 15
        : r < 0.5
          ? 0
          : r < 0.85
            ? 15 + Math.floor(random() * 3) * 15
            : 60 + Math.floor(random() * 3) * 15;
    shift(id, date, clock(base), clock(base + 9 * 60 + overtime), lunch);
  }
}

// フレックス（E024）：コアタイム11時から15時を守り、始業と終業を日ごとに変える。短い日と長い日がある
{
  const random = seeded("E024-flex");
  for (const date of officeDays) {
    const start = 7 * 60 + 30 + Math.floor(random() * 7) * 30;
    const hours = [6, 7, 7.5, 8, 8, 8.5, 9, 10][Math.floor(random() * 8)];
    const end = Math.max(start + hours * 60 + 60, 15 * 60);
    shift("E024", date, clock(start), clock(end), lunch);
  }
}

// フレックス（E005）の11月：本人が確定した月なので、承認する上長が合計を見られるように打刻を入れる
// 日付は読み込む月に合わせて週の単位でずれる。ずれた後も前の月の初めから打刻があるように、10月の終わりから入れる
{
  const random = seeded("E005-november");
  for (const date of dates("2026-10-26", "2026-11-30").filter(isWeekday)) {
    const start = 8 * 60 + 30 + Math.floor(random() * 5) * 15;
    const hours = [7, 7.5, 8, 8, 8.5, 9][Math.floor(random() * 6)];
    shift("E005", date, clock(start), clock(start + hours * 60 + 60), lunch);
  }
}

// テレワーク（E031）：月、水、金は在宅で打刻する。ほかの日は会社で働く
for (const date of officeDays) {
  if (onLeave("E031", date)) continue;
  const remote = [1, 3, 5].includes(weekday(date));
  shift(
    "E031",
    date,
    remote ? "08:30" : "08:55",
    remote ? "17:30" : "18:05",
    lunch,
    remote ? "remote" : "office",
  );
}

// 裁量労働（E040）：遅く始めて長い日もある。土曜の12日にも少し働く。時間はみなし9時間で数える
{
  const random = seeded("E040-discretionary");
  for (const date of officeDays) {
    const start = 9 * 60 + 30 + Math.floor(random() * 5) * 15;
    const hours = [7, 8, 9, 10, 11][Math.floor(random() * 5)];
    shift("E040", date, clock(start), clock(start + hours * 60 + 60), lunch);
  }
  shift("E040", "2026-12-12", "10:00", "14:00");
}

// 管理監督者（E021）：毎日1時間ほど長く、深夜まで働く日が2日ある。深夜の割増だけが付く
for (const date of officeDays) {
  const late = date === "2026-12-09" || date === "2026-12-17";
  shift("E021", date, "08:45", late ? "23:15" : "19:00", lunch);
}

// 1か月単位の変形（E036）：期間の前に、平日に長い日、短い日、ふつうの日を割り当てる。土日は休み
// 所定の合計は総枠（40時間×31日÷7）の中。10日は長い日を延ばし、8日は短い日に8時間を超えて働く
{
  const plan = { 1: "V1", 2: "V2", 3: "V3", 4: "V1", 5: "V2" };
  const times = {
    V1: ["09:00", "20:00"],
    V2: ["09:00", "15:00"],
    V3: ["09:00", "18:00"],
  };
  for (const date of dates("2026-12-01", "2026-12-31")) {
    const patternId = plan[weekday(date)];
    if (!patternId) continue;
    shiftAssignments.push({
      id: `E036:${date}`,
      employeeId: "E036",
      date,
      patternId,
    });
    if (date > "2026-12-24") continue;
    const [start, end] = times[patternId];
    const actualEnd =
      date === "2026-12-10" ? "21:30" : date === "2026-12-08" ? "19:00" : end;
    shift("E036", date, start, actualEnd, lunch);
  }
}

// 1年単位の変形（E025）：対象期間（12月から3か月）の前に、月と木に長い日、火と金に短い日、水にふつうの日を割り当てる
// 週38時間で、1日10時間と週52時間の上限の中。17日は長い日を延ばして法定外が付く
{
  const plan = { 1: "Y1", 2: "Y2", 3: "Y3", 4: "Y1", 5: "Y2" };
  const times = {
    Y1: ["09:00", "19:00"],
    Y2: ["09:00", "16:00"],
    Y3: ["09:00", "18:00"],
  };
  for (const date of dates("2026-12-01", "2026-12-31")) {
    const patternId = plan[weekday(date)];
    if (!patternId) continue;
    shiftAssignments.push({
      id: `E025:${date}`,
      employeeId: "E025",
      date,
      patternId,
    });
    if (date > "2026-12-24") continue;
    const [start, end] = times[patternId];
    shift("E025", date, start, date === "2026-12-17" ? "20:30" : end, lunch);
  }
}

// 2つ目の店のシフト。早番と遅番を週5日。日曜と、ほかの平日を1日休む
const storeStaff = ["E034", "E035"];
storeStaff.forEach((id, i) => {
  for (const date of dates("2026-12-01", "2026-12-31")) {
    const day = weekday(date);
    if (day === 0 || day === ((i + 2) % 6) + 1) continue;
    const patternId = (day + i) % 2 === 0 ? "P1" : "P2";
    shiftAssignments.push({
      id: `${id}:${date}`,
      employeeId: id,
      date,
      patternId,
    });
    if (date > "2026-12-24") continue;
    if (patternId === "P1") shift(id, date, "06:55", "16:00", lunch);
    else shift(id, date, "12:55", "22:00", ["17:00", "18:00"]);
  }
});

// 上長が承認を待つ申請
requests.push(
  request("T-R301", "E022", "leave", "2026-12-28", "年末の帰省のため", {
    leave: { typeId: "annual", unit: "full" },
    requestedAt: instant("2026-12-14", "09:10"),
  }),
  request("T-R302", "E025", "overtime", "2026-12-16", "見積もりの作成", {
    plannedMinutes: 90,
    requestedAt: instant("2026-12-16", "16:00"),
  }),
  request(
    "T-R303",
    "E030",
    "punchCorrection",
    "2026-12-10",
    "退勤の打刻を忘れた",
    {
      correctedPunch: {
        kind: "clockOut",
        location: "office",
        punchedAt: instant("2026-12-10", "18:05"),
      },
      requestedAt: instant("2026-12-11", "09:00"),
    },
  ),
);

// 前の月までの合計。時間外は月に数時間から20時間ほど
for (const [id, , , , workStyleId] of staff) {
  if (workStyleId === "W05") continue;
  const random = seeded(`${id}-months`);
  for (const month of [
    "2026-04",
    "2026-05",
    "2026-06",
    "2026-07",
    "2026-08",
    "2026-09",
    "2026-10",
    "2026-11",
  ]) {
    monthlyRecords.push(
      monthlyRecord(id, month, 2 + Math.floor(random() * 18), 0),
    );
  }
}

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
