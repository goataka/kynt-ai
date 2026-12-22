import { CloseStage, closeStageLabels } from "./monthly-close";

/**
 * 状況の一覧で数える項目。要件 M-01、受け入れ基準 AC-M01
 * 承認待ちは件数、ほかは当てはまる人の数で数える
 */
export const StatusItemKind = {
  pendingRequests: "pendingRequests",
  pendingCloses: "pendingCloses",
  missingClockOut: "missingClockOut",
  unrecorded: "unrecorded",
  overtimeWarning: "overtimeWarning",
  overtimeExceeded: "overtimeExceeded",
  fiveDaysShort: "fiveDaysShort",
  healthOver80: "healthOver80",
} as const;
export type StatusItemKind =
  (typeof StatusItemKind)[keyof typeof StatusItemKind];

export const statusItemLabels: Readonly<Record<StatusItemKind, string>> = {
  pendingRequests: "承認待ちの申請",
  pendingCloses: "承認待ちの月の確定",
  missingClockOut: "打刻漏れ",
  unrecorded: "記録なし",
  overtimeWarning: "36協定の予告",
  overtimeExceeded: "36協定の上限超過",
  fiveDaysShort: "年5日の不足",
  healthOver80: "月80時間超（週40時間を超えた時間）",
};

/** 1人の状況。集計の元になる */
export type PersonStatus = Readonly<{
  employeeId: string;
  name: string;
  department: string;
  /** 承認待ちの申請の件数 */
  pendingRequests: number;
  /** 承認待ちの月の確定の件数。承認のタブの件数は、申請と月の確定を足したもの。不具合 D-009 */
  pendingCloses: number;
  /** その月の打刻漏れの日数 */
  missingClockOutDays: number;
  /** その月の、出勤日に打刻も休暇も無いまま過ぎた日数。D-025 */
  unrecordedDays: number;
  overtimeWarning: boolean;
  overtimeExceeded: boolean;
  /** 年5日の予告の時期に入ったか、期限を過ぎて5日に足りない */
  fiveDaysShort: boolean;
  healthOver80: boolean;
  closeStage: CloseStage;
  workingMinutes: number;
  legalOvertimeMinutes: number;
  /** その月の、勤務先（出勤の打刻の場所の名前）ごとの出勤日数と実労働。要件 M-03、AC-M06 */
  places: readonly PlaceDays[];
}>;

export type PlaceDays = Readonly<{
  place: string;
  days: number;
  actualMinutes: number;
}>;

/** 勤務先ごとの時間。人数は、その勤務先で1日でも働いた人の数 */
export type PlaceHours = Readonly<{
  place: string;
  people: number;
  days: number;
  actualMinutes: number;
}>;

/** 出勤の打刻に場所の名前が無い日の、勤務先の欄の名前 */
export const unnamedPlace = "場所の名前なし";

export type PersonRef = Readonly<{ employeeId: string; name: string }>;

export type StatusItem = Readonly<{
  kind: StatusItemKind;
  label: string;
  count: number;
  people: readonly PersonRef[];
}>;

export type StageCount = Readonly<{
  stage: CloseStage;
  label: string;
  people: readonly PersonRef[];
}>;

export type DepartmentHours = Readonly<{
  department: string;
  people: number;
  workingMinutes: number;
  legalOvertimeMinutes: number;
  /** 1人あたり。1分未満は切り捨てる */
  averageWorkingMinutes: number;
  averageLegalOvertimeMinutes: number;
}>;

export type StatusSummary = Readonly<{
  items: readonly StatusItem[];
  stages: readonly StageCount[];
  departments: readonly DepartmentHours[];
  /** 勤務先ごとの時間。場所の名前のある日が無ければ空。要件 M-03、AC-M06 */
  places: readonly PlaceHours[];
}>;

const refOf = (p: PersonStatus): PersonRef => ({
  employeeId: p.employeeId,
  name: p.name,
});

const matches: Readonly<Record<StatusItemKind, (p: PersonStatus) => boolean>> =
  {
    pendingRequests: (p) => p.pendingRequests > 0,
    pendingCloses: (p) => p.pendingCloses > 0,
    // 打刻漏れ（出勤の後の退勤が無い）と記録なし（出勤日に打刻も休暇も無い）は、本人に頼むことが違うので分けて数える。要件 M-04、AC-M07
    missingClockOut: (p) => p.missingClockOutDays > 0,
    unrecorded: (p) => p.unrecordedDays > 0,
    overtimeWarning: (p) => p.overtimeWarning,
    overtimeExceeded: (p) => p.overtimeExceeded,
    fiveDaysShort: (p) => p.fiveDaysShort,
    healthOver80: (p) => p.healthOver80,
  };

/** 件数で数える項目。承認待ちの申請と月の確定。ほかは当てはまる人の数 */
export function isCountedByCase(
  kind: StatusItemKind,
): kind is "pendingRequests" | "pendingCloses" {
  return (
    kind === StatusItemKind.pendingRequests ||
    kind === StatusItemKind.pendingCloses
  );
}

/** 人ごとの状況を、項目ごとの件数、締めの段階ごとの人、所属ごとの時間にまとめる。AC-M01、AC-M03 */
export function summarizeStatus(
  people: readonly PersonStatus[],
): StatusSummary {
  const items = Object.values(StatusItemKind).map((kind): StatusItem => {
    const hit = people.filter(matches[kind]);
    return {
      kind,
      label: statusItemLabels[kind],
      count: isCountedByCase(kind)
        ? hit.reduce((sum, p) => sum + p[kind], 0)
        : hit.length,
      people: hit.map(refOf),
    };
  });
  const stages = Object.values(CloseStage).map((stage): StageCount => ({
    stage,
    label: closeStageLabels[stage],
    people: people.filter((p) => p.closeStage === stage).map(refOf),
  }));
  const departmentNames = [...new Set(people.map((p) => p.department))].sort(
    (a, b) => a.localeCompare(b, "ja"),
  );
  const departments = departmentNames.map((department): DepartmentHours => {
    const members = people.filter((p) => p.department === department);
    const workingMinutes = members.reduce((s, p) => s + p.workingMinutes, 0);
    const legalOvertimeMinutes = members.reduce(
      (s, p) => s + p.legalOvertimeMinutes,
      0,
    );
    return {
      department,
      people: members.length,
      workingMinutes,
      legalOvertimeMinutes,
      averageWorkingMinutes: Math.floor(workingMinutes / members.length),
      averageLegalOvertimeMinutes: Math.floor(
        legalOvertimeMinutes / members.length,
      ),
    };
  });
  const placeNames = [
    ...new Set(people.flatMap((p) => p.places.map(({ place }) => place))),
  ].sort((a, b) =>
    a === unnamedPlace ? 1 : b === unnamedPlace ? -1 : a.localeCompare(b, "ja"),
  );
  const places = placeNames.every((name) => name === unnamedPlace)
    ? []
    : placeNames.map((place): PlaceHours => {
        const rows = people.flatMap((p) =>
          p.places.filter((row) => row.place === place),
        );
        return {
          place,
          people: rows.length,
          days: rows.reduce((s, row) => s + row.days, 0),
          actualMinutes: rows.reduce((s, row) => s + row.actualMinutes, 0),
        };
      });
  return { items, stages, departments, places };
}
