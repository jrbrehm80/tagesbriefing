// Selbsttest für Urlaub, Kalenderserien und Radar-Koordinaten:  node urlaub.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const src = readFileSync(new URL('./index.html', import.meta.url), 'utf8');
const cut = (a, b) => src.slice(src.indexOf(a), src.indexOf(b, src.indexOf(a)));
const T = new Function('RealDate', `let NOW = 0, S = {urlaub: '', days: [1,2,3,4,5], arrive: '08:00'}, flip = false;
  const Date = class extends RealDate { constructor(...a) { a.length ? super(...a) : super(NOW); } }, localStorage = {getItem: () => null}, D = {};
  ${cut('const p2 =', 'const toMin')} ${cut('const mode = (', 'async function getJSON(')} ${cut('function parseICS', '/* Abfuhrkalender')}
  return {S, parseVac, vacTxt, nextWorkday, freeReason, commuteOff, parseICS, ymd, setCal: c => CAL = c, setNow: (...a) => NOW = +new RealDate(...a)};
`)(Date);
const vac = l => { const v = T.parseVac(l); return v && T.vacTxt(v); };
assert.equal(vac('23.12.2026 - 06.01.2027'), '23.12.2026 - 06.01.2027');
assert.equal(vac('23.12. - 6.1.2027'), '23.12.2026 - 06.01.2027');
assert.equal(vac('23.12.2026 bis 6.1.'), '23.12.2026 - 06.01.2027');
assert.equal(vac('23.12.26–06.01.27'), '23.12.2026 - 06.01.2027');
assert.equal(vac('Ostern 14.05.2027'), '14.05.2027');
for (const l of ['Resturlaub', '24.12.', '31.02.2027', '06.01.2027 - 23.12.2026']) assert.equal(vac(l), null, l);

const at = (...a) => { T.setNow(...a); return T.commuteOff(); };
T.S.urlaub = '21.12.2026 - 10.01.2027';
assert.equal(T.ymd(T.nextWorkday(new Date(2026, 11, 21))), '2027-01-11');   // mehr als 7 Tage voraus
assert.equal(at(2026, 11, 22, 7), true);     // Urlaub, Wochentag
assert.equal(at(2026, 11, 26, 9), true);     // Urlaub, Wochenende
assert.equal(at(2026, 11, 18, 19), true);    // Freitagabend vor dem Urlaub
assert.equal(at(2027, 0, 10, 19), false);    // Abend vor dem ersten Arbeitstag
T.S.urlaub = '';
assert.equal(at(2027, 0, 16, 9), false);     // normales Wochenende: Montag ankündigen
assert.equal(at(2027, 0, 13, 7), false);     // normaler Arbeitstag

const ics = 'BEGIN:VEVENT\r\nDTSTART;VALUE=DATE:20261221\r\nDTEND;VALUE=DATE:20270111\r\nSUMMARY:Weihnachtsurlaub\r\nEND:VEVENT';
const [e] = T.parseICS(ics, 'k', false, new Date(2026, 0, 1), new Date(2027, 1, 1));
T.setCal({k: [[T.ymd(e.start), T.ymd(e.last), e.title]]});
assert.equal(T.freeReason(new Date(2027, 0, 8)), 'Urlaub');    // mitten im mehrtägigen Kalendereintrag
assert.equal(T.freeReason(new Date(2027, 0, 11)), null);       // DTEND ist exklusiv

// Nach Mitternacht zählt der begonnene Tag
T.setCal({}); T.S.urlaub = '18.01.2027';
assert.equal(at(2027, 0, 18, 2), true);
assert.equal(at(2027, 0, 19, 2), false);

// Serientermine
const ser = (rule, start = '20270105T090000', more = '', extra = '') => T.parseICS(`BEGIN:VEVENT\nUID:a\nDTSTART:${start}\nSUMMARY:x\nRRULE:${rule}\n${more}\nEND:VEVENT\n${extra}`, 'k', false, new Date(2027, 0, 1), new Date(2027, 3, 1))
  .map(e => T.ymd(e.start).slice(5)).sort().join(' ');
assert.equal(ser('FREQ=WEEKLY;BYDAY=TU,TH;COUNT=4'), '01-05 01-07 01-12 01-14');
assert.equal(ser('FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,TH;UNTIL=20270121'), '01-07 01-18 01-21');   // UNTIL-Tag zählt mit
assert.equal(ser('FREQ=WEEKLY;COUNT=2'), '01-05 01-12');
assert.equal(ser('FREQ=MONTHLY;BYDAY=2TU', '20270112T090000'), '01-12 02-09 03-09');
assert.equal(ser('FREQ=MONTHLY;BYDAY=-1FR', '20270129T090000'), '01-29 02-26 03-26');
assert.equal(ser('FREQ=MONTHLY;BYDAY=TU;BYSETPOS=2', '20270112T090000'), '01-12 02-09 03-09');
assert.equal(ser('FREQ=MONTHLY', '20270131T090000'), '01-31 03-31');
assert.equal(ser('FREQ=DAILY;UNTIL=20270102', '20100101T090000'), '01-01 01-02');
assert.equal(ser('FREQ=YEARLY', '20000214'), '02-14');
assert.equal(ser('FREQ=WEEKLY;COUNT=3', undefined, 'EXDATE:20270112T090000'), '01-05 01-19');
const one = x => `BEGIN:VEVENT\nUID:a\nRECURRENCE-ID:20270112T090000\nDTSTART:20270113T090000\nSUMMARY:x\n${x}\nEND:VEVENT`;
assert.equal(ser('FREQ=WEEKLY;COUNT=2', undefined, '', one('')), '01-05 01-13');                 // verschoben
assert.equal(ser('FREQ=WEEKLY;COUNT=2', undefined, '', one('STATUS:CANCELLED')), '01-05');       // abgesagt
// Radar: Eckpunkte des DWD-Rasters laut Bright-Sky-Doku
const radarXY = new Function(cut('const radarXY =', '// Farbe je Zelle') + 'return radarXY')();
for (const [lat, lon, x, y] of [[55.86208711, 1.463301510, -.5, -.5], [55.84543856, 18.73161645, 1099.5, -.5], [45.68460578, 16.58086935, 1099.5, 1199.5], [45.69642538, 3.566994635, -.5, 1199.5]])
  radarXY(lat, lon).forEach((v, i) => assert.ok(Math.abs(v - [x, y][i]) < .01, `${lat},${lon}: ${v}`));
// Fußzeile der Übersicht: nächster Termin außerhalb des angezeigten Tages
{ const nx = new Function(`${cut('const p2 =', 'const toMin')} ${cut('const evLive =', '\n')} ${cut('const nextOther =', '\n')} return nextOther;`)();
  const ev = (d, h, title, kind = 'kal') => ({start: new Date(2027, 0, d, h), title, kind}), E = [ev(15, 14, 'C'), ev(14, 9, 'Müll', 'muell'), ev(14, 8, 'B'), ev(13, 21, 'A')];
  const t = (h, ref, late) => nx(E, new Date(2027, 0, ref), late, new Date(2027, 0, 13, h))?.title;
  assert.equal(t(9, 13, false), 'B');    // tagsüber: heute steht im Ablauf, also morgen
  assert.equal(t(20, 14, true), 'A');    // abends zeigt der Ablauf morgen, der Termin heute 21 Uhr darf nicht fehlen
  assert.equal(t(22, 14, true), 'C'); }
// Sonne und Mond auf der Linie im Kopf
{ const sky = new Function(`${cut('function skyPos', 'function drawArc')} return skyPos;`)(), d = (t, h, m = 0) => new Date(2027, 0, t, h, m);
  const at = (t, h, m) => { const k = sky(d(t, h, m), d(t, 8), d(t, 16), d(t + 1, 8)); return [k.day, k.f, k.from.getHours(), k.to.getHours()]; };
  assert.deepEqual(at(13, 8), [true, 0, 8, 16]);
  assert.deepEqual(at(13, 12), [true, .5, 8, 16]);
  assert.deepEqual(at(13, 20), [false, .25, 16, 8]);    // abends
  assert.deepEqual(at(13, 4), [false, .75, 16, 8]); }   // nach Mitternacht
console.log('ok');
