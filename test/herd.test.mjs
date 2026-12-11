import assert from 'node:assert/strict';
import {
  parseTagList, summarizeAll, pastureCounts, headMismatch, gainReport, parseCSV, guessColumns, readWeights,
  calvesInPasture, calfCSV, lbsPerHead, bullOf, feedReport, feedCSV,
  lotSummary, nextTagAfter, isOutlier, feedDays, movingAvg, feedFlags,
} from '../src/herd.js';
import { tagKey, startOfDay as startOfDayLocal } from '../src/util.js';
import { OUT_PASTURE } from '../src/constants.js';

let failed = 0;
const check = (name, fn) => {
  try { fn(); console.log('ok  ', name); } catch (e) { failed++; console.log('FAIL', name, '\n     ', e.message); }
};

// --- tag lists ---
check('range with dash', () => assert.deepEqual(parseTagList('101-105').tags, ['101', '102', '103', '104', '105']));
check('spoken range + extras', () => assert.deepEqual(parseTagList('101 through 103 and 110, 112').tags, ['101', '102', '103', '110', '112']));
check('to / en dash / dupes', () => assert.deepEqual(parseTagList('5 to 7 6–8').tags, ['5', '6', '7', '8']));
check('reversed range', () => assert.deepEqual(parseTagList('9-7').tags, ['7', '8', '9']));
check('bad bits reported', () => assert.deepEqual(parseTagList('12 abc 14').bad, ['abc']));
check('huge range refused', () => assert.equal(parseTagList('1-99999').tags.length, 0));

// --- a calf's life ---
const S = 2026;
const day = (n) => Date.UTC(2026, 10, 1) + n * 86400000;
const calf = (kind, num, at, extra = {}) => ({ id: `${kind}-${num}-${at}`, season: S, kind, tagNum: String(num), tagKey: tagKey(S, num), at, ...extra });
const entries = [
  { id: 'b1', season: S, kind: 'batch', batchType: 'processing', purchaseDate: '2026-10-30', origin: 'Riverton', invoice: 'INV-9', pasture: 'Feedlot 1', drug: 'Draxxin', at: day(2) },
  calf('process', 101, day(2), { batchId: 'b1', weight: 450, treatment: 'Draxxin' }),
  calf('process', 102, day(2), { batchId: 'b1', weight: 500, treatment: '', temp: 102.8 }),
  calf('process', 103, day(2), { batchId: 'b1', weight: 480, treatment: 'Draxxin' }),
  calf('pull', 101, day(5), { pulledBy: 'jake@x', treatment: 'Draxxin', location: 'Feedlot 1' }),
  calf('implant', 101, day(62), { which: 'Reimplant', product: 'Rev G', weight: 600 }),
  calf('implant', 102, day(62), { which: 'Reimplant', product: 'Synovex', weight: 590 }),
  calf('weigh', 101, day(92), { weight: 660, stage: 'Other' }),
  calf('death', 103, day(20), { cause: 'Sickness', location: 'Feedlot 1' }),
  { id: 'm1', season: S, kind: 'move', from: 'Feedlot 1', to: 'Pivot 7', count: 1, tags: ['102'], at: day(30) },
];
const sums = summarizeAll(entries);
const c101 = sums.get(tagKey(S, 101));
const c102 = sums.get(tagKey(S, 102));
check('origin and purchase from batch', () => { assert.equal(c101.arrival.origin, 'Riverton'); assert.equal(new Date(c101.purchasedAt).getDate(), 30); });
check('mass treatment remembered', () => assert.equal(c101.massTreatments[0].treatment, 'Draxxin'));
check('ADG since arrival', () => assert.equal(Math.round(c101.gain.sinceArrival * 100) / 100, Math.round((210 / 90) * 100) / 100));
check('ADG since last weight', () => assert.equal(c101.gain.sinceLast, 2));
check('weights in order', () => assert.deepEqual(c101.weights.map((w) => w.weight), [450, 600, 660]));
check('pasture from pull', () => assert.equal(c101.pasture, 'Feedlot 1'));
check('pasture from tag move', () => assert.equal(c102.pasture, 'Pivot 7'));
check('dead calf', () => assert.equal(sums.get(tagKey(S, 103)).status, 'dead'));

// --- head counts ---
const ledger = [
  ...entries,
  { id: 'c1', season: S, kind: 'count', pasture: 'Pivot 7', count: 40, at: day(25) },
  { id: 'm2', season: S, kind: 'move', from: 'Feedlot 1', to: 'Jungle', count: 5, at: day(40) },
  { id: 'm3', season: S, kind: 'move', from: 'Pivot 7', to: OUT_PASTURE, count: 60, at: day(50) },
];
const counts = pastureCounts(ledger, ['Feedlot 1', 'Pivot 7', 'Jungle', 'East']);
// Feedlot 1: +3 processed, -1 dead, -1 moved to Pivot 7, -5 to Jungle -> 0 (never below 0)
check('feedlot 1 count', () => assert.equal(counts.get('Feedlot 1').count, 0));
// Pivot 7: count set to 40 at day 25, +1 at day 30, then 60 shipped -> 0
check('pivot 7 floors at 0', () => assert.equal(counts.get('Pivot 7').count, 0));
check('jungle gets the transfer', () => assert.equal(counts.get('Jungle').count, 5));
check('uncounted pasture is null', () => assert.equal(counts.get('East').count, null));
check('sold/shipped is not a pasture', () => assert.equal(counts.has(OUT_PASTURE), false));

const sums2 = summarizeAll(ledger);
check('count-only move makes pasture unconfirmed', () => assert.equal(sums2.get(tagKey(S, 101)).pastureUnconfirmed, true));
check('calves in pasture', () => assert.deepEqual(calvesInPasture(sums, 'Feedlot 1').map((s) => s.tag), ['101']));

check('mismatch: small diff ok', () => assert.equal(headMismatch(100, 96), false));
check('mismatch: 5% and 5 head', () => assert.equal(headMismatch(100, 90), true));
check('mismatch: tiny pasture', () => assert.equal(headMismatch(8, 4), false));
check('mismatch: unknown app count', () => assert.equal(headMismatch(null, 40), false));
check('lbs per head prefers driver count', () => assert.equal(lbsPerHead({ lbs: 1000, head: 50, appHead: 40 }), 20));
const fr0 = feedReport([
  { kind: 'feed', pasture: 'P1', lbs: 1000, head: 50, at: 1 },
  { kind: 'feed', pasture: 'P1', lbs: 0, head: 50, at: 2 },
]);
check('0 lb feed entry is not counted as a feeding', () => assert.deepEqual(fr0.get('P1'), { lbs: 1000, loads: 1, headDays: 50 }));
check('0 lb feed entry is in the feed CSV', () => assert.match(feedCSV([{ kind: 'feed', pasture: 'P1', lbs: 0, head: 50, at: 2 }]), /P1,0,50/));

// --- reports ---
const rep = gainReport(sums, (e) => e.split('@')[0]);
check('gain report counts calves with 2+ weights', () => assert.equal(rep.calves, 2));
check('gain by implant product', () => assert.deepEqual(rep.groups['Implant product'].map((r) => r.key).sort(), ['Rev G', 'Synovex']));
check('gain by first puller', () => assert.ok(rep.groups['First pulled by'].some((r) => r.key === 'jake')));
check('calf CSV has a row per calf', () => assert.equal(calfCSV(sums).split('\n').length, 4));

// --- scale file ---
const file = 'Date,Time,EID,VID,Weight\n11/18/2026,09:01,982 000123,101,452.5\n11/18/2026,09:02,982 000124,Y102,"501"\n11/18/2026,09:03,,,0\n';
const rows = parseCSV(file);
const cols = guessColumns(rows[0]);
check('guess columns', () => assert.deepEqual(cols, { tag: 3, weight: 4, date: 0, time: 1 }));
check('uses time column', () => assert.equal(new Date(readWeights(rows.slice(1), cols).weights[0].at).getHours(), 9));
const read = readWeights(rows.slice(1), cols);
check('read weights', () => assert.deepEqual(read.weights.map((w) => [w.tag, w.weight]), [['101', 452.5], ['102', 501]]));
check('skips empty rows', () => assert.equal(read.skipped, 1));
check('reads US date', () => assert.equal(new Date(read.weights[0].at).getDate(), 18));
check('kg to lb', () => assert.equal(readWeights([['7', '100']], { tag: 0, weight: 1, date: -1, time: -1 }, { unit: 'kg' }).weights[0].weight, 220.5));
check('semicolon files', () => assert.deepEqual(parseCSV('VID;Weight\n5;300')[1], ['5', '300']));

// --- bulls ---
check('bull marked at the chute', () => assert.equal(bullOf([calf('process', 1, day(1), { bull: 'marked' })]), 'marked'));
check('bull castrated at the chute', () => assert.equal(bullOf([calf('process', 1, day(1), { bull: 'castrated' })]), 'castrated'));
check('marked at chute, cut later by a cowboy', () => assert.equal(bullOf([
  calf('process', 1, day(1), { bull: 'marked' }), calf('pull', 1, day(5), { diagnosis: 'Bull Castrated', treatment: 'Castration – Bio-Mycin' })]), 'castrated'));
check('marked by a cowboy', () => assert.equal(bullOf([calf('pull', 1, day(5), { diagnosis: 'Bull Marked' })]), 'marked'));
check('not a bull', () => assert.equal(bullOf([calf('process', 1, day(1)), calf('pull', 1, day(3), { diagnosis: 'Respiratory' })]), ''));
check('bull column in calf CSV', () => {
  const out = calfCSV(summarizeAll([calf('process', 7, day(1), { bull: 'castrated', weight: 400 })]));
  const [head, row] = out.split('\n');
  const i = head.split(',').indexOf('Bull');
  assert.ok(i > 0);
  assert.equal(row.split(',')[i].replace(/"/g, ''), 'castrated');
});

// --- lots (Dec 1 call) ---
{
  const lotB = { id: 'L1', season: S, kind: 'batch', batchType: 'processing', purchaseDate: '2026-11-24', origin: 'Riverton', sex: 'steer', purchaseAvg: 400, at: day(3) };
  const pe = (n, extra) => calf('process', n, day(3), { batchId: 'L1', ...extra });
  const lotEntries = [lotB,
    pe(1, { weight: 380 }), pe(2, { weight: 390, sex: 'heifer' }), pe(3, { weight: 410, bull: 'marked' }), pe(4, { weight: 400, bull: 'marked' }),
    pe(5, { weight: 395, bull: 'castrated' }), pe(6, { weight: 800 }), pe(7, { weight: 200 }), pe(8, { weight: 100 }),
    calf('pull', 3, day(9), { diagnosis: 'Bull Castrated', treatment: 'Castration – Bio-Mycin' }),
    calf('mark', 1, day(10), { mark: 'heifer' }),
  ];
  const sums = summarizeAll(lotEntries);
  const L = lotSummary(lotB, lotEntries.filter((e) => e.kind === 'process'), sums);
  check('lot: tag range', () => assert.deepEqual(L.tags, { lo: 1, hi: 8, gaps: 0 }));
  check('lot: counts at processing never change', () => assert.deepEqual(L.atProcessing, { steers: 4, heifers: 1, bullsCut: 1, bullsMarked: 2 }));
  check('lot: marked bull cut later', () => assert.deepEqual(L.since, { markedCut: 1, markedLeft: 1, heifersFound: 1 }));
  check('lot: 800 and 100 left out, 200 kept (Christian: half the average happens)', () => assert.equal(L.weights.leftOut, 2));
  check('lot: chute average and shrink', () => {
    assert.equal(Math.round(L.weights.chuteAvg), Math.round((380 + 390 + 410 + 400 + 395 + 200) / 6));
    assert.ok(L.shrink > 0);
  });
  check('lot: nothing missing', () => assert.deepEqual(L.missing, []));
  check('lot: missing origin flagged', () => assert.deepEqual(lotSummary({ ...lotB, origin: '' }, [], sums).missing, ['origin']));
  check('lot: not mass treated', () => assert.deepEqual(L.treated, { drugs: [], mass: 0, fever: 0, later: [] }));
  {
    // Christian (Dec 10): show on the lot whether it was mass treated.
    const B2 = { id: 'L2', season: S, kind: 'batch', batchType: 'processing', at: day(3) };
    const M = { id: 'M1', season: S, kind: 'batch', batchType: 'mass', drug: 'Baytril', at: day(8) };
    const p2 = (n, extra) => calf('process', n, day(3), { batchId: 'L2', ...extra });
    const ev = [B2, M,
      p2(21, { temp: 104.6, treatment: 'Draxxin' }), p2(22, { temp: 102.1 }),
      p2(23, { treatment: 'Draxxin' }), p2(24, { treatment: 'Draxxin' }),
      calf('process', 21, day(8), { batchId: 'M1', treatment: 'Baytril' }), calf('process', 23, day(8), { batchId: 'M1', treatment: 'Baytril' }),
      calf('process', 99, day(8), { batchId: 'M1', treatment: 'Baytril' })];
    const T = lotSummary(B2, ev.filter((e) => e.kind === 'process' && e.batchId === 'L2'), summarizeAll(ev)).treated;
    check('lot: mass treated at the chute vs. treated for a fever', () => { assert.equal(T.mass, 2); assert.equal(T.fever, 1); assert.deepEqual(T.drugs, ['Draxxin']); });
    check('lot: later mass treatment counts only calves from this lot', () => assert.deepEqual(T.later, [{ drug: 'Baytril', at: day(8), n: 2 }]));
  }
  check('outlier band', () => { assert.ok(isOutlier(800, 400)); assert.ok(!isOutlier(600, 400)); assert.ok(!isOutlier(200, 400)); assert.ok(isOutlier(100, 400)); });
  check('outlier weight left out of gains', () => assert.equal(sums.get(tagKey(S, 6)).arrivalWeight, null));
  check('heifer found later', () => { const c = sums.get(tagKey(S, 1)); assert.ok(c.heifer && !c.heiferAtChute); });
  check('heifer at the chute', () => assert.ok(sums.get(tagKey(S, 2)).heiferAtChute));
  check('marked bull date', () => assert.equal(sums.get(tagKey(S, 4)).bullMarkedAt, day(3)));
  check('next tag after the last lot', () => assert.equal(nextTagAfter(lotEntries).next, 9));
  check('heifer mark is not a pull', () => assert.equal(sums.get(tagKey(S, 1)).pulls.length, 0));
}

// --- feed by day ---
{
  const D0 = new Date(2026, 10, 1, 0, 0).getTime();
  const at = (d, hr) => new Date(2026, 10, 1 + d, hr, 15).getTime();
  const fe = (d, p, lbs, head, hr = 8) => ({ id: `f${d}${p}${hr}`, season: S, kind: 'feed', pasture: p, lbs, head, at: at(d, hr) });
  const steady = [];
  for (let d = 0; d < 14; d++) steady.push(fe(d, 'P1', 2000, 100), fe(d, 'P2', 1000, 50));
  const fd = feedDays(steady, { from: D0, to: at(13, 0) });
  check('feed days: one per calendar day', () => assert.equal(fd.length, 14));
  check('feed days: all pastures lb/head', () => assert.equal(fd[0].perHead, 20));
  check('feed days: one pasture', () => assert.equal(feedDays(steady, { pasture: 'P2', from: D0, to: D0 })[0].lbs, 1000));
  check('moving average', () => assert.equal(movingAvg(fd)[13], 20));
  const gap = feedDays([fe(0, 'P1', 2000, 100), fe(2, 'P1', 0, 100)], { from: D0, to: at(2, 0) });
  check('day with nothing recorded is blank, 0 lb day is 0', () => { assert.equal(gap[1].fed, false); assert.equal(gap[1].perHead, null); assert.equal(gap[2].perHead, 0); });
  const dropping = [...steady.filter((f) => !(f.pasture === 'P1' && f.at >= at(12, 0))), fe(12, 'P1', 1600, 100), fe(13, 'P1', 1400, 100)];
  check('flag: two days under the average', () => assert.deepEqual(feedFlags(dropping, ['P1', 'P2'], startOfDayLocal(at(13, 0))).map((x) => x.pasture), ['P1']));
  check('no flag when steady', () => assert.equal(feedFlags(steady, ['P1', 'P2'], startOfDayLocal(at(13, 0))).length, 0));
  const oneDip = [...steady.filter((f) => !(f.pasture === 'P1' && f.at >= at(13, 0))), fe(13, 'P1', 1500, 100)];
  check('no flag for one low day', () => assert.equal(feedFlags(oneDip, ['P1'], startOfDayLocal(at(13, 0))).length, 0));
}

if (failed) { console.log(`\n${failed} failed`); process.exit(1); }
console.log('\nall herd tests passed');
