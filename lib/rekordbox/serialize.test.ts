import { describe, expect, it } from "vitest";
import { REKORDBOX_EXPORT, rekordboxFormatProblems, xmlSyntaxProblems } from "@/lib/rekordbox/format.fixture";
import { locationPath, parseRekordboxXml } from "@/lib/rekordbox/parse";
import { ATTRIBUTE_ORDER, serializeRekordboxXml, type RekordboxXmlInput } from "@/lib/rekordbox/serialize";
import { decodeEntities, escapeXml } from "@/lib/rekordbox/xml";

const track = (attributes: Record<string, string>) => ({ attributes });
const valid = (xml: string) => {
  expect(xmlSyntaxProblems(xml)).toEqual([]);
  expect(rekordboxFormatProblems(xml)).toEqual([]);
};

describe("escapeXml", () => {
  it("escapes markup and quotes, keeps tabs and line breaks as references, drops characters XML 1.0 forbids", () => {
    expect(escapeXml(`a & b < c > d "e" 'f'\tg\nh\ri`)).toBe("a &amp; b &lt; c &gt; d &quot;e&quot; &apos;f&apos;&#9;g&#10;h&#13;i");
    expect(escapeXml("x\u0000\u0008\u000B\u001F\uFFFE\uFFFFy\uD800z\uDC00")).toBe("xyz");
    expect(escapeXml("Café 東京 🔥 Ólafur \u0085")).toBe("Café 東京 🔥 Ólafur \u0085");
  });

  it("decodes back to the original text", () => {
    const text = `Night <Bus> & "Quoted" 'Single'\tTabbed\r\nLines 🔥`;
    expect(decodeEntities(escapeXml(text))).toBe(text);
  });
});

describe("serializeRekordboxXml", () => {
  it("writes the documented structure", () => {
    const umoya = track({ Name: "Umoya", TrackID: "1", Location: "file://localhost/Music/Umoya.mp3", AverageBpm: "122.00" });
    const xml = serializeRekordboxXml({
      product: { name: "MixInKey", version: "1", company: "MixInKey" },
      tracks: [umoya],
      playlists: [{ name: "Friday", path: ["DJ KYN"], tracks: [umoya] }, { name: "Empty", path: [], tracks: [] }],
    });
    expect(xml).toBe(`<?xml version="1.0" encoding="UTF-8"?>
<DJ_PLAYLISTS Version="1.0.0">
  <PRODUCT Name="MixInKey" Version="1" Company="MixInKey"/>
  <COLLECTION Entries="1">
    <TRACK TrackID="1" Name="Umoya" AverageBpm="122.00" Location="file://localhost/Music/Umoya.mp3"/>
  </COLLECTION>
  <PLAYLISTS>
    <NODE Type="0" Name="ROOT" Count="2">
      <NODE Type="0" Name="DJ KYN" Count="1">
        <NODE Type="1" Name="Friday" KeyType="0" Entries="1">
          <TRACK Key="1"/>
        </NODE>
      </NODE>
      <NODE Type="1" Name="Empty" KeyType="0" Entries="0"/>
    </NODE>
  </PLAYLISTS>
</DJ_PLAYLISTS>
`);
    valid(xml);
  });

  it("round-trips a Rekordbox export: every attribute, playlists with folders, both key types resolved", () => {
    const library = parseRekordboxXml(REKORDBOX_EXPORT);
    const xml = serializeRekordboxXml(library);
    valid(xml);
    const again = parseRekordboxXml(xml);
    expect(again).toEqual(library);
    expect(again.tracks[0].attributes).toMatchObject({ Kind: "MP3 File", Size: "14893056", Colour: "0xFF007F", Comments: "warm-up & peak" });
    expect(again.playlists.map((p) => [p.path.join("/"), p.name, p.tracks.map((t) => t.trackId), p.missing])).toEqual([
      ["", "Friday at The Blue Light", ["104857602", "104857601", "104857603"], 0],
      ["Gigs", "Warm-up", ["104857602"], 0],
      ["Gigs/2024", "Garage & Afro", ["104857603", "104857601"], 0],
    ]);
    expect(locationPath(again.tracks[1].location!)).toBe("C:/Music/Café Nights.wav");
    expect(serializeRekordboxXml(again)).toBe(xml);
  });

  it("orders TRACK attributes as the spec does, then unknown ones in their own order", () => {
    const xml = serializeRekordboxXml({
      product: null,
      tracks: [track({ Zeta: "z", Colour: "0x00FF00", Location: "file://localhost/a.mp3", Name: "A", Alpha: "a", TrackID: "7", Tonality: "8A" })],
      playlists: [],
    });
    expect(xml).toContain('<TRACK TrackID="7" Name="A" Location="file://localhost/a.mp3" Tonality="8A" Colour="0x00FF00" Zeta="z" Alpha="a"/>');
    expect(parseRekordboxXml(xml).tracks[0].attributes).toEqual({ TrackID: "7", Name: "A", Location: "file://localhost/a.mp3", Tonality: "8A", Colour: "0x00FF00", Zeta: "z", Alpha: "a" });
    expect(ATTRIBUTE_ORDER.slice(0, 3)).toEqual(["TrackID", "Name", "Artist"]);
  });

  it("escapes XML-special characters, unicode and emoji everywhere, and keeps them through a parse", () => {
    const nasty = `Night <Bus> & "Quoted" 'Single' Café 東京 🔥\ttab\nline`;
    const t = track({ TrackID: "1", Name: nasty, Artist: "Ólafur Arnalds & Co", Comments: "a\u0000b", Location: "file://localhost/Caf%C3%A9%20%F0%9F%94%A5.mp3" });
    const input: RekordboxXmlInput = { product: { name: "M&K <x>", version: '"1"', company: "'c'" }, tracks: [t], playlists: [{ name: nasty, path: [nasty], tracks: [t] }] };
    const xml = serializeRekordboxXml(input);
    valid(xml);
    const parsed = parseRekordboxXml(xml);
    expect(parsed.product).toEqual({ name: "M&K <x>", version: '"1"', company: "'c'" });
    expect(parsed.tracks[0].attributes).toEqual({ ...t.attributes, Comments: "ab" });
    expect(parsed.playlists).toMatchObject([{ name: nasty, path: [nasty], missing: 0 }]);
  });

  it("rebuilds nested folders from paths, merging same-named siblings in first-seen order", () => {
    const a = track({ TrackID: "1", Location: "file://localhost/a.mp3" });
    const xml = serializeRekordboxXml({
      product: null,
      tracks: [a],
      playlists: [
        { name: "One", path: ["Gigs", "2024"], tracks: [a] },
        { name: "Top", path: [], tracks: [] },
        { name: "Two", path: ["Gigs"], tracks: [a, a] },
        { name: "Three", path: ["Gigs", "2024"], tracks: [a] },
      ],
    });
    expect(xmlSyntaxProblems(xml)).toEqual([]);
    expect(rekordboxFormatProblems(xml)).toEqual(["PRODUCT has Name, Version and Company"]);
    expect(xml).toMatch(/Name="ROOT" Count="2"[\s\S]*Name="Gigs" Count="2"[\s\S]*Name="2024" Count="2"[\s\S]*Name="One"[\s\S]*Name="Three"[\s\S]*Name="Two"[\s\S]*Name="Top"/);
    expect(parseRekordboxXml(xml).playlists.map((p) => `${p.path.join("/")}:${p.name}:${p.tracks.length}`)).toEqual(["Gigs/2024:One:1", "Gigs/2024:Three:1", "Gigs:Two:2", ":Top:0"]);
  });

  it("writes an empty library", () => {
    const xml = serializeRekordboxXml({ product: { name: "MixInKey", version: "1", company: "" }, tracks: [], playlists: [] });
    expect(xml).toContain('<COLLECTION Entries="0"/>');
    expect(xml).toContain('<NODE Type="0" Name="ROOT" Count="0"/>');
    valid(xml);
    expect(parseRekordboxXml(xml)).toEqual({ product: { name: "MixInKey", version: "1", company: "" }, tracks: [], playlists: [] });
  });

  it("drops playlist keys the parser couldn't resolve", () => {
    const xml = REKORDBOX_EXPORT.replace('<TRACK Key="104857603"/>\n      </NODE>', '<TRACK Key="999"/>\n      </NODE>');
    const library = parseRekordboxXml(xml);
    expect(library.playlists[0].missing).toBe(1);
    expect(parseRekordboxXml(serializeRekordboxXml(library)).playlists[0]).toMatchObject({ missing: 0, tracks: [{ trackId: "104857602" }, { trackId: "104857601" }] });
  });

  it("writes and re-reads a 5 000-track library quickly", () => {
    const tracks = Array.from({ length: 5000 }, (_, i) => track({ TrackID: String(i + 1), Name: `T${i} & co`, AverageBpm: "124.00", Location: `file://localhost/Music/T${i}.mp3` }));
    const started = performance.now();
    const xml = serializeRekordboxXml({ product: { name: "MixInKey", version: "1", company: "MixInKey" }, tracks, playlists: [{ name: "All", path: [], tracks }] });
    expect(parseRekordboxXml(xml).playlists[0].tracks).toHaveLength(5000);
    expect(performance.now() - started).toBeLessThan(1500);
    expect(rekordboxFormatProblems(xml)).toEqual([]);
  });
});

describe("the format checkers", () => {
  it("accept the real-looking export", () => {
    valid(REKORDBOX_EXPORT);
  });

  it.each([
    ['COLLECTION Entries="3"', 'COLLECTION Entries="4"', "COLLECTION Entries is the number of TRACKs"],
    ["Beatport/Amani%20Sol", "Beatport/Amani Sol", "TRACK 104857601: Location is a percent-encoded file://localhost/ URI with the file name"],
    ['Location="file://localhost/C:/Music/Caf%C3%A9%20Nights.wav"', 'Location="file:///C:/Music/Cafe.wav"', "TRACK 104857602: Location is a percent-encoded file://localhost/ URI with the file name"],
    ['AverageBpm="122.00"', 'AverageBpm="122,00"', "TRACK 104857601: AverageBpm is a number with a dot"],
    ['TotalTime="372"', 'TotalTime="372.4"', "TRACK 104857601: TotalTime is whole seconds"],
    ['DateAdded="2024-03-01"', 'DateAdded="01/03/2024"', "TRACK 104857601: DateAdded is yyyy-mm-dd"],
    ['Rating="204"', 'Rating="4"', "TRACK 104857601: Rating is 0, 51, 102, 153, 204 or 255"],
    ['Name="ROOT" Count="2"', 'Name="ROOT" Count="3"', "folder ROOT: Count is the number of child NODEs"],
    ['KeyType="0" Entries="3"', 'KeyType="0" Entries="2"', "playlist ROOT/Friday at The Blue Light: Entries is the number of TRACKs"],
    ['<TRACK Key="104857602"/>', '<TRACK Key="5"/>', "playlist ROOT/Friday at The Blue Light: every TRACK Key is a collection TrackID"],
    ['<TRACK Key="file://localhost/C:/Music/Caf%C3%A9%20Nights.wav"/>', '<TRACK Key="104857602"/>', "playlist ROOT/Gigs/Warm-up: every TRACK Key is a collection Location"],
    ['<DJ_PLAYLISTS Version="1.0.0">', '<DJ_PLAYLISTS Version="2">', 'root is DJ_PLAYLISTS Version="1.0.0"'],
  ])("flag %s → %s", (from, to, problem) => {
    const broken = REKORDBOX_EXPORT.replace(from, to);
    expect(broken).not.toBe(REKORDBOX_EXPORT);
    expect(rekordboxFormatProblems(broken)).toContain(problem);
  });

  it.each([
    ['Name="Umoya (Extended Mix)"', 'Name="Umoya & co"', /unexpected text/],
    ['Name="Umoya (Extended Mix)"', 'Name="Umoya <x>"', /unexpected text/],
    ['Name="Umoya (Extended Mix)"', 'Name="Umoya\nlines"', /raw tab or line break/],
    ['Name="Umoya (Extended Mix)"', 'Name="Umoya\u0001"', /illegal character U\+1/],
    ['Name="Umoya (Extended Mix)"', 'Name="Umoya&#1;"', /references an illegal character/],
    ['Composer=""', 'Name="x"', /repeats Name/],
    ["</COLLECTION>", "</COLLECTIONS>", /doesn't close/],
    ['<?xml version="1.0" encoding="UTF-8"?>', "", /declaration/],
  ])("the syntax check flags %s → %s", (from, to, problem) => {
    expect(xmlSyntaxProblems(REKORDBOX_EXPORT.replace(from, to)).join("\n")).toMatch(problem);
  });
});
