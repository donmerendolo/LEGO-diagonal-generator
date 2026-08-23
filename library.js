// The LDraw part library, asked one question only: where are a part's holes?
//
// Studio ships the library, so there is no list of Technic parts to keep here.
// A part's own .dat says where its holes are, the same way the chain generator
// took every diameter off the model instead of writing it down.
//
// A hole is a sub-file whose name begins beamhol, connhol, peghol, or axlehol —
// with the axle ones also written axl2hol, axl3hol and so on up, one family and not
// four — and its own origin is the centre of the hole. Not everything with "hol" in
// the name is one, which is why the name has to *begin* that way: npeghole and
// npeghol4 are the rim *between* two holes, half a stud off, and a beam that offered
// a hole there would be lying. The same anchoring keeps out Duplo's daxlehole and a
// click hinge's clikhole, which take nothing this tool can join.
//
// If a hole shape ever turns up under a name not on that list, nothing here goes
// quietly wrong: a marker pin that lands on it belongs to no part, and the tool
// says so and names the pin.

import { apply, mul, parseModel } from './ldraw.js';

const DEFAULT_ROOTS = [
  'C:/Program Files/Studio 2.0/ldraw',
  'C:/Program Files (x86)/Studio 2.0/ldraw',
  'C:/Users/Public/Documents/LDraw',
  '/usr/share/ldraw',
  `${Deno.env.get('HOME') ?? ''}/ldraw`,
];

export function findLibrary(given) {
  for (const root of [given, Deno.env.get('LDRAWDIR'), ...DEFAULT_ROOTS]) {
    try {
      if (root && Deno.statSync(`${root}/parts`).isDirectory) return root;
    } catch { /* next */ }
  }
  return null;
}

// Sub-file names carry their own folder ("s/32271s01.dat", "48/4-4cyli.dat"), so
// only the library roots have to be tried.
//
// UnOfficial among them: Studio keeps every part LDraw has not adopted yet
// there, which is most of the ones released in the last few years. Leaving it out
// does not fail loudly — the part simply has no holes, and every marker pin in it
// is reported as belonging to nothing.
const SEARCH = ['parts', 'p', 'UnOfficial/parts', 'UnOfficial/p'];

const files = new Map();
function readPart(root, name) {
  if (!files.has(name)) {
    let found = null;
    for (const dir of SEARCH) {
      try {
        found = { primitive: dir.endsWith('p'), text: Deno.readTextFileSync(`${root}/${dir}/${name}`) };
        break;
      } catch { /* next */ }
    }
    files.set(name, found);
  }
  return files.get(name);
}

// An axle hole takes an axle and will not let it turn; a pin hole is round and
// will. Both take an axle pin, so either can be marked, but a drawing that shows
// them alike is a drawing that has to be double checked against the real part.
//
// ---------------------------------------------------------------------------
// Which primitives are holes, taken family by family from the LDraw Primitives
// Reference and not from whatever last turned up in a model that would not close.
// https://wiki.ldraw.org/wiki/Primitives_Reference
//
// LDraw itself says nothing about where parts connect — the library is geometry and
// the connection data every editor needs is each editor's own problem. So a list is
// unavoidable. What is avoidable is a list discovered one bug at a time, and that is
// what the reference and the check in test.js are between them for: the reference
// closes it by family, and the check fails the day a family appears that nobody here
// has ever looked at.
//
// The reference separates a whole hole — "produces a technic axle hole with the disc
// ends and all sides" — from the pieces it is built out of — "produces the outer
// edges of the teeth", "a 1LDu long section of outer sides". That distinction does
// not matter here: every piece of a hole shares the hole's own axis, and all that is
// asked of a hole is where it is across the turning plane. A repeat costs nothing,
// and a part that draws only a piece is still found.
//
// What matters is the two that are neither: a shape that is not on the hole's axis,
// and a shape that is male.
const HOLE = [
  // Technic axle holes: whole ones, and the edges, teeth, perimeters, tooth surfaces
  // and end surfaces that make them. axlehol0 is in there too — the reference's
  // invisible "axle hole hint", which an author adds precisely so that a tool can
  // find a hole no primitive could draw.
  //
  // The character after "hol" is checked because two neighbours are axles and not
  // holes at all: axlehols is "Axle Sloped" and axleend is "Axle End Surface". The
  // end surfaces that do count are the numbered ones, axl2end and its kin.
  /^axle(hol[0-9e]|ho1)/,
  /^axl[2-9](hol[0-9e]|ho1|end)/,
  // Connector peg holes, in beams and everywhere else. Anchored at the start, which
  // is the whole of what keeps npeghole out of it.
  /^(peghol|connhol|beamhol)/,
  // A bush is not in the reference's hole families at all — it is filed under the
  // primitives that build bush *parts*. But its bore takes an axle, and it is how an
  // axle connector draws its sockets, so the bodies count. Only the bodies: bush1 is
  // a collar and bush2 an end cap, and part 2714 uses four collars to round off a
  // stop where there is no bore at all.
  /^bush(0|3)?$/,
  // The hole an axle goes through in a wheel.
  /^wpinhol/,
];

// The other half of the classification, and the reason it can be checked: everything
// in the library that says "hole" or "bush" or "socket" and is deliberately not one.
export const NOT_HOLE = [
  [/^npeghol/, 'the negative: it fills the gap between two holes, half a stud off one'],
  [/^bush(1|2|loc)|^bushlock$|^steerend$/, 'a collar, an end cap or a castellation'],
  [/^(connect|confric)/, 'a connector peg — male, and the hole in it is its own'],
  [/^(axleend|axlehols|axlecaph|axleconnect)/, 'an axle: an end, a slope, a cap, a joint'],
  [/^(ballsocket|joint)/, 'a ball joint, which does not turn in a plane'],
  [/^(d(axlehol|axlehub|connhol|npeghol)|duplo)/, 'Duplo'],
  [/^(clikhole|bowlball|hipstudh|stud)/, 'not a Technic connection'],
];

const base = (name) => name.split('/').pop().replace(/\.dat$/i, '').toLowerCase();
export const isHole = (name) => HOLE.some((re) => re.test(base(name)));
const isAxle = (name) => /^(axl|bush)/.test(base(name)) && isHole(name);

export const partText = (root, name) => readPart(root, name)?.text ?? null;

function walk(root, name, m, t, out, depth) {
  if (isHole(name)) { out.push({ at: t, axle: isAxle(name) }); return; }
  const file = readPart(root, name);
  // Primitives that are not holes are cylinders, discs and edges: nothing below
  // them is a connection point, and there are thousands of them.
  if (!file || file.primitive || depth > 6) return;
  for (const l of parseModel(file.text)) {
    if (!l.part) continue;
    walk(root, l.part, mul(m, l.m), apply(m, t, l.t), out, depth + 1);
  }
}

const holes = new Map();
export function holesOf(root, part) {
  if (!holes.has(part)) {
    const out = [];
    walk(root, part, [1, 0, 0, 0, 1, 0, 0, 0, 1], [0, 0, 0], out, 0);
    holes.set(part, out);
  }
  return holes.get(part);
}

// The description is the first comment line, except in the unofficial files,
// which open with "0 FILE <name>" and put it on the line after. LDraw also pads
// its descriptions into columns, and nothing here wants that.
export function describe(root, part) {
  for (const line of readPart(root, part)?.text.split(/\r?\n/, 3) ?? []) {
    const said = line.replace(/^0\s*/, '').replace(/\s+/g, ' ').trim();
    if (said && !/^(FILE|Name:)\b/i.test(said)) return said;
  }
  return part;
}

// Colour names, so the report can say "the Tan joint" and you can find it in
// Studio by looking rather than by counting.
let names = null;
export function colourName(root, code) {
  if (!names) {
    names = new Map();
    try {
      for (const line of Deno.readTextFileSync(`${root}/LDConfig.ldr`).split(/\r?\n/)) {
        const m = line.match(/^0\s+!COLOUR\s+(\S+).*?\sCODE\s+(\d+)/);
        if (m) names.set(+m[2], m[1].replace(/_/g, ' '));
      }
    } catch { /* names are a nicety */ }
  }
  return names.get(code) ?? `colour ${code}`;
}
