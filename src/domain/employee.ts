import type { FixedTermContract } from "./fixed-term-contract";
import type { OtherEmployerHours } from "./other-employer-hours";
import type { AbsencePeriod } from "./absence";
import type { DatePeriod } from "./date-period";
import type { HolidayWeekdays } from "./calendar";
import type { AttendanceRate } from "./leave";
import type { Role } from "./role";

export type EmployeeId = string;

/** 前もって入れた異動。要件 H-06 */
export type ScheduledTransfer = Readonly<{
  /** 適用日。YYYY-MM-DD */
  effectiveDate: string;
  department: string;
  managerId: EmployeeId | undefined;
}>;

export type Employee = Readonly<{
  id: EmployeeId;
  name: string;
  department: string;
  managerId: EmployeeId | undefined;
  /** 上長が不在の時に代わりに承認する人。上長ごとに1人（業務要件の回答、0045） */
  delegateId: EmployeeId | undefined;
  /**
   * 代理承認者が承認できる期間。上長の不在の間だけ代わりに承認させ、期間が過ぎたら自動で外す。無い時はいつでも承認できる（AC-D02）
   * 要件 D-14、受け入れ基準 AC-D28
   */
  delegatePeriod?: DatePeriod | undefined;
  /**
   * 前もって入れた異動。適用日から、所属と上長が新しい方になる。適用日の前は今の所属と上長のまま
   * 読む時は employeeOn で、その日の所属と上長にする。要件 H-06、受け入れ基準 AC-H21
   */
  transfer?: ScheduledTransfer | undefined;
  roles: readonly Role[];
  hireDate: string;
  /** 退職日。この日の翌日からログインできない。要件 H-01 */
  retireDate?: string | undefined;
  /**
   * 18歳になる日（18歳の誕生日）。18歳未満の人の時間外、休日、深夜の制限に使う。要件 F-08
   * 生年月日の代わりにこの日だけを持ち、18歳以上の人は空にする
   */
  adultDate?: string | undefined;
  /** 今の勤務形態。workStyleChanges が無い時や、最初の変更の前に使う */
  workStyleId: string;
  /**
   * 勤務形態の変更を、適用日つきで残す。要件 B-09
   * 適用日は締めの期間の初日に限る。1つの期間の中では勤務形態を変えない（AC-B11）
   */
  workStyleChanges?: readonly WorkStyleChange[] | undefined;
  /** 副業や兼業。管理モデルで通算する。無い時は副業なし。要件 C-09 */
  secondJob?: SecondJob | undefined;
  /**
   * 社会保険（健康保険と厚生年金保険）に入っていない短時間の人。実際の労働時間が2か月続けて週20時間以上になると、
   * 人事・労務と本人に加入の見込みを知らせる。要件 F-16、AC-F36、L-60
   */
  shortTimeUninsured?: boolean | undefined;
  /**
   * 副業や兼業の相手の会社で、通算して時間外と休日労働になった時間の、月ごとの申告。
   * 休日労働を含む月100時間未満と、2から6か月の平均80時間以内に足す。要件 C-11、AC-C37、L-56
   */
  otherEmployerHours?: readonly OtherEmployerHours[] | undefined;
  /** 有期の労働契約。無い時は期間の定めのない契約。要件 E-14、AC-E39、L-62 */
  fixedTermContract?: FixedTermContract | undefined;
  /** 自動車の運転の業務に就く。36協定の特別条項の年の上限を960時間で見る。要件 F-09、L-52 */
  driver?: boolean | undefined;
  /**
   * 運転する車の種類。改善基準告示は車の種類で拘束時間などの基準が違う。
   * 勤務表で拘束時間と休息期間を見るのはトラックだけ。バスとタクシーはまだ見ない。要件 F-17、AC-F41、L-52
   */
  driverVehicle?: DriverVehicle | undefined;
  /**
   * 建設の事業で、災害の復旧と復興の業務に就いた期間。締めの期間がこの期間と1日でも重なる月は、
   * 休日労働を含む月100時間未満と、2から6か月の平均80時間以内を当てはめない。要件 F-14、AC-F34、L-53（労働基準法第139条）
   */
  disasterRecoveryPeriods?: readonly DatePeriod[] | undefined;
  /** 人ごとの休日の曜日。無い時は会社の暦の曜日。拠点や職種で休みの曜日が違う人のため。要件 F-11、AC-H19 */
  holidayWeekdays?: HolidayWeekdays | undefined;
  /** 人事・労務が入れた、基準日ごとの出勤率。要件 E-11 */
  attendanceRates?: readonly AttendanceRate[] | undefined;
  /**
   * 割増賃金の元になる1時間あたりの賃金（円）。人事・労務が入れる。要件 C-06
   * 公開の実証版では架空の値だけを入れる。CSVには入れない
   */
  hourlyWage?: number | undefined;
  /**
   * 子の看護等休暇の対象になる子（小学校3年生の修了まで）の人数。人事・労務が入れる。要件 E-10
   * 子の年齢や名前は持たず、人数だけを持つ。無い時は0人
   */
  childCareCount?: number | undefined;
  /** 介護休暇の対象になる、要介護状態の家族の人数。人事・労務が入れる。要件 E-10 */
  familyCareCount?: number | undefined;
  /** 育児休業、介護休業、休職などの期間。この期間の出勤日は記録なしにせず、打刻もできない。要件 E-09、AC-E24、AC-E25 */
  absencePeriods?: readonly AbsencePeriod[] | undefined;
}>;

/** 副業や兼業の相手との、契約の先後。管理モデルでは、先か後かで法定外の数え方が変わる */
export const SecondJobOrder = {
  /** 自社が先に契約した（使用者A）。自社の法定外だけを法定外とする */
  first: "first",
  /** 自社が後から契約した（使用者B）。自社の労働時間をすべて法定外とする */
  later: "later",
} as const;
export type SecondJobOrder =
  (typeof SecondJobOrder)[keyof typeof SecondJobOrder];

/**
 * 副業や兼業の管理モデル。上限は月の時間
 * 先の会社は法定外と休日労働の上限、後の会社は労働時間全体の上限を決め、合計を80時間以内にする
 * 根拠：労働基準法第38条第1項、厚生労働省「副業・兼業の場合における簡便な労働時間管理のポイント」。L-56
 */
export type SecondJob = Readonly<{
  order: SecondJobOrder;
  /** 自社の月の上限（時間）。先なら法定外と休日労働、後なら労働時間全体 */
  ownLimitHours: number;
  /** 相手の会社の月の上限（時間）。本人を通して知らせてもらう */
  otherLimitHours: number;
  /** 副業を始めた日。締めの期間がこの日以後と重なる月に当てはめる。AC-H17 */
  from: string;
  /** 副業を終えた日。締めの期間がこの日以前と重なる月まで。無い時は終わりなし */
  until?: string | undefined;
}>;

/**
 * その月（締めの期間）に副業・兼業の設定を当てはめるか。期間が開始日から終了日と1日でも重なる月に、月の全体で当てはめる
 * 期間の途中で始まる月と終わる月も、後の会社なら月の全体を法定外として数える。割増を多めに払う側に倒す（AC-H17）
 * 締めた月の計算が後から変わらないように、変更はこの関数で比べる
 */
export function secondJobIn(
  employee: Employee,
  period: Readonly<{ first: string; last: string }>,
): SecondJob | undefined {
  const job = employee.secondJob;
  if (job === undefined) return undefined;
  if (period.last < job.from) return undefined;
  if (job.until !== undefined && job.until < period.first) return undefined;
  return job;
}

/** 管理モデルで、2つの会社の上限の合計にできる時間。毎月同じ上限なので、複数月の平均80時間以内と同じになる */
export const secondJobLimitSumHours = 80;

/** 副業の上限の合計が80時間以内か。単月100時間未満と複数月平均80時間以内を、毎月同じ上限で満たす */
export const isSecondJobWithinLimit = (job: SecondJob) =>
  job.ownLimitHours >= 0 &&
  job.otherLimitHours >= 0 &&
  job.ownLimitHours + job.otherLimitHours <= secondJobLimitSumHours;

export type WorkStyleChange = Readonly<{ from: string; workStyleId: string }>;

/** その日に使う勤務形態。適用日がその日以前で、いちばん新しい変更を使う */
export function workStyleIdOn(employee: Employee, date: string) {
  const applied = (employee.workStyleChanges ?? [])
    .filter(({ from }) => from <= date)
    .toSorted((a, b) => a.from.localeCompare(b.from))
    .at(-1);
  return applied?.workStyleId ?? employee.workStyleId;
}

/** その日に在籍しているか。入社日から退職日まで */
export function isEmployedOn(employee: Employee, date: string) {
  return (
    employee.hireDate <= date &&
    (employee.retireDate === undefined || date <= employee.retireDate)
  );
}

/** 退職日を過ぎているか。退職日の翌日から true。要件 H-01、受け入れ基準 AC-H03 */
export function hasRetiredBy(employee: Employee, date: string) {
  return employee.retireDate !== undefined && employee.retireDate < date;
}

/** 期間の中に、1日でも在籍している日があるか。両端の日を含む */
export function isEmployedDuring(
  employee: Employee,
  period: Readonly<{ first: string; last: string }>,
) {
  return (
    isEmployedOn(employee, period.first) ||
    isEmployedOn(employee, period.last) ||
    (period.first <= employee.hireDate && employee.hireDate <= period.last)
  );
}

/**
 * その日の所属と上長にした従業員。異動の適用日からは、異動の後の所属と上長にする。要件 H-06、AC-H21
 * 承認する人、状況の一覧、給与向けのCSVの所属は、これで決める
 */
export function employeeOn(employee: Employee, date: string): Employee {
  const { transfer } = employee;
  if (transfer === undefined || date < transfer.effectiveDate) return employee;
  return {
    ...employee,
    department: transfer.department,
    managerId: transfer.managerId,
  };
}

export const employeesOn = (employees: readonly Employee[], date: string) =>
  employees.map((employee) => employeeOn(employee, date));

/** 運転する車の種類。truck はトラック、bus はバス、taxi はタクシーとハイヤー */
export type DriverVehicle = "truck" | "bus" | "taxi";

export const driverVehicleLabels: Record<DriverVehicle, string> = {
  truck: "トラック",
  bus: "バス",
  taxi: "タクシー（ハイヤーを含む）",
};
