import { parse } from "yaml";

// Parses the leading `---` frontmatter block of a SKILL.md with a real YAML
// parser; returns null when the block or the YAML is malformed.
export function parseFrontmatter(text) {
  const match = text.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!match) return null;
  try {
    const parsed = parse(match[1]);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}
