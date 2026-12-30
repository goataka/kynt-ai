// ワークフローの誤りを、公式の actionlint で見つける
// 使い方：node scripts/actionlint.mjs [ワークフローのファイル…]（無ければ .github/workflows の全部）
// 公式のリリースを1度だけ取り、台帳（docs/parts/ledger.json）の sha256 と同じ時だけ動かす。npm の部品（@tktco/node-actionlint）は、
// npm に公式のリポジトリが書かれておらず、使ってよい部品の基準8を満たさないため、2026-12-30 に替えた
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { execMaxBuffer } from "./exec-buffer.mjs";

/** 台帳の sha256 と同じ中身か。違えば止める */
export function verified(bytes, sha256) {
  const actual = createHash("sha256").update(bytes).digest("hex");
  if (actual !== sha256)
    throw new Error(
      `actionlint の中身が台帳と違います（台帳 ${sha256}、取ったもの ${actual}）`,
    );
  return bytes;
}

/** actionlint に渡す引数。前の部品と同じ範囲を見るため、機械に入っている shellcheck と pyflakes は呼ばない */
export const argsOf = (files, root) => [
  "-shellcheck=",
  "-pyflakes=",
  ...files.map((f) => relative(root, f) || f),
];

async function install(tool, dir) {
  const bin = join(dir, "actionlint");
  if (existsSync(bin)) return bin;
  const response = await fetch(tool.url);
  if (!response.ok)
    throw new Error(`actionlint を取れません（HTTP ${response.status}）`);
  const bytes = verified(
    Buffer.from(await response.arrayBuffer()),
    tool.sha256,
  );
  mkdirSync(dir, { recursive: true });
  // 途中で止まった時に、壊れたものを次に使わないよう、できてから置く
  const work = mkdtempSync(join(dir, "work-"));
  writeFileSync(join(work, "actionlint.tar.gz"), bytes);
  execFileSync(
    "tar",
    ["-xzf", join(work, "actionlint.tar.gz"), "-C", work, "actionlint"],
    { maxBuffer: execMaxBuffer },
  );
  renameSync(join(work, "actionlint"), bin);
  return bin;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.platform !== "linux" || process.arch !== "x64") {
    // CI の機械の種類が替わった時に、黙って見なくなるのを防ぐ
    if (process.env.CI) {
      console.error(
        "この機械の actionlint は台帳に無いので、確かめられません。台帳に足してください",
      );
      process.exit(1);
    }
    console.log(
      "この機械の actionlint は台帳に無いので、動かしていません。CI（Linux）で確かめます",
    );
    process.exit(0);
  }
  const tool = JSON.parse(
    readFileSync("docs/parts/ledger.json", "utf8"),
  ).binaries.find((b) => b.name === "actionlint");
  const bin = await install(
    tool,
    join("node_modules", ".cache", `actionlint-${tool.sha256.slice(0, 12)}`),
  );
  const { status } = spawnSync(
    bin,
    argsOf(process.argv.slice(2), process.cwd()),
    { stdio: "inherit" },
  );
  process.exit(status ?? 1);
}
