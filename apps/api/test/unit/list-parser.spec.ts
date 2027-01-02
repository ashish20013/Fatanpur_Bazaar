import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { buildIndex, choosePack, parseList, tooMuch, type IndexGood, type Pack } from '../../src/domain/list-parser';

const G = (id: number, name: string, nameHi: string, searchText = ''): IndexGood => ({ id, name, nameHi, searchText, sold: 0 });
const ix = buildIndex(
  [
    G(1, 'Aloo (Potato)', 'आलू', 'alu aalu batata'), G(2, 'Pyaz (Onion)', 'प्याज़', 'piyaz kanda'), G(3, 'Tamatar (Tomato)', 'टमाटर'), G(4, 'Phool Gobhi (Cauliflower)', 'फूल गोभी'), G(5, 'Patta Gobhi (Cabbage)', 'पत्ता गोभी'),
    G(6, 'Hari Mirch (Green Chilli)', 'हरी मिर्च'), G(7, 'Sarson Tel (Mustard Oil)', 'सरसों का तेल'), G(8, 'Refined Oil', 'रिफाइंड तेल'), G(9, 'Arhar Dal (Toor)', 'अरहर दाल'), G(10, 'Masoor Dal', 'मसूर दाल'),
    G(11, 'Kela (Banana)', 'केला'), G(12, 'Nimbu (Lemon)', 'नींबू'), G(13, 'Namak (Iodised Salt)', 'नमक', 'tata'), G(14, 'Lauki (Bottle Gourd)', 'लौकी'), G(15, 'Lauki Seeds', 'लौकी बीज पैकेट'), G(16, 'Cheeni (Sugar)', 'चीनी', 'chini shakkar'), G(17, 'Hara Pyaz (Spring Onion)', 'हरा प्याज़'),
  ],
  new Map([['potato', 'aloo आलू'], ['oil', 'tel तेल'], ['chini', 'cheeni चीनी']]),
);
/** "SURE:1=2000G" per line */
const read = (t: string): string[] => parseList(t, ix).map((l) => `${l.match}:${l.ids.join('/')}${l.qty ? `=${l.qty.value}${l.qty.dim ?? ''}` : ''}`);

const CASES: [string, string[]][] = [
  // commas, "aur", new lines
  ['2 kilo aloo, aadha kilo pyaaz aur ek packet namak', ['SURE:1=2000G', 'SURE:2=500G', 'SURE:13=1UNIT']],
  ['1/2 kg cheeni\n2 kg aloo', ['SURE:16=500G', 'SURE:1=2000G']],
  ['½ kilo tamatar', ['SURE:3=500G']],
  ['१ किलो चीनी', ['SURE:16=1000G']],
  // speech: no commas at all
  ['दो किलो आलू आधा किलो प्याज एक पैकेट नमक', ['SURE:1=2000G', 'SURE:2=500G', 'SURE:13=1UNIT']],
  ['आलू दो किलो प्याज एक किलो टमाटर आधा किलो', ['SURE:1=2000G', 'SURE:2=1000G', 'SURE:3=500G']],
  ['aloo pyaz tamatar', ['SURE:1', 'SURE:2', 'SURE:3']],
  ['फूल गोभी पत्ता गोभी', ['SURE:4', 'SURE:5']],
  ['2 kilo aloo pyaz tamatar ek kilo', ['SURE:1=2000G', 'SURE:2', 'SURE:3=1000G']],
  ['potato onion 1 kg', ['SURE:1', 'SURE:2=1000G']],
  // Hindi numbers
  ['ढाई सौ ग्राम हरी मिर्च', ['SURE:6=250G']],
  ['डेढ़ किलो टमाटर', ['SURE:3=1500G']],
  ['dedh sau gram mirch', ['SURE:6=150G']],
  ['paanch sau gram pyaz', ['SURE:2=500G']],
  ['do sau pachas gram mirch', ['SURE:6=250G']],
  ['sawa kilo aloo', ['SURE:1=1250G']],
  ['sawa do kilo aloo', ['SURE:1=2250G']],
  ['saadhe teen kilo aloo', ['SURE:1=3500G']],
  ['paune do kilo aloo', ['SURE:1=1750G']],
  ['pauna kilo aloo', ['SURE:1=750G']],
  ['paav bhar mirch', ['SURE:6=250G']],
  ['teen paav pyaz', ['SURE:2=750G']],
  ['aadha darjan kele', ['SURE:11=6PC']],
  ['ek darjan kele', ['SURE:11=12PC']],
  ['kilo aloo', ['SURE:1=1000G']],
  ['2-3 kilo aloo', ['SURE:1=2000G']],
  // glued
  ['aloo 2kg, tel 500ml', ['SURE:1=2000G', 'ASK:7/8=500ML']],
  ['2 l sarson tel', ['SURE:7=2000ML']],
  // no unit
  ['6 nimbu', ['SURE:12=6']],
  ['do lauki', ['SURE:14=2']],
  // politeness and "bhej do" is not two
  ['mujhe 2 kilo aloo chahiye bhej do', ['SURE:1=2000G']],
  ['भैया आलू दे दो', ['SURE:1']],
  // spelling
  ['aaloo, alu, aalu', ['SURE:1', 'SURE:1', 'SURE:1']],
  ['chini, shakkar', ['SURE:16', 'ASK:16']],
  ['mirchi', ['SURE:6']],
  ['tata namak', ['SURE:13']],
  // doubt is asked, not guessed
  ['dal ek kilo', ['ASK:9/10=1000G']],
  ['masoor ki dal', ['SURE:10']],
  ['hara pyaz', ['SURE:17']],
  // unknown is said, not dropped
  ['2 kilo dragonfruit aur aloo', ['NONE:=2000G', 'SURE:1']],
  ['dragonfruit', ['NONE:']],
  // rubbish
  ['', []], ['   ,,, aur ', []], ['2', []], ['do kilo', []], ['<script>alert(1)</script>', ['NONE:=1']], ["'; DROP TABLE users; --", ['NONE:', 'NONE:']],
];

describe('A45 list parser', () => {
  for (const [text, want] of CASES)
    test(JSON.stringify(text), () => {
      const got = read(text);
      if (want.some((w) => w.startsWith('NONE')) && /[<']/.test(text)) assert.ok(got.every((g) => g.startsWith('NONE')), got.join());
      else assert.deepEqual(got, want);
    });
  test('limits: 40 lines; a very long text is quick', () => {
    assert.equal(parseList('aloo, '.repeat(100), ix).length, 40);
    const t = Date.now();
    parseList('ek do teen kilo aloo pyaz xyz '.repeat(300), ix);
    assert.ok(Date.now() - t < 500, `${Date.now() - t} ms`);
  });
});

describe('A45 packs', () => {
  const p = (unit: string, unitValue: number, variantId: number | null = null): Pack => ({ unit, unitValue, variantId });
  const say = (value: number, dim: 'G' | 'ML' | 'PC' | 'UNIT' | null, ...packs: Pack[]): string => {
    const c = choosePack({ value, dim }, packs);
    return `${c.count}x${c.pack.unitValue}${c.pack.unit}${c.approx ? '~' : ''}`;
  };
  test('exact first, fewest packs; else the nearest and it says so', () => {
    assert.equal(say(2000, 'G', p('kg', 1)), '2x1kg');
    assert.equal(say(1000, 'G', p('g', 500)), '2x500g');
    assert.equal(say(5000, 'G', p('kg', 1), p('kg', 5, 9)), '1x5kg');
    assert.equal(say(500, 'G', p('kg', 1)), '1x1kg~');
    assert.equal(say(500, 'G', p('kg', 1), p('g', 500, 9)), '1x500g');
    assert.equal(say(1500, 'G', p('kg', 1)), '2x1kg~');
    assert.equal(say(12, 'PC', p('dozen', 1)), '1x1dozen');
    assert.equal(say(6, null, p('piece', 6)), '1x6piece');
    assert.equal(say(2, null, p('kg', 1)), '2x1kg', 'no unit → that many packs');
    assert.equal(say(2, 'UNIT', p('kg', 1)), '2x1kg');
    assert.equal(say(2000, 'G', p('piece', 1)), '1x1piece~', 'kilos of a thing sold by the piece');
  });
  test('a 40 kg sack for "2 kilo" is never picked for him', () => {
    const q = { value: 2000, dim: 'G' as const };
    assert.equal(tooMuch(q, choosePack(q, [p('kg', 40)])), true);
    const h = { value: 500, dim: 'G' as const };
    assert.equal(tooMuch(h, choosePack(h, [p('kg', 1)])), false);
  });
});
