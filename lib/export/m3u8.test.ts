import { describe, expect, it } from "vitest";
import { parseM3u8, toM3u8 } from "@/lib/export/m3u8";

describe("toM3u8", () => {
  it("writes the header, the title and an EXTINF line per path, LF-terminated", () => {
    expect(
      toM3u8({
        title: "DJ KYN — Friday",
        entries: [
          { seconds: 372.4, label: "Amani Sol - Umoya (Extended Mix)", path: "/Users/dj/Music/Amani Sol - Umoya.mp3" },
          { seconds: null, label: "Dex Carrow - Night Bus", path: "C:\\Music\\Night Bus.wav" },
        ],
      })
    ).toBe(
      "#EXTM3U\n#PLAYLIST:DJ KYN — Friday\n#EXTINF:372,Amani Sol - Umoya (Extended Mix)\n/Users/dj/Music/Amani Sol - Umoya.mp3\n#EXTINF:-1,Dex Carrow - Night Bus\nC:\\Music\\Night Bus.wav\n"
    );
  });

  it("writes no title line without a title, and an empty playlist as just the header", () => {
    expect(toM3u8({ entries: [] })).toBe("#EXTM3U\n");
    expect(toM3u8({ title: "", entries: [{ seconds: 1, label: "a", path: "/a.mp3" }] })).toBe("#EXTM3U\n#EXTINF:1,a\n/a.mp3\n");
  });

  it("keeps each entry on its lines when names hold line breaks", () => {
    const text = toM3u8({ title: "Two\nlines", entries: [{ seconds: 1, label: "a\r\nb", path: "/x\ny.mp3" }] });
    expect(text).toBe("#EXTM3U\n#PLAYLIST:Two lines\n#EXTINF:1,a b\n/x y.mp3\n");
  });
});

describe("parseM3u8", () => {
  it("reads back what toM3u8 writes, unicode and commas included", () => {
    const playlist = {
      title: "DJ KYN — Café, 東京 🔥",
      entries: [
        { seconds: 372, label: "Ólafur Arnalds, 東京 - Café <Nights> & 'More' 🔥", path: "/Users/dj/Music/Café 🔥.mp3" },
        { seconds: null, label: "", path: "C:\\Music\\#1 Hit.wav" },
      ],
    };
    expect(parseM3u8(toM3u8(playlist))).toEqual(playlist);
  });

  it("reads plain M3U, CRLF, a byte-order mark, EXTINF attributes and URLs", () => {
    const text = '\uFEFF#EXTM3U\r\n#EXTINF:-1 tvg-id="x",Radio One\r\nhttps://stream.example/one\r\n\r\n/Music/plain.mp3\r\n#EXTINF:bad\r\n/Music/odd.mp3\r\n# comment\r\n';
    expect(parseM3u8(text)).toEqual({
      entries: [
        { seconds: null, label: "Radio One", path: "https://stream.example/one" },
        { seconds: null, label: "", path: "/Music/plain.mp3" },
        { seconds: null, label: "", path: "/Music/odd.mp3" },
      ],
    });
    expect(parseM3u8("")).toEqual({ entries: [] });
  });
});
