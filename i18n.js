// UI strings. English is the default. To add a language, copy the `en` block,
// translate the values, and add an option to the list in index.html.

export const STRINGS = {
  en: {
    parts: 'Parts',
    marks: 'Marks', join: 'Join', fix: 'Fix',
    open: '📤 Solve .ldr or .io',
    howTo: 'How this works →',
    source: 'Source',
    chain: 'Chain generator',
    working: 'Reading the part library…',
    tooMany: 'More than {n} joints: some of them share a colour.',
    board: 'Board', angle: 'Angle', level: 'Level (vertical axis)', remove: 'Remove',
    selected: 'Selected part', result: 'Result', tolerance: 'Red past (mm)',
    flip: 'Turned over',
    save: '💾 Save .ldr', reset: '🔄 Start over', undo: '↶ Undo', redo: '↷ Redo',
    snap: 'Snap', snapStud: 'Studs', snapHalf: 'Half studs', snapFree: 'Free',

    offBy: 'Off by {n} mm',
    loose: 'Nothing is fixed, so the whole thing can slide.',
    close: 'Close',

    // The report on a model from Studio.
    part: 'part', parts_: 'parts', joint: 'joint', joints: 'joints',
    summary: '{name} — {parts}, {joints}, {fixed} fixed, turning about {axis}',
    fixedStill: 'fixed still',
    turnsOnPin: 'turns {deg}° about its pin',
    unmarked: 'nothing marked, left alone',
    noHoles: 'no holes, left alone',
    turnsAndMoves: 'turns {deg}°, origin moves {studs} studs',
    counted: '{unknowns} unknowns, {equations} equations, {left}',
    noneLeft: 'nothing left loose', oneLeft: '1 way left to move', manyLeft: '{n} ways left to move',
    looseTag: 'loose', canStill: 'can still {how}', slide: 'slide', turn: 'turn', and: ' and ',
    worst: 'Off by {n} mm at worst.',
    fixMark: '{colour} fix mark', jointMark: '{colour} mark',
    strayAlone: 'WARNING  the {what} at {at} is the only one of its colour, nothing to meet, ignored',
    strayLost: "WARNING  the {what} at {at} is in no part's hole, ignored",
    restingOn: 'it is resting on {part}, whose holes this could not find',

    // What can be wrong with one.
    noMarks: 'no marker pins in that model: nothing to solve',
    noParts: 'no parts in that model',
    noJoints: 'nothing to join: two pins of one colour make a joint, and there are none',
    crossed: 'the marker at {at} lies across the others: every mark has to run along the same axis',
    notZip: 'not a zip file', damagedZip: 'damaged zip directory',
    zipMethod: '{name} is compressed in a way this does not read',
    zipMissing: 'no {name} inside that file',
  },

  es: {
    parts: 'Piezas',
    marks: 'Marcas', join: 'Unir', fix: 'Fijar',
    open: '📤 Resolver .ldr o .io',
    howTo: 'Cómo funciona →',
    source: 'Código',
    chain: 'Generador de cadenas',
    working: 'Leyendo la librería de piezas…',
    tooMany: 'Más de {n} uniones: algunas comparten color.',
    board: 'Tablero', angle: 'Ángulo', level: 'Nivel (eje vertical)', remove: 'Quitar',
    selected: 'Pieza seleccionada', result: 'Resultado', tolerance: 'Rojo a partir de (mm)',
    flip: 'Del revés',
    save: '💾 Guardar .ldr', reset: '🔄 Empezar de cero', undo: '↶ Deshacer', redo: '↷ Rehacer',
    snap: 'Rejilla', snapStud: 'Studs', snapHalf: 'Medios studs', snapFree: 'Libre',

    offBy: 'Se queda a {n} mm',
    loose: 'No hay nada fijo, así que el conjunto entero puede deslizarse.',
    close: 'Cerrar',

    part: 'pieza', parts_: 'piezas', joint: 'unión', joints: 'uniones',
    summary: '{name} — {parts}, {joints}, {fixed} fijaciones, girando sobre {axis}',
    fixedStill: 'fija',
    turnsOnPin: 'gira {deg}° sobre su pin',
    unmarked: 'sin marcas, no se toca',
    noHoles: 'sin agujeros, no se toca',
    turnsAndMoves: 'gira {deg}°, su origen se mueve {studs} studs',
    counted: '{unknowns} incógnitas, {equations} ecuaciones, {left}',
    noneLeft: 'nada queda suelto', oneLeft: 'queda 1 movimiento libre', manyLeft: 'quedan {n} movimientos libres',
    looseTag: 'suelta', canStill: 'aún puede {how}', slide: 'deslizarse', turn: 'girar', and: ' y ',
    worst: 'Se queda a {n} mm en el peor caso.',
    fixMark: 'marca de fijar {colour}', jointMark: 'marca {colour}',
    strayAlone: 'AVISO  la {what} en {at} es la única de su color, no tiene con qué unirse: ignorada',
    strayLost: 'AVISO  la {what} en {at} no está en el agujero de ninguna pieza: ignorada',
    restingOn: 'está sobre {part}, cuyos agujeros no se han podido encontrar',

    noMarks: 'ese modelo no tiene pines de marca: no hay nada que resolver',
    noParts: 'ese modelo no tiene piezas',
    noJoints: 'no hay nada que unir: dos pines del mismo color hacen una unión, y no hay ninguna',
    crossed: 'la marca en {at} está cruzada con las demás: todas tienen que ir en el mismo eje',
    notZip: 'no es un archivo zip', damagedZip: 'el directorio del zip está dañado',
    zipMethod: '{name} está comprimido de una forma que esto no lee',
    zipMissing: 'no hay ningún {name} dentro de ese archivo',
  },
};

// What was chosen before, or else what the browser is set to. The command line has no
// page and always speaks English.
const preferred = () => localStorage.getItem('lang') ?? navigator.language.slice(0, 2);
export let lang = typeof document === 'undefined' ? 'en' : preferred();
if (!STRINGS[lang]) lang = 'en';
export const setLang = (v) => { lang = v; localStorage.setItem('lang', v); };

export function translate(to, key, vars = {}) {
  return (STRINGS[to][key] ?? STRINGS.en[key] ?? key).replace(/\{(\w+)\}/g, (_, k) => vars[k]);
}
export const t = (key, vars) => translate(lang, key, vars);

// An error that can be told in any language by whoever catches it, and that reads in
// English to anybody who does not ask.
export const problem = (key, vars) =>
  Object.assign(new Error(translate('en', key, vars)), { key, vars });

// Fills every element carrying data-i18n="key".
export function applyLanguage() {
  document.documentElement.lang = lang;
  for (const el of document.querySelectorAll('[data-i18n]')) el.textContent = t(el.dataset.i18n);
  for (const el of document.querySelectorAll('[data-i18n-label]'))
    el.title = el.ariaLabel = t(el.dataset.i18nLabel);
}
