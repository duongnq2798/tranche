// Which cover picture a project shows. A project names one in its launch
// metadata; older projects that name none get one from words in their title,
// and otherwise the milestone trail.
import type { CampaignView } from "./view";

export const COVERS = {
  solar: "Solar and energy",
  garden: "Gardens and food",
  water: "Clean water",
  code: "Open-source software",
  hardware: "Hardware and sensors",
  research: "Research",
  books: "Education and translation",
  film: "Film and documentary",
  music: "Music",
  game: "Games",
  trail: "Something else",
} as const;

export type CoverName = keyof typeof COVERS;

export function isCoverName(name: string | undefined): name is CoverName {
  return name !== undefined && Object.hasOwn(COVERS, name);
}

/** Title words that point to a cover, for projects launched before covers existed. */
const HINTS: [RegExp, CoverName][] = [
  [/\b(solar|energy|power|panel)/i, "solar"],
  [/\b(garden|farm|food|seed|beds?)\b/i, "garden"],
  [/\b(water|well|filter)\b/i, "water"],
  [/\b(open[- ]source|software|library|linter|code|developer|sdk)\b/i, "code"],
  [/\b(sensor|hardware|device|prototype)/i, "hardware"],
  [/\b(research|study|science|lab)\b/i, "research"],
  [/\b(school|book|translation|translate|docs|course)\b/i, "books"],
  [/\b(film|documentary|video)\b/i, "film"],
  [/\b(music|album|song|record)\b/i, "music"],
  [/\b(game|games)\b/i, "game"],
];

export function coverFor(c: Pick<CampaignView, "content">): CoverName {
  const named = c.content?.cover;
  if (isCoverName(named)) return named;
  const title = c.content?.title ?? "";
  for (const [re, name] of HINTS) if (re.test(title)) return name;
  return "trail";
}
