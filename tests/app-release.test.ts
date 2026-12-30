import { expect, it } from "vitest";
import { GET } from "../app/api/android-release/route";
import { androidAppOutdated } from "../lib/app-release";

const web = "Mozilla/5.0 (Linux; Android 16) Chrome/140 Mobile";

it("asks only old card-alerts Android apps to update", () => {
  expect(androidAppOutdated(null, 10)).toBe(false);
  expect(androidAppOutdated(web, 10)).toBe(false);
  expect(androidAppOutdated(`${web} BoomddaNativePush/1 BoomddaApp/4`, 10)).toBe(false); // basic build
  expect(androidAppOutdated(`${web} BoomddaAndroid/2 BoomddaNativePush/1`, 10)).toBe(true); // 0.2.6 and older
  expect(androidAppOutdated(`${web} BoomddaAndroid/2 BoomddaNativePush/1 BoomddaApp/9`, 10)).toBe(true);
  expect(androidAppOutdated(`${web} BoomddaAndroid/2 BoomddaNativePush/1 BoomddaApp/10`, 10)).toBe(false);
  expect(androidAppOutdated(`${web} BoomddaAndroid/2 BoomddaApp/11`, 10)).toBe(false);
});

it("reads the card alert connection the app reports", async () => {
  const { cardAlertsState } = await import("../lib/app-release");
  expect(cardAlertsState(null)).toBeNull();
  expect(cardAlertsState("Mozilla/5.0 BoomddaAndroid/2 BoomddaApp/11")).toBeNull();
  expect(cardAlertsState("Mozilla/5.0 BoomddaAndroid/2 BoomddaCardAlerts/on BoomddaApp/12")).toBe("on");
  expect(cardAlertsState("Mozilla/5.0 BoomddaAndroid/2 BoomddaCardAlerts/off BoomddaApp/12")).toBe("off");
});

it("prompts 0.2.14 but not 0.2.15 at the release threshold", () => {
  expect(androidAppOutdated(`${web} BoomddaAndroid/2 BoomddaApp/17`)).toBe(true);
  expect(androidAppOutdated(`${web} BoomddaAndroid/2 BoomddaApp/18`)).toBe(false);
});
it("checks the release without caching and returns update details only to old apps", async () => {
  const check = (agent: string) => GET(new Request("https://example.test/api/android-release", {
    headers: { "user-agent": agent },
  }));
  const older = check(`${web} BoomddaAndroid/2 BoomddaApp/17`);
  expect(older.headers.get("cache-control")).toBe("no-store");
  expect(await older.json()).toMatchObject({ code: 18, version: "0.2.15" });
  expect(await check(`${web} BoomddaAndroid/2 BoomddaApp/18`).json()).toBeNull();
  expect(await check(web).json()).toBeNull();
});
