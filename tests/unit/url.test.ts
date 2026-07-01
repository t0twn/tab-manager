import { describe, expect, it } from "vitest";
import {
  canonicalizeUrl,
  getHttpOrigin,
  normalizeOrigin,
  originPatternFromUrl
} from "../../src/lib/url";

describe("canonicalizeUrl", () => {
  it("removes known tracking parameters without changing business parameters", () => {
    expect(
      canonicalizeUrl(
        "https://Example.com/orders?id=42&utm_source=newsletter&filter=open&FBCLID=abc"
      )
    ).toBe("https://example.com/orders?id=42&filter=open");
  });

  it("removes regular anchors", () => {
    expect(canonicalizeUrl("https://example.com/docs?page=1#chapter-2")).toBe(
      "https://example.com/docs?page=1"
    );
  });

  it.each(["#/inbox", "#!/inbox", "#?view=inbox"])(
    "preserves SPA routing hash %s",
    (hash) => {
      expect(canonicalizeUrl(`https://example.com/app${hash}`)).toBe(
        `https://example.com/app${hash}`
      );
    }
  );

  it("preserves trailing slash and remaining parameter order", () => {
    expect(canonicalizeUrl("https://example.com/path/?b=2&a=1")).toBe(
      "https://example.com/path/?b=2&a=1"
    );
    expect(canonicalizeUrl("https://example.com/path?b=2&a=1")).toBe(
      "https://example.com/path?b=2&a=1"
    );
  });

  it("rejects restricted and invalid schemes", () => {
    expect(canonicalizeUrl("chrome://settings")).toBeNull();
    expect(canonicalizeUrl("file:///tmp/test.html")).toBeNull();
    expect(canonicalizeUrl("not a url")).toBeNull();
  });
});

describe("origin helpers", () => {
  it("normalizes a bare host to HTTPS", () => {
    expect(normalizeOrigin("mail.example.com/path")).toBe("https://mail.example.com");
  });

  it("creates a Chrome match pattern", () => {
    expect(originPatternFromUrl("http://localhost:3000/page")).toBe(
      "http://localhost/*"
    );
  });

  it("only accepts HTTP origins", () => {
    expect(getHttpOrigin("data:text/plain,hello")).toBeNull();
  });
});
