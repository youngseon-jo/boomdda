export type FixedKind = "survival" | "choice";
export type FixedRule = { name: string; fixed_kind: FixedKind };
export const fixedKindLabel = (kind: FixedKind) => kind === "survival" ? "생존고정비" : "선택고정비";
export const parseFixedKind = (value: unknown): FixedKind | null => value === "survival" || value === "choice" ? value : value === "on" ? "survival" : null;
export const ruleKind = (rules: FixedRule[], name: string) => rules.find(rule => rule.name === name.trim())?.fixed_kind ?? null;
