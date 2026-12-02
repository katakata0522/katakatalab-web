const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { read } = require('./helpers/repository.cjs');

test('キッズスマイルは年齢と鳴き声の約束を実装に合わせる', () => {
  const app = read('lab-tools/kids-smile-land/app.js');
  const html = read('lab-tools/kids-smile-land/index.html');

  assert.match(app, /readStoredOption\('smile_level', \['easy', 'normal', 'hard'\], 'easy'\)/);
  assert.match(html, /おもちゃの音/);
  assert.doesNotMatch(html, /あんしん・あんぜんローカルちいく/);
  assert.doesNotMatch(app, /すべての知育学習をやりとげ/);
  assert.match(app, /あそんだ きろく/);
  assert.match(html, /id="btn-peel-sticker"/);
  assert.match(app, /count_corrects|kazueCorrect|plays\.count/);
  assert.match(html, /PikaLab|ちいくひろば/);
  assert.match(html, /クラウドの声/);
  assert.doesNotMatch(app, /fa-solid fa-circle-check/);
  assert.match(app, /switchTab\('home',\s*\{\s*silent:\s*true\s*\}\)/);
});

test('ひらがなカードは例にその文字を含み、絵が例の言葉と対応する', () => {
  const app = read('lab-tools/kids-smile-land/app.js');
  const data = app.slice(app.indexOf('const hiraData_standard'), app.indexOf('let activeHiraganaType'));
  const [standard, voiced] = vm.runInNewContext(data + ';[hiraData_standard.filter(card => card.char), hiraData_voiced]');
  assert.equal(standard.length, 46);
  assert.equal(voiced.length, 25);
  const all = [...standard, ...voiced];
  assert.equal(new Set(all.map(card => card.char)).size, 71);
  for (const card of all) assert.ok(card.word.includes(card.char), card.word);
  const correctedCards = [
    ['こ', 'こあら', '🐨'], ['せ', 'せっけん', '🧼'], ['ち', 'ちず', '🗺️'], ['つ', 'つき', '🌙'],
    ['わ', 'わに', '🐊'], ['が', 'がっこう', '🏫'], ['ぐ', 'ぐんて', '🧤'], ['げ', 'くらげ', '🪼'],
    ['ぜ', 'かぜ', '🌬️'], ['ど', 'どーなつ', '🍩'], ['べ', 'べんとう', '🍱'],
  ];
  for (const [char, word, icon] of correctedCards) {
    const card = all.find(entry => entry.char === char);
    assert.equal(card.word, word);
    assert.equal(card.icon, icon);
  }
});
