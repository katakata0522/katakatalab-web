# GitHub連携の作業手順

対象の公開ソースは https://github.com/katakata0522/katakatalab-web です。
公開QAと配信が使うNodeは `.node-version` にパッチまで固定します。「Node LTS update check」が毎週、公式配布済みの同じLTS系列を確認します。更新候補が出たら担当AIが作業ブランチで `python scripts/public-qa/node_runtime.py --update` を実行し、通常のPR検証・公開手順を使います。週次確認に失敗した場合は、ログの更新候補と配布元の通信エラーを区別してください。
Dot・Muse・Codexなどから作業するときは、作業場所、権限、認証、コミット名義を別々に確認します。
別環境のフォルダーが見つからないことや、ツールに名義入力欄がないことだけでは、GitHubの権限不足とは判断できません。

## 1. 現在の環境で作業場所を確認する

既存の作業フォルダーがあれば、まず次を読み取り確認します。

```sh
git rev-parse --show-toplevel
git remote get-url origin
git status --short --branch
git rev-parse --is-shallow-repository
```

originが上記の公開リポジトリであることを確認します。別リポジトリのoriginを書き換えて流用しません。
未コミット変更や未共有コミットがある場合は保持し、別のworktreeまたは新しいcloneで今回の変更を分離します。
履歴が浅い場合（最後のコマンドが`true`）は、公開先のoriginを確認してから`git fetch --unshallow --no-tags origin main`で必要な履歴を取得します。浅い履歴のままメール検査を省略しません。

クラウド側では、利用者のパソコンのパスは通常そのまま使えません。
Gitが利用でき、現在の環境に作業フォルダーがなければ、許可された作業領域で次を実行します。
公開ソースのcloneに新しいトークンは不要です。`--depth`は付けず、メール検査に必要な履歴を取得します。

```sh
git clone https://github.com/katakata0522/katakatalab-web.git
cd katakatalab-web
```

この公開リポジトリの取得にPrivate側の履歴、設定、素材、ログを混ぜません。
Gitがない環境ではGitHub連携の読み取り機能でもソースを確認できますが、それをローカルの作業フォルダーやpush経路の確認済みとは扱いません。

このPC、別のPC、クラウドは別の実行環境です。GitHub連携や他の環境での成功だけを根拠に、現在のGitにも同じ認証があるとは判断しません。現在の環境に保存済みの認証を優先して確認します。

## 2. 公開名義を明示する

所有者本人として作業するAIの公開名義は次のとおりです。
このnoreplyアドレスはGitHubの本人設定画面で確認した値です。
外部コントリビューターは自分の確認済み公開名義を使用し、この名義を流用しません。

```sh
git config --local user.name "katakata0522"
git config --local user.email "191018749+katakata0522@users.noreply.github.com"
git config --local user.useConfigOnly true
git var GIT_AUTHOR_IDENT
git var GIT_COMMITTER_IDENT
```

この設定は対象リポジトリに適用し、他のリポジトリのグローバル設定は変えません。
`git var`で実効値を確認し、authorとcommitterの両方が公開名義であることを確認してからコミットします。
環境変数や`--author`などで設定が上書きされる場合もあるため、設定値だけで検査済みとせず、次の手順で生成済みコミットを検査します。
確認中に個人メールが表示された場合は、公開ログ・PR本文・成果物へ転載しません。

GitHubのメール非公開設定と、CLIのGit名義は別の設定です。
GitHubの設定画面では「Keep my email addresses private」と「Block command line pushes that expose my email」を読み取り確認します。
設定変更が必要なら、対象と影響を説明して本人へ確認します。

## 3. 専用ブランチで変更し、push前に検査する

```sh
git fetch --no-tags origin main
git rev-parse origin/main
git switch -c fix/DESCRIPTIVE-UNIQUE-NAME origin/main
```

`git rev-parse`で得た完全なSHAを、今回の公開済み基準`BASE_SHA`として保持します。
上のブランチ名は作業内容に合わせた未使用の名前へ置き換えます。
既存の作業を保持したうえで変更・関連検証・コミットを行い、次の`BASE_SHA`を保持したSHAへ置き換えて検査します。

```sh
python scripts/commit-privacy/commit_privacy_preflight.py --repo . --ref HEAD --exclude-ref BASE_SHA
```

Python 3.9以降を使用します。環境によっては`python3`です。
終了値0かつ、新しいコミットがある場合は`checked_commits`が1以上であることを確認します。
終了値1または2は公開を止め、[既存検査の説明](../scripts/commit-privacy/README.md)に従って原因を調べます。
この検査はauthor/committerのメールが対象です。コミット名、メッセージ、本文、ファイルの秘密情報や公開可否も別途確認します。

既存認証でのGit push接続を事前確認するには、変更を送信しないdry-runを使用できます。
大きな編集に入る前に、専用ブランチと公開先を確認したうえで、下のdry-runだけを既存HEADから先に実行します。接続確認のための試験コミットは作りません。
dry-runの成功だけでは、実送信時のサーバー処理やブランチ規則の成功は保証できません。実push後もリモートのSHAを確認します。
次のブランチ名も今回の専用ブランチ名へ置き換えます。

```sh
git push --dry-run origin HEAD:refs/heads/fix/DESCRIPTIVE-UNIQUE-NAME
git push -u origin HEAD:refs/heads/fix/DESCRIPTIVE-UNIQUE-NAME
```

実pushはメール検査と関連検証の成功後に行います。mainへ直接pushせず、PRを作成します。
PR作成とコミット作成は別の操作なので、PRの作成にはGitHub連携ツールを使用できます。
PRでは変更内容に必要な検査を確認し、必須チェック成功前にマージしません。
文書のみの変更などで対象外のworkflowが起動しなかった場合は、その事実を成功した検査と区別します。

## 4. 連携ツールや認証で止まった場合

GitHub REST API自体にはauthor/committerの指定がありますが、連携ツールがその入力欄を公開しているとは限りません。
名義を明示できず、生成される名義を確かめられない書き込み経路では、試験コミットを公開して確認しません。
GitHubのメール非公開設定だけを根拠に、すべてのAPI・外部サービスのコミットが同じ名義になると断定しません。

既存の認証を使えるGit、またはauthor/committerを明示できる承認済みの書き込み経路を使います。
連携ツールの認証と、現在の環境のGit push認証は別です。cloneに成功してもpush認証の確認済みとは扱いません。
接続エラーでは、名前解決・ネットワーク制約と認証エラーを区別します。
`gh auth status`の未ログイン・無効表示だけでは、保存済み認証の失効と断定しません。GitHub CLIを利用する場合は`gh api user --jq .login`の応答も確認し、名前解決・通信の失敗と、GitHubが返した認証・権限エラーを分けます。CLIのログイン確認とGitの送信確認も別です。
サンドボックス内だけで接続や既存フォルダーへのアクセスに失敗する場合は、現在の環境で定められた承認手順に従い、必要な読み取り・通信だけを許可された経路で再確認します。サンドボックスやOSの保護を解除せず、通信制限だけを理由に再ログインや新しいトークンを要求しません。
書き込み操作がタイムアウトした場合は、対象ブランチのSHA、PRの状態、マージ済みSHAなどを読み直します。エラー表示だけで未実行と判断して同じ変更を重複送信しません。
5xxなどサーバー側のエラーが続く場合は、[GitHub公式の障害情報](https://www.githubstatus.com/)と発生時刻を照合します。サービス障害を認証の故障として扱わず、復旧までは未送信の差分を保持します。
権限不足を示す具体的なエラーがない限り、再接続やトークン再発行、権限拡大を解決策として要求しません。

書き込み経路だけが使えない場合も、読み取り・差分作成・可能な検証は進めます。
残る障害は、対象リポジトリ、試した経路、エラーの種類、未送信の差分、必要な次の操作を具体的に報告します。
認証情報の作成・変更、保護ルールの回避、公開範囲の拡大は行いません。
未送信のコミット・bundle・パッチは保持し、続きから再開します。別の環境にある修正は現物と基点SHAを取得して照合し、取得できない場合はその事実を伝えます。

## 5. 完了の確認

変更を含むコミットSHA、PR、最新HEADのCI、マージ結果を確認します。
CIはチェック名だけでなく対象SHA、通常実行とDraft通知、成功・未実行・中断を区別します。過去のHEADの成功を新しい差分の検証済みとは数えません。
Public側のマージは本番配信の完了ではありません。本番反映は既存のPrivate側の正規経路で確認します。

### Public統合後の自動公開

サイトの修正を本番まで反映する依頼では、Publicのmainへの統合後、その完全なSHAに対するRoot・PikaLab・公開境界・依存監査の4系統のmain push検証成功を確認します。PR側の成功だけで配信を起動しません。確認後、Privateの作業場所で、AIが利用できる既存の所有者接続から次の一括コマンドを実行します。`PUBLIC_MAIN_SHA`を検証した40桁SHAへ置き換えます。

```sh
python3 .github/scripts/public-source-promotion-driver.py --public-sha PUBLIC_MAIN_SHA
```

この処理はPrivate側に固定SHAだけの公開更新PRを作成します。GitHubがbot作成PRのworkflow実行を承認待ちにするため、専用PR・固定SHAだけの差分・最新head・対応する3つの検証workflowを照合してから、AIの所有者接続で実行を承認します。Privateの必須3系統とGitHubの保護条件が揃った後に自動統合し、Xserver配信と公開SHAの照合まで進めます。Public CIは読み取り専用のままで、Private用のトークンやSecretsを追加しません。

`GITHUB_TOKEN`で起動したCIの完了通知だけでは継続しない場合があるため、一括コマンドが状態を確認して必要な再開を明示dispatchします。6時間ごとのPrivate定期実行は起動漏れを回収しますが、bot workflow承認を省くものではありません。低レベルの `gh workflow run public-source-promotion.yml --repo katakata0522/KatakataLab --ref main` だけで本番まで完了したと扱わず、一括コマンドを最後まで実行してください。[GitHub公式のGITHUB_TOKENの仕様](https://docs.github.com/en/actions/concepts/security/github_token)も参照します。

最初のpromotion実行が「Private検証待ち」でも作業を完了扱いにせず、一括コマンドの正常終了と `Public source promotion`・`Deploy KatakataLab to Xserver` の結果を確認します。最新Public SHAとPrivateの固定SHAに加え、RootとPikaLab両方の `public-source-version.txt` が対象SHAと一致することを確認し、画面・挙動を変更した場合は該当URLも確認します。

Private CIや配信が失敗した場合は実ログから原因を確認し、検査の削除・保護の緩和・原本ハッシュの自動更新で通さないでください。素材・設定・公開範囲の追加や変更は自動pin更新の対象外です。既存のPrivate照合契約を通常PRで確認する必要があります。詳細はPrivateの `docs/PUBLIC_SOURCE_SPLIT.md` を参照します。Privateの読み書き認証がない環境では、自動化を起動できたと報告しません。
アプリの画面・動作を変えた場合は、対象URLでの実機確認まで区別して報告します。

認証の継続利用は、今回の実pushとリモートSHAを確認した後、認証を設定し直さず別のタスクでも送信できたかで判断します。同じタスクの別シェルで成功しただけでは、別タスクやクラウドでも使えると報告しません。再利用するクラウド環境は[公式の環境手順](https://learn.chatgpt.com/docs/environments/cloud-environments)に沿って準備し、公開後の新しいタスクでも確認します。

GitHub公式資料:

- [コミットメールの設定](https://docs.github.com/en/account-and-profile/how-tos/email-preferences/setting-your-commit-email-address)
- [REST APIのコミット作成とauthor/committer](https://docs.github.com/en/rest/git/commits#create-a-commit)

## 6. 実行環境と依存監査

画面変更のローカル検証では、候補版の操作確認と旧版との比較を区別します。Speed Readerの比較には、PR基点の固定SHAから別にビルドした出力を`SPEED_READER_BASELINE_ROOT`で渡します。未指定の実行や`baselineComparison`が`skipped`の結果を、旧版との比較成功として報告しません。意図した追加UIは個別の操作・配置契約で確認し、それ以外の文言・配置・スタイルの検査は維持します。

PublicのRoot・PikaLab検証は`.node-version`のNode.js 24 LTSを使用します。Privateの配信用実行環境も同じLTSへ揃え、元の素材・設定を組み立てたビルドで確認します。ブラウザーは別の契約で、lockと公式コンテナーのPlaywright版を一致させます。

### 公開QAの素材準備で止まったとき

Actionsの失敗した試行を開き、`completion` や `public-pr-gate` の依存先で最初に失敗したステップを読みます。再実行前にrun ID、attempt、コミットSHA、ステップ名を控えると、後で成功した試行からも元の失敗をたどれます。

`prepare.py` は使い捨ての公開ソースcheckoutで実行します。既存のサーバー設定とCI用サンプルの内容が異なる場合は素材取得前に停止します。既存設定を消さず、新しいcheckoutを使ってください。

一時的なHTTP応答、タイムアウト、宣言長に満たない転送は、ツールが接続を閉じて最大5回まで試行し、素材パスと理由を記録します。完了した本文のサイズ・SHA-256が異なる場合は、対象コミットの台帳と公開元を照合します。403では公開範囲を確認し、404では台帳に明示した旧URLだけを照合します。ハッシュの自動採用や素材のGit追加は行いません。

`npm run audit:dependencies`はRootとPikaLabのlockを現在の勧告と照合します。未知の警告は重大度を問わず停止し、通信・解析失敗を合格へ代替しません。

2026年11月5日に確認したdeepmergeのGHSA-gcqx-w48m-w2h4は、npmには残っていますが、[公式CVE記録](https://github.com/CVEProject/cvelistV5/blob/790fe3b1147c6f11580e9b00b18abcf2c7534af4/cves/2026/93xxx/CVE-2026-93753.json)で11月2日に却下されています。確認したnode-resolveの使用箇所も、初期化時の固定設定だけの複製です。
監査はこの通知と確認済み4依存の版だけを区別し、毎回公式CVEの現在状態を取得して`REJECTED`であることを確かめます。同じ依存の新勧告・重大度変更・版変更・CVEの再公開は自動承認しません。警告そのものを0件と表示したり、旧PWAへ強制変更したりしません。

### picomatchの限定補修

2026年11月18日時点で、[GHSA-fc5q-39xc-vjpf](https://github.com/advisories/GHSA-fc5q-39xc-vjpf)は有効で、npmのpicomatch最新版4.0.7を含む既存版に公式の修正版はありません。反復extglobが曖昧な正規表現を生成し、ファイル判定で処理時間が急増する問題です。このリポジトリでは依存版を変更せず、`scripts/picomatch-hardening.cjs`で問題のある反復だけをリテラルとして扱う補修を適用します。通常の括弧と後置の反復・nobraceの量指定子による同等表現も検査します。通常のglob・安全な反復・Vitestの省略可能な拡張子判定は維持します。

対象は名前付きのpicomatchだけでなく、Rollup・Playwright内包版を含む15ファイル・21個のparserです。`config/picomatch-hardening.json`はRoot/PikaLab両方のlockと補修前後のコードのSHA-256を固定します。未知・欠損のコピー、未確認のコード、lockの変更、補修の不一致を検出した場合は上書きせず停止します。

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm ci --prefix pikalab --ignore-scripts --no-audit --no-fund
node scripts/picomatch-hardening.cjs --apply --all
PICOMATCH_REQUIRE_INSTALLED=true node --test .github/scripts/picomatch-hardening.test.cjs
npm run audit:dependencies
```

最後の環境変数設定例はbash用です。PowerShellでは先に`$env:PICOMATCH_REQUIRE_INSTALLED='true'`を設定します。依存監査CIはこの実コピー検査と時間制限付きの攻撃回帰検査を必須実行します。npmの警告件数はそのまま記録し、この勧告だけを「固定コードの補修済み」と区別します。新規勧告・重大度・範囲・通知IDの変更や、適用証拠を確認できない状態は停止します。

PikaLabのbuild・typecheck・test・dev・previewと直接のtest:vitestは開始時に補修を照合し、PublicブラウザーCIはPlaywrightを読み込む前に適用します。Private配信も公開ソースのprebuildで同じ補修を適用し、素材・サーバー設定の原本ハッシュ照合は維持します。個別のNodeスクリプトや依存CLIを直接実行する場合も、その前に上記の補修を実行してください。node_modulesを再インストールすると補修も再適用が必要です。

上流CVEの撤回や公式修正版の公開を意味する対応ではありません。依存を更新するときは、公式勧告・公開版・全内包コピー・通常動作を再調査し、補修契約を通常PRで更新するか、公式修正を検証したうえで補修を撤去します。新しいハッシュを機械的に採用して監査を通さないでください。

## 7. 通常PRの統合チェック

通常PRは`public-pr-gate`で、必要なRoot/PikaLab検証、公開名義、公開境界、依存監査の実際の成功を確認します。文書のみなど、差分から対象外と確定できた品質検証だけを省略します。変更を取得できない場合は両方を実行し、対象を確定できない出力は合格にしません。

PikaLab内でも`completion`が、共有検証と選択された全ラボの成功を確認します。必要なジョブのfailure・cancelled・予期しないskippedは失敗です。
Draftは軽量の安全検査と`Draft public-pr-gate`通知を使い、通常ゲートの成功と区別します。Readyへの移行で通常検証を開始します。

PRの検査は同じコミットの再利用workflowを呼び、別の定義を重複実行しません。ヒゲダンサイトのURLだけを追加したsitemap.xmlと、ヒゲダン素材だけを変更した依存台帳は、内容を前後のコミットで照合してPikaLabの対象外とします。比較できない場合や他サイトにも変更がある場合はPikaLabを検証します。

mainのpush検査は、Privateの公開ソース固定を検証する独立のRoot・PikaLab・公開境界・依存監査を保ちます。PikaLabのworkflowはmainでも変更範囲を判定し、対象外なら軽い判定ジョブの成功で完了します。PikaLabに関係する変更は従来の検証を実行します。GitHub側の保護設定は、実際の通常ゲート成功を確認した後に別途適用します。
## 公開ページを追加・引き継ぐとき

本体ページを増やすときは、このリポジトリの `.github/scripts/build-public-root.cjs` の許可リスト、ページ本体、掲載する `projects.json` やサイトマップを同じPRで確認します。カタログへの掲載だけで公開範囲は広がりません。

作業を別のAIに渡すときは、対象の公開URL、編集元PR、検証済みコミット、完了した検査、次に確認する配信段階を共有します。次の担当はまず既存PRと実行状況を読み、同じ変更のPRや配信を重ねて起動しません。公開完了は配信後の実URLと主要な読み込みファイルを確認して記録します。
