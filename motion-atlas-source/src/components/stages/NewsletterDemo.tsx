import { useEffect, useRef, useState } from 'react';

export function NewsletterDemo() {
  const [mail, setMail] = useState('');
  const [failFirst, setFailFirst] = useState(true);
  const [status, setStatus] = useState<'idle' | 'pending' | 'failed' | 'success'>('idle');
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  return <form className="min-w-0 space-y-2 text-xs" onSubmit={event => {
    event.preventDefault();
    if (timer.current !== undefined || status === 'success') return;
    const fail = failFirst && status !== 'failed';
    setStatus('pending');
    timer.current = window.setTimeout(() => {
      timer.current = undefined;
      setStatus(fail ? 'failed' : 'success');
    }, 900);
  }}>
    <label className="block">デモの応答
      <select className="ml-2 rounded border bg-white p-1" disabled={status === 'pending'} value={failFirst ? 'retry' : 'success'}
        onChange={e => { setFailFirst(e.target.value === 'retry'); setStatus('idle'); }}>
        <option value="retry">初回は失敗、再試行で成功</option><option value="success">初回で成功</option>
      </select>
    </label>
    <div className="flex flex-wrap gap-1">
      <input type="email" required maxLength={80} value={mail} disabled={status === 'pending'}
        aria-label="お知らせ登録メールアドレス" placeholder="you@example.com"
        onChange={e => { setMail(e.target.value); setStatus('idle'); }} className="w-36 rounded border bg-white px-2 py-1" />
      <button type="submit" disabled={status === 'pending' || status === 'success'}
        className="rounded bg-zinc-900 px-3 py-1 text-white disabled:opacity-60">
        {status === 'failed' ? '再試行' : '登録デモ'}
      </button>
    </div>
    <p role="status">{status === 'pending' ? '登録中…' : status === 'failed' ? '登録に失敗しました。入力したまま再試行できます。'
      : status === 'success' ? '登録完了（デモ）' : '練習用のアドレスで試せます。実際には送信しません。'}</p>
  </form>;
}
