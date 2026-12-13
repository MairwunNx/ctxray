import type { Redactor } from "#shared/redact/index.ts";

type Pipes = { stdout: ReadableStream<Uint8Array>; stderr: ReadableStream<Uint8Array> };

// What a harness prints, with the user's variables the run passed on hidden (TASK-43). Headless harnesses print
// JSON events, one per line: Claude Code's stream-json, Codex's --json.
export const readOutput = (child: Pipes, hide: Redactor) => {
  const lines: string[] = [];
  const events: unknown[] = [];
  const reading = (async () => {
    const decoder = new TextDecoder();
    let rest = "";
    for await (const chunk of child.stdout) {
      rest += decoder.decode(chunk, { stream: true });
      for (let end = rest.indexOf("\n"); end !== -1; end = rest.indexOf("\n")) {
        const line = rest.slice(0, end);
        rest = rest.slice(end + 1);
        lines.push(hide.text(line));
        try {
          events.push(hide.value(JSON.parse(line)));
        } catch {}
      }
    }
    if (rest !== "") lines.push(hide.text(rest));
  })();
  const output = Promise.all([reading, new Response(child.stderr).text()]).then(
    ([, stderr]) => `${lines.join("\n")}\n${hide.text(stderr)}`,
  );
  // A helper the harness started outside its group, like Cursor CLI's workers, can hold the pipes open for half an
  // hour after the harness is gone. Once it exits, the pipes get two seconds more, then the output is what came.
  const drained = () => Promise.race([output, Bun.sleep(2000).then(() => `${lines.join("\n")}\n`)]);
  return { events: () => events, drained };
};
