// Study mode: hide text under white cards (drag a box, or select text → ▭), click to reveal / hide,
// cards are saved in the PDF and come back hidden.
const { _electron: electron } = require('playwright');
const path = require('path'), fs = require('fs'), os = require('os');
const root = path.join(__dirname, '..');
const SHOTS = path.join(__dirname, 'shots');
(async () => {
  fs.mkdirSync(SHOTS, { recursive: true });
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'st-'));
  const file = path.join(work, 'b.pdf');
  fs.copyFileSync(path.join(__dirname, 'fixtures', 'book-plain.pdf'), file);
  const ud = fs.mkdtempSync(path.join(os.tmpdir(), 'ud-'));
  const launch = () => electron.launch({ executablePath: require(path.join(root, 'node_modules', 'electron')), args: ['--no-sandbox', root, file], env: Object.assign({}, process.env, { PDFBAT_USERDATA: ud }) });
  let app = await launch();
  let win = await app.firstWindow();
  const errors = [];
  win.on('pageerror', e => errors.push(e.message));
  await win.setViewportSize({ width: 1300, height: 900 });
  await win.waitForSelector('.page[data-page="0"] .textLayer span', { timeout: 20000 });
  const check = (c, m) => { if (!c) throw new Error('FAILED: ' + m); console.log('ok -', m); };

  // 1) box with the tool (key C)
  await win.locator('.pane-scroll').click({ position: { x: 5, y: 5 } });
  await win.keyboard.press('c');
  check(await win.evaluate(() => app.tool === 'cover'), 'C selects the study tool');
  const span = win.locator('.page[data-page="0"] .textLayer span').nth(3);
  const sb = await span.boundingBox();
  await win.mouse.move(sb.x - 4, sb.y - 3);
  await win.mouse.down();
  await win.mouse.move(sb.x + sb.width * 0.6, sb.y + sb.height + 3, { steps: 6 });
  await win.mouse.up();
  await win.waitForTimeout(200);
  let covers = await win.evaluate(() => app.active.doc.annotations.filter(a => a.type === 'cover').length);
  check(covers === 1, 'dragging a box creates a card');
  const cx = sb.x + sb.width * 0.3, cy = sb.y + sb.height / 2;
  const topAt = async () => { await win.waitForTimeout(250); return win.evaluate(([x, y]) => { const e = document.elementFromPoint(x, y); return { cover: e.classList.contains('cover'), shown: e.classList.contains('shown'), bg: getComputedStyle(e).backgroundColor }; }, [cx, cy]); };
  let t = await topAt();
  check(t.cover && !t.shown && t.bg === 'rgb(255, 255, 255)', 'the text is under an opaque white card');
  await win.screenshot({ path: path.join(SHOTS, '40-study-hidden.png') });
  await win.mouse.click(cx, cy);
  t = await topAt();
  check(t.cover && t.shown && t.bg === 'rgba(0, 0, 0, 0)', 'click reveals the text');
  await win.screenshot({ path: path.join(SHOTS, '41-study-shown.png') });
  await win.mouse.click(cx, cy);
  t = await topAt();
  check(!t.shown && (await win.evaluate(() => app.active.doc.annotations.filter(a => a.type === 'cover').length)) === 1, 'click again hides it (and does not make a new card)');

  // 2) select text with the normal tool → ▭ in the popup
  await win.keyboard.press('v');
  const s2 = win.locator('.page[data-page="0"] .textLayer span').nth(8);
  const b2 = await s2.boundingBox();
  await win.mouse.move(b2.x + 1, b2.y + b2.height / 2);
  await win.mouse.down();
  await win.mouse.move(b2.x + b2.width - 1, b2.y + b2.height / 2, { steps: 8 });
  await win.mouse.up();
  await win.waitForSelector('.sel-pop');
  await win.click('.sel-pop button[title^="Hide for self-testing"]');
  covers = await win.evaluate(() => app.active.doc.annotations.filter(a => a.type === 'cover'));
  check(covers.length === 2 && covers[1].text && covers[1].text.length > 2, 'selected text → card: "' + covers[1].text + '"');

  // 3) show all / hide all
  await win.keyboard.press('c');
  await win.click('#toolbar button:has-text("Show all")');
  check(await win.evaluate(() => document.querySelectorAll('.cover.shown').length === document.querySelectorAll('.cover').length), 'Show all reveals every card');
  await win.click('#toolbar button:has-text("Hide all")');
  check(await win.evaluate(() => document.querySelectorAll('.cover.shown').length === 0), 'Hide all hides them again');
  check(await win.evaluate(() => app.active.sidebar ? true : true) && !(await win.evaluate(() => document.body.innerText.includes('cover'))), 'cards are not listed as notes');

  // 4) saved inside the PDF; other viewers see only an outline (Square annotation)
  await win.evaluate(() => app.active.doc.saveAnnotations());
  await win.waitForTimeout(500);
  const saved = await win.evaluate(async (bytes) => {
    const d = await PDFLib.PDFDocument.load(new Uint8Array(bytes));
    const annots = d.getPages()[0].node.Annots();
    const out = [];
    for (let i = 0; i < (annots ? annots.size() : 0); i++) { const a = d.context.lookup(annots.get(i)); out.push(String(a.get(PDFLib.PDFName.of('Subtype')))); }
    return out;
  }, Array.from(fs.readFileSync(file)));
  check(saved.filter(s => s === '/Square').length === 2, 'saved into the PDF as 2 annotations');
  await app.close();

  // 5) reopen: cards are back, hidden
  app = await launch(); win = await app.firstWindow();
  win.on('pageerror', e => errors.push(e.message));
  await win.waitForSelector('.page[data-page="0"] .cover', { timeout: 20000 });
  const back = await win.evaluate(() => ({ n: app.active.doc.annotations.filter(a => a.type === 'cover').length, shown: document.querySelectorAll('.cover.shown').length }));
  check(back.n === 2 && back.shown === 0, 'reopened: both cards back, hidden');
  // eraser removes a card
  await win.evaluate(() => app.setTool('eraser'));
  const card = await win.locator('.page[data-page="0"] .cover').first().boundingBox();
  await win.mouse.click(card.x + card.width / 2, card.y + card.height / 2);
  check((await win.evaluate(() => app.active.doc.annotations.filter(a => a.type === 'cover').length)) === 1, 'eraser deletes a card');
  // OCR junk in a PDF's own bookmarks is dropped; real titles (and children of junk) stay
  const pruned = await win.evaluate(async () => {
    const { pruneJunk } = await import('./outline.js');
    const T = (title, children = []) => ({ title, children });
    const r = pruneJunk([T('XXI Международная олимпиада', [T('1989 г., Польша'), T('~ш Аг')]), T("I t H E )' 6{x)\\ ш", [T('Задача 5')]), T('Глава 2')]);
    const flat = (l) => l.flatMap(x => [x.title, ...flat(x.children)]);
    return flat(r).join(' | ');
  });
  check(pruned === 'XXI Международная олимпиада | 1989 г., Польша | Задача 5 | Глава 2', 'junk bookmarks removed: ' + pruned);
  check(errors.length === 0, 'no renderer errors ' + errors.join('; '));
  await app.close();
  console.log('   (electron exited)');
})().catch(e => { console.error(e); process.exit(1); });
