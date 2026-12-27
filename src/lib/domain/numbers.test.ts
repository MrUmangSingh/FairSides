import { describe, expect, it } from "vitest";
import { feeProblem, placesProblem, tidyNumber, wholeNumber } from "./numbers";

describe("number fields", () => {
  it("drops the zeros left in front when typing after a 0", () => {
    expect(tidyNumber("0150")).toBe("150");
    expect(tidyNumber("000")).toBe("0");
    expect(tidyNumber("0")).toBe("0");
    expect(tidyNumber("")).toBe("");
  });

  it("never turns what was typed into another number", () => {
    for (const text of ["14.5", "0.5", "-3", "1e3", "150"]) expect(tidyNumber(text)).toBe(text);
  });

  it("reads whole numbers and nothing else", () => {
    expect(wholeNumber("150")).toBe(150);
    expect(wholeNumber("0")).toBe(0);
    for (const text of ["", "14.5", "-3", "1e3", " 7", "9999999999"]) expect(wholeNumber(text)).toBeNull();
  });

  it("refuses places that aren't whole, too few or too many", () => {
    expect(placesProblem("14", 6)).toBeNull();
    expect(placesProblem("12", 6)).toBeNull();
    expect(placesProblem("40", 6)).toBeNull();
    expect(placesProblem("14.5", 6)).toMatch(/whole number/);
    expect(placesProblem("", 6)).toMatch(/whole number/);
    expect(placesProblem("11", 6)).toMatch(/at least 12/);
    expect(placesProblem("41", 6)).toMatch(/up to 40/);
  });

  it("takes a fee in whole rupees, with 0 for free", () => {
    expect(feeProblem("0")).toBeNull();
    expect(feeProblem("150")).toBeNull();
    for (const text of ["", "99.50", "-50"]) expect(feeProblem(text)).toMatch(/whole rupees/);
  });
});
