import {
  defaultShiftPatterns,
  defaultWorkStyles,
  minimumBreakMinutesFor,
  patternScheduledMinutesOf,
  weeklyScheduledMinutesOf,
  weeklyWorkDaysOf,
  workStyleProblemsOf,
  type WorkStyle,
} from "./work-style";

/** 確かめの結果の文だけ。項目は「誤りのある欄」の describe で確かめる */
const messagesOf = (style: WorkStyle) =>
  workStyleProblemsOf(style).map(({ message }) => message);

const fixed: WorkStyle = {
  id: "W10",
  name: "早番",
  kind: "fixed",
  scheduledMinutes: 450,
  deemedMinutes: 0,
  startTime: "08:00",
  endTime: "16:30",
  breakMinutes: 60,
};

describe("L-14 週の所定労働日数", () => {
  it("AC-E18 週の所定労働日数の無い前の版の勤務形態は週5日として読む", () => {
    expect(weeklyWorkDaysOf(fixed)).toBe(5);
    expect(weeklyScheduledMinutesOf(fixed)).toBe(450 * 5);
  });

  it.each([0, 8, 2.5])(
    "AC-E18 勤務形態の週の日数が%sなら登録しない",
    (weeklyWorkDays) => {
      expect(messagesOf({ ...fixed, weeklyWorkDays })).toContain(
        "週の所定労働日数は1日から7日までにしてください。",
      );
    },
  );

  it("週3日なら週の所定労働時間は1日の所定の3倍", () => {
    const style = { ...fixed, weeklyWorkDays: 3 };
    expect(messagesOf(style)).toEqual([]);
    expect(weeklyScheduledMinutesOf(style)).toBe(450 * 3);
  });
});

describe("勤務形態の確かめ", () => {
  it("AC-B01 B-01 よく使う勤務形態は、どれも確かめを通る", () => {
    defaultWorkStyles.forEach((style) => expect(messagesOf(style)).toEqual([]));
  });

  it("AC-B02 B-01 始業から終業までから休憩を引くと、所定労働時間と合う", () => {
    expect(messagesOf(fixed)).toEqual([]);
    expect(messagesOf({ ...fixed, scheduledMinutes: 420 }).join()).toContain(
      "合いません",
    );
  });

  it("AC-B03 L-01 1日の所定労働時間は8時間まで", () => {
    expect(
      messagesOf({
        ...fixed,
        scheduledMinutes: 540,
        startTime: undefined,
        endTime: undefined,
      }).join(),
    ).toContain("第32条");
  });

  it.each([
    [360, 0],
    [361, 45],
    [480, 45],
    [481, 60],
  ])("L-02 %i分働く日の休憩の下限は%i分", (work, minimum) => {
    expect(minimumBreakMinutesFor(work)).toBe(minimum);
  });

  it("AC-B04 L-02 6時間を超える日に休憩が45分より短いと登録しない", () => {
    expect(
      messagesOf({
        ...fixed,
        scheduledMinutes: 450,
        endTime: "15:50",
        breakMinutes: 20,
      }).join(),
    ).toContain("第34条");
  });

  it("AC-B07 B-04 裁量労働はみなし時間が要る", () => {
    expect(
      messagesOf({
        ...fixed,
        kind: "discretionary",
        deemedMinutes: 0,
      }).join(),
    ).toContain("みなし");
  });

  it("始業と終業は両方を入れる", () => {
    expect(messagesOf({ ...fixed, endTime: undefined }).join()).toContain(
      "両方",
    );
  });
  it("AC-B07 B-04 裁量労働のみなし時間は24時間まで", () => {
    expect(
      messagesOf({
        ...fixed,
        kind: "discretionary",
        deemedMinutes: 24 * 60 + 1,
      }),
    ).not.toEqual([]);
  });
});

describe("勤務形態の確かめ（受け入れ確認2の補強）", () => {
  const dayShift: WorkStyle = {
    id: "W10",
    name: "日勤",
    kind: "fixed",
    scheduledMinutes: 480,
    deemedMinutes: 0,
    startTime: "09:00",
    endTime: "18:00",
    breakMinutes: 60,
  };

  it("AC-B02 B-01 始業9:00、終業18:00、休憩60分、所定7時間は、始業から終業までから休憩を引いた8時間と合わないことを出す", () => {
    expect(messagesOf(dayShift)).toEqual([]);
    expect(messagesOf({ ...dayShift, scheduledMinutes: 420 })).toContain(
      "始業から終業までから休憩を引いた480分が、所定労働時間の420分と合いません。",
    );
  });

  it.each(["fixed", "shift", "flex", "discretionary", "manager"] as const)(
    "AC-B03 L-01 B-06 %s でも、所定8時間は登録でき、8時間1分は1日8時間までであることを出して登録しない",
    (kind) => {
      const style: WorkStyle = {
        id: "W10",
        name: "試し",
        kind,
        scheduledMinutes: 480,
        deemedMinutes: kind === "discretionary" ? 480 : 0,
      };
      expect(messagesOf(style)).toEqual([]);
      expect(messagesOf({ ...style, scheduledMinutes: 481 })).toContain(
        "1日の所定労働時間は1分から8時間までにしてください（労働基準法第32条）。",
      );
    },
  );

  it("AC-B04 L-02 始業9:00、終業16:30、休憩30分、所定7時間は、6時間を超える日は休憩45分以上が要ることを出す", () => {
    expect(
      messagesOf({
        ...dayShift,
        scheduledMinutes: 420,
        endTime: "16:30",
        breakMinutes: 30,
      }),
    ).toEqual([
      "420分働く日は、休憩を45分以上にしてください（労働基準法第34条）。",
    ]);
  });

  it.each([
    [0, false],
    [1, true],
    [24 * 60, true],
    [24 * 60 + 1, false],
  ])(
    "AC-B07 B-04 裁量労働のみなし時間が%i分の時、登録できるか（%s）",
    (deemedMinutes, valid) => {
      expect(
        messagesOf({
          id: "W10",
          name: "裁量",
          kind: "discretionary",
          scheduledMinutes: 480,
          deemedMinutes,
        }).length === 0,
      ).toBe(valid);
    },
  );
});

const shift: WorkStyle = {
  id: "W20",
  name: "交替",
  kind: "shift",
  scheduledMinutes: 480,
  deemedMinutes: 0,
  patterns: defaultShiftPatterns,
};

describe("シフトの勤務パターンの確かめ", () => {
  it("AC-B05 B-02 早番、遅番、夜勤のパターンは確かめを通る", () => {
    expect(messagesOf(shift)).toEqual([]);
  });

  it("AC-B05 終業が始業より前のパターンは、翌日の終業とする", () => {
    const night = defaultShiftPatterns.find(({ name }) => name === "夜勤");
    expect(night && patternScheduledMinutesOf(night)).toBe(480);
  });

  it("AC-B05 L-01 パターンの所定労働時間は8時間まで", () => {
    expect(
      messagesOf({
        ...shift,
        patterns: [
          {
            id: "P1",
            name: "長い日",
            startTime: "08:00",
            endTime: "18:00",
            breakMinutes: 60,
          },
        ],
      }).join(),
    ).toContain("第32条");
  });

  it("AC-B05 L-02 パターンの休憩が第34条の下限より短いと登録しない", () => {
    expect(
      messagesOf({
        ...shift,
        patterns: [
          {
            id: "P1",
            name: "短い休憩",
            startTime: "09:00",
            endTime: "16:30",
            breakMinutes: 30,
          },
        ],
      }).join(),
    ).toContain("第34条");
  });

  it("AC-B05 パターンの名前は空にできず、同じ名前は2つ作れない", () => {
    const [first] = defaultShiftPatterns;
    if (!first) throw new Error("パターンがありません");
    expect(
      messagesOf({
        ...shift,
        patterns: [{ ...first, name: "" }],
      }),
    ).not.toEqual([]);
    expect(
      messagesOf({
        ...shift,
        patterns: [first, { ...first, id: "P9" }],
      }),
    ).not.toEqual([]);
  });

  it("AC-B05 勤務パターンはシフトの勤務形態だけが持てる", () => {
    expect(
      messagesOf({ ...fixed, patterns: defaultShiftPatterns }),
    ).not.toEqual([]);
  });
});

const flex: WorkStyle = {
  id: "W21",
  name: "フレックス",
  kind: "flex",
  scheduledMinutes: 480,
  deemedMinutes: 0,
};

describe("フレックスのコアタイムの確かめ", () => {
  it("AC-B06 B-03 コアタイム10:00から15:00でも、コアタイムなしでも登録できる", () => {
    expect(
      messagesOf({
        ...flex,
        coreStartTime: "10:00",
        coreEndTime: "15:00",
      }),
    ).toEqual([]);
    expect(messagesOf(flex)).toEqual([]);
  });

  it("AC-B06 コアタイムは開始と終了の両方を入れ、終了は開始より後にする", () => {
    expect(messagesOf({ ...flex, coreStartTime: "10:00" })).not.toEqual([]);
    expect(
      messagesOf({
        ...flex,
        coreStartTime: "15:00",
        coreEndTime: "10:00",
      }),
    ).not.toEqual([]);
  });

  it("AC-B06 コアタイムはフレックスの勤務形態だけが持てる", () => {
    expect(
      messagesOf({
        ...fixed,
        coreStartTime: "10:00",
        coreEndTime: "15:00",
      }),
    ).not.toEqual([]);
  });
});

describe("誤りのある欄（使いやすさの見直し2）", () => {
  const fieldsOf = (style: WorkStyle) =>
    workStyleProblemsOf(style).flatMap(({ fields }) => fields);

  it("AC-K11 複数の欄の問題は、問題ごとに関わる欄を全て返す", () => {
    expect(
      workStyleProblemsOf({ ...fixed, name: " ", weeklyWorkDays: 0 }),
    ).toEqual([
      { message: "名前を入れてください。", fields: ["name"] },
      {
        message: "週の所定労働日数は1日から7日までにしてください。",
        fields: ["weeklyWorkDays"],
      },
    ]);
  });

  it("AC-K11 始業から終業までが所定と合わない時は、始業、終業、休憩、所定の欄を返す", () => {
    expect(fieldsOf({ ...fixed, scheduledMinutes: 420 })).toEqual([
      "startTime",
      "endTime",
      "breakMinutes",
      "scheduledMinutes",
    ]);
  });

  it("AC-K11 始業と終業の片方だけの時は、入れていない方の欄を返す", () => {
    expect(fieldsOf({ ...fixed, endTime: undefined })).toEqual(["endTime"]);
  });

  it("AC-K11 L-02 勤務パターンの休憩が短い時は、そのパターンの休憩の欄を返す", () => {
    const shift: WorkStyle = {
      ...fixed,
      kind: "shift",
      startTime: undefined,
      endTime: undefined,
      patterns: [
        {
          id: "P1",
          name: "早番",
          startTime: "07:00",
          endTime: "15:00",
          breakMinutes: 30,
        },
        {
          id: "P2",
          name: "早番",
          startTime: "13:00",
          endTime: "22:00",
          breakMinutes: 60,
        },
      ],
      scheduledMinutes: 480,
    };
    expect(fieldsOf(shift)).toEqual([
      "patterns.P1.name",
      "patterns.P2.name",
      "patterns.P1.breakMinutes",
    ]);
  });

  it("AC-K11 コアタイムの片方だけの時は、入れていない方の欄を返す", () => {
    expect(fieldsOf({ ...flex, coreStartTime: "10:00" })).toEqual([
      "coreEndTime",
    ]);
  });
});
