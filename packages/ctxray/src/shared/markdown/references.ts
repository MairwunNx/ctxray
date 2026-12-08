import { Lexer, marked, type Token } from "marked";

export type Reference = { target: string; line: number };

// What one top-level block holds, with its code blanked out: imports and links in code are examples.
type Block = {
  start: number;
  text: string;
  links: { href: string; raw: string }[];
  spans: { code: string; at: number }[];
};

const blank = (text: string, raw: string): string => {
  const at = text.indexOf(raw);
  return at < 0 ? text : text.slice(0, at) + raw.replace(/[^\n]/g, " ") + text.slice(at + raw.length);
};

// marked's block tokens add up to the source, so each block knows where it starts and every line keeps its number.
const blocks = (source: string): Block[] => {
  let start = 0;
  return new Lexer({ gfm: true }).lex(source).flatMap((token: Token) => {
    const block = { start, text: token.raw, links: [] as Block["links"], spans: [] as Block["spans"] };
    let from = 0;
    start += token.raw.length;
    if (token.type === "code") return [];
    marked.walkTokens([token], (inner) => {
      if (inner.type === "codespan") {
        from = Math.max(token.raw.indexOf(inner.raw, from), 0);
        block.spans.push({ code: inner.raw.replace(/^`+|`+$/g, "").trim(), at: from });
        from += inner.raw.length;
      }
      if (inner.type === "codespan" || inner.type === "code") block.text = blank(block.text, inner.raw);
      if (inner.type === "link" || inner.type === "image") block.links.push({ href: inner.href, raw: inner.raw });
    });
    return [block];
  });
};

const lineAt = (source: string, offset: number) => source.slice(0, offset).split("\n").length;

// `@path` after a line start or a blank. A backslash keeps a space in the path, trailing punctuation ends it.
const IMPORT = /(?<=^|\s)@((?:\\ |[^\s])+)/g;

export const findImports = (source: string): Reference[] =>
  blocks(source).flatMap(({ start, text }) =>
    [...text.matchAll(IMPORT)].flatMap((match) => {
      const target = (match[1] ?? "").replace(/[.,;:!?)\]]+$/, "").replaceAll("\\ ", " ");
      return target === "" ? [] : [{ target, line: lineAt(source, start + match.index) }];
    }),
  );

const SCHEME = /^[a-z][\w+.-]*:/i;

const decoded = (path: string) => {
  try {
    return decodeURI(path);
  } catch {
    return path;
  }
};

// Every link target outside code, as written, with its line.
export const findHrefs = (source: string): Reference[] =>
  blocks(source).flatMap(({ start, text, links }) =>
    links.map(({ href, raw }) => ({ target: href, line: lineAt(source, start + Math.max(text.indexOf(raw), 0)) })),
  );

// Relative links only, inline or by reference: a URL, an anchor, or a root-relative path says nothing about the repo.
export const findLinks = (source: string): Reference[] =>
  findHrefs(source).flatMap(({ target: href, line }) => {
    const path = href.replace(/[#?].*$/, "");
    if (SCHEME.test(href) || /^[#/~]/.test(href) || path === "") return [];
    return [{ target: decoded(path), line }];
  });

// A file a skill ships, named in a code span: `references/kotlin.md`, `scripts/check.sh`, `./notes.txt`. Only
// paths under the folders a skill bundles (references/, scripts/, assets/) or after ./ count, end in a file name
// with an extension, and hold no blank, glob, placeholder, or `..`. Anything else in backticks – a command, a
// repo path like `src/Main.kt`, a pattern – is too often an example to call broken.
const SHIPPED = /^(?:\.\/|(?:\.\/)?(?:references|scripts|assets)\/)(?:[\w@+-][\w.@+-]*\/)*[\w@+-][\w.@+-]*\.\w+$/;

export const findCodePaths = (source: string): Reference[] =>
  blocks(source).flatMap(({ start, spans }) =>
    spans
      .filter(({ code }) => SHIPPED.test(code) && !code.split("/").includes(".."))
      .map(({ code, at }) => ({ target: code, line: lineAt(source, start + at) })),
  );
