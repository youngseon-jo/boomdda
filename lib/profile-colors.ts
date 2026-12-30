// 기본 5색 + 여섯 번째 칸 ＋(표준·사용자 지정). 한 줄에 들어가게 5개만. 저장은 아무 #rrggbb나 된다.
export const PROFILE_COLORS = ["#c5ed9e", "#a9ddff", "#d9bbff", "#ffc1de", "#ffeb98"];

export const STANDARD_PROFILE_COLORS = [
  "#ffffff", "#fde8e7", "#fce9d2", "#fcf3ce", "#e6f5d6", "#d8f3ef", "#e2effc", "#f0e4fc",
  "#e3e3e3", "#f9b6b3", "#f8ca91", "#f8e68e", "#c1e79d", "#96ded3", "#a1cef4", "#d1b0f4",
  "#b8b8b8", "#ef7772", "#ee9f50", "#e5c344", "#8cc35d", "#52beae", "#5c9ee0", "#ac75df",
  "#787878", "#d44242", "#ca6825", "#b09214", "#609334", "#248b7c", "#326fb5", "#8245b4",
  "#3d3d3d", "#a42631", "#91481d", "#79650b", "#406323", "#195e54", "#204d81", "#5a2f7f",
  "#171717", "#681f24", "#592f19", "#48400e", "#30421c", "#103b36", "#152f52", "#3a1e51",
];

export function isProfileColor(value: unknown): value is string {
  return typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value);
}

export function profileTint(color: string, strength = 32) {
  return `color-mix(in srgb, ${color} ${strength}%, white)`;
}
