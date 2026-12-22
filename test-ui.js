// deno run -A test-ui.js            (or with CHROME=path/to/a/chromium/browser)
//
// The board, driven the way a person drives it: a real browser with nobody looking at
// it, real mouse, touch and key events, and what is on the screen afterwards. The maths
// is test.js's business; what is here is everything between a finger and the solver.
//
// No test framework and no driver to install. Chrome and Edge both take orders over a
// websocket, and the handful this needs fit in one function.

const BROWSERS = [
  Deno.env.get('CHROME'),
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser',
];
const exists = (path) => { try { return Deno.statSync(path).isFile; } catch { return false; } };
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

async function until(what, check) {
  for (const end = Date.now() + 10_000; Date.now() < end; await sleep(25)) {
    const got = await check();
    if (got) return got;
  }
  throw new Error(`gave up waiting for ${what}`);
}

// ---------- the site and the browser ----------

const HERE = import.meta.dirname;
const TYPES = { html: 'text/html', js: 'text/javascript', png: 'image/png' };
const server = Deno.serve({ port: 0, hostname: '127.0.0.1', onListen() {} }, async (req) => {
  const { pathname } = new URL(req.url);
  const path = pathname === '/' ? '/index.html' : pathname;
  try {
    return new Response(await Deno.readFile(HERE + path),
      { headers: { 'content-type': TYPES[path.split('.').pop()] ?? 'text/plain' } });
  } catch { return new Response('', { status: 404 }); }
});
const SITE = `http://127.0.0.1:${server.addr.port}/`;

const exe = BROWSERS.find((path) => path && exists(path));
if (!exe) throw new Error('no Chrome, Chromium or Edge found. Set CHROME to one.');
const profile = Deno.makeTempDirSync();
const browser = new Deno.Command(exe, {
  args: ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`,
    '--no-first-run', '--window-size=1300,900',
    // A runner is thrown away afterwards and may not allow the sandbox at all.
    ...(Deno.env.get('CI') ? ['--no-sandbox'] : []), 'about:blank'],
  stdout: 'null', stderr: 'null',
}).spawn();

// The browser picks a free port and says which in a file of its own.
const [port, path] = await until('the browser to start', () => {
  try {
    const said = Deno.readTextFileSync(`${profile}/DevToolsActivePort`).split('\n');
    return said.length > 1 && said;
  } catch { return null; }
});
const socket = new WebSocket(`ws://127.0.0.1:${port}${path}`);
await new Promise((done, fail) => { socket.onopen = done; socket.onerror = fail; });

const waiting = new Map();
const thrown = new Map();                        // by page, what broke in it
let calls = 0;
socket.onmessage = ({ data }) => {
  const said = JSON.parse(data);
  if (said.method === 'Runtime.exceptionThrown')
    thrown.set(said.sessionId, said.params.exceptionDetails.exception?.description
      ?? said.params.exceptionDetails.text);
  const [done, fail] = waiting.get(said.id) ?? [];
  waiting.delete(said.id);
  if (said.error) fail?.(new Error(said.error.message)); else done?.(said.result);
};
const send = (method, params = {}, sessionId) => new Promise((done, fail) => {
  waiting.set(++calls, [done, fail]);
  socket.send(JSON.stringify({ id: calls, method, params, sessionId }));
});

// ---------- one page, and the hands on it ----------

// Each check gets a browser context to itself, which is a browser nobody has used yet:
// what one leaves in localStorage the next never sees.
async function openPage({ lang = 'en-US', phone = false } = {}) {
  const { browserContextId } = await send('Target.createBrowserContext');
  const { targetId } = await send('Target.createTarget', { url: 'about:blank', browserContextId });
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
  const cdp = (method, params) => send(method, params, sessionId);
  const { userAgent } = await send('Browser.getVersion');
  await send('Browser.setDownloadBehavior', { behavior: 'deny', browserContextId });
  await cdp('Runtime.enable');
  await cdp('Emulation.setFocusEmulationEnabled', { enabled: true });
  await cdp('Emulation.setUserAgentOverride', { userAgent, acceptLanguage: lang });

  const size = (width, height) => cdp('Emulation.setDeviceMetricsOverride',
    { width, height, deviceScaleFactor: 1, mobile: phone });
  await size(...(phone ? [390, 800] : [1300, 900]));
  await cdp('Emulation.setTouchEmulationEnabled', { enabled: phone, maxTouchPoints: phone ? 2 : 1 });

  const run = async (expression) => {
    const { result, exceptionDetails } = await cdp('Runtime.evaluate',
      { expression, returnByValue: true, awaitPromise: true });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? expression);
    return result.value;
  };
  const drawn = () => run('new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())))');
  const open = async () => {
    const mark = calls;
    await cdp('Page.navigate', { url: `${SITE}?${mark}` });
    await until('the page to load', () => run(
      `location.search === '?${mark}' && document.readyState === 'complete'`).catch(() => false));
    await drawn();
  };

  const at = (selector) => run(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    if (!el) throw new Error('nothing matches ' + ${JSON.stringify(selector)});
    el.scrollIntoView({ block: 'nearest' });
    const r = el.getBoundingClientRect();
    return [r.x + r.width / 2, r.y + r.height / 2];
  })()`);

  const mouse = (type, [x, y], { button = 'left', down = true } = {}) => cdp('Input.dispatchMouseEvent',
    { type, x, y, button, buttons: down ? (button === 'left' ? 1 : 2) : 0, clickCount: 1 });
  const press = async (point, how) => { await mouse('mouseMoved', point, { button: 'none', down: false }); await mouse('mousePressed', point, how); };
  const moveTo = (point, how) => mouse('mouseMoved', point, how);
  const release = async (point, how) => { await mouse('mouseReleased', point, { ...how, down: false }); await drawn(); };
  const click = async (selector) => { const p = await at(selector); await press(p); await release(p); };
  // By so many pixels, a little at a time, as a hand would.
  const drag = async (from, ...by) => {
    const start = typeof from === 'string' ? await at(from) : from;
    let last = start;
    await press(start);
    for (const [dx, dy] of by) {
      const to = [start[0] + dx, start[1] + dy];
      for (let i = 1; i <= 4; i++)
        await moveTo([last[0] + (to[0] - last[0]) * i / 4, last[1] + (to[1] - last[1]) * i / 4]);
      last = to;
    }
    await release(last);
  };
  const touch = (type, ...points) => cdp('Input.dispatchTouchEvent',
    { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });

  // The codes of the keys that are not a letter or a digit, whose code is themselves.
  const KEYS = { Delete: 46, Escape: 27, '.': 190, '-': 189 };
  const key = async (name, { ctrl = false } = {}) => {
    const shared = { key: name, code: name, windowsVirtualKeyCode: KEYS[name] ?? name.toUpperCase().charCodeAt(0),
                     modifiers: ctrl ? 2 : 0 };
    const text = name.length > 1 || ctrl ? {} : { text: name };
    await cdp('Input.dispatchKeyEvent', { type: 'keyDown', ...shared, ...text });
    await cdp('Input.dispatchKeyEvent', { type: 'keyUp', ...shared });
    await drawn();
  };
  const value = (id) => run(`document.getElementById('${id}').value`);

  return {
    broke: () => thrown.get(sessionId),
    run, open, at, size, press, moveTo, release, click, drag, touch, key, value, drawn,
    undo: () => key('z', { ctrl: true }),
    type: async (id, text) => {
      await click(`#${id}`);
      await run(`document.getElementById('${id}').select()`);
      for (const c of text) await key(c);
      return value(id);
    },
    leave: async () => { await run('document.activeElement.blur()'); await drawn(); },
    parts: () => run(`document.querySelectorAll('#scene > g[data-p]').length`),
    where: () => run(`[...document.querySelectorAll('#scene > g[data-p]')]
      .map((g) => g.dataset.p + g.getAttribute('transform').replace(/\\s+/g, ' ')).join(' | ')`),
    marked: () => run(`document.querySelectorAll('#scene circle[r="7"]').length`),
    off: () => run(`+document.getElementById('off').textContent.match(/[\\d.]+/)[0]`),
    view: () => run(`document.getElementById('board').getAttribute('viewBox').split(' ').map(Number)`),
    upload: async (name) => {
      // Open from the start and filled in at the end, so it is the text that says when.
      const first = await run(`document.getElementById('output').textContent`);
      const { root } = await cdp('DOM.getDocument');
      const { nodeId } = await cdp('DOM.querySelector', { nodeId: root.nodeId, selector: '#file' });
      await cdp('DOM.setFileInputFiles', { nodeId, files: [`${HERE}/${name}`] });
      return until('the report', () => run(`(() => { const said = document.getElementById('output').textContent;
        return said !== ${JSON.stringify(first)} && !/^(Reading|Leyendo)/.test(said) && said; })()`));
    },
    close: () => send('Target.disposeBrowserContext', { browserContextId }),
  };
}

// ---------- the checks ----------

const same = (what, got, want) => {
  if (JSON.stringify(got) !== JSON.stringify(want))
    throw new Error(`${what}: ${JSON.stringify(got)} != ${JSON.stringify(want)}`);
};
const near = (what, got, want, tol = 0.01) => {
  if (!(Math.abs(got - want) <= tol)) throw new Error(`${what}: ${got} != ${want}`);
};

const checks = [];
const check = (name, body, how) => checks.push({ name, body, how });
const beam = (n) => `#partPick [data-spec="${{ 3: 2, 7: 4 }[n]}"]`;
const BENT = '#partPick [data-spec="11"]';        // the 3 x 3, whose handle runs along an arm
const hole = (part, i) => `circle[data-p="${part}"][data-h="${i}"]`;

check('a number can be typed whole, sign and decimals included', async (p) => {
  await p.click(beam(7));
  for (const [id, text] of [['i-angle', '1.5'], ['i-angle', '-45'], ['i-level', '-1'], ['tolerance', '0.05']]) {
    same(`${id} while typing`, await p.type(id, text), text);
    await p.leave();
    same(`${id} afterwards`, await p.value(id), text);
  }
});

check('typing an angle swings a part about its pin, and two pins hold it', async (p) => {
  await p.click(beam(7));
  await p.click('[data-tool="fix"]');
  await p.click(hole(1, 0));
  await p.type('i-angle', '90');
  near('still on its pin', await p.off(), 0);
  same('and it did turn', /rotate\(-90\)/.test(await p.where()), true);
  await p.click(hole(1, 6));
  same('with two there is no angle to type', await p.run(`document.getElementById('i-angle').disabled`), true);
});

check('only looking into a field costs no history', async (p) => {
  await p.click(beam(7));
  await p.click(beam(7));
  await p.undo();
  await p.click('#i-angle');
  same('redo is still there', await p.run(`document.getElementById('redo').disabled`), false);
});

check('an undone angle can be typed again and undone again', async (p) => {
  await p.click(beam(7));
  for (const angle of ['45', '90']) {
    await p.type('i-angle', angle);
    await p.undo();
    same(`${angle} undone`, await p.value('i-angle'), '0');
    same('and only that', await p.parts(), 1);
  }
});

check('the handle turns the part, in one step of undo', async (p) => {
  await p.click(beam(7));
  await p.drag('[data-rot]', [0, 80], [-20, 100]);
  same('it turned', +(await p.value('i-angle')) < -45, true);
  await p.undo();
  same('and back', [await p.value('i-angle'), await p.parts()], ['0', 1]);
});

check('no hole is covered by the handle of its own part', async (p) => {
  await p.click(BENT);
  for (let i = 0; i < 5; i++) {
    const [x, y] = await p.at(hole(1, i));
    same(`hole ${i}`, await p.run(`document.elementFromPoint(${x}, ${y}).dataset.h`), String(i));
  }
});

check('the palette adds one part per gesture, whatever the hand does', async (p) => {
  await p.drag(beam(7), [10, 0]);
  same('a shaky click', await p.parts(), 1);
  await p.drag(beam(7), [400, 0]);
  same('a drag onto the board', await p.parts(), 2);
  await p.drag(beam(7), [400, 0], [0, 0]);
  same('a drag out and back', await p.parts(), 3);
});

check('on a phone the palette scrolls without adding, and a tap adds', async (p) => {
  const [x, y] = await p.at(beam(3));
  await p.touch('touchStart', [x, y]);
  for (let i = 1; i <= 10; i++) { await p.touch('touchMove', [x, y - 15 * i]); await sleep(16); }
  await p.touch('touchEnd');
  await until('the palette to scroll', () => p.run(`document.querySelector('.scroll').scrollTop > 0`));
  same('after scrolling', await p.parts(), 0);
  await sleep(500);                               // or the tap only stops the scrolling
  const spot = await p.at(beam(3));
  await p.touch('touchStart', spot);
  await p.touch('touchEnd');
  await until('the tapped part', async () => await p.parts() === 1);
}, { phone: true });

check('keys do nothing in the middle of a drag', async (p) => {
  await p.click(beam(7));
  const [x, y] = await p.at(hole(1, 2));
  await p.press([x, y]);
  await p.moveTo([x + 40, y]);
  await p.key('Delete');
  await p.undo();
  await p.moveTo([x + 80, y]);
  await p.release([x + 80, y]);
  same('it is still there', await p.parts(), 1);
  await p.key('Delete');
  same('and goes once let go', await p.parts(), 0);
});

check('turning a part over mirrors it, and twice puts it back', async (p) => {
  await p.click(BENT);
  const was = await p.where();
  await p.click('[data-flip]');
  same('over', /scale\(1,-1\)/.test(await p.where()), true);
  await p.click('[data-flip]');
  same('and back', await p.where(), was);
});

// Three beams, the last two joined, and the first one free to be taken away.
async function joined(p) {
  for (let i = 0; i < 3; i++) await p.click(beam(3));
  await p.drag(hole(1, 0), [-200, -100]);
  await p.drag(hole(3, 0), [150, 100]);
  await p.click(hole(2, 0));
  await p.click(hole(3, 2));
}

check('a joint closes, stays closed when dragged, and outlives other parts', async (p) => {
  await joined(p);
  same('both holes are marked', await p.marked(), 2);
  near('and meet', await p.off(), 0);
  await p.drag(hole(3, 0), [60, -80]);
  near('and still do after a drag', await p.off(), 0);
  await p.click(hole(1, 0));
  await p.key('Delete');
  same('the other part is gone and the joint is not', [await p.parts(), await p.marked()], [2, 2]);
  near('and it still closes', await p.off(), 0);
});

check('a reload comes back to the same board', async (p) => {
  await joined(p);
  const was = await p.where();
  await p.open();
  same('the parts', await p.where(), was);
  same('and the joint', await p.marked(), 2);
});

check('a board that cannot be read is given up on', async (p) => {
  await p.run(`localStorage.setItem('board', JSON.stringify({ joints: [], holds: [], selected: 1,
    parts: [{ id: 1, spec: 'nope.dat', x: 0, z: 0, turn: 0, level: 0 }] }));
    Storage.prototype.setItem = () => {}`);      // or leaving the page would write over it
  await p.open();
  same('empty', await p.parts(), 0);
  await p.click(beam(7));
  same('and working', await p.parts(), 1);
});

check('it opens in the language of the browser and remembers another', async (p) => {
  const angle = () => p.run(`document.querySelector('label[for="i-angle"]').textContent`);
  same('at first', [await p.value('lang'), await angle()], ['es', 'Ángulo']);
  await p.run(`(() => { const l = document.getElementById('lang'); l.value = 'en';
    l.dispatchEvent(new Event('change')); })()`);
  same('changed', await angle(), 'Angle');
  await p.open();
  same('and kept', [await p.value('lang'), await angle()], ['en', 'Angle']);
}, { lang: 'es-ES' });

check('a model from Studio is solved and reported on', async (p) => {
  const showing = () => p.run(`document.getElementById('sheet').open`);
  for (const [file, said] of [['diagonal-test.io', /at worst\.$/], ['diagonal-test.ldr', /at worst\.$/],
    ['README.md', /^no marker pins/]]) {
    same(`${file} says so`, said.test(await p.upload(file)), true);
    same(`${file} is showing`, await showing(), true);
    await p.key('Escape');
    same(`${file} is put away`, await showing(), false);
  }
});

check('what is saved is the parts as they stand', async (p) => {
  await p.click(beam(7));
  await p.type('i-level', '2');
  await p.run(`URL.createObjectURL = ((real) => (blob) => {
    blob.text().then((text) => { window.saved = text; });
    return real.call(URL, blob);
  })(URL.createObjectURL)`);
  await p.click('#save');
  const text = await until('the file', () => p.run('window.saved'));
  same('one part, two studs up', text.split('\n').filter((l) => l[0] === '1'),
    ['1 71 0 -40 0 1 0 0 0 1 0 0 0 1 32524.dat']);
});

check('the right button pans, and the view keeps the shape of the window', async (p) => {
  const was = await p.view(), [x, y] = await p.at('#board'), right = { button: 'right' };
  await p.press([x, y], right);
  await p.moveTo([x + 60, y], right);
  await p.release([x + 60, y], right);
  const now = await p.view();
  same('it went sideways only', [now[0] < was[0], now.slice(1)], [true, was.slice(1)]);
  await p.size(1000, 500);
  await p.drawn();
  const [, , w, h] = await p.view();
  near('its shape', w / h,
    await p.run(`(({ clientWidth: w, clientHeight: h }) => w / h)(document.getElementById('board'))`));
});

check('two fingers zoom', async (p) => {
  const was = await p.view();
  await p.touch('touchStart', [150, 200]);
  await p.touch('touchStart', [150, 200], [250, 200]);
  await p.touch('touchMove', [100, 200], [300, 200]);
  await p.touch('touchEnd');
  await p.drawn();
  near('twice as near', (await p.view())[2], was[2] / 2, 1);
}, { phone: true });

// ---------- running them ----------

// Four at a time: they are strangers to each other, and most of each is waiting.
const left = [...checks];
let failed = 0;
async function work() {
  while (left.length) {
    const { name, body, how } = left.shift();
    const page = await openPage(how);
    let timer;
    try {
      await Promise.race([
        (async () => { await page.open(); await body(page); })(),
        new Promise((_, fail) => { timer = setTimeout(() => fail(new Error('took too long')), 30_000); }),
      ]);
      // Something that broke on the way is a failure even if it all looks right.
      if (page.broke()) throw new Error(`the page threw: ${page.broke()}`);
      console.log(`ok  ${name}`);
    } catch (err) {
      failed++;
      console.error(`NO  ${name}\n      ${err.message}`);
    } finally {
      clearTimeout(timer);
      await page.close();
    }
  }
}

try {
  await Promise.all([1, 2, 3, 4].map(work));
} finally {
  await send('Browser.close').catch(() => {});
  await browser.status;
  await server.shutdown();
  // Windows lets go of the profile a moment after the browser has gone.
  for (let i = 0; i < 20; i++) {
    try { Deno.removeSync(profile, { recursive: true }); break; } catch { await sleep(100); }
  }
}
console.log(failed ? `\n${failed} of ${checks.length} failed` : `\nall ${checks.length} hold`);
Deno.exit(failed ? 1 : 0);
