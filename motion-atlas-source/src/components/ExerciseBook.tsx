import { useState, type ReactNode } from 'react';

const lessons = [
  {
    title: '昨日見た商品を探す', ids: ['guide-pagination-vs-more'],
    task: '文具店のお客さんが、昨日見た青いペンを買いに戻ってきました。2つの方式で青いペンを探し、この店に採用する方式を選んでください。',
    choices: ['ページ番号で切り替える', '「もっと見る」で追加する'],
    answer: '商品が同じ順番で並ぶなら、「青いペンは3ページ目」と覚えておけるページ番号式が向いています。「もっと見る」は、前に見た商品を残したまま似た色のペンを見比べたいときに便利です。'
  },
  {
    title: '写真を隠さずに先頭へ戻る', ids: ['guide-btt-minimal-arrow', 'guide-btt-static-footer'],
    task: '写真家から「展示写真の上には操作ボタンを重ねたくない。最後まで見た人は先頭に戻れるようにしたい」と頼まれました。どこにリンクを置きますか。',
    choices: ['スクロール中は右下に小さく出す', '写真が終わったところに置く'],
    answer: 'この依頼なら末尾のリンクを選びます。写真を見ている間、ボタンが作品に重ならないからです。途中で先頭に戻りたい来場者が多ければ、小さな追従ボタンも候補になります。'
  },
  {
    title: '見出しの動く部分を説明する', ids: ['text-mask-slide-up'],
    task: '喫茶店の店名が枠の下から現れる見出しを作ります。「仕組み」を開き、押し上げ距離を変えて再生してください。動かす対象を制作担当者にどう伝えますか。',
    choices: ['外枠を固定し、中の文字を動かす', '外枠と中の文字を一緒に動かす'],
    answer: '外枠を固定し、文字だけを下から元の位置へ動かします。距離を変えると文字の出発点が変わります。外枠まで一緒に動かすと、同じ位置から文字がのぞく見え方にはなりません。'
  },
  {
    title: '登録完了を伝えるタイミング', ids: ['ftr-newsletter-form'],
    task: 'お知らせメールの登録フォームを公開します。配信サービスへの登録に数秒かかることがあります。「登録完了」はいつ表示しますか。',
    choices: ['登録ボタンを押した直後', '配信サービスから登録成功の応答が届いた後'],
    answer: '押した直後は「登録中」と表示し、配信サービスから登録成功の応答が届いたら「登録完了」に切り替えます。失敗した場合は入力を残し、やり直せるようにします。図鑑のデモではメールを送信しません。'
  }
] as const;

type Response = { choice: string; reason: string; revealed: boolean };
type UsePagination = (mode: 'pages' | 'more', reason: string) => void;

function Exercise({ lesson, renderCard, response, update, onUsePagination }: {
  lesson: typeof lessons[number]; renderCard: (id: string) => ReactNode;
  response: Response; update: (patch: Partial<Response>) => void; onUsePagination: UsePagination;
}) {
  const { choice, reason, revealed } = response;
  return <section className="space-y-4 rounded-2xl border border-blue-200 bg-white p-4 sm:p-6" aria-label={lesson.title}>
    <h2 className="text-lg font-bold">{lesson.title}</h2>
    <p className="text-sm leading-relaxed">{lesson.task}</p>
    <details className="rounded-lg border border-zinc-200 p-3">
      <summary className="cursor-pointer text-sm font-semibold text-blue-700">作例を試す</summary>
      <div className="exercise-examples mt-3 space-y-3">{lesson.ids.map(renderCard)}</div>
    </details>
    <fieldset className="space-y-2"><legend className="mb-1 text-sm font-bold">自分ならどうする？</legend>
      {lesson.choices.map(label => <label key={label} className="flex items-center gap-2 text-sm">
        <input type="radio" name="exercise-choice" value={label} checked={choice === label}
          onChange={() => { update({ choice: label, revealed: false }); }} />{label}
      </label>)}
    </fieldset>
    <label className="block text-sm font-semibold">選んだ理由
      <textarea value={reason} maxLength={160} rows={2} onChange={e => { update({ reason: e.target.value, revealed: false }); }}
        className="mt-1 block w-full rounded-lg border border-zinc-300 p-2 font-normal" />
    </label>
    <button type="button" disabled={!choice || !reason.trim()} onClick={() => update({ revealed: true })}
      className="rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">自分の答えと解答例を比べる</button>
    {revealed && <div aria-live="polite" className="space-y-2 rounded-lg bg-blue-50 p-4 text-sm">
      <p><strong>自分の答え</strong>　{choice}。{reason}</p><p><strong>解答例</strong>　{lesson.answer}</p>
      {lesson.ids[0] === 'guide-pagination-vs-more' &&
        <button type="button" className="font-semibold text-blue-700 underline"
          onClick={() => onUsePagination(choice === lesson.choices[0] ? 'pages' : 'more', reason)}>
          この方式と理由を使ってAI指示文を作る
        </button>}
    </div>}
  </section>;
}

export function ExerciseBook({ renderCard, onUsePagination }: { renderCard: (id: string) => ReactNode; onUsePagination: UsePagination }) {
  const [index, setIndex] = useState(0);
  const [responses, setResponses] = useState<Record<number, Response>>({});
  const response = responses[index] ?? { choice: '', reason: '', revealed: false };
  return <div className="space-y-4">
    <label className="block text-sm font-semibold">取り組む課題
      <select value={index} onChange={e => setIndex(Number(e.target.value))} className="ml-2 max-w-full rounded-lg border border-zinc-300 bg-white p-2">
        {lessons.map((lesson, i) => <option key={lesson.title} value={i}>{lesson.title}</option>)}
      </select>
    </label>
    <Exercise key={index} lesson={lessons[index] ?? lessons[0]} renderCard={renderCard}
      response={response} update={patch => setResponses(prev => ({ ...prev, [index]: { ...response, ...patch } }))}
      onUsePagination={onUsePagination} />
  </div>;
}
