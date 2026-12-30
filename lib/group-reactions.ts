export const EMOJI_BUCKET = "group-emojis";
export const EMOJI_MAX_BYTES = 256 * 1024;
export const EMOJI_MAX_EDGE = 512;
export const BUILTIN_REACTIONS = [
  { value: "👍", name: "붐업" }, { value: "👎", name: "붐따" },
  { value: "😂", name: "웃겨요" }, { value: "❤️", name: "좋아요" },
  { value: "👏", name: "박수" }, { value: "😮", name: "놀라워요" },
];

export type GroupEmoji = { id: string; name: string; uploader: string | null };
export type ReactionCount = { value: string; count: number; mine: boolean };
export type DayReaction = ReactionCount & { target_user_id: string; day: string };
export type EntryReaction = ReactionCount & { entry_id: number };

export function groupEmojiName(number: number) {
  return `이모티콘 ${number}`;
}

export function emojiPath(groupId: string, id: string, ext: string) {
  return `${groupId}/${id}.${ext}`;
}

export function isUuid(value: string) {
  return /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(value);
}

export function unicodeReaction(value: string) {
  const normalized = value.trim().normalize("NFC").replace(/^([👍👎])\uFE0F$/u, "$1");
  const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });
  const pictographs = /^(?:\p{Extended_Pictographic}\uFE0F?\p{Emoji_Modifier}?(?:\u200D\p{Extended_Pictographic}\uFE0F?\p{Emoji_Modifier}?)*|\p{Regional_Indicator}{2}|[0-9#*]\uFE0F?\u20E3|🏴[\u{E0020}-\u{E007E}]+\u{E007F})$/u;
  return [...normalized].length <= 16 && pictographs.test(normalized)
    && [...segmenter.segment(normalized)].length === 1 ? normalized : null;
}

export function emojiImageType(bytes: Buffer) {
  let width: number;
  let height: number;
  let ext: "png" | "gif";
  if (bytes.length >= 33 && bytes.subarray(0, 8).toString("hex") === "89504e470d0a1a0a"
    && bytes.readUInt32BE(8) === 13 && bytes.toString("ascii", 12, 16) === "IHDR") {
    ext = "png";
    width = bytes.readUInt32BE(16);
    height = bytes.readUInt32BE(20);
  } else if (bytes.length >= 14 && ["GIF87a", "GIF89a"].includes(bytes.toString("latin1", 0, 6))) {
    ext = "gif";
    width = bytes.readUInt16LE(6);
    height = bytes.readUInt16LE(8);
  } else {
    return null;
  }
  return width > 0 && height > 0 && width <= EMOJI_MAX_EDGE && height <= EMOJI_MAX_EDGE ? ext : null;
}
