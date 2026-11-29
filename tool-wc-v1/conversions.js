/* 実用ネタ文字変換：入力はブラウザ内で処理する。旧19種類のIDを保持。 */
(function (root) {
  'use strict';
  const segmenter = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter('ja', {granularity:'grapheme'}) : null;
  const MAX_INPUT = 2000;
  const MAX_OUTPUT = 24000;
  // 古いブラウザ向けの近似。現行ブラウザは標準の書記素分割を利用する。
  function fallbackSegments(text) {
    const out = [];
    for (const ch of text) {
      const prev = out.at(-1) ?? '';
      if (prev && ((prev === '\r' && ch === '\n') || /[\p{Mark}\p{Emoji_Modifier}\u200d\ufe0e\ufe0f]/u.test(ch) || prev.endsWith('\u200d') || (/^\p{Regional_Indicator}$/u.test(prev) && /^\p{Regional_Indicator}$/u.test(ch)))) out[out.length-1] += ch;
      else out.push(ch);
    }
    return out;
  }
  // 間隔用濁点も直前の文字と一体として扱う（再変換で増殖させない）。
  function segments(text) {
    const parts = segmenter ? Array.from(segmenter.segment(text), s => s.segment) : fallbackSegments(text);
    const result = [];
    for (const part of parts) {
      if (/^[\u3099\u309a\u309b\u309c\uff9e\uff9f]+$/u.test(part) && result.length && !/^\s+$/u.test(result.at(-1))) result[result.length - 1] += part;
      else result.push(part);
    }
    return result;
  }
  const hiraToKata = s => s.replace(/[\u3041-\u3096\u3099-\u309e]+/gu, run => run.replace(/[\u3041-\u3096\u309d\u309e]/gu, ch => String.fromCodePoint(ch.codePointAt(0) + 0x60)).normalize('NFC'));
  const kataToHira = s => s.replace(/[\u30a1-\u30fa\u30fd\u30fe\u3099\u309a]+/gu, run => run.normalize('NFD').replace(/[\u30a1-\u30f6\u30fd\u30fe]/gu, ch => String.fromCodePoint(ch.codePointAt(0) - 0x60)).normalize('NFC'));
  // 半角カナの正規化から対応表を作る。他の互換文字や絵文字は正規化しない。
  const halfMap = new Map();
  for (let cp=0xff61; cp<=0xff9d; cp++) {
    const half = String.fromCodePoint(cp);
    halfMap.set(half.normalize('NFKC'),half);
    for (const mark of ['ﾞ','ﾟ']) {
      const full = (half+mark).normalize('NFKC');
      if (Array.from(full).length === 1) halfMap.set(full,half+mark);
    }
  }
  for (const [full,half] of [['ヮ','ﾜ'],['ヵ','ｶ'],['ヶ','ｹ'],['゛','ﾞ'],['゜','ﾟ'],['\u3099','ﾞ'],['\u309a','ﾟ']]) halfMap.set(full,half);
  const fullToHalf = s => s.replace(/[\u3002\u300c\u300d\u3001\u3099-\u309c\u30a1-\u30fc]+/gu, run => Array.from(run.normalize('NFC'), c => halfMap.get(c) ?? c).join(''));
  const halfToFull = s => s.replace(/[\uff61-\uff9f]+/gu, run => run.normalize('NFKC'));
  const randomSymbols = {
    arabic: Array.from('اآأعإءبتثجحخدذرزسشصضطظغفقكلمنهوي'),
    korean: Array.from('아익우엥오카킹쿠케콩삭싱숭세송타탕치칭츠테토나닝누네농하힝후헤호마밍무메모야유요라릭루레로와워은잉가기구게고자지주제조다디두데도바비부베보파피푸페포ㅋㅌㄴㅇㅅㅁ'),
    alien: Array.from('★☯※♨§♛◆◇◎◉†∮Ψ∑∇≡∴⌘¤∞☀☂☁☃☄☾☽✪✿✞✠')
  };
  function randomConvert(s, symbols) {return segments(s).map(ch => /^\s+$/u.test(ch) ? ch : symbols[Math.floor(Math.random()*symbols.length)]).join('');}
  const excluded = new Set(Array.from('、。「」！？()（）ヶヵヴンんぁぃぅぇぉゃゅょゎっァィゥェォャュョヮッー・'));
  function dakuten(s, kanaOnly) {
    return segments(s).map(ch => {
      if (/^\s+$/u.test(ch) || /[\u3099\u309a\u309b\u309c\uff9e\uff9f]/u.test(ch.normalize('NFD'))) return ch;
      if (kanaOnly && (!/^[\u3041-\u3096\u30a1-\u30fa]$/u.test(ch) || excluded.has(ch))) return ch;
      return ch+'゛';
    }).join('');
  }
  const ups = Object.fromEntries(Array.from('abcdefghijklmnopqrstuvwxyz').map((c,i)=>[c,Array.from('ɐqɔpǝɟƃɥᴉɾʞlɯuodbɹsʇnʌʍxʎz')[i]]));
  Object.assign(ups, {'A':'∀','B':'q','C':'Ɔ','D':'ᗡ','E':'Ǝ','F':'Ⅎ','G':'⅁','H':'H','I':'I','J':'ſ','K':'ʞ','L':'˥','M':'W','N':'N','O':'O','P':'Ԁ','Q':'Q','R':'ᴚ','S':'S','T':'⊥','U':'∩','V':'Λ','W':'M','X':'X','Y':'⅄','Z':'Z','0':'0','1':'Ɩ','2':'ᄅ','3':'Ɛ','4':'ㄣ','5':'ϛ','6':'9','7':'ㄥ','8':'8','9':'6','.':'˙',',':"'", "'":',','"':'„','`':',','?':'¿','!':'¡','[':']',']':'[','(':')',')':'(','{':'}','}':'{','<':'>','>':'<','&':'⅋','_':'‾'});
  // SNS先のフォントによって見え方は異なる。全角・絵文字を2幅とする概算。
  const displayWidth = s => segments(s).reduce((n,ch) => {
    if (/^\p{Mark}+$/u.test(ch)) return n;
    if (/^[\uff61-\uff9f]+$/u.test(ch)) return n + Array.from(ch).length;
    const spacingMarks = (ch.match(/[\u309b\u309c]/gu)||[]).length;
    const base = ch.replace(/[\u309b\u309c]/gu,'');
    if(!base)return n+2*spacingMarks;
    return n + 2*spacingMarks + (/[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe10-\ufe6f\uff01-\uff60\uffe0-\uffe6\u{20000}-\u{3ffff}]|\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20e3/u.test(base) ? 2 : 1);
  }, 0);
  function suddenDeath(s) {
    if (s === '') return '';
    const lines = s.split(/\r\n|\n|\r/).map(line => line.replaceAll('\t','    '));
    const widths = lines.map(displayWidth);
    const width = Math.ceil(Math.max(0, ...widths) / 2) * 2;
    const border = width + 8;
    // 配列や空白の生成前に出力サイズを計算し、極端な縦長入力の膨張を防ぐ。
    const projected = 2 + (border-4)/2 + 2 + border-4 + lines.reduce((n,line,i)=>n+line.length+width-widths[i]+5,0) + 1;
    if (projected > MAX_OUTPUT) throw new RangeError('囲み文字が長くなりすぎます。行数か一行の長さを減らしてください。');
    return '＿'+'人'.repeat((border-4)/2)+'＿\n'+lines.map((line,i)=>'＞　'+line+' '.repeat(width-widths[i])+'　＜').join('\n')+'\n￣'+'Y^'.repeat((border-4)/2)+'￣';
  }
  const strategies = Object.freeze(Object.assign(Object.create(null), {
    upper:s=>s.toUpperCase(), lower:s=>s.toLowerCase(), hiraToKata, kataToHira,
    hiraToHalfKata:s=>fullToHalf(hiraToKata(s)),
    toHalfAlphaNum:s=>s.replace(/[Ａ-Ｚａ-ｚ０-９]/gu,c=>String.fromCodePoint(c.codePointAt(0)-0xfee0)),
    toFullAlphaNum:s=>s.replace(/[A-Za-z0-9]/gu,c=>String.fromCodePoint(c.codePointAt(0)+0xfee0)),
    toHalfKata:fullToHalf, toFullKata:halfToFull, spaceRemoveAll:s=>s.replace(/\s/gu,''),
    arabic:s=>randomConvert(s,randomSymbols.arabic), korean:s=>randomConvert(s,randomSymbols.korean), alien:s=>randomConvert(s,randomSymbols.alien),
    reverse:s=>segments(s).reverse().join(''), upsideDown:s=>segments(s).map(ch=>ups[ch]??ch).reverse().join(''),
    dakuten:s=>dakuten(s,true), dakutenAll:s=>dakuten(s,false), suddenDeath, emphasizedStatement:s=>s.split(/(\r\n|\r|\n)/).map((line,i)=>i%2?line:segments(line).join(' ')).join('')
  }));
  function convert(id, text) {
    if (typeof text !== 'string') throw new TypeError('文章を入力してください。');
    if (text.length > MAX_INPUT) throw new RangeError('2000文字以内で入力してください。原文は保持されています。');
    if (!Object.hasOwn(strategies,id)) throw new Error('変換方法を選び直してください。');
    const output = strategies[id](text);
    if (output.length > MAX_OUTPUT) throw new RangeError('変換結果が長くなりすぎます。入力を短くしてください。');
    return output;
  }
  const api = {strategies,segments,convert,MAX_INPUT,MAX_OUTPUT,displayWidth,fallbackSegments};
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.WordChangerConversions = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
