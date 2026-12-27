import { MAX_PLACES } from "./squad";

/**
 * The number fields of the match forms keep what was typed as text, so nothing is quietly
 * turned into another number: 14.5 must not become 14, or 145.
 */

/** What to show for what was typed: "0150" becomes "150". */
export const tidyNumber = (text: string) => text.replace(/^0+(?=\d)/, "");

/** The whole number typed, or null for "", "14.5", "-3" or "1e3". Nine digits is what the database can hold. */
export const wholeNumber = (text: string): number | null => (/^\d{1,9}$/.test(text) ? Number(text) : null);

export function placesProblem(text: string, perSide: number): string | null {
  const places = wholeNumber(text);
  if (places === null) return "Enter the total places as a whole number.";
  if (places < perSide * 2) return `A ${perSide}-a-side match needs at least ${perSide * 2} places.`;
  if (places > MAX_PLACES) return `A match can have up to ${MAX_PLACES} places.`;
  return null;
}

export const feeProblem = (text: string): string | null =>
  wholeNumber(text) === null ? "Enter the fee in whole rupees, or 0 if the game is free." : null;
