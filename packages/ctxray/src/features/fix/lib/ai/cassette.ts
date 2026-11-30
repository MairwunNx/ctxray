import { z } from "zod";
import { AiFailure } from "./failure.ts";

// What the mock model does, round by round: the files it writes and the report it leaves.
export const Cassette = z.strictObject({
  rounds: z.array(
    z.strictObject({
      writes: z.record(z.string(), z.string()).optional(),
      report: z.string().optional(),
    }),
  ),
});
export type Cassette = z.infer<typeof Cassette>;

// `shown`: the path as the user gave it, for the messages.
export const readCassette = async (path: string, shown = path): Promise<Cassette> => {
  const file = Bun.file(path);
  if (!(await file.exists())) AiFailure.throw("fix.ai.noCassette", { file: shown });
  const parsed = Cassette.safeParse(Bun.JSONC.parse(await file.text()));
  return parsed.success
    ? parsed.data
    : AiFailure.throw("fix.ai.badCassette", { file: shown, message: parsed.error.message });
};
