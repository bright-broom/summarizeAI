export function About({ repo }: { repo: string }) {
  return (
    <section className="about" id="about">
      <h2>About</h2>
      <div className="about-grid">
        <div>
          <h3>このアプリ</h3>
          <p>録音した会議を文字にして、要約まで作るアプリです。無料で、登録もいりません。個人で開発しています。</p>
          <dl>
            <dt>ソースコード</dt>
            <dd><a href={repo}>github.com/bright-broom/summarizeAI</a></dd>
            <dt>不具合の報告</dt>
            <dd><a href={`${repo}/issues`}>GitHub の Issues</a></dd>
            <dt>作者のほかのアプリ</dt>
            <dd><a href="https://bright-broom.com/">bright-broom.com</a></dd>
          </dl>
        </div>
        <div>
          <h3>音声の扱い</h3>
          <p>音声は文字にした時点で捨て、保存しません。文字と要約はこのブラウザの中だけに残ります。ブラウザのデータを消すと記録も消えるので、大事なものはファイルに保存してください。</p>
          <p>通信するのは、このページと AI のデータを受け取るときだけです。AI のデータは Hugging Face と jsDelivr から届きます。</p>
        </div>
        <div>
          <h3>Mac 版</h3>
          <p>Apple シリコンの Mac では、より大きな AI を使うアプリ版があります。要約が詳しくなり、ほかのアプリを使いながら録音できます。</p>
          <p><a href="https://github.com/bright-broom/summarizeAI-releases/releases/latest">Mac 版をダウンロード</a></p>
        </div>
        <div>
          <h3>使っているもの</h3>
          <ul>
            <li>文字起こし：<a href="https://huggingface.co/onnx-community/whisper-large-v3-turbo">Whisper</a>（OpenAI）</li>
            <li>要約：<a href="https://huggingface.co/LiquidAI/LFM2.5-1.2B-JP-ONNX">LFM2.5-1.2B-JP</a>（Liquid AI、<a href="https://huggingface.co/LiquidAI/LFM2.5-1.2B-JP-ONNX/blob/main/LICENSE">LFM Open License v1.0</a>）。年間の売上が 1,000 万ドル以上の企業は、仕事では使えません。</li>
            <li>実行：<a href="https://github.com/huggingface/transformers.js">Transformers.js</a></li>
          </ul>
          <p>Mac 版は、株式会社WEEL が MIT ライセンスで公開した Speech Summarizer AI をもとにしています。この Web 版は新しく作ったもので、WEEL とは関係ありません。</p>
        </div>
      </div>
    </section>
  )
}
