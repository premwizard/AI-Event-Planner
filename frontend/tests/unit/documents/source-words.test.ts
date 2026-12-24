import { describe, expect, it } from "vitest";
import { findWords, readPlace } from "@/features/documents/source-words";

describe("the place in the address", () => {
  it("is a page and words, however they were encoded", () => {
    const place = { page: 4, words: "50% due + tax" };
    expect(readPlace(`#page=4&words=${encodeURIComponent(place.words)}`)).toEqual(place);
    expect(readPlace(`#${new URLSearchParams({ page: "4", words: place.words })}`)).toEqual(place);
  });

  it.each(["", "#", "#page=x&words=a", "#page=-1", "#page=1.5", "#page=1e99", "#words=%E0%A4%A"])(
    "has no page in %j",
    (hash) => expect(readPlace(hash).page).toBeNull(),
  );
});

describe("the words on a page", () => {
  it("are given as they stand there, whatever the spaces and line breaks", () => {
    expect(findWords("Pay the\n  deposit now", "the deposit")).toBe("the\n  deposit");
    expect(findWords("Pay now", " Pay  now ")).toBe("Pay now");
  });

  it("are plain text, not a pattern", () => {
    expect(findWords("Rate (a+b)* 5", "(a+b)* 5")).toBe("(a+b)* 5");
    expect(findWords("Rate 55", ".*")).toBeNull();
  });

  it("are not found when empty or absent", () => {
    expect(findWords("Pay now", "  ")).toBeNull();
    expect(findWords("Pay now", "later")).toBeNull();
  });
});
