// HTML comments of a Markdown file, the way CommonMark reads them: a line that starts with `<!--` (up to three
// spaces in) opens an HTML block that runs to the line with `-->`. A comment anywhere else sits inside other
// text. Comments in fenced code and in code spans are code, not comments.
export type HtmlComment = { line: number; block: boolean; text: string };

const FENCE = /^ {0,3}(`{3,}|~{3,})/;
const BLOCK = /^ {0,3}<!--/;

// The line with its code spans blanked out, so `<!-- x -->` in backticks isn't taken for a comment.
const withoutCode = (line: string) => line.replace(/(`+)[^`]*?\1/g, (span) => " ".repeat(span.length));

type Scan = { comments: HtmlComment[]; blockLines: Set<number> };

const scan = (text: string): Scan => {
  const lines = text.split("\n");
  const comments: HtmlComment[] = [];
  const blockLines = new Set<number>();
  let fence: string | undefined;
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index] ?? "";
    const opened = FENCE.exec(line)?.[1];
    if (fence !== undefined) {
      if (opened?.startsWith(fence[0] ?? "") && opened.length >= fence.length) fence = undefined;
      continue;
    }
    if (opened !== undefined) {
      fence = opened;
      continue;
    }
    if (BLOCK.test(line)) {
      let end = index;
      while (end < lines.length - 1 && !(lines[end] ?? "").includes("-->")) end++;
      const body = lines.slice(index, end + 1).join("\n");
      comments.push({ line: index + 1, block: true, text: body.trim() });
      for (let one = index; one <= end; one++) blockLines.add(one);
      index = end;
      continue;
    }
    for (const match of withoutCode(line).matchAll(/<!--[\s\S]*?(?:-->|$)/g)) {
      comments.push({ line: index + 1, block: false, text: line.slice(match.index, match.index + match[0].length) });
    }
  }
  return { comments, blockLines };
};

export const htmlComments = (text: string): HtmlComment[] => scan(text).comments;

// What Claude Code keeps: it drops the comments of HTML blocks and leaves the rest of such a block, if any.
export const dropBlockComments = (text: string): string => {
  const { blockLines } = scan(text);
  if (blockLines.size === 0) return text;
  const lines = text.split("\n");
  const kept: string[] = [];
  let block: string[] = [];
  let dropped = false; // a block that left nothing takes the blank lines after it along, as Claude Code does
  const flush = () => {
    const rest = block.join("\n").replace(/<!--[\s\S]*?-->/g, "");
    dropped = rest.trim() === "";
    if (!dropped) kept.push(rest);
    block = [];
  };
  lines.forEach((line, index) => {
    if (blockLines.has(index)) block.push(line);
    else {
      if (block.length > 0) flush();
      if (dropped && line.trim() === "" && index < lines.length - 1) return;
      dropped = false;
      kept.push(line);
    }
  });
  if (block.length > 0) flush();
  return kept.join("\n");
};
