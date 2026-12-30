import { describe, expect, it } from "vitest";
import { encodeNuga, nugaError, nugaGroupList, nugaLines, nugaName, parseNugaRequest, pickDays } from "@/lib/nuga-link";

const origin = "https://nuga.example";
const item = { item: "a", entry: 1, original: 100000, share: 20000, name: "저녁", date: "2026-12-19" };
const apply = { type: "apply", state: "s", back: `${origin}/g/1`, key: "k", items: [item], keep: ["a"] };
const parse = (value: unknown) => parseNugaRequest("#" + encodeNuga(value), origin);

describe("parseNugaRequest", () => {
  it("보낸 그대로 읽는다", () => {
    expect(parse(apply)).toEqual(apply);
    expect(parse({ type: "import", state: "s", back: `${origin}/g/1` })).toMatchObject({ type: "import" });
  });
  it.each([
    { ...apply, back: "https://evil.example/g/1" },
    { ...apply, back: "javascript:alert(1)" },
    { ...apply, back: `${origin}/g/1#x` },
    { ...apply, items: [{ ...item, share: -1 }] },
    { ...apply, items: [{ ...item, share: 0.5 }] },
    { ...apply, items: [{ ...item, original: null }] },
    { ...apply, items: [{ ...item, rename: "" }] },
    { ...apply, items: [{ ...item, rename: " 고깃집" }] },
    { ...apply, items: [{ ...item, rename: "가".repeat(21) }] },
    { ...apply, items: [{ ...item, rename: 5 }] },
    { ...apply, type: "delete" },
    { ...apply, keep: ["b"] },
    { ...apply, items: [item, item] },
    { ...apply, items: [item, { ...item, item: "b" }], keep: ["a", "b"] },
  ])("이상하면 null (%#)", (value) => expect(parse(value)).toBeNull());
  it("바꿀 이름도 읽는다", () => expect(parse({ ...apply, items: [{ ...item, rename: "고깃집" }] })).toEqual({ ...apply, items: [{ ...item, rename: "고깃집" }] }));
  it("모임 날짜는 날짜 모양일 때만 받는다", () => {
    const get = (date?: unknown) => parse({ type: "import", state: "s", back: `${origin}/g/1`, date });
    expect(get("2026-11-28")).toMatchObject({ date: "2026-11-28" });
    for (const bad of [undefined, "2026-13-01", 5, "x"]) expect(get(bad)).toEqual({ type: "import", state: "s", back: `${origin}/g/1` });
  });
  it("누가먹었어 주소를 설정하지 않으면 받지 않는다", () => expect(parseNugaRequest("#" + encodeNuga(apply), "")).toBeNull());
  it("그룹 가져오기는 돌아갈 주소만 확인하고 나머지는 버린다", () => {
    expect(parse({ type: "group", state: "s", back: `${origin}/group/new`, key: "k" })).toEqual({ type: "group", state: "s", back: `${origin}/group/new` });
    expect(parse({ type: "group", state: "s", back: "https://evil.example/group/new" })).toBeNull();
  });
  it("깨진 글자는 null", () => expect(parseNugaRequest("#%%%", origin)).toBeNull());
});

it("모임 날을 맨 위에, 나머지는 최근 날짜부터 보여 준다", () => {
  const dates = ["2026-11-03", "2026-11-28", "2026-11-28", "2026-11-30", "2026-11-14"];
  expect(pickDays(dates, "2026-11-14")).toEqual(["2026-11-14", "2026-11-30", "2026-11-28", "2026-11-03"]);
  expect(pickDays(dates)).toEqual(["2026-11-30", "2026-11-28", "2026-11-14", "2026-11-03"]);
});

it("그룹마다 나와 친구 이름을 나누고, 나 혼자인 그룹은 뺀다", () => {
  const member = (group_id: string, user_id: string, nickname: string | null) => ({ group_id, user_id, nickname });
  const list = nugaGroupList([{ id: "a", name: "동네" }, { id: "b", name: "혼자" }],
    [member("a", "u2", "도윤"), member("a", "u1", "지우"), member("b", "u1", "지우"), member("a", "u3", null)],
    [{ id: "u3", nickname: "서연" }], "u1");
  expect(list).toEqual([{ id: "a", name: "동네", me: "지우", members: ["도윤", "서연"] }]);
});

it("DB 오류를 쉬운 말로 바꾼다", () => {
  expect(nugaError("nuga: changed 저녁")).toContain("‘저녁’ 기록이 그사이 바뀌어서");
  expect(nugaError("nuga: stale 회식")).toContain("다시 확인해 주세요");
  expect(nugaError("boom")).toContain("아무것도 바뀌지 않았어요");
});

describe("nugaLines: 확인 화면에는 실제로 바뀔 기록을 보여 준다", () => {
  const request = (over = {}) => parse({ ...apply, items: [{ ...item, name: "커피", ...over }] }) as Extract<ReturnType<typeof parse>, { type: "apply" }>;
  const entries = [{ id: 1, name: "저녁", amount: 100000, date: "2026-12-19" }];
  const link = { item: "a", gathering: "다른 모임", entry_id: 1, original_amount: 100000, applied_amount: 30000, original_name: null as string | null, applied_name: null as string | null };
  it("기존 기록은 요청에 적힌 이름이 아니라 붐따 기록의 이름", () => {
    expect(nugaLines(request(), { links: [], entries })).toMatchObject({ missing: false, lines: [{ name: "저녁", text: "100,000원 → 20,000원" }] });
  });
  it("다른 모임에 연결된 지출도 그 기록의 이름과 지금 금액", () => {
    expect(nugaLines(request(), { links: [link], entries })).toMatchObject({ missing: false, lines: [{ name: "저녁", text: "30,000원 → 20,000원" }] });
  });
  it("기록을 찾지 못하면 막는다", () => {
    expect(nugaLines(request(), { links: [], entries: [] })).toEqual({ missing: true, lines: [] });
    expect(nugaLines(request(), { links: [link], entries: [] })).toEqual({ missing: true, lines: [] });
  });
  it("새 기록은 요청의 이름", () => {
    expect(nugaLines(request({ entry: null, original: null }), { links: [], entries: [] })).toMatchObject({ missing: false, lines: [{ name: "커피", text: "새 기록 20,000원" }] });
  });
  describe("이름", () => {
    const at = (name: string) => [{ ...entries[0], name, amount: 30000 }];
    const names = (over: object, now: string, l: object) => nugaLines(request({ share: 30000, ...over }), { links: [{ ...link, ...l }], entries: at(now) }).lines.map((x) => [x.name, x.text]);
    const once = { original_name: "네이버", applied_name: "고깃집" };
    it("처음 반영할 때 금액과 함께 보여 준다", () => expect(nugaLines(request({ rename: "고깃집" }), { links: [], entries }).lines).toMatchObject([{ name: "저녁 → 고깃집", text: "100,000원 → 20,000원" }]));
    it("금액이 같아도 이름이 바뀌면 보여 준다", () => expect(names({ rename: "고깃집" }, "네이버", {})).toEqual([["네이버 → 고깃집", "이름만 바꿔요"]]));
    it("이미 반영한 이름이면 바꾸지 않는다", () => expect(names({ rename: "고깃집" }, "고깃집", once)).toEqual([]));
    it("반영한 뒤 붐따에서 직접 고친 이름은 지킨다", () => {
      expect(names({ rename: "고깃집" }, "회식", once)).toEqual([]);
      expect(names({}, "회식", once)).toEqual([]);
    });
    it("누가먹었어에서 처음 이름으로 돌리면 되돌린다", () => expect(names({}, "고깃집", once)).toEqual([["고깃집 → 네이버", "이름만 바꿔요"]]));
    it("새로 만든 기록은 모임의 이름을 따르고, 전에 만든 기록은 그대로 둔다", () => {
      const mine = { entry: null, original: null }, made = { original_amount: null };
      expect(names(mine, "택시", { ...made, applied_name: "택시" })).toEqual([["택시 → 커피", "이름만 바꿔요"]]);
      expect(names(mine, "택시", made)).toEqual([]);
    });
    it("되돌릴 때 이름도 보여 준다", () => {
      const back = (now: string) => nugaLines({ type: "revert", state: "s", back: origin, key: "k", keep: [] }, { links: [{ ...link, ...once }], entries: at(now) }).lines[0].name;
      expect(back("고깃집")).toBe("고깃집 → 네이버");
      expect(back("회식")).toBe("회식");
    });
    it("긴 이름은 20자로 자르고 앞뒤 공백을 뺀다", () => expect(nugaName(` ${"가".repeat(19)} 나다`)).toBe("가".repeat(19)));
    it("이모지를 반으로 자르지 않는다", () => expect(nugaName("a".repeat(19) + "😀")).toBe("a".repeat(19)));
  });
  it("모임에서 지운 지출은 되돌리고, 다른 모임의 연결은 건드리지 않는다", () => {
    const gone = { ...link, item: "z", gathering: apply.key };
    expect(nugaLines(request({ entry: null, original: null, share: 0 }), { links: [gone, { ...link, item: "y" }], entries }).lines).toEqual([
      { key: "z", name: "저녁", date: "2026-12-19", text: "30,000원 → 100,000원" },
    ]);
  });
});
