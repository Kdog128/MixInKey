import { describe, expect, it } from "vitest";
import { errorText, redactSecrets } from "@/lib/http/redact";

describe("redactSecrets", () => {
  it("masks key-like query parameters and bearer tokens", () => {
    expect(redactSecrets("Failed to parse URL from https://api.getsong.co/search/?api_key=abc123&type=both&lookup=x")).toBe(
      "Failed to parse URL from https://api.getsong.co/search/?api_key=•••&type=both&lookup=x"
    );
    expect(redactSecrets("https://ws.audioscrobbler.com/2.0/?method=x&API_KEY=zzz")).toBe("https://ws.audioscrobbler.com/2.0/?method=x&API_KEY=•••");
    expect(redactSecrets("Authorization: Bearer eyJhbGci.payload.sig")).toBe("Authorization: Bearer •••");
    expect(redactSecrets("nothing secret here")).toBe("nothing secret here");
  });
});

describe("errorText", () => {
  it("names timeouts, keeps the cause, masks secrets", () => {
    expect(errorText(new DOMException("The operation was aborted due to timeout", "TimeoutError"))).toBe("TimeoutError: The operation was aborted due to timeout");
    expect(errorText(new TypeError("fetch failed", { cause: new Error("getaddrinfo ENOTFOUND x?token=t0k") }))).toBe("TypeError: fetch failed (getaddrinfo ENOTFOUND x?token=•••)");
    expect(errorText(new Error("plain"))).toBe("plain");
    expect(errorText("odd ?apikey=1")).toBe("odd ?apikey=•••");
  });
});
