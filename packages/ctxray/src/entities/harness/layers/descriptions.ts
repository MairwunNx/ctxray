import { type Inventory, type Problem, problem } from "../inventory.ts";

// The model picks a skill by its description alone, from the listing the harness puts in the context.
const SHORT_WORDS = 4;
const SHORT_CHARS = 20;
// Word overlap two descriptions share. Real skills of the owner's projects stay under 0.4, so 0.7 is a clear sign.
const SIMILAR = 0.7;
const COMPARED_WORDS = 5;

const wordsOf = (text: string) => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

export const similarity = (a: string, b: string) => {
  const left = new Set(wordsOf(a));
  const right = new Set(wordsOf(b));
  const shared = [...left].filter((word) => right.has(word)).length;
  const union = left.size + right.size - shared;
  return union === 0 ? 0 : shared / union;
};

export const isShort = (description: string) =>
  wordsOf(description).length < SHORT_WORDS || description.trim().length < SHORT_CHARS;

// `short-description` and `similar-descriptions`: listed skills the model has too little to pick by, or two
// it can easily mix up. Skills of one name are `duplicate-skill`'s business.
export const descriptions = (inventory: Inventory): Problem[] => {
  const listed = inventory.skills.filter((skill) => skill.listed && skill.description.trim() !== "");
  const short = listed
    .filter((skill) => isShort(skill.description))
    .map(({ name, path }) => problem("lint.shortDescription", "warning", path, { name }));
  const similar = listed.flatMap((skill, index) => {
    if (wordsOf(skill.description).length < COMPARED_WORDS) return [];
    const twin = listed
      .slice(0, index)
      .find(
        (other) =>
          other.name !== skill.name &&
          wordsOf(other.description).length >= COMPARED_WORDS &&
          similarity(other.description, skill.description) >= SIMILAR,
      );
    if (!twin) return [];
    const percent = Math.round(similarity(twin.description, skill.description) * 100);
    return [
      problem("lint.similarDescriptions", "warning", skill.path, { name: skill.name, other: twin.name, percent }),
    ];
  });
  return [...short, ...similar];
};
