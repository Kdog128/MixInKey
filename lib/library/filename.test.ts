import { describe, expect, it } from "vitest";
import { parseFilename, splitTitle } from "@/lib/library/filename";

describe("parseFilename", () => {
  it.each([
    ["Amani Sol - Umoya (Extended Mix).mp3", "Amani Sol", "Umoya", "Extended Mix"],
    ["House/Afro/Amani Sol - Umoya.flac", "Amani Sol", "Umoya", null],
    ["01 Amani Sol - Umoya.mp3", "Amani Sol", "Umoya", null],
    ["01. Amani Sol - Umoya.mp3", "Amani Sol", "Umoya", null],
    ["01 - Amani Sol - Umoya.mp3", "Amani Sol", "Umoya", null],
    ["1-03 Amani Sol - Umoya.wav", "Amani Sol", "Umoya", null],
    ["A1 Amani Sol - Umoya.aiff", "Amani Sol", "Umoya", null],
    ["B2. Amani Sol - Umoya.aiff", "Amani Sol", "Umoya", null],
    ["12. Umoya.mp3", null, "Umoya", null],
    ["50 Cent - In Da Club.mp3", "50 Cent", "In Da Club", null],
    ["808 State - Pacific State.mp3", "808 State", "Pacific State", null],
    ["Amani_Sol_-_Umoya_(Black_Coffee_Remix).mp3", "Amani Sol", "Umoya", "Black Coffee Remix"],
    ["Amani Sol – Umoya [Radio Edit].m4a", "Amani Sol", "Umoya", "Radio Edit"],
    ["Amani Sol — Umoya.m4a", "Amani Sol", "Umoya", null],
    ["Amani Sol - Umoya - Extended Mix.mp3", "Amani Sol", "Umoya", "Extended Mix"],
    ["Amani Sol feat. Zola - Umoya (Dub).mp3", "Amani Sol feat. Zola", "Umoya", "Dub"],
    ["Umoya.mp3", null, "Umoya", null],
    ["umoya_extended.mp3", null, "umoya extended", null],
    ["Café del Mar - Ólafur.ogg", "Café del Mar", "Ólafur", null],
    ["東京 - 夜.mp3", "東京", "夜", null],
    ["Artist - Title (Extended Mix) [Sol Records].mp3", "Artist", "Title", "Extended Mix"],
    ["Artist - Title (feat. Zola) (Original Mix).mp3", "Artist", "Title (feat. Zola)", "Original Mix"],
  ])("%s", (path, artist, title, mix) => expect(parseFilename(path)).toEqual({ artist, title, mix }));
});

describe("splitTitle", () => {
  it.each([
    ["Umoya", "Umoya", null],
    ["Umoya (Extended Mix)", "Umoya", "Extended Mix"],
    ["Umoya - Black Coffee Remix", "Umoya", "Black Coffee Remix"],
    ["Umoya - 2011 Remaster", "Umoya", "2011 Remaster"],
    ["Umoya (feat. Zola) [Black Coffee Remix]", "Umoya (feat. Zola)", "Black Coffee Remix"],
    ["Umoya [Black Coffee Remix] (with Zola)", "Umoya (with Zola)", "Black Coffee Remix"],
    ["Umoya (Black Coffee Remix) [Radio Edit]", "Umoya", "Black Coffee Remix, Radio Edit"],
    ["Umoya (2019) [CAT001]", "Umoya", null],
    ["Love - Hate", "Love - Hate", null],
    ["Strings of Life (Part 2)", "Strings of Life", "Part 2"],
    ["(Untitled)", "(Untitled)", null],
    ["  Spaced  (VIP)  ", "Spaced", "VIP"],
  ])("%s", (raw, title, mix) => expect(splitTitle(raw)).toEqual({ title, mix }));
});
