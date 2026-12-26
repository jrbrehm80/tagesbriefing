// Selbsttest der Urlaubserkennung:  node urlaub.test.mjs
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
console.log('ok');
