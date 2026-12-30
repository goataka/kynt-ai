// 画面の幅などで変える決まり（@media）が、後にある同じ選び方の決まりに負けて効かない所を見つける（D-090）
// CSS は、同じ強さなら後に書いた方が勝つ。@media の中でも強さは変わらないので、基本の決まりより前に置くと、書いても効かない

/** 書いた順に、{ media, selector, declarations } を返す。@media のほかの @ の決まりは読まない */
export function rulesOf(css) {
  const text = css.replaceAll(/\/\*[\s\S]*?\*\//g, (comment) =>
    comment.replaceAll(/[^\n]/g, " "),
  );
  const rules = [];
  const read = (from, to, media) => {
    let start = from;
    for (let i = from; i < to; i += 1) {
      if (text[i] === ";") start = i + 1;
      if (text[i] !== "{") continue;
      let depth = 1;
      let end = i + 1;
      while (depth > 0 && end < to) {
        if (text[end] === "{") depth += 1;
        if (text[end] === "}") depth -= 1;
        end += 1;
      }
      const head = text.slice(start, i).trim().replaceAll(/\s+/g, " ");
      if (head.startsWith("@media")) read(i + 1, end - 1, head);
      else if (!head.startsWith("@"))
        rules.push({
          media,
          selectors: splitSelectors(head),
          line: text.slice(0, i).split("\n").length,
          properties: text
            .slice(i + 1, end - 1)
            .split(";")
            .map((d) => d.split(":")[0].trim())
            .filter((name) => name !== ""),
        });
      i = end - 1;
      start = end;
    }
  };
  read(0, text.length, undefined);
  return rules;
}

/** かっこの中のカンマでは分けない */
const splitSelectors = (head) =>
  head.split(/,(?![^()]*\))/).map((s) => s.trim());

/** その書き方が決める範囲の広い名前。padding は padding-top も決める */
const covers = (later, earlier) =>
  later === earlier || earlier.startsWith(`${later}-`);

/** 効かない @media の決まりを、場所と名前の文で返す */
export function deadMediaRules(css) {
  const rules = rulesOf(css);
  return rules.flatMap((rule, index) =>
    rule.media === undefined
      ? []
      : rule.selectors.flatMap((selector) =>
          rule.properties.flatMap((name) => {
            const winner = rules
              .slice(index + 1)
              .find(
                (later) =>
                  later.media === undefined &&
                  later.selectors.includes(selector) &&
                  later.properties.some((p) => covers(p, name)),
              );
            return winner === undefined
              ? []
              : [
                  `${rule.line}行目の ${selector} の ${name} は、${winner.line}行目に負けて効かない`,
                ];
          }),
        ),
  );
}
