import { useEffect, useState, type ReactNode } from 'react'
import { Button, Disclosure, DisclosurePanel, Heading } from 'react-aria-components'
import { canCaptureScreen } from './audio'
import { Demo } from './Demo'
import { Check, Chevron, Minus } from './icons'
import { Stage } from './Stage'
import type { Device } from './useEngine'

export const REPO = 'https://github.com/bright-broom/summarizeAI'
const MAC = 'https://github.com/bright-broom/summarizeAI-releases/releases/latest'

const ROWS = [
  '今日は来月の新サービスの公開について、進み具合を確認したいと思います。',
  '予約画面はもうできていて、残っているのは決済のところです。',
  'じゃあ公開日は予定どおり、二月の十日でいきましょう。',
  '問い合わせが増えたときの担当を、次回までに決めておきたいです。',
  'お知らせの文章は田中さんが書いていて、来週の水曜に一度見せてもらいます。',
  '値段は月額九百八十円で始めて、三か月後に見直しましょう。',
] as const

const ROLES: [RegExp, string][] = [
  [/bright-broom\.com$|^localhost/, 'このページ'],
  [/huggingface\.co$|hf\.co$/, 'AI のデータの配布元'],
  [/jsdelivr\.net$/, 'AI を動かす部品の配布元'],
]

/** ブラウザ自身の通信記録から、このページが実際に接続した相手を並べる。 */
function Connections({ fromWorker }: { fromWorker: string[] }) {
  const [hosts, setHosts] = useState<string[]>([location.hostname])
  useEffect(() => {
    const read = () => {
      const now = performance.getEntriesByType('resource').flatMap((e) => (URL.canParse(e.name) && e.name.startsWith('http') ? [new URL(e.name).hostname] : []))
      setHosts([...new Set([location.hostname, ...now])])
    }
    read()
    const t = setInterval(read, 2000)
    return () => clearInterval(t)
  }, [])
  const all = [...new Set([...hosts, ...fromWorker])]
  return (
    <div className="connections">
      <h3>このページが、いままでに通信した相手</h3>
      <ul>
        {all.map((h) => (
          <li key={h}>
            <code>{h}</code>
            <span>{ROLES.find(([r]) => r.test(h))?.[1] ?? 'その他'}</span>
          </li>
        ))}
      </ul>
      <p>お使いのブラウザの記録をそのまま表示しています。</p>
    </div>
  )
}

function Support({ device }: { device: Device }) {
  const items: [string, boolean, string][] = [
    ['録音と文字起こし', true, device.webgpu ? '使えます' : '使えます（時間がかかります）'],
    ['要約', device.webgpu && !device.phone, device.webgpu && !device.phone ? '使えます' : 'パソコンの Chrome か Edge で使えます'],
    ['オンライン会議の相手の声', canCaptureScreen && !device.phone, canCaptureScreen && !device.phone ? '使えます' : 'パソコンの Chrome か Edge で使えます'],
  ]
  return (
    <ul className="support" aria-label="いまお使いのブラウザで使える機能">
      {items.map(([name, ok, note]) => (
        <li key={name} data-ok={ok || undefined}>
          {ok ? <Check /> : <Minus />}
          <b>{name}</b>
          <span>{note}</span>
        </li>
      ))}
    </ul>
  )
}

const FAQ: [string, ReactNode][] = [
  ['オンライン会議も録れますか', '「相手の声も録る」をオンにして録音を始め、会議のタブか画面を選んで「音声も共有」をオンにしてください。Zoom や Meet、Teams をブラウザで開いているときは、そのタブを選ぶのが確実です。'],
  ['初めて使うときに時間がかかるのはなぜですか', 'AI そのものをブラウザに取り込むためです。文字起こしと要約を合わせて約 1.8 GB あり、2回目からは取り込みません。最初の録音は取り込みの途中でも始められ、話した内容はあとから文字になります。'],
  ['記録はどこに残りますか', 'このブラウザの中だけです。ブラウザのデータを消すと記録も消えるので、残したいものはファイルに保存してください。音声は文字にした時点で捨てています。'],
  ['仕事で使ってもいいですか', <>使えます。ただし要約の AI（LFM2.5-1.2B-JP）の<a href="https://huggingface.co/LiquidAI/LFM2.5-1.2B-JP-ONNX/blob/main/LICENSE">利用条件</a>により、年間の売上が 1,000 万ドル以上の企業は、仕事で要約を使えません。</>],
  ['要約はどのくらい正確ですか', '大筋はつかめますが、言っていないことが混ざる場合があります。日付や金額、名前は、すぐ下に並ぶ文字起こしで確かめてください。'],
]

export function Landing({ device, workerHosts, actions }: { device: Device | null; workerHosts: string[]; actions: ReactNode }) {
  return (
    <>
      <section className="hero">
        <div className="hero-copy">
          <h1>話すだけで、<br />議事録になる。</h1>
          <div className="hero-side">
            <p>会議を録音すると、その場で文字になります。止めると、要約ができあがります。声は外に送りません。</p>
            {actions}
          </div>
        </div>
        <Stage rows={ROWS} className="hero-stage" />
      </section>

      <section className="band try" aria-labelledby="try">
        <h2 id="try">波形を動かすと、どうなるかがわかります</h2>
        <p className="lead">45秒の打ち合わせ（読み上げ音声）を、実際にこのアプリで処理した結果です。要点は一部だけ載せています。</p>
        <Demo />
      </section>

      <section className="band private" aria-labelledby="private">
        <div>
          <h2 id="private">声は、この画面から出ていきません</h2>
          <p>ふつうの文字起こしサービスは、録音をサーバーに送って処理します。summarizeAI は逆に、AI のほうをあなたのブラウザに呼び寄せます。録音を社外に預けられない会議にも向いています。</p>
          <p>このページには、決めた相手以外と通信できない設定をかけています。音声を送る先は、そもそも用意していません。</p>
        </div>
        <Connections fromWorker={workerHosts} />
      </section>

      <section className="band" aria-labelledby="which">
        <h2 id="which">いまお使いのブラウザでは</h2>
        {device && <Support device={device} />}
        <div className="mac">
          <div>
            <h3>もっと詳しい要約がほしいときは、Mac 版</h3>
            <p>もっと大きな AI を使うアプリ版です。Apple シリコンの Mac で動き、ブラウザを閉じていても録音できます。</p>
          </div>
          <a className="btn ink" href={MAC}>Mac 版をダウンロード</a>
        </div>
      </section>

      <section className="band faq" aria-labelledby="faq">
        <h2 id="faq">よくある質問</h2>
        <div>
          {FAQ.map(([q, a]) => (
            <Disclosure key={q} className="qa">
              <Heading><Button slot="trigger">{q}<Chevron /></Button></Heading>
              <DisclosurePanel><p>{a}</p></DisclosurePanel>
            </Disclosure>
          ))}
        </div>
      </section>

      <footer className="about" id="about">
        <h2>About</h2>
        <div className="about-main">
          <p>summarizeAI は、個人で開発している無料のアプリです。ソースコードはすべて GitHub で公開しています。</p>
          <a className="repo" href={REPO}>github.com/<wbr />bright-broom/<wbr />summarizeAI</a>
          <ul>
            <li><a href={`${REPO}/issues`}>不具合や要望を送る</a></li>
            <li><a href="https://bright-broom.com/">作者のほかのアプリ</a></li>
          </ul>
        </div>
        <div className="credits">
          <p>文字起こしに <a href="https://huggingface.co/onnx-community/whisper-large-v3-turbo">Whisper</a>（OpenAI）、要約に <a href="https://huggingface.co/LiquidAI/LFM2.5-1.2B-JP-ONNX">LFM2.5-1.2B-JP</a>（Liquid AI）、実行に <a href="https://github.com/huggingface/transformers.js">Transformers.js</a> を使っています。</p>
          <p>Mac 版は、株式会社WEEL が MIT ライセンスで公開した Speech Summarizer AI をもとにしています。この Web 版は新しく作ったもので、WEEL とは関係ありません。</p>
        </div>
      </footer>
    </>
  )
}
