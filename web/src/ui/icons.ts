import type { ItemId, SkillId } from '@arena/shared';

const PALETTE: Record<string, string> = {
  w: '#fff8e4', s: '#b9c4cd', d: '#5b6169', k: '#241a14', y: '#ffd34d', o: '#ff8a2c', r: '#f0443a', n: '#a5713a', g: '#4fd45a', l: '#b9ffc6',
  c: '#5fd4ff', b: '#3a63e0', p: '#a98be0', t: '#34d8c0', v: '#3f8f6a', m: '#a8241f',
};

const charm = (c: string) => `..${c.repeat(6)}..|..${c}kkkk${c}..|..${c.repeat(6)}..|..${c}k${c}${c}k${c}..|..${c}${c}kk${c}${c}..|..${c}k${c}${c}k${c}..|..${c.repeat(6)}..|..${c}kkkk${c}..|..${c.repeat(6)}..|...${c}..${c}...`;

/** Ten rows of ten squares each. */
export type IconId = SkillId | ItemId | 'potion' | 'coin' | 'bow' | 'staff' | 'daggers' | 'back' | 'face' | 'blood' | 'hawk' | 'flow' | 'robe' | 'gear' | 'people' | 'faucet' | 'speaker' | 'silent' | 'bot' | 'zombie' | 'gate';
const PICTURES: Record<IconId, string> = {
  bullRush: '.......y..|.nn....yy.|nssn..yyyy|nsssnyyyyy|.nsssnyyyy|.nsssnyyy.|nsssn..y..|nssn......|.nn...o.o.|......o.o.',
  falconDive: 'nn........|.nnn....nn|..nnnn.nnn|...nnnnnn.|....nnnnn.|....nnwnn.|...nnwwkn.|..nn..wwyy|.nn....yy.|nn........',
  vanish: '...pppp...|..pbbbbp..|.pbkkkkbp.|.pbkwkwbp.|.pbkkkkbp.|.pbbkkbbp.|..pbbbbp..|.p.pbbp.p.|p...pp...p|..p....p..',
  lifeDrain: '.rr....rr.|rwrr..rrrr|rrrrrrrrrr|rrrrrrrrrm|.rrrrrrrm.|..rrrrrm..|...rrrm...|....rm....|...r..r...|..m....m..',
  witheringCurse: '..pppppp..|.pwwwwwwp.|pwwwwwwwwp|pwkkwwkkwp|pwkkwwkkwp|pwwwkkwwwp|.pwwwwwwp.|..pwkwkp..|..pwkwkp..|...pppp...',
  rollingBoulder: '...dddd...|..ssssdd..|.sssssssd.|dsswssssdd|dsssssdsdd|dssssssssd|dsdssssddd|.dssssddd.|nnddddddnn|n.nn..nn.n',
  bearTrap: 's........s|ds......sd|dds....sdd|.dds..sdd.|w.ddssdd.w|dw.dddd.wd|.dwdrrdwd.|..ddrrdd..|...dddd...|..........',
  whirlingBlades: '....ww....|c...www...|cc...ww.c.|.c.....cc.|ww......ww|www....www|.cc.....c.|.c.ww...cc|...www...c|....ww....',
  warCry: '......o...|.nn..o..o.|nkkn...o..|nkkkn.o..o|nkkkko..o.|nkkkn.o..o|nkkn...o..|.nn..o..o.|......o...|..........',
  earthsplitter: '....y.....|...yo.....|nnnyonnnnn|nnoyynnnnn|nnnyoonnnn|nnnnoyynnn|nnnnyyonnn|nnnyyonnnn|nnnnoynnnn|.....o....',
  meteorShower: '..o......o|.oy.....oy|oyk....oyk|.k..o...k.|...oy.....|..oyyk....|..ykkd..o.|...dd..oy.|......yyk.|..r...kk..',
  gravityWell: '..pppp....|.p....ppp.|p..bbbb.pp|p.bkkkkb.p|p.bkkkkb.p|pp.kkkkb.p|.p.bbbb..p|.pp.....p.|..ppp..pp.|....pppp..',
  greatsword: '.......www|......wssw|.....wssdw|....wssdw.|...wssdw..|y.wssdw...|yywsdw....|.yydw.....|.nyyy.....|nn..yy....',
  warhammer: '...ssss...|..syssys..|.ssyssyssd|.ssyssyssd|..syssysd.|...snnsd..|....nn....|....nn....|....nn....|....yy....',
  runedCoat: '.bb....bb.|bbbb..bbbb|bbbbccbbbb|bb.bccb.bb|b..cbbc..b|...bccb...|..bbccbb..|..bcbbcb..|..bbccbb..|..........',
  daggers: 'w........w|ww......ww|.ww....ww.|.sww..wws.|..sw..ws..|..yy..yy..|.yy.yy.yy.|..p....p..|.p......p.|p........p',
  back: '....w.....|...www....|...www..dd|...sws.ddd|...sws.ddd|...sws..dd|..yyyyyddd|....p.dddd|....pddddd|....yddddd',
  fireball: '....o.....|...oo..o..|..oyo.oo..|..oyyooo..|.ooyyyoo..|.oyywyyoo.|.oywwwyoo.|.ooywyyo..|..ooooo...|..........',
  fireBomb: '......y.o.|.....n.y..|....n...o.|..kkkk....|.kdddkk...|kdwdddkk..|kddddddk..|kddddddk..|.kddddk...|..kkkk....',
  lightning: '.....lww..|....lwl...|...lwl....|..lwl.....|..lwwwwl..|.....lwl..|....lwl...|...lw.....|..lw......|..l.......',
  frostBeam: 'c.........|.cc....b..|.cwc..b...|..cwcb....|...cwc....|..b.cwc...|.b..bcwwc.|.....cwwc.|......cwwc|.......ccc',
  poisonRing: '...gggg...|..g....g..|.g..gg..g.|g..g..g..g|g.g.ll.g.g|g.g.ll.g.g|g..g..g..g|.g..gg..g.|..g....g..|...gggg...',
  groundSlam: '....yy....|....yy....|..yyyyyy..|...yyyy...|....yy....|n........n|.nn.nn.nn.|nnnn..nnnn|.nn.nn.nn.|n..n..n..n',
  blink: '.....yyyy.|....yyyyyy|..y.yywwyy|.y..ywwwwy|y.y.yywwyy|.y..yyyyyy|y.y..yyyy.|.y..y.yy.y|y....y..y.|..........',
  stoneShield: '.ssssssss.|.swwssssd.|.swssssdd.|.ssssssdd.|.sssssddd.|..ssssdd..|..sssddd..|...sddd...|....dd....|..........',
  mend: '...gggg...|...gwwg...|...gwwg...|ggggwwgggg|gwwwwwwwwg|gwwwwwwwwg|ggggwwgggg|...gwwg...|...gwwg...|...gggg...',
  smokeScreen: '..........|....www...|..wwwwww..|.wwwswwww.|.wwsswwsww|wwwwwwssww|wwswwwwwww|.ssssssss.|..dd.dd.d.|..........',
  grapplingHook: '...yy.....|..y..y....|..y..y....|...ss.....|...ss...s.|s..ss..ss.|ss.ss...s.|.s.ss..ss.|.sssssss..|...sss....',
  callHound: 'n.......n.|nn.....nn.|nnn...nnn.|.nnnnnnn..|.ntnnntn..|.nnnnnnn..|..nnnnn...|..nkkkn...|...wnw....|..........',
  walkingBomb: '....o.....|....y.....|..pppp....|.pggggp...|pgkggkgp..|pggggggp..|pgowwogp..|.pggggp...|..pp.pp...|.pp..pp...',
  skyfall: '....yy....|....yy....|....yy....|.yyyyyyyy.|..yyyyyy..|...yyyy...|o...yy...o|.oo....oo.|..oooooo..|.nnnnnnnn.',
  thunderstorm: '...pppp...|.pppppppp.|pppwwppppp|pppppppppp|.pppppppp.|..y..y..y.|.yy.yy.yy.|..y..y..y.|.y..y..y..|..........',
  berserk: 'r........r|rr......rr|.rr....rr.|..rrrrrr..|.rrrrrrrr.|.ryyrryyr.|.rryrryrr.|..rrrrrr..|..wrwrwr..|...wrwr...',
  forgedSteel: '........ww|.......www|......wsw.|.....wsw..|....wsw...|y..wsw....|.yysw.....|..yy......|.n.yy.....|n....y....',
  houndFang: '.wwwwwwww.|.wwwwwwww.|..wwwwww..|..ywwwwy..|...wwww...|...wwwr...|....ww....|....wr....|.....r....|.....r....',
  stormCore: '....cc....|...cwwc...|..cwwccc..|.cwwccccb.|.cwccccbb.|.ccccccbb.|..ccccbb..|...ccbb...|....bb....|..........',
  ak: '..........|..........|...sss...s|nnnsssnnss|nnndddnn..|nn.n.dd...|...n..dd..|......ddd.|..........|..........',
  pistol: '..........|.ssssssssd|.swwwwwssd|.sssssssss|.ddk.k....|.ddkkk....|.dd.......|ddd.......|ddd.......|..........',
  leatherCoat: '.nn....nn.|nnnn..nnnn|nnnnyynnnn|nn.nnnn.nn|n..nnnn..n|...nyyn...|..nnnnnn..|..nnnnnn..|.nnn..nnn.|..........',
  thornMail: 't...tt...t|tt.tttt.tt|.tttttttt.|.tsssssst.|ttsssssstt|.tsssssst.|..ssssss..|..ssssss..|..s....s..|..........',
  windCloak: '...yyyy...|..vvvvvv..|..vgvvgv..|.vvgvvgvv.|.vgvvvvgv.|.vgvvvvgv.|vvgvvvvgvv|vgvvvvvvgv|yyyyyyyyyy|..........',
  bloodCharm: charm('r'),
  swiftCharm: charm('y'),
  vigorCharm: charm('g'),
  piercingCharm: charm('p'),
  frenzyCharm: charm('o'),
  potion: '....nn....|....nn....|....ww....|....ss....|...swws...|..srrrrs..|.srwrrrrs.|.srrrrrrs.|.srrrrrrs.|..ssssss..',
  coin: '...yyyy...|..yyyyyy..|.yywwyyyn.|.ywyyyyyn.|.ywyyyyyn.|.yyyyyyyn.|.yyyyyynn.|..yyyynn..|...nnnn...|..........',
  bow: '..nn......|...nnn....|...s.nn...|...s..nn..|r..s...n.w|rnnnnnnnnw|r..s...n.w|...s..nn..|...s.nn...|...nnn....',
  face: 'kkk....kkk|k........k|k........k|...k..k...|...k..k...|..........|..k....k..|k..kkkk..k|k........k|kkk....kkk',
  staff: '......ccc.|.....cwwcc|....ncwwcc|....ncccc.|....nnccn.|...nnnnn..|..nnn.....|.nnn......|nnn.......|nn........',
  blood: '....rr....|....rr....|...rrrr...|..rrrrrr..|..rrrrrr..|.rwrrrrrm.|.rwwrrrrm.|.rrrrrrmm.|..rrrrmm..|...mmmm...',
  hawk: '..........|...nnnn...|.nnwwwwnn.|nwwyyyywwn|wwyykkyyww|wwyykkyyww|nwwyyyywwn|.nnwwwwnn.|...nnnn...|..........',
  flow: '...pppp...|..pp..pp.p|.pp.....pp|pp.....ppp|p.........|.........c|ccc.....cc|cc.....cc.|c.cc..cc..|...cccc...',
  robe: '..bb..bb..|.bbbwwbbb.|bbbbwwbbbb|bbbbwbbbbb|bb.bbbb.bb|ww.yyyy.ww|...bbyb...|..bbbybb..|..bbbybb..|.bbbbbbbb.',
  gear: '....ss....|.ss.ss.ss.|.ssssssss.|..ss..ss..|sss....sss|sss....sss|..ss..ss..|.ssssssss.|.ss.ss.ss.|....ss....',
  people: '...ww.....|..wwww.ss.|..wwww.sss|...ww..sss|.......ss.|.wwwwww...|wwwwwwwwss|wwwwwwwwss|wwwwwwwwss|..........',
  speaker: '....w.....|...ww..w..|..www...w.|wwwww.w..w|wwwww..w.w|wwwww..w.w|wwwww.w..w|..www...w.|...ww..w..|....w.....',
  silent: '....s.....|...ss.....|..sss.....|sssss.r..r|sssss..rr.|sssss..rr.|sssss.r..r|..sss.....|...ss.....|....s.....',
  bot: '....yy....|....ss....|.ssssssss.|.swwwwwws.|sswccwccss|sswccwccss|.swwwwwws.|.swkkkkws.|.ssssssss.|..dd..dd..',
  zombie: '..kkkkkk..|.kkkkkkkk.|.kvvvvvvk.|.vvvvvvvv.|.vkrvvrkv.|.vkkvvkkv.|.vvvkkvvv.|..vmmmmv..|..vwmmwv..|...vvvv...',
  gate: '..ssssss..|.ssggggss.|ssgllllgss|ssglwwlgss|ssglwwlgss|ssglwwlgss|ssglwwlgss|ssglwwlgss|ssglwwlgss|ddgggggggd',
  faucet: '..dddd....|...ss.....|...ss.....|ssssssss..|sssssssss.|ss....sss.|.......ss.|..........|.......yy.|.......yy.',
};

const made = new Map<string, string>();
/** A small picture as an address for `background-image`. */
export function icon(id: IconId): string {
  let url = made.get(id);
  if (!url) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 10;
    const context = canvas.getContext('2d')!;
    PICTURES[id].split('|').forEach((row, y) => [...row].forEach((c, x) => {
      if (c === '.') return;
      context.fillStyle = PALETTE[c];
      context.fillRect(x, y, 1, 1);
    }));
    url = `url(${canvas.toDataURL()})`;
    made.set(id, url);
  }
  return url;
}
