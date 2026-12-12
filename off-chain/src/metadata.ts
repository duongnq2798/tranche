// Human-readable content of a campaign, carried in transaction metadata so no
// database is needed: the launch transaction holds the title, summary, story
// and milestone names; an approve or reject transaction holds the reviewer's
// note and evidence link. Everything here is untrusted text written by whoever
// signed the transaction: readers must display it as plain text only.
//
// Cardano metadata strings are at most 64 bytes, so longer texts are stored as
// lists of pieces and joined back when read. This module has no Node-only
// dependencies.

/** The metadata label Tranche writes under. */
export const TRANCHE_METADATA_LABEL = 8754;
/** Format version written with every entry. */
export const TRANCHE_METADATA_VERSION = 1;

/** Longest text kept per field when reading, in characters. */
export const CONTENT_LIMITS = {
  title: 80,
  summary: 280,
  story: 4000,
  risks: 1500,
  reviewerName: 80,
  link: 300,
  milestone: 80,
  note: 1500,
} as const;

/** What a creator writes about a campaign. */
export type CampaignContent = {
  title: string;
  summary: string;
  story?: string;
  risks?: string;
  /** Who reviews the milestones, in words (the reviewer key is in the datum). */
  reviewerName?: string;
  /** Where to learn about the creator or the project. Shown as text, never as a link. */
  link?: string;
  /** One short name per milestone, in order. */
  milestones?: string[];
  /**
   * Which of the app's own cover pictures to show, by name ("solar"). Never a
   * URL: the app draws its covers itself, so a project page loads nothing
   * from anywhere else.
   */
  cover?: string;
};

/** A cover name: lowercase letters, digits and dashes, at most 24 characters. */
export const COVER_NAME = /^[a-z0-9-]{1,24}$/;

/** What a reviewer writes with a decision. */
export type DecisionNote = {
  note?: string;
  /** Where the evidence is. Shown as text, never as a link. */
  evidence?: string;
};

/** A metadata value as Tranche writes it (a subset of what the ledger allows). */
export type MetaValue = string | number | MetaValue[] | { [key: string]: MetaValue };
type MetaEntry = { [key: string]: MetaValue };

const MAX_PIECE_BYTES = 64;
const encoder = new TextEncoder();

/** Split a text into pieces of at most 64 UTF-8 bytes, never inside a character. */
export function chunkText(text: string): string | string[] {
  if (encoder.encode(text).length <= MAX_PIECE_BYTES) return text;
  const pieces: string[] = [];
  let piece = "";
  let bytes = 0;
  for (const ch of text) {
    const n = encoder.encode(ch).length;
    if (bytes + n > MAX_PIECE_BYTES) {
      pieces.push(piece);
      piece = "";
      bytes = 0;
    }
    piece += ch;
    bytes += n;
  }
  if (piece) pieces.push(piece);
  return pieces;
}

/** Join pieces written by `chunkText`; anything else reads as no text. */
export function joinText(value: unknown): string | undefined {
  if (typeof value === "string") return value;
  if (Array.isArray(value) && value.every((v) => typeof v === "string")) return value.join("");
  return undefined;
}

/** Remove control characters and cut to a length, so stored text cannot break a layout. */
export function cleanText(text: string, max: number): string {
  // Keep newlines and tabs; drop other C0/C1 controls and bidi overrides.
  const cleaned = text
    .replace(/[\u0000-\u0008\u000B-\u001F\u007F-\u009F‪-‮⁦-⁩]/g, "")
    .trim();
  const chars = Array.from(cleaned);
  return chars.length > max ? chars.slice(0, max).join("") + "…" : cleaned;
}

function put(entry: MetaEntry, key: string, text: string | undefined) {
  if (text !== undefined && text.trim() !== "") entry[key] = chunkText(text.trim());
}

/** The metadata value a launch carries under `TRANCHE_METADATA_LABEL`. */
export function campaignContentToMetadata(c: CampaignContent): MetaEntry {
  if (!c.title.trim()) throw new Error("A campaign needs a title");
  const entry: MetaEntry = { v: TRANCHE_METADATA_VERSION, kind: "campaign" };
  put(entry, "title", c.title);
  put(entry, "summary", c.summary);
  put(entry, "story", c.story);
  put(entry, "risks", c.risks);
  put(entry, "reviewer", c.reviewerName);
  put(entry, "link", c.link);
  if (c.milestones?.length) entry.milestones = c.milestones.map((m) => chunkText(m.trim()));
  if (c.cover !== undefined) {
    if (!COVER_NAME.test(c.cover)) throw new Error("A cover is a short lowercase name, such as \"solar\"");
    entry.cover = c.cover;
  }
  return entry;
}

/** The metadata value an approve or reject carries. */
export function decisionNoteToMetadata(n: DecisionNote): MetaEntry {
  const entry: MetaEntry = { v: TRANCHE_METADATA_VERSION, kind: "decision" };
  put(entry, "note", n.note);
  put(entry, "evidence", n.evidence);
  return entry;
}

const read = (o: Record<string, unknown>, key: string, max: number) => {
  const t = joinText(o[key]);
  return t === undefined ? undefined : cleanText(t, max);
};

/**
 * Read campaign content from a transaction's metadata value under the Tranche
 * label. Returns undefined when it is missing or not a campaign entry.
 */
export function campaignContentFromMetadata(value: unknown): CampaignContent | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const o = value as Record<string, unknown>;
  if (o.kind !== "campaign") return undefined;
  const title = read(o, "title", CONTENT_LIMITS.title);
  if (!title) return undefined;
  const milestones = Array.isArray(o.milestones)
    ? o.milestones
        .slice(0, 32)
        .map((m) => cleanText(joinText(m) ?? "", CONTENT_LIMITS.milestone))
    : undefined;
  return {
    title,
    summary: read(o, "summary", CONTENT_LIMITS.summary) ?? "",
    story: read(o, "story", CONTENT_LIMITS.story),
    risks: read(o, "risks", CONTENT_LIMITS.risks),
    reviewerName: read(o, "reviewer", CONTENT_LIMITS.reviewerName),
    link: read(o, "link", CONTENT_LIMITS.link),
    milestones,
    cover: typeof o.cover === "string" && COVER_NAME.test(o.cover) ? o.cover : undefined,
  };
}

/** Read a reviewer's note from a transaction's metadata value. */
export function decisionNoteFromMetadata(value: unknown): DecisionNote | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const o = value as Record<string, unknown>;
  if (o.kind !== "decision") return undefined;
  return { note: read(o, "note", CONTENT_LIMITS.note), evidence: read(o, "evidence", CONTENT_LIMITS.link) };
}
