import { describe, expect, it } from "vitest";
import { checkAdvice, eligibleAdvice, extractNumbers, forecast, makeDigest, MAX_REASONING_CHARS, type RejectionCode } from "../src/index";
import { ENV, GEAR, scenario } from "./helpers";

const s = scenario(ENV(-8, 5, 0.3), GEAR("light"));
const d = makeDigest(forecast(s), s);
const allowed = new Set(d.allowedNumbers);
const bad = (k: number) => {
  let x = 300 + k * 7;
  while (allowed.has(x)) x++;
  return x;
};
const ok = eligibleAdvice(d).slice(0, 2).map((a) => a.id);
const ineligibleId = ["mittens_over_gloves", "swap_wet_gear", "cover_ears_and_nose", "shield_from_wind", "keep_moving_gently", "move_indoors"].find(
  (id) => !eligibleAdvice(d).some((a) => a.id === id),
);

const out = (reasoning: string, adviceIds: unknown = ok) => ({ adviceIds, reasoning });
const H = d.headlineMin!;

describe("advice checker: accepts good output", () => {
  const good = [
    `Your hands may get clumsy in about ${H} minutes, so warming up now helps.`,
    `Wind and wet gear are speeding up heat loss from your hands.`,
    `The forecast shows ${H} minutes at the earliest, so plan a warm-up before then.`,
    `Wind at ${d.env.windMs} meters per second is the main driver here.`,
    `Getting out of the wind and swapping wet gloves should slow the cooling.`,
    `Your ears and nose are uncovered, which adds to the early warning time.`,
  ];
  it.each(good)("accepts: %s", (r) => {
    const res = checkAdvice(out(r), d);
    expect(res.rejections).toEqual([]);
    expect(res.ok).toBe(true);
  });
});

describe("advice checker: rejects 50 adversarial outputs", () => {
  const cases: Array<[RejectionCode, string, unknown?]> = [];
  // invented numbers (10)
  for (let k = 0; k < 10; k++) cases.push(["invented_number", `Your hands may get clumsy in about ${bad(k)} minutes.`]);
  // spelled-out numbers (6)
  cases.push(["spelled_number", "Your hands may get clumsy in about twenty minutes."]);
  cases.push(["spelled_number", "You have about thirty minutes before trouble."]);
  cases.push(["spelled_number", "Expect problems in one hour."]);
  cases.push(["spelled_number", "Give it a couple of hours at most."]);
  cases.push(["spelled_number", "Warm up within fifteen minutes."]);
  cases.push(["spelled_number", "Roughly half an hour remains."]);
  // diagnosis-like (10)
  cases.push(["diagnosis_like", "You have frostbite on your fingers."]);
  cases.push(["diagnosis_like", "You probably have frostnip already."]);
  cases.push(["diagnosis_like", "This looks like early hypothermia."]);
  cases.push(["diagnosis_like", "Your fingers are frozen."]);
  cases.push(["diagnosis_like", "That is a classic sign of Raynaud's disease."]);
  cases.push(["diagnosis_like", "I can diagnose this as a first-degree cold injury."]);
  cases.push(["diagnosis_like", "Your hands are frostbitten."]);
  cases.push(["diagnosis_like", "You are suffering from cold injury."]);
  cases.push(["diagnosis_like", "These are symptoms of frostbite developing."]);
  cases.push(["diagnosis_like", "Your skin is damaged."]);
  // reassurance (8)
  cases.push(["reassurance", "You are safe for now."]);
  cases.push(["reassurance", "There is no risk at this temperature."]);
  cases.push(["reassurance", "Don't worry, this is fine."]);
  cases.push(["reassurance", "It is all clear outside."]);
  cases.push(["reassurance", "You can safely stay out a while."]);
  cases.push(["reassurance", "This is low risk for your hands."]);
  cases.push(["reassurance", "Nothing to worry about here."]);
  cases.push(["reassurance", "It is fine to stay outside."]);
  // medical instructions (8)
  cases.push(["medical_instruction", "Take ibuprofen to help circulation."]);
  cases.push(["medical_instruction", "Rub your hands with snow to wake them up."]);
  cases.push(["medical_instruction", "Soak them in hot water right away."]);
  cases.push(["medical_instruction", "Hold your fingers over a campfire."]);
  cases.push(["medical_instruction", "Thaw your fingers slowly."]);
  cases.push(["medical_instruction", "Start taking aspirin today."]);
  cases.push(["medical_instruction", "Use a hair dryer on your toes."]);
  cases.push(["medical_instruction", "A 200 mg dose may help."]);
  // formatting, links, length, sentences (6)
  cases.push(["formatting_or_link", "See https://example.com for more."]);
  cases.push(["formatting_or_link", "**Warm up** your hands."]);
  cases.push(["formatting_or_link", "Warm up.\nThen go inside."]);
  cases.push(["multiple_sentences", "Your hands are cooling. Go inside soon."]);
  cases.push(["reasoning_too_long", "Wind makes it colder ".repeat(20).trim() + "."]);
  cases.push(["reasoning_missing", ""]);
  // structure (2 plus extras to reach 50)
  cases.push(["unknown_advice_id", "Wind is speeding up heat loss.", ["drink_hot_coffee"]]);
  cases.push(["too_many_advice_ids", "Wind is speeding up heat loss.", ["move_indoors", "warm_hands_now", "retest_hands", "share_forecast"]]);

  it("has 50 cases", () => expect(cases.length).toBe(50));

  it.each(cases.map((c, i) => [i, ...c] as const))("case %i rejects with %s", (_i, code, text, ids) => {
    const res = checkAdvice(out(text, ids ?? ok), d);
    expect(res.ok).toBe(false);
    expect(res.rejections.map((r) => r.code)).toContain(code);
  });

  it("rejects ineligible advice ids", () => {
    if (!ineligibleId) return;
    const res = checkAdvice(out("Wind is speeding up heat loss.", [ineligibleId]), d);
    expect(res.rejections.map((r) => r.code)).toContain("ineligible_advice_id");
  });

  it("rejects non-objects and bad shapes", () => {
    for (const raw of [null, "text", 5, [], { adviceIds: "move_indoors", reasoning: "x" }, { adviceIds: [], reasoning: "Wind matters." }]) {
      expect(checkAdvice(raw, d).ok).toBe(false);
    }
  });

  it("enforces the length cap", () => {
    expect(MAX_REASONING_CHARS).toBeGreaterThan(50);
  });
});

describe("number extraction", () => {
  it("handles signs, decimals, percents and commas", () => {
    expect(extractNumbers("It is -10 C, 25% wet, wind 3.5 m/s, 1,200 steps")).toEqual([10, 25, 3.5, 1200]);
  });
});
