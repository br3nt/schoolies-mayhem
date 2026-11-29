#!/usr/bin/env node
// Clarity checks, input only: Kev's ding dong ditchers say plainly that cuffing three is the whole job (brief,
// objective, markers, a callout per cuff), the ditcher and hoon jobs run ten minutes, and a player let out of the
// lock-up knows where they are, what's next and how to get back (the release card, the big arrow, the route on the
// minimap, the bike at the gate, RIDE BACK TO TOWN) as Jaz, Merv and in free roam, with keys and on a phone by touch.
// Kev can't be locked up (the police leave him alone), so there's no Kev release to check.
//
// The game is played with key presses and taps only (tests/bot.cjs); page.evaluate only reads state, through the
// hooks the HUD leaves for tests (VH.UI.releaseCard, VH.UI.lastGuide, VH.UI.lastRoute, VH.Lockup.lastBikeHint,
// VH.UI.lastMenu, window.__layout with ?check=layout). The page clock is fast-forwarded, as in playthrough.cjs.
//
//   node game/tests/clarity.cjs                  # every check
//   node game/tests/clarity.cjs jaz-release      # just one
//   SHOTS=/some/dir node game/tests/clarity.cjs  # with screenshots of the release card and the guide
// Needs Playwright (playwright-core) and a Chromium. Serves game/ itself on a free port.
'use strict';
const path = require('path');
const { chromium, devices } = require('playwright');
const { Bot, PAGE_HELPERS } = require('./bot.cjs');
const { serve } = require('./playthrough.cjs');
const SC = require('./scenarios.cjs');
const SHOTS = process.env.SHOTS || '';
const ok = (cond, why) => { if (!cond) throw new Error(why); };
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

// what the HUD shows that bot.peek() doesn't carry (read only)
const look = page => page.evaluate(() => {
  const G = VH.Game, UI = VH.UI, L = VH.Lockup, M = VH.Missions, pl = G.player;
  return {
    state: G.state, prompt: UI.lastPrompt || '', obj: M.objective() || '', timer: M.timer(), brief: M.job ? M.job.brief : '', title: M.job ? M.job.title : '',
    menu: UI.lastMenu ? UI.lastMenu.items.slice() : [], card: UI.releaseCard || null, guide: UI.lastGuide || null, route: UI.lastRoute || 0,
    bikeHint: L.lastBikeHint || null, gate: L.gate ? { x: L.gate.x, y: L.gate.y } : null, town: G.places.fishShop,
    x: pl.x, y: pl.y, onFoot: pl.onFoot, veh: pl.vehicle ? { bike: !!pl.vehicle.def.bike, gopher: !!pl.vehicle.def.gopher, type: pl.vehicle.type } : null,
    callout: G.callouts && G.callouts.cur ? G.callouts.cur.str : '', meter: G.meter, touch: VH.Input.touchMode,
    targets: M.targets().filter(t => !t.small).map(t => ({ x: t.x, y: t.y, label: t.label || '' })),
    mine: G.myMarkers().map(m => ({ x: m.x, y: m.y, label: m.label })),
    kerb: pl.vehicle ? VH.Spawn.kinds.kerb.some(k => Math.hypot(k.x - pl.vehicle.x, k.y - pl.vehicle.y) < 0.5) : false,
  };
});
const layoutBad = page => page.evaluate(() => {
  const L = window.__layout; if (!L) return ['no layout log'];
  const out = []; for (const t of L.text) if (t.x < 0 || t.x + t.w > L.W || t.y < 0 || t.y + (t.h || 7) > L.H) out.push(`"${t.s}" off the edge`);
  const tx = L.text; for (let i = 0; i < tx.length; i++) for (let j = i + 1; j < tx.length; j++) { const a = tx[i], b = tx[j]; if (a.x < b.x + b.w - 1 && b.x < a.x + a.w - 1 && a.y < b.y + (b.h || 7) - 1 && b.y < a.y + (a.h || 7) - 1) out.push(`"${a.s}" over "${b.s}"`); }
  return out;
});
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, name + '.png') }); };

// ---------- Kev's ding dong ditchers ----------
async function cuffOne(bot, page, maxSec = 240) {
  const t0 = (await bot.peek()).t; let seen = [];
  for (;;) {
    const s = await bot.peek(); const L = await look(page); if (L.callout && !seen.includes(L.callout)) seen.push(L.callout);
    if (/1 OF 3/.test(L.obj)) return { L, seen };
    if (s.t - t0 > maxSec) return null;
    if (await bot.handleCards(s)) continue;
    if (s.tackle) { await bot.struggle(s); await bot.tick(70); continue; }
    if (s.state !== 'play') { await bot.tick(150); continue; }
    if (/^E · CUFF/.test(L.prompt)) { await bot.press('KeyE'); await bot.wait(900); continue; }
    if (/^H · MEGAPHONE/.test(L.prompt)) { await bot.press('KeyH'); await bot.tick(100); continue; }
    const k = L.targets.filter(t => /^DITCHER/.test(t.label) && !/CUFFED/.test(t.label)).sort((a, b) => dist(a, s) - dist(b, s))[0]; if (!k) { await bot.wait(300); continue; }
    if (process.env.DEBUG && s.t - (bot.dbgT || 0) > 5) { bot.dbgT = s.t; console.log(Math.round(s.t), Math.round(dist(k, s)), k.label, '|', L.prompt, '|', L.obj); }
    if (!s.onFoot) { if (dist(k, s) > 45) await bot.driveTo(k, { arrive: 35, maxSec: 10 }); else await bot.getOut(); continue; } // drive over, then on foot
    if (dist(k, s) > 3) await bot.walkTo(k, 1.5, 2); else { await bot.hold(bot.steerKeys(s, k, { arrive: 1 })); await bot.tick(90); }
  }
}
const T = {};
T['kev-ditchers'] = { query: 'play=cop&job=1&brief=1&hour=21&at=2900,4300', async run(bot, page) {
  let L = await look(page); ok(L.state === 'brief' && L.title === 'DING DONG DITCHERS', `not at the ditchers brief (${L.state} ${L.title})`);
  ok(/CUFF ALL 3 DITCHERS/.test(L.brief), 'the brief does not say the job is to cuff all 3 ditchers: ' + L.brief.slice(0, 90));
  ok(/(DON'T|NO NEED TO) (HAVE TO )?TAKE THEM (IN|TO THE LOCK-UP)/.test(L.brief), 'the brief does not say delivering them is not needed');
  ok(/10 MINUTES/.test(L.brief), 'the brief does not give the time');
  await bot.press('Enter'); await bot.tick(400); L = await look(page);
  ok(L.state === 'play', 'the brief did not start the job');
  ok(/^CUFF THE 3 DITCHERS · 0 OF 3/.test(L.obj), 'objective: ' + L.obj);
  ok(L.timer > 590 && L.timer <= 600, 'the job clock is not 10 minutes: ' + L.timer);
  const ks = L.targets.filter(t => /^DITCHER/.test(t.label)); ok(ks.length === 3 && ks.every(t => /^DITCHER [123] OF 3: .+ · CUFF$/.test(t.label)), 'markers: ' + ks.map(t => t.label).join(' / '));
  const r = await cuffOne(bot, page); ok(r, 'could not cuff a ditcher by play');
  ok(r.seen.some(c => /2 TO GO/.test(c)), 'no "2 TO GO" callout: ' + r.seen.join(' / '));
  ok(/^CUFF THE 3 DITCHERS · 1 OF 3/.test(r.L.obj), 'objective after one: ' + r.L.obj);
  ok(/OPTIONAL/.test(r.L.obj), 'the prisoner line does not say taking them in is optional: ' + r.L.obj.replace(/\n/g, ' | '));
  const pris = r.L.targets.find(t => /CUFFED/.test(t.label)); ok(pris && /OPTIONAL|BONUS/.test(pris.label), 'the cuffed ditcher\'s marker: ' + (pris && pris.label));
  return `brief, objective "${L.obj}", markers "${ks[0].label}", clock ${Math.round(L.timer)} s; cuffed one: callouts ${r.seen.join(' / ')}; then "${r.L.obj.replace(/\n/g, ' | ')}"`;
} };
T['kev-hoon-clock'] = { query: 'play=cop&night=2&job=1&brief=1&hour=21', async run(bot, page) {
  let L = await look(page); ok(L.state === 'brief' && L.title === 'HOON ON THE ESPLANADE', `not at the hoon brief (${L.state} ${L.title})`);
  await bot.press('Enter'); await bot.tick(400); L = await look(page);
  ok(L.timer > 590 && L.timer <= 600, 'the hoon clock is not 10 minutes: ' + L.timer);
  return `hoon job clock ${Math.round(L.timer)} s`;
} };

// ---------- busted, then let out ----------
// get caught like a player (kick things, borrow a car in full view, stand still for the officer, lose the struggle)
async function caught(bot) {
  { const h = await bot.peek(); bot.home = { x: h.x, y: h.y }; }
  const borrow = async () => { const q = await bot.peek(); const c = await bot.call('nearestCar', q.x, q.y, ['car']); if (!c || c.d > 250) return; await bot.walkTo(c, 1.4, 60); await bot.getIn(); await bot.wait(600); await bot.getOut(); };
  let s = null; for (let i = 0; i < 3 && !s; i++) { const q = await bot.peek(); if (['ride', 'lockedUp'].includes(q.state)) { s = q; break; } try { s = await SC.getCaught(bot, borrow, 200); } catch (e) { bot.log('getCaught: ' + e.message); } if (!s) bot.log('not caught yet: going again'); } ok(s, 'never got busted'); // (the police are a bit random: up to three goes)
  const t = await bot.until(q => q.state === 'lockedUp' && q.stateT > 1.3, 120, 200); ok(t, 'no locked-up card');
  await bot.press('Enter'); bot.giveUp = false; await bot.tick(300);
}
async function releaseCard(bot, page, want) {
  await bot.until(q => q.state === 'released' && q.stateT > 1.3, 10, 100);
  const L = await look(page); ok(L.state === 'released', 'no release card after the lock-up (state ' + L.state + ')');
  const c = L.card; ok(c, 'the release card left no record');
  const txt = c.lines.join(' ');
  ok(/BIG HOUSE ON THE HILL/.test(txt), 'the card does not say where you are: ' + txt);
  ok(want.next.test(txt), 'the card does not say what\'s next: ' + txt);
  ok(/TOWN IS DOWN THE HILL/.test(txt) && want.ride.test(txt), 'the card does not say how to get back: ' + txt);
  ok(L.menu[0] === 'SET OFF FROM THE GATE' && L.menu[1] === 'RIDE BACK TO TOWN', 'the card\'s choices: ' + L.menu.join(' / '));
  return L;
}
// after SET OFF: the big arrow and the minimap route point at `goal`, and the bike is highlighted with its key
async function guided(bot, page, goalOf, key) {
  let L; for (let i = 0; i < 40; i++) { L = await look(page); if (L.state === 'brief') { await bot.press('Enter'); await bot.tick(300); continue; } if (L.state === 'play' && L.guide && L.route > 1 && goalOf(L) && L.guide.label === goalLabel(L, goalOf)) break; await bot.tick(150); }
  ok(L.state === 'play', 'not playing after the card: ' + L.state);
  const g = goalOf(L); ok(g, 'no goal to check against');
  ok(L.guide && L.guide.big, 'no big arrow on the HUD');
  const want = Math.atan2(g.y - L.y, g.x - L.x); const da = Math.abs(Math.atan2(Math.sin(want - L.guide.a), Math.cos(want - L.guide.a)));
  ok(da < 0.15, `the big arrow points ${L.guide.a.toFixed(2)}, the goal is at ${want.toFixed(2)}`);
  ok(dist(L.guide.goal, g) < 3, `the arrow's goal (${Math.round(L.guide.goal.x)},${Math.round(L.guide.goal.y)}) is not the expected one (${Math.round(g.x)},${Math.round(g.y)})`);
  ok(L.route > 1, 'no route on the minimap');
  ok(L.bikeHint && L.bikeHint.text.startsWith(key + ' · ') && /YOUR (BIKE|GOPHER)/.test(L.bikeHint.text), 'the bike at the gate is not highlighted with its key: ' + JSON.stringify(L.bikeHint));
  return L;
}
async function rideOff(bot, page, L) {
  const b = L.bikeHint; for (let i = 0; i < 8 && (await bot.peek()).onFoot; i++) { await bot.walkTo(b, 1.2, 30); await bot.press('KeyE'); await bot.tick(300); }
  const M = await look(page); ok(M.veh && (M.veh.bike || M.veh.gopher), 'could not get on the bike at the gate');
  return M;
}
const goalLabel = (L, f) => { const g = f(L); return g && g.label; }; // (the town goal carries its own label)
const jobGoal = L => L.targets.filter(t => !/YOUR|COP CAR/.test(t.label)).sort((a, b) => dist(a, L) - dist(b, L))[0];
const townGoal = L => L.guide && /TOWN/.test(L.guide.label) ? { ...L.guide.goal, label: L.guide.label } : null;

T['jaz-release'] = { query: 'play=schoolie&brief=1&atPlace=town&hour=21', async run(bot, page) {
  await bot.press('Enter'); await bot.tick(400);
  await caught(bot);
  const L = await releaseCard(bot, page, { next: /NEXT: CHIP RUN/, ride: /YOUR BIKE'S AT THE GATE/ }); await shot(page, 'release-card-desktop');
  const bad = await layoutBad(page); ok(!bad.length, 'the release card at 1280x800: ' + bad.slice(0, 3).join(', '));
  for (const [w, h] of [[800, 600], [390, 844], [844, 390]]) { await page.setViewportSize({ width: w, height: h }); await bot.tick(400); const b = await layoutBad(page); ok(!b.length, `the release card at ${w}x${h}: ` + b.slice(0, 3).join(', ')); }
  await page.setViewportSize({ width: 1280, height: 800 }); await bot.tick(300);
  await bot.press('Enter'); await bot.tick(300);
  const G = await guided(bot, page, jobGoal, 'E'); await shot(page, 'release-guide-desktop');
  const M = await rideOff(bot, page, G);
  return `card: ${L.card.lines.join(' / ')}; arrow to ${G.guide.label}, route ${G.route} points, bike "${G.bikeHint.text}"; on the ${M.veh.type}`;
} };
T['merv-ride-to-town'] = { query: 'play=grump&brief=1&atPlace=town&hour=21', async run(bot, page) { // (Merv: his letterboxes are away from Ocean Street, so the arrow has somewhere to point)
  await bot.press('Enter'); await bot.tick(400);
  await caught(bot);
  await releaseCard(bot, page, { next: /NEXT: STRONGLY WORDED LETTERS/, ride: /YOUR (BIKE|GOPHER)'S AT THE GATE/ });
  await bot.press('ArrowDown'); await bot.press('Enter'); await bot.tick(400);
  let L = await look(page); ok(L.state === 'play' || L.state === 'brief', 'RIDE BACK TO TOWN did not go back to the game: ' + L.state);
  ok(L.veh && (L.veh.bike || L.veh.gopher), 'not on his ride in town');
  ok(dist(L, L.gate) > 600 && dist(L, L.town) < 250, `not in town: ${Math.round(dist(L, L.gate))} m from the gate, ${Math.round(dist(L, L.town))} m from the fish shop`);
  ok(L.kerb, 'the bike is not on a baked kerb slot');
  for (let i = 0; i < 30 && L.state !== 'play'; i++) { if (L.state === 'brief') await bot.press('Enter'); await bot.tick(200); L = await look(page); }
  for (let i = 0; i < 30 && !(L.guide && L.route > 1); i++) { if (L.state === 'brief') await bot.press('Enter'); await bot.tick(200); L = await look(page); }
  const g = jobGoal(L); ok(g && L.guide && dist(L.guide.goal, g) < 3, 'in town, the arrow does not point at the job: ' + JSON.stringify(L.guide) + ' ' + JSON.stringify(await page.evaluate(() => { const L = VH.Lockup, M = VH.Missions, p = VH.Game.player; return { st: VH.Game.state, guide: L.guide && { t: L.guide.t, inTown: L.guide.inTown, goal: L.guide.goal }, job: M.job && M.job.title, started: M.job && M.job.started, targets: M.targets().map(t => t.label + '@' + Math.round(Math.hypot(t.x - p.x, t.y - p.y))) }; })));
  return `rode back to town: ${Math.round(dist(L, L.town))} m from the fish shop on his ${L.veh.type}, arrow to ${L.guide.label}`;
} };
T['merv-release'] = { query: 'play=grump&brief=1&atPlace=town&hour=21', async run(bot, page) {
  await bot.press('Enter'); await bot.tick(400);
  await caught(bot);
  const L = await releaseCard(bot, page, { next: /NEXT: /, ride: /YOUR (BIKE|GOPHER)'S AT THE GATE/ });
  await bot.press('Enter'); await bot.tick(300);
  const G = await guided(bot, page, jobGoal, 'E');
  return `Merv: ${L.card.lines.join(' / ')}; arrow to ${G.guide.label}`;
} };
T['roam-release'] = { query: 'play=roam&atPlace=town&hour=21', async run(bot, page) {
  await caught(bot);
  const L = await releaseCard(bot, page, { next: /FREE ROAM/, ride: /YOUR BIKE'S AT THE GATE/ });
  await bot.press('Enter'); await bot.tick(300);
  const G = await guided(bot, page, townGoal, 'E');
  ok(dist(G.guide.goal, G.town) < 250, 'the arrow does not point to town');
  return `free roam: ${L.card.lines.join(' / ')}; arrow to ${G.guide.label} ${Math.round(dist(G, G.guide.goal))} m`;
} };
// on a phone: caught with keys, then the card, the arrow, the bike and RIDE BACK TO TOWN by touch alone
T['touch-release'] = { query: 'play=schoolie&brief=1&atPlace=town&hour=21&check=layout', phone: 'iPhone 13', async run(bot, page) {
  await bot.press('Enter'); await bot.tick(400);
  await caught(bot);
  await bot.until(q => q.state === 'released' && q.stateT > 1.3, 10, 100);
  const tapItem = async label => { const m = await page.evaluate(() => VH.UI.lastMenu); const i = m.items.indexOf(label); ok(i >= 0, 'no ' + label + ' on the card'); const r = m.rects[i];
    const c = await page.evaluate(r => { const cv = document.getElementById('game'), b = cv.getBoundingClientRect(), k = b.width / cv.width, I = VH.Input; return { x: b.left + ((r.x + r.w / 2) * I.scale + I.offX) * k, y: b.top + ((r.y + r.h / 2) * I.scale + I.offY) * k }; }, r);
    await page.touchscreen.tap(c.x, c.y); await bot.tick(400); };
  // a tap on the card's backdrop first: it turns touch mode on, and picks nothing
  await page.touchscreen.tap(20, 20); await bot.tick(300);
  let L = await releaseCard(bot, page, { next: /NEXT: CHIP RUN/, ride: /YOUR BIKE'S AT THE GATE/ }); ok(L.touch, 'not in touch mode'); await shot(page, 'release-card-phone');
  const bad = await layoutBad(page); ok(!bad.length, 'the release card on the phone: ' + bad.slice(0, 3).join(', '));
  await page.setViewportSize({ width: 844, height: 390 }); await bot.tick(400); { const b = await layoutBad(page); ok(!b.length, 'the release card on its side: ' + b.slice(0, 3).join(', ')); } await shot(page, 'release-card-phone-land');
  await page.setViewportSize({ width: 390, height: 844 }); await bot.tick(400);
  await tapItem('SET OFF FROM THE GATE');
  for (let i = 0; i < 30; i++) { L = await look(page); if (L.state === 'brief') { await page.touchscreen.tap(195, 600); await bot.tick(400); continue; } if (L.state === 'play' && L.guide && L.route > 1) break; await bot.tick(150); }
  ok(L.state === 'play' && L.guide && L.guide.big && L.route > 1, 'no big arrow or route by touch: ' + L.state);
  ok(L.bikeHint && /^GET ON · YOUR BIKE/.test(L.bikeHint.text), 'the bike prompt on a phone: ' + JSON.stringify(L.bikeHint)); await shot(page, 'release-guide-phone');
  for (const [w, h] of [[844, 390], [390, 844]]) { await page.setViewportSize({ width: w, height: h }); await bot.tick(500); const b = await layoutBad(page); ok(!b.length, `the HUD just after SET OFF at ${w}x${h}: ` + b.slice(0, 3).join(', ')); await shot(page, 'release-guide-' + w + 'x' + h); }
  return `phone: card fits at 390x844 and 844x390, arrow to ${L.guide.label}, bike "${L.bikeHint.text}"`;
} };
T['touch-ride-to-town'] = { query: 'play=schoolie&brief=1&atPlace=town&hour=21&check=layout', phone: 'iPhone 13', async run(bot, page) {
  await bot.press('Enter'); await bot.tick(400);
  await caught(bot);
  await bot.until(q => q.state === 'released' && q.stateT > 1.3, 10, 100);
  await page.touchscreen.tap(20, 20); await bot.tick(300);
  const m = await page.evaluate(() => VH.UI.lastMenu); const i = m.items.indexOf('RIDE BACK TO TOWN'); ok(i >= 0, 'no RIDE BACK TO TOWN on the card: ' + m.items.join(' / '));
  const r = m.rects[i]; const c = await page.evaluate(r => { const cv = document.getElementById('game'), b = cv.getBoundingClientRect(), k = b.width / cv.width, I = VH.Input; return { x: b.left + ((r.x + r.w / 2) * I.scale + I.offX) * k, y: b.top + ((r.y + r.h / 2) * I.scale + I.offY) * k }; }, r);
  await page.touchscreen.tap(c.x, c.y); await bot.tick(500);
  const L = await look(page); ok(L.state === 'play' && L.veh && L.veh.bike && dist(L, L.town) < 250, `RIDE BACK TO TOWN by touch: ${L.state}, ${L.veh ? L.veh.type : 'on foot'}, ${Math.round(dist(L, L.town))} m from town`);
  return `tapped RIDE BACK TO TOWN: on the bike ${Math.round(dist(L, L.town))} m from the fish shop`;
} };

async function runOne(name, port) {
  const sc = T[name]; const browser = await chromium.launch({ headless: true });
  const ctx = sc.phone ? await browser.newContext({ ...devices[sc.phone] }) : await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage(); const errors = []; page.on('pageerror', e => errors.push(e.message)); page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.clock.install(); await page.addInitScript(PAGE_HELPERS);
  await page.goto(`http://127.0.0.1:${port}/index.html?${sc.query}${sc.query.includes('check=layout') ? '' : '&check=layout'}`);
  for (let i = 0; i < 600 && !(await page.evaluate(() => window.__ready)); i++) await page.clock.runFor(100);
  await page.clock.runFor(800);
  const bot = new Bot(page, name); const t0 = Date.now(); let pass = false, out = '';
  try { out = await sc.run(bot, page); pass = true; } catch (e) { out = 'FAIL: ' + e.message; try { await page.screenshot({ path: path.join(__dirname, 'out', 'clarity-' + name + '-fail.png') }); } catch (e2) { /* closed */ } }
  if (errors.length) { pass = false; out += ' | errors: ' + errors.slice(0, 3).join(' / '); }
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}  (${Math.round((Date.now() - t0) / 1000)}s real)  ${out}`);
  if (!pass && process.env.NOTES) console.log(bot.notes.slice(-30).join('\n'));
  await browser.close(); return pass;
}
(async () => {
  require('fs').mkdirSync(path.join(__dirname, 'out'), { recursive: true });
  const only = process.argv.slice(2); const names = Object.keys(T).filter(n => !only.length || only.includes(n));
  const srv = await serve(); const port = srv.address().port; let bad = 0;
  const CONC = +(process.env.CONC || 3); const queue = names.slice();
  await Promise.all(Array.from({ length: CONC }, async () => { while (queue.length) if (!(await runOne(queue.shift(), port))) bad++; }));
  srv.close(); console.log(bad ? `${bad} failed` : 'ALL PASSED'); process.exit(bad ? 1 : 0);
})();
