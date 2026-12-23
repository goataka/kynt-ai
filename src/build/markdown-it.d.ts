// markdown-it の型のうち、使い方の文書のページを作るのに使う所だけを書く。型の依存を足さないため
declare module "markdown-it" {
  export interface Token {
    type: string;
    tag: string;
    nesting: number;
    level: number;
    content: string;
    attrs: [string, string][] | null;
    children: Token[] | null;
    attrGet(name: string): string | null;
    attrSet(name: string, value: string): void;
  }
  export interface StateCore {
    tokens: Token[];
  }
  export interface Options {
    html?: boolean;
    linkify?: boolean;
    typographer?: boolean;
  }
  export default class MarkdownIt {
    constructor(options?: Options);
    renderer: { rules: Record<string, () => string> };
    core: {
      ruler: { push(name: string, rule: (state: StateCore) => void): void };
    };
    render(source: string): string;
  }
}
