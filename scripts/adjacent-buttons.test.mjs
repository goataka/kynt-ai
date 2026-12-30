import { readdirSync, readFileSync } from "node:fs";
import { looseButtons, rowClasses } from "./adjacent-buttons.mjs";

const loose = (jsx) => looseButtons("a.tsx", `const a = (${jsx});`);

describe("並んだボタンの見つけ方（AC-K98、D-087）", () => {
  it("続けて置いたボタンは、押した後や条件で出るものも、くり返しで出るものも見つける", () => {
    for (const jsx of [
      "<div role='alert'><button>進める</button><button>やめる</button></div>",
      "<li>{a ? <p /> : <><button>承認</button>{/* 注 */}<button>差し戻す</button></>}</li>",
      "<section><button>印刷</button>{open && (<button>確定</button>)}</section>",
      "<form><button>足す</button><CancelButton /></form>",
      "<section>{months.map((m) => (<button>{m}</button>))}</section>",
    ])
      expect(loose(jsx), jsx).toHaveLength(1);
  });

  it("並びの部品の中と、間に文や欄のあるボタンは見つけない", () => {
    for (const jsx of [
      '<div className="buttons no-print"><button>進める</button><button>やめる</button></div>',
      '<div className="buttons">{a && <><button>進める</button><button>やめる</button></>}</div>',
      "<section><button>書き出す</button><h3>戻す</h3><button>置き換える</button></section>",
      "<td>{a && <button>締める</button>}{b && <><label /><button>解除</button></>}</td>",
      "<ul>{days.map((d) => (<li><button>{d}</button></li>))}</ul>",
    ])
      expect(loose(jsx), jsx).toEqual([]);
  });

  it("並びの部品の中に入れ子にした要素は、その要素で見る", () => {
    expect(
      loose(
        '<div className="buttons"><p><button>あ</button><button>い</button></p></div>',
      ),
    ).toHaveLength(1);
  });
});

it("AC-K98 画面のコードで、続けて置いたボタンは、すべて並びの部品に入っている", () => {
  const files = readdirSync("src/ui").filter(
    (file) => file.endsWith(".tsx") && !file.includes(".test."),
  );
  expect(files.length).toBeGreaterThan(20);
  expect(
    files.flatMap((file) =>
      looseButtons(file, readFileSync(`src/ui/${file}`, "utf8")).map(
        (line) => `src/ui/${file}:${line}`,
      ),
    ),
  ).toEqual([]);
});

it("並びの部品は、どれも見た目の決まり（styles.css）で間を空けている", () => {
  const css = readFileSync("src/ui/styles.css", "utf8");
  for (const name of rowClasses)
    expect(css, name).toMatch(new RegExp(`\\.${name} \\{[^}]*\\n\\s+gap: `));
});
