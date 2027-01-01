// マイクなどの入力を 1 チャンネルにまとめ、2048 サンプルごとに画面側へ渡す。
class Recorder extends AudioWorkletProcessor {
  constructor() {
    super()
    this.buf = new Float32Array(2048)
    this.n = 0
  }
  process(inputs) {
    const ch = inputs[0]
    if (!ch.length) return true
    for (let i = 0; i < ch[0].length; i++) {
      let v = 0
      for (let c = 0; c < ch.length; c++) v += ch[c][i]
      this.buf[this.n++] = v / ch.length
      if (this.n === this.buf.length) {
        this.port.postMessage(this.buf, [this.buf.buffer])
        this.buf = new Float32Array(2048)
        this.n = 0
      }
    }
    return true
  }
}
registerProcessor('recorder', Recorder)
