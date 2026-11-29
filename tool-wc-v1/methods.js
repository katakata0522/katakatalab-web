/* メニュー・説明・変換IDはここを正本とする。旧localStorageのIDを維持。 */
(function(root){
  'use strict';
  const groups = {
    practical: [
      {id:'upper', label:'小文字→大文字', example:'abc123 → ABC123', pair:'lower'},
      {id:'lower', label:'大文字→小文字', example:'ABC123 → abc123', pair:'upper'},
      {id:'hiraToKata', label:'ひらがな→カタカナ', example:'こんにちは → コンニチハ', pair:'kataToHira'},
      {id:'kataToHira', label:'カタカナ→ひらがな', example:'コンニチハ → こんにちは', pair:'hiraToKata'},
      {id:'toHalfAlphaNum', label:'全角英数→半角', example:'ＡＢＣ１２３ → ABC123', pair:'toFullAlphaNum'},
      {id:'toFullAlphaNum', label:'半角英数→全角', example:'ABC123 → ＡＢＣ１２３', pair:'toHalfAlphaNum'},
      {id:'toHalfKata', label:'全角カナ→半角', example:'ガラス → ｶﾞﾗｽ', pair:'toFullKata'},
      {id:'toFullKata', label:'半角カナ→全角', example:'ｶﾞﾗｽ → ガラス', pair:'toHalfKata'},
      {id:'hiraToHalfKata', label:'かな→半角カナ', example:'こんにちは → ｺﾝﾆﾁﾊ'},
      {id:'spaceRemoveAll', label:'空白・改行を削除', example:'あ い う → あいう', note:'スペース・タブ・改行を削除します。'}
    ],
    fun: [
      {id:'reverse', label:'逆さ文字', example:'ABCDE → EDCBA', pair:'reverse'},
      {id:'upsideDown', label:'上下反転', example:'abc → ɔqɐ', note:'主に英数字の見た目を反転します。'},
      {id:'dakuten', label:'濁点（かな）', example:'あいう → あ゛い゛う゛'},
      {id:'dakutenAll', label:'濁点（全文字）', example:'ABC → A゛B゛C゛'},
      {id:'suddenDeath', label:'突然の死', example:'文字を「＿人人人＿」で囲む', note:'等幅フォント向け。長すぎる出力には上限があります。'},
      {id:'emphasizedStatement', label:'発 言 強 調', example:'発言強調 → 発 言 強 調'},
      {id:'arabic', label:'アラビア文字風', example:'abc → بتا（例）', note:'翻訳ではなくランダムな文字列です。'},
      {id:'korean', label:'ハングル風', example:'abc → 가나오（例）', note:'翻訳ではなくランダムな文字列です。'},
      {id:'alien', label:'宇宙人語風', example:'abc → ★∮Ψ（例）', note:'ランダムな記号へ置き換えます。'}
    ]
  };
  if(typeof module!=='undefined' && module.exports)module.exports=groups;else root.WordChangerMethods=groups;
})(globalThis);
