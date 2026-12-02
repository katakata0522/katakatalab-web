import { describe, expect, it } from 'vitest';
import { deepSeaData, markersData } from './data';
import { ECOLOGY } from './ecology';
import './content-evolution';
import './depth-consistency';

describe('Deepsea Lab 生物の体の説明（2026-10-02確認）', () => {
  it('クリオネは殻がない巻貝で、消化器官がないとは説明しない', () => {
    const clione = deepSeaData.find((item) => item.id === 'clione');
    expect(clione?.description).toMatch(/殻のない巻貝/);
    expect(clione?.description).not.toMatch(/おなかのない|内臓のない|消化器官のない/);
  });

  it('オオイトヒキイワシの学名、海底に立つヒレ、獲物を感じるヒレを区別する', () => {
    const tripod = deepSeaData.find((item) => item.id === 'tripod');
    expect(tripod?.title).toBe('オオイトヒキイワシ');
    expect(ECOLOGY.tripod.taxon).toBe('Bathypterois grallator');
    expect(tripod?.description).toMatch(/腹ビレと尾ビレ/);
    expect(tripod?.description).not.toMatch(/胸ビレと尾ビレ/);
    expect(tripod?.fact).toMatch(/胸ビレ.*獲物を感知/);
  });

  it('しんかい6500を最大潜航深度より深い実深度軸に配置しない', () => {
    const shinkai = deepSeaData.find((item) => item.id === 'shinkai6500');
    expect(shinkai?.depth_m).toBeLessThanOrEqual(6500);
    expect(shinkai?.description).toMatch(/6,500mまで/);
  });

  it('キワ・ヒルスタの細菌を食べる仮説を別種の実証と混同しない', () => {
    const yeti = deepSeaData.find((item) => item.id === 'yeti_crab');
    expect(yeti?.title).toContain('キワ・ヒルスタ');
    expect(yeti?.fact).toMatch(/エサにしているのではないかと考えられています/);
    expect(yeti?.fact).not.toMatch(/エサにしています|農業.*しているのです/);
  });

  it('ダンボオクトパスを日本のメンダコ一種と同一視しない', () => {
    const dumbo = deepSeaData.find((item) => item.id === 'dumbo');
    expect(dumbo?.title).not.toContain('メンダコ');
    expect(dumbo?.title).toContain('ダンボオクトパス');
    expect(dumbo?.englishName).toBe('Dumbo Octopus');
  });
});

describe('追加の説明・クイズ整合性', () => {
  const item = (id: string) => deepSeaData.find(entry => entry.id === id)!;
  it('クマノミは幼魚と繁殖オスの性転換を混同しない', () => {
    expect(item('clownfish').fact).not.toMatch(/生まれたときはみんなオス/);
    const quiz = item('clownfish').quiz!;
    expect(quiz.options[quiz.answerIndex]).toMatch(/オスからメス/);
  });
  it('シーラカンスの正解を肉厚なヒレの構造として尋ねる', () => {
    const quiz = item('coelacanth').quiz!;
    expect(quiz.question).toMatch(/肉厚/);
    expect(quiz.question).not.toMatch(/普通の魚とちがって/);
    expect(quiz.options[quiz.answerIndex]).toBe('筋肉と骨');
  });
  it('スケーリーフットの鉄を含まない白い個体も説明する', () => {
    expect(item('scaly_foot_snail').fact).toMatch(/鉄を含まない白い個体/);
    expect(item('scaly_foot_snail').description).toMatch(/硫化鉄/);
  });
  it('深さだけで沈没船の保存を保証せず、口を全身より長いと誇張しない', () => {
    expect(item('shipwreck').description).toMatch(/微生物.*分解は進みます/);
    expect(item('shipwreck').description).not.toMatch(/格段に遅く/);
    expect(item('pelican_eel').description).not.toMatch(/体長よりもはるかに大きい/);
  });
  it('イルカの探知と会話、皮膚表面と全体を区別する', () => {
    expect(item('dolphin').description).toMatch(/クリック音.*反響/);
    expect(item('dolphin').description).toMatch(/ホイッスル/);
    expect(item('dolphin').macroFact).toMatch(/いちばん外側の層/);
  });

  it('出題する動物と行動の条件を限定する', () => {
    const clione = item('clione');
    expect(clione.quiz!.question).toContain('ハダカカメガイ');
    expect(clione.quiz!.options[clione.quiz!.answerIndex]).toBe('バッカルコーン');
    expect(clione.fact).toMatch(/ダルマハダカカメガイ.*使わず/);
    const dolphin = item('dolphin').quiz!;
    expect(dolphin.question).toContain('脳');
    expect(dolphin.options[dolphin.answerIndex]).toContain('交互');
    expect(dolphin.options.join(' ')).not.toMatch(/海底|泳|目/);
    expect(item('barreleye').quiz!.successFact).toContain('目の先にあるレンズ');
  });

  it('推定した尾を実測として表示せず、大きさの測り方を区別する', () => {
    expect(item('oarfish').title).toContain('仲間');
    expect(item('oarfish').sizeRange).toBe('大きいもので約8m');
    expect(ECOLOGY.oarfish.evidence).toContain('推定');
    expect(item('viperfish').sizeRange).toBe('尾びれを除く体長 最大約35cm');
    expect(item('viperfish').macroFact).not.toMatch(/120度/);
    expect(item('clownfish').sizeRange).toBe('成魚の体長 約8～9cm');
  });

  it('展示の配置、潜水船の仕様、海淵の測定値を区別する', () => {
    for (const id of ['shipwreck', 'plastic_waste']) {
      expect(item(id).depthLabel).toBe('展示の水深');
      expect(Number(item(id).depthRange.replace(/[,m]/g, ''))).toBe(item(id).depth_m);
    }
    expect(item('shinkai6500').depthLabel).toBe('最大潜航深度');
    expect(item('vent').depthLabel).toBe('最深部の水深');
    expect(item('vent').depthRange).toContain('10,935m');
    expect(item('hydrothermal_vent').depthRange).toContain('浅い海');
    expect(markersData.find(marker => marker.depth === 4000)?.label).toContain('深海層');
  });
});

