#!/usr/bin/env bash
# 確認用の版（/preview/）を作る。NF-13
# .github/workflows/deploy.yml の build-preview から呼ぶ。動かしたブランチのこのファイルを、版を取り出す前に写して使う
# 使い方：
#   build-preview.sh checkout <SHA>                     … main の first-parent の履歴にある版かを確かめて取り出す
#   build-preview.sh build <SHA> <出す先> <道具の場所>  … 取り出して、テストし、確認用として作り、確かめて出す先に置く
# 道具の場所には、動かしたブランチの check-preview-build.mjs と check-security.mjs を写しておく
set -euo pipefail

fail() {
  echo "::error::$1"
  exit 1
}

checkout() {
  local sha="$1"
  if [[ ! "$sha" =~ ^[0-9a-f]{40}$ ]]; then
    fail "確認用の版は、40文字のコミットのSHA（小文字）で渡す"
  fi
  # pipefail の下で grep -q が先に終わると rev-list が SIGPIPE で失敗するため、履歴を変数に入れてから探す
  local history
  history="$(git rev-list --first-parent origin/main)"
  if ! grep -Fqx "$sha" <<< "$history"; then
    fail "$sha は main の first-parent の履歴に無い。確認用には main の版だけを出す"
  fi
  git checkout -q --force --detach "$sha"
  git clean -ffdxq
}

build() {
  local sha="$1" out="$2" tools="$3"
  checkout "$sha"
  pnpm install --frozen-lockfile
  pnpm test
  KYNT_SITE=preview GITHUB_SHA="$sha" pnpm build
  # 確認用として作られていない版（この仕組みの前の版など）は出さない
  node "$tools/check-preview-build.mjs" dist
  node "$tools/check-security.mjs" dist dist
  echo "$sha" > dist/version.txt
  rm -rf "$out"
  mkdir -p "$(dirname "$out")"
  mv dist "$out"
}

case "${1:-}" in
  checkout)
    checkout "$2"
    ;;
  build)
    build "$2" "$3" "$4"
    ;;
  *)
    fail "使い方：build-preview.sh checkout <SHA> | build <SHA> <出す先> <道具の場所>"
    ;;
esac
