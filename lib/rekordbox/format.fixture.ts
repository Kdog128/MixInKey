/**
 * Test fixture and checkers for written `rekordbox.xml`:
 * - `REKORDBOX_EXPORT`: a real-looking Rekordbox 6 collection export (every
 *   documented TRACK attribute, beat grids, cues, nested folders, both key
 *   types).
 * - `rekordboxFormatProblems(xml)`: the rules of AlphaTheta's "XML file format
 *   for playlists sharing", one message per broken rule (`README.md`,
 *   "Format rules").
 * - `xmlSyntaxProblems(xml)`: strict XML 1.0 syntax for this element-only
 *   format, independent of `scanXml`: legal characters, a UTF-8 declaration,
 *   escaped `& < "` and controls in attribute values, valid references, no
 *   duplicate attributes, balanced tags, one root.
 */
import { scanXml } from "@/lib/rekordbox/xml";

export const REKORDBOX_EXPORT = `<?xml version="1.0" encoding="UTF-8"?>

<DJ_PLAYLISTS Version="1.0.0">
  <PRODUCT Name="rekordbox" Version="6.8.5" Company="AlphaTheta"/>
  <COLLECTION Entries="3">
    <TRACK TrackID="104857601" Name="Umoya (Extended Mix)" Artist="Amani Sol" Composer="" Album="Umoya EP" Grouping=""
           Genre="Afro House" Kind="MP3 File" Size="14893056" TotalTime="372" DiscNumber="0" TrackNumber="1" Year="2023"
           AverageBpm="122.00" DateModified="2024-02-28" DateAdded="2024-03-01" BitRate="320" SampleRate="44100"
           Comments="warm-up &amp; peak" PlayCount="7" LastPlayed="2024-11-15" Rating="204"
           Location="file://localhost/Users/dj/Music/Beatport/Amani%20Sol%20-%20Umoya%20(Extended%20Mix).mp3"
           Remixer="" Tonality="Am" Label="Sol Records" Mix="Extended Mix" Colour="0xFF007F">
      <TEMPO Inizio="0.025" Bpm="122.00" Metro="4/4" Battito="1"/>
      <POSITION_MARK Name="Drop" Type="0" Start="64.143" Num="0" Red="40" Green="226" Blue="20"/>
      <POSITION_MARK Name="" Type="4" Start="96.000" End="103.869" Num="-1"/>
    </TRACK>
    <TRACK TrackID="104857602" Name="Caf&#233; &lt;Nights&gt;" Artist="Ólafur Arnalds &amp; 東京" Composer="" Album=""
           Grouping="" Genre="Deep House" Kind="WAV File" Size="66150044" TotalTime="375" DiscNumber="0" TrackNumber="0"
           Year="0" AverageBpm="121.50" DateModified="2024-04-02" DateAdded="2024-04-02" BitRate="1411" SampleRate="44100"
           Comments="" PlayCount="0" Rating="0" Location="file://localhost/C:/Music/Caf%C3%A9%20Nights.wav" Remixer=""
           Tonality="8A" Label="" Mix=""/>
    <TRACK TrackID="104857603" Name="Hold the Light" Artist="Shy Margate" Composer="" Album="Hold the Light" Grouping=""
           Genre="UK Garage" Kind="AIFF File" Size="61213802" TotalTime="347" DiscNumber="1" TrackNumber="2" Year="2024"
           AverageBpm="132.00" DateModified="2024-05-10" DateAdded="2024-05-11" BitRate="1411" SampleRate="44100"
           Comments="" PlayCount="3" LastPlayed="2024-10-02" Rating="255"
           Location="file://localhost/Users/dj/Music/Shy%20Margate%20-%20Hold%20the%20Light%20%F0%9F%94%A5.aiff"
           Remixer="" Tonality="F#m" Label="Margate Tapes" Mix="" Colour="0x0000FF">
      <TEMPO Inizio="0.112" Bpm="132.00" Metro="4/4" Battito="1"/>
    </TRACK>
  </COLLECTION>
  <PLAYLISTS>
    <NODE Type="0" Name="ROOT" Count="2">
      <NODE Name="Friday at The Blue Light" Type="1" KeyType="0" Entries="3">
        <TRACK Key="104857602"/>
        <TRACK Key="104857601"/>
        <TRACK Key="104857603"/>
      </NODE>
      <NODE Name="Gigs" Type="0" Count="2">
        <NODE Name="Warm-up" Type="1" KeyType="1" Entries="1">
          <TRACK Key="file://localhost/C:/Music/Caf%C3%A9%20Nights.wav"/>
        </NODE>
        <NODE Name="2024" Type="0" Count="1">
          <NODE Name="Garage &amp; Afro" Type="1" KeyType="0" Entries="2">
            <TRACK Key="104857603"/>
            <TRACK Key="104857601"/>
          </NODE>
        </NODE>
      </NODE>
    </NODE>
  </PLAYLISTS>
</DJ_PLAYLISTS>
`;

interface Element {
  name: string;
  attributes: Record<string, string>;
  children: Element[];
}

function tree(xml: string): Element {
  const stack: Element[] = [{ name: "#document", attributes: {}, children: [] }];
  scanXml(xml, {
    open(name, attributes) {
      const element = { name, attributes, children: [] };
      stack[stack.length - 1].children.push(element);
      stack.push(element);
    },
    close: () => void stack.pop(),
  });
  return stack[0];
}

const children = (element: Element | undefined, name: string) => element?.children.filter((c) => c.name === name) ?? [];

const WHOLE = /^\d+$/;
const DECIMAL = /^\d+(\.\d+)?$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const FIELDS: [string, RegExp, string][] = [
  ["TotalTime", WHOLE, "whole seconds"],
  ["AverageBpm", DECIMAL, "a number with a dot"],
  ["SampleRate", DECIMAL, "a number with a dot"],
  ...["Size", "DiscNumber", "TrackNumber", "Year", "BitRate", "PlayCount"].map((name): [string, RegExp, string] => [name, WHOLE, "an integer"]),
  ...["DateAdded", "DateModified", "LastPlayed"].map((name): [string, RegExp, string] => [name, DATE, "yyyy-mm-dd"]),
  ["Rating", /^(0|51|102|153|204|255)$/, "0, 51, 102, 153, 204 or 255"],
  ["Colour", /^0x[0-9A-F]{6}$/i, "0xRRGGBB"],
];

/** `file://localhost/` + percent-encoded path (URI characters only, no spaces) ending in a file name with an extension. */
function locationOk(location: string | undefined): boolean {
  if (!location?.startsWith("file://localhost/") || !/^[\w\-.~!$&'()*+,;=:@%/]*$/.test(location) || /%(?![0-9A-F]{2})/i.test(location)) return false;
  try {
    decodeURIComponent(location);
  } catch {
    return false;
  }
  return /\/[^/]+\.[A-Za-z0-9]+$/.test(location);
}

/** Every broken rule of Rekordbox's XML format, as messages; [] when the file follows them all. */
export function rekordboxFormatProblems(xml: string): string[] {
  const problems: string[] = [];
  const check = (ok: boolean, problem: string) => void (ok || problems.push(problem));
  const [root] = tree(xml.replace(/^\uFEFF/, "")).children;
  check(root?.name === "DJ_PLAYLISTS" && root.attributes.Version === "1.0.0", 'root is DJ_PLAYLISTS Version="1.0.0"');
  const [product] = children(root, "PRODUCT");
  check(Boolean(product?.attributes.Name) && ["Version", "Company"].every((a) => product.attributes[a] != null), "PRODUCT has Name, Version and Company");

  const [collection] = children(root, "COLLECTION");
  const tracks = children(collection, "TRACK");
  check(collection?.attributes.Entries === String(tracks.length), "COLLECTION Entries is the number of TRACKs");
  const ids = new Set<string>();
  const locations = new Set<string>();
  for (const { attributes: a } of tracks) {
    const track = `TRACK ${a.TrackID ?? "?"}`;
    check(Boolean(a.TrackID) && !ids.has(a.TrackID), `${track}: TrackID is set and unique`);
    check(locationOk(a.Location), `${track}: Location is a percent-encoded file://localhost/ URI with the file name`);
    for (const [name, pattern, rule] of FIELDS) check(a[name] == null || pattern.test(a[name]), `${track}: ${name} is ${rule}`);
    ids.add(a.TrackID);
    locations.add(a.Location);
  }

  const nodes = children(children(root, "PLAYLISTS")[0], "NODE");
  check(nodes.length === 1 && nodes[0].attributes.Type === "0" && nodes[0].attributes.Name === "ROOT", 'PLAYLISTS holds one NODE Type="0" Name="ROOT"');
  const walk = (node: Element, path: string) => {
    const { Type, KeyType, Count, Entries } = node.attributes;
    if (Type === "0") {
      const subnodes = children(node, "NODE");
      check(subnodes.length === node.children.length && Count === String(subnodes.length), `folder ${path}: Count is the number of child NODEs`);
      for (const child of subnodes) walk(child, `${path}/${child.attributes.Name}`);
      return;
    }
    const keys = children(node, "TRACK").map((t) => t.attributes.Key);
    check(Type === "1", `${path}: NODE Type is 0 (folder) or 1 (playlist)`);
    check(KeyType === "0" || KeyType === "1", `playlist ${path}: KeyType is 0 (TrackID) or 1 (Location)`);
    check(keys.length === node.children.length && Entries === String(keys.length), `playlist ${path}: Entries is the number of TRACKs`);
    const known = KeyType === "1" ? locations : ids;
    check(keys.every((key) => known.has(key)), `playlist ${path}: every TRACK Key is a collection ${KeyType === "1" ? "Location" : "TrackID"}`);
  };
  if (nodes[0]) walk(nodes[0], "ROOT");
  return problems;
}

const NAME = "[A-Za-z_][\\w.-]*";
const VALUE = `"(?:[^"<&]|&(?:amp|lt|gt|quot|apos|#[0-9]+|#x[0-9A-Fa-f]+);)*"`;
const TOKEN = new RegExp(`<(${NAME})((?:\\s+${NAME}\\s*=\\s*${VALUE})*)\\s*(/?)>|</(${NAME})\\s*>|\\s+`, "y");
const ATTRIBUTE = new RegExp(`(${NAME})\\s*=\\s*(${VALUE})`, "g");
const isXmlChar = (cp: number) => cp === 0x9 || cp === 0xa || cp === 0xd || (cp >= 0x20 && cp <= 0xd7ff) || (cp >= 0xe000 && cp <= 0xfffd) || cp >= 0x10000;

/** Strict XML 1.0 problems for an element-only document with a UTF-8 declaration; [] when well-formed. */
export function xmlSyntaxProblems(xml: string): string[] {
  const problems: string[] = [];
  const declaration = '<?xml version="1.0" encoding="UTF-8"?>';
  if (!xml.startsWith(declaration)) problems.push("starts with the UTF-8 XML declaration");
  for (const ch of xml) if (!isXmlChar(ch.codePointAt(0)!)) problems.push(`illegal character U+${ch.codePointAt(0)!.toString(16).toUpperCase()}`);

  const stack: string[] = [];
  let roots = 0;
  TOKEN.lastIndex = xml.startsWith(declaration) ? declaration.length : 0;
  while (TOKEN.lastIndex < xml.length) {
    const at = TOKEN.lastIndex;
    const match = TOKEN.exec(xml);
    if (!match) {
      problems.push(`unexpected text at ${at}: ${JSON.stringify(xml.slice(at, at + 40))}`);
      break;
    }
    const [, open, attributes, selfClosing, close] = match;
    if (close && stack.pop() !== close) problems.push(`</${close}> doesn't close the open element`);
    if (!open) continue;
    if (stack.length === 0 && ++roots > 1) problems.push("more than one root element");
    const names = new Set<string>();
    for (const [, name, value] of attributes.matchAll(ATTRIBUTE)) {
      if (names.has(name)) problems.push(`<${open}> repeats ${name}`);
      names.add(name);
      if (/[\t\n\r]/.test(value)) problems.push(`<${open} ${name}> has a raw tab or line break (normalised to a space)`);
      for (const [, hex, dec] of value.matchAll(/&#(?:x([0-9A-Fa-f]+)|([0-9]+));/g)) {
        if (!isXmlChar(hex ? Number.parseInt(hex, 16) : Number(dec))) problems.push(`<${open} ${name}> references an illegal character`);
      }
    }
    if (!selfClosing) stack.push(open);
  }
  if (stack.length > 0) problems.push(`<${stack[stack.length - 1]}> is never closed`);
  if (roots === 0) problems.push("no root element");
  return problems;
}
