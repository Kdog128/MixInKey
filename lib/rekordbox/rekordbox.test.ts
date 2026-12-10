import { describe, expect, it } from "vitest";
import { enrichTrack, pickMatch, searchQuery, unmatchedId } from "@/lib/rekordbox/enrich";
import { locationPath, parseRekordboxXml, RekordboxError } from "@/lib/rekordbox/parse";
import { decodeEntities, scanXml, XmlError } from "@/lib/rekordbox/xml";
import type { TrackResult } from "@/lib/track";

const LIBRARY = `<?xml version="1.0" encoding="UTF-8"?>
<DJ_PLAYLISTS Version="1.0.0">
  <PRODUCT Name="rekordbox" Version="6.8.5" Company="AlphaTheta"/>
  <COLLECTION Entries="4">
    <TRACK TrackID="11" Name="Umoya (Extended Mix)" Artist="Amani Sol" Composer="" Album="Umoya EP" Grouping="" Genre="Afro House"
           Kind="MP3 File" Size="14000000" TotalTime="372" DiscNumber="0" TrackNumber="1" Year="2023" AverageBpm="122.00"
           DateAdded="2024-03-01" BitRate="320" SampleRate="44100" Comments="warm-up &amp; peak" PlayCount="7" Rating="204"
           Location="file://localhost/Users/dj/Music/Amani%20Sol%20-%20Umoya.mp3" Remixer="" Tonality="Am" Label="Sol Records" Mix="Extended Mix">
      <TEMPO Inizio="0.025" Bpm="122.00" Metro="4/4" Battito="1"/>
      <POSITION_MARK Name="Drop" Type="0" Start="64.1" Num="0"/>
    </TRACK>
    <TRACK TrackID="12" Name="Night &lt;Bus&gt;" Artist="Dex Carrow &amp; Kayla Strand" AverageBpm="131.50" Tonality="8A" TotalTime="288"
           Location="file://localhost/C:/Music/night%20bus.wav"/>
    <TRACK TrackID="13" Name="No Grid" Artist="Unknown" AverageBpm="0.00" Tonality="" TotalTime="0" Location="file://localhost/x.mp3"/>
    <TRACK TrackID="14" Name='Single "Quoted"' Artist='Shy Margate' AverageBpm="130" Tonality="F#m" TotalTime="315"/>
  </COLLECTION>
  <PLAYLISTS>
    <NODE Type="0" Name="ROOT" Count="3">
      <NODE Name="Friday at The Blue Light" Type="1" KeyType="0" Entries="4">
        <TRACK Key="11"/>
        <TRACK Key="12"/>
        <TRACK Key="99"/>
        <TRACK Key="14"/>
      </NODE>
      <NODE Name="Gigs" Type="0" Count="2">
        <NODE Name="By file" Type="1" KeyType="1" Entries="1">
          <TRACK Key="file://localhost/C:/Music/night%20bus.wav"/>
        </NODE>
        <NODE Name="Empty" Type="1" KeyType="0" Entries="0"/>
      </NODE>
    </NODE>
  </PLAYLISTS>
</DJ_PLAYLISTS>`;

describe("scanXml", () => {
  it("reports opens and closes, self-closing tags, decoded attributes, and skips prolog, comments and CDATA", () => {
    const events: string[] = [];
    scanXml(`<?xml version="1.0"?><!DOCTYPE a [<!ENTITY x "y">]><!-- hi --><a b="1 &amp; 2" c='&#x41;&#66;'><![CDATA[<not a tag>]]><d/>text</a>`, {
      open: (name, attrs, self) => events.push(`+${name}${self ? "/" : ""} ${JSON.stringify(attrs)}`),
      close: (name) => events.push(`-${name}`),
    });
    expect(events).toEqual([`+a {"b":"1 & 2","c":"AB"}`, "+d/ {}", "-d", "-a"]);
  });

  it("keeps a > inside a quoted attribute", () => {
    const names: string[] = [];
    scanXml(`<a title="x > y"><b/></a>`, { open: (_, attrs) => names.push(attrs.title ?? "") });
    expect(names).toEqual(["x > y", ""]);
  });

  it.each([
    ["<a><b></a>", /<\/a> closes <b>/],
    ["<a></a></b>", /More than one root|has no opening tag/],
    ["<a>", /never closed/],
    ["<a></a><b/>", /More than one root/],
    ["just text", /No XML elements/],
    ["<a><b c=unquoted/></a>", /Malformed tag/],
  ])("rejects %s", (xml, message) => {
    expect(() => scanXml(xml, { open: () => {} })).toThrow(message);
    expect(() => scanXml(xml, { open: () => {} })).toThrow(XmlError);
  });

  it("decodes entities and leaves unknown ones", () => {
    expect(decodeEntities("a &lt;b&gt; &quot;c&quot; &apos;d&apos; &#233; &#xE9; &nope;")).toBe(`a <b> "c" 'd' é é &nope;`);
  });
});

describe("parseRekordboxXml", () => {
  const library = parseRekordboxXml(LIBRARY);

  it("reads the product and every collection track's attributes", () => {
    expect(library.product).toEqual({ name: "rekordbox", version: "6.8.5", company: "AlphaTheta" });
    expect(library.tracks.map((t) => t.trackId)).toEqual(["11", "12", "13", "14"]);
    expect(library.tracks[0]).toMatchObject({
      name: "Umoya (Extended Mix)",
      artist: "Amani Sol",
      album: "Umoya EP",
      genre: "Afro House",
      label: "Sol Records",
      mix: "Extended Mix",
      bpm: 122,
      tonality: "Am",
      camelot: "8A",
      musicalKey: "Am",
      durationSeconds: 372,
      location: "file://localhost/Users/dj/Music/Amani%20Sol%20-%20Umoya.mp3",
      year: 2023,
      playCount: 7,
      rating: 204,
      dateAdded: "2024-03-01",
    });
    expect(library.tracks[0].attributes.Comments).toBe("warm-up & peak");
  });

  it("decodes names, reads Camelot tonality as is, and treats 0 BPM / empty key / 0 s as unknown", () => {
    expect(library.tracks[1]).toMatchObject({ name: "Night <Bus>", artist: "Dex Carrow & Kayla Strand", bpm: 131.5, camelot: "8A", musicalKey: "Am" });
    expect(library.tracks[2]).toMatchObject({ bpm: null, tonality: null, camelot: null, durationSeconds: null });
    expect(library.tracks[3]).toMatchObject({ name: 'Single "Quoted"', camelot: "11A", location: null });
  });

  it("lists playlists depth-first with their folder path, resolving keys by TrackID or Location", () => {
    expect(library.playlists.map((p) => [p.path.join(" / "), p.name, p.tracks.map((t) => t.trackId), p.missing])).toEqual([
      ["", "Friday at The Blue Light", ["11", "12", "14"], 1],
      ["Gigs", "By file", ["12"], 0],
      ["Gigs", "Empty", [], 0],
    ]);
  });

  it("an empty playlist or folder doesn't knock later playlists out of their folder", () => {
    const xml = `<DJ_PLAYLISTS Version="1.0.0"><COLLECTION Entries="1"><TRACK TrackID="1" Name="A" Artist="X"/></COLLECTION><PLAYLISTS>
      <NODE Type="0" Name="ROOT">
        <NODE Type="0" Name="Gigs">
          <NODE Type="1" Name="Empty" KeyType="0" Entries="0"/>
          <NODE Type="0" Name="Empty folder"/>
          <NODE Type="1" Name="Friday" KeyType="0" Entries="1"><TRACK Key="1"/></NODE>
        </NODE>
        <NODE Type="1" Name="Top" KeyType="0" Entries="1"><TRACK Key="1"/></NODE>
      </NODE></PLAYLISTS></DJ_PLAYLISTS>`;
    expect(parseRekordboxXml(xml).playlists.map((p) => [p.path.join(" / "), p.name])).toEqual([
      ["Gigs", "Empty"],
      ["Gigs", "Friday"],
      ["", "Top"],
    ]);
  });

  it("accepts a byte-order mark and an export with no playlists", () => {
    const bare = parseRekordboxXml(`\uFEFF<DJ_PLAYLISTS Version="1.0.0"><COLLECTION Entries="0"></COLLECTION></DJ_PLAYLISTS>`);
    expect(bare).toEqual({ product: null, tracks: [], playlists: [] });
  });

  it("explains files that aren't XML or aren't a Rekordbox export", () => {
    expect(() => parseRekordboxXml("<DJ_PLAYLISTS><COLLECTION></DJ_PLAYLISTS>")).toThrow(RekordboxError);
    expect(() => parseRekordboxXml("<DJ_PLAYLISTS><COLLECTION></DJ_PLAYLISTS>")).toThrow(/isn't valid XML/);
    expect(() => parseRekordboxXml(`<plist version="1.0"><dict/></plist>`)).toThrow(/isn't a Rekordbox library export/);
    expect(() => parseRekordboxXml("")).toThrow(RekordboxError);
  });

  it("turns Location URIs into paths", () => {
    expect(locationPath("file://localhost/Users/dj/Music/Amani%20Sol%20-%20Umoya.mp3")).toBe("/Users/dj/Music/Amani Sol - Umoya.mp3");
    expect(locationPath("file://localhost/C:/Music/night%20bus.wav")).toBe("C:/Music/night bus.wav");
    expect(locationPath("file:///Volumes/USB/100%.mp3")).toBe("/Volumes/USB/100%.mp3");
  });

  it("parses a 5 000-track library quickly", () => {
    const tracks = Array.from({ length: 5000 }, (_, i) => `<TRACK TrackID="${i}" Name="T${i}" Artist="A" AverageBpm="124.00" Tonality="Am" TotalTime="360"><TEMPO Inizio="0" Bpm="124" Metro="4/4" Battito="1"/><POSITION_MARK Name="" Type="0" Start="1" Num="-1"/></TRACK>`).join("");
    const keys = Array.from({ length: 5000 }, (_, i) => `<TRACK Key="${i}"/>`).join("");
    const xml = `<DJ_PLAYLISTS Version="1.0.0"><COLLECTION Entries="5000">${tracks}</COLLECTION><PLAYLISTS><NODE Type="0" Name="ROOT"><NODE Type="1" Name="All" KeyType="0">${keys}</NODE></NODE></PLAYLISTS></DJ_PLAYLISTS>`;
    const started = performance.now();
    const parsed = parseRekordboxXml(xml);
    expect(parsed.playlists[0].tracks).toHaveLength(5000);
    expect(performance.now() - started).toBeLessThan(1500);
  });
});

describe("enrich", () => {
  const [umoya, nightBus, noGrid] = parseRekordboxXml(LIBRARY).tracks;
  const result = (over: Partial<TrackResult>): TrackResult => ({
    id: "sp1",
    name: "Umoya",
    artist: "Amani Sol",
    artist_id: "ar1",
    album: "Umoya",
    image: "https://img/umoya.jpg",
    preview_url: null,
    duration_ms: 371000,
    popularity: 41,
    explicit: false,
    release_date: "2023-05-05",
    ...over,
  });

  it("searches for the first artist and the title without version credits", () => {
    expect(searchQuery(umoya)).toBe("Amani Sol Umoya");
    expect(searchQuery(nightBus)).toBe("Dex Carrow Night <Bus>");
  });

  it("matches the result with the same base title and a shared artist word", () => {
    const results = [result({ id: "x", name: "Umoya", artist: "Someone Else" }), result({ id: "y", name: "Umoya - Radio Edit" })];
    expect(pickMatch(umoya, results)?.id).toBe("y");
    expect(pickMatch(umoya, [result({ name: "Umoyaz" })])).toBeNull();
    expect(pickMatch(umoya, [])).toBeNull();
  });

  it("keeps Rekordbox's BPM and key and fills the rest from the pipeline, with both readings as sources", () => {
    const track = enrichTrack(umoya, result({}), { bpm: 121, musical_key: "Em", camelot: { label: "9A" }, source: "reccobeats" });
    expect(track).toMatchObject({
      spotify_id: "sp1",
      title: "Umoya (Extended Mix)",
      artist: "Amani Sol",
      album: "Umoya EP",
      mix: "Extended Mix",
      bpm: 122,
      camelot: "8A",
      musical_key: "Am",
      artwork_url: "https://img/umoya.jpg",
      duration_ms: 372000,
      popularity: 41,
      provider: "rekordbox",
      genres: ["Afro House"],
    });
    expect(track.sources).toEqual([
      { kind: "provider", label: "Rekordbox", bpm: 122, camelot: "8A" },
      { kind: "provider", label: "reccobeats", bpm: 121, camelot: "9A" },
    ]);
  });

  it("takes the pipeline's BPM and key when Rekordbox has none", () => {
    const track = enrichTrack(noGrid, result({ id: "sp3", name: "No Grid", artist: "Unknown" }), { bpm: 126, musical_key: "Em", camelot: { label: "9A" }, source: "getsongbpm" });
    expect(track).toMatchObject({ bpm: 126, camelot: "9A", musical_key: "Em", provider: "getsongbpm", duration_ms: 371000 });
  });

  it("an unmatched track keeps Rekordbox's data under a rekordbox: id", () => {
    expect(enrichTrack(nightBus, null, null)).toMatchObject({ spotify_id: unmatchedId(nightBus), title: "Night <Bus>", bpm: 131.5, camelot: "8A", artwork_url: null, duration_ms: 288000 });
    expect(unmatchedId(nightBus)).toMatch(/^rekordbox:[0-9a-z]+$/);
  });

  it("unmatched ids follow the file, not the collection's TrackID", () => {
    const other = { ...nightBus, name: "Different Song", location: "file://localhost/Users/dj/Other/Different.mp3" };
    // Same TrackID (12) in another collection, different file: different ids.
    expect(unmatchedId(other)).not.toBe(unmatchedId(nightBus));
    // The same file re-imported with a new TrackID: the same id, so the append import still spots it.
    expect(unmatchedId({ ...nightBus, trackId: "907" })).toBe(unmatchedId(nightBus));
  });

  it("prefers an exact title anywhere in the results over a prefix match", () => {
    const one = { ...umoya, name: "One", artist: "Amani Sol", durationSeconds: 300 };
    const results = [result({ id: "longer", name: "One More Time", duration_ms: 320_000 }), result({ id: "exact", name: "One" })];
    expect(pickMatch(one, results)?.id).toBe("exact");
  });

  it("takes a prefix match only when the lengths agree, so 'One' never becomes 'One More Time'", () => {
    const one = { ...umoya, name: "One", artist: "Amani Sol", durationSeconds: 300 };
    expect(pickMatch(one, [result({ id: "longer", name: "One More Time", duration_ms: 320_000 })])).toBeNull();
    expect(pickMatch({ ...one, durationSeconds: null }, [result({ id: "longer", name: "One More Time", duration_ms: 300_000 })])).toBeNull();
    const gypsy = { ...umoya, name: "Gypsy Woman She's Homeless", artist: "Amani Sol", durationSeconds: 301 };
    expect(pickMatch(gypsy, [result({ id: "short-title", name: "Gypsy Woman", duration_ms: 300_000 })])?.id).toBe("short-title");
  });
});
