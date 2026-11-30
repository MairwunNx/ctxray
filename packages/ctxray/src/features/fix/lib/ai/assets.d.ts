// `import text from "./x.md" with { type: "text" }`: Bun gives the file's text, embedded in a compiled binary.
declare module "*.md" {
  const text: string;
  export default text;
}
