// Types text into a UTM VM as PC AT scan codes (set 1) of a US keyboard. `input keystroke` maps characters
// through the Mac's own layout, so on a Spanish or Russian Mac `:` arrives as `>` and `\\` goes missing.
//   bun keys.ts <vm-id> 'fs0:\n\\efi\\boot\\bootaa64.efi\n'      (\n is Enter)
import { $ } from "bun";

const [vm, raw] = process.argv.slice(2);
if (!vm || raw === undefined) throw new Error("usage: bun keys.ts <vm-id> <text>");
const text = raw.replaceAll("\\n", "\n");
const US: Record<string, [number, boolean]> = { " ": [0x39, false], "\n": [0x1c, false], "\t": [0x0f, false] };
const row = (chars: string, first: number, shift: boolean) => {
  [...chars].forEach((char, index) => {
    US[char] = [first + index, shift];
  });
};
row("1234567890-=", 0x02, false);
row("!@#$%^&*()_+", 0x02, true);
row("qwertyuiop[]", 0x10, false);
row("{}", 0x1a, true);
row("asdfghjkl;'", 0x1e, false);
row("zxcvbnm,./", 0x2c, false);
Object.assign(US, { ":": [0x27, true], '"': [0x28, true], "`": [0x29, false], "~": [0x29, true] });
Object.assign(US, { "\\": [0x2b, false], "|": [0x2b, true], "<": [0x33, true], ">": [0x34, true], "?": [0x35, true] });
for (const char of "abcdefghijklmnopqrstuvwxyz") US[char.toUpperCase()] = [US[char]?.[0] ?? 0, true];

const codes = [...text].flatMap((char) => {
  const key = US[char];
  if (!key) throw new Error(`no scan code for ${JSON.stringify(char)}`);
  const [code, shift] = key;
  return shift ? [0x2a, code, code | 0x80, 0xaa] : [code, code | 0x80];
});
for (let at = 0; at < codes.length; at += 60) {
  const chunk = codes.slice(at, at + 60).join(",");
  await $`osascript -e ${`tell application "UTM" to input scan code (virtual machine id "${vm}") codes {${chunk}}`}`.quiet();
}
