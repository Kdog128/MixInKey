import { describe, expect, it } from "vitest";
import { guestSubmitSchema, toGuestRequest } from "@/lib/requests/model";

const submit = (media: { image?: string | null; preview_url?: string | null }) =>
  guestSubmitSchema.parse({ track: { id: "sp-1", name: "Midnight Drive", artist: "Two Step Theory", ...media } }).track;

describe("guest-sent artwork and preview URLs", () => {
  it("keeps the search's own media: Spotify, iTunes, Deezer, and mock mode's same-origin routes", () => {
    for (const url of [
      "https://i.scdn.co/image/ab67616d0000b273abc",
      "https://p.scdn.co/mp3-preview/abc?cid=1",
      "https://is1-ssl.mzstatic.com/image/thumb/Music/640x640bb.jpg",
      "https://audio-ssl.itunes.apple.com/itunes-assets/preview.m4a",
      "https://cdnt-preview.dzcdn.net/api/1/1/a/b/c/0/abc.mp3",
      "/api/mock/artwork/alb-1.svg?size=640",
      "/api/mock/audio/clip-1.wav",
    ]) {
      expect(submit({ image: url, preview_url: url }), url).toMatchObject({ image: url, preview_url: url });
    }
  });

  it("drops anything else, so a guest can't make the DJ's browser load a URL of their choosing", () => {
    for (const url of [
      "https://evil.example/pixel.png",
      "http://i.scdn.co/image/abc",
      "https://i.scdn.co.evil.example/x.png",
      "https://user:pw@i.scdn.co/image/abc",
      "javascript:alert(1)",
      "data:image/svg+xml,<svg/>",
      "//evil.example/x.png",
      "/api/guest/abc",
      "not a url",
    ]) {
      expect(submit({ image: url, preview_url: url }), url).toMatchObject({ image: null, preview_url: null });
    }
    expect(submit({})).toMatchObject({ image: null, preview_url: null });
  });

  it("drops them from rows saved before the check, too (the DJ's queue and party approve read these)", () => {
    const row = { id: "r1", kind: "collab", status: "pending", spotify_id: "sp-1", title: "T", artist: "A", track: { image: "https://evil.example/x.png", preview_url: "https://p.scdn.co/mp3-preview/abc" } };
    expect(toGuestRequest(row).track).toMatchObject({ image: null, preview_url: "https://p.scdn.co/mp3-preview/abc" });
  });
});
