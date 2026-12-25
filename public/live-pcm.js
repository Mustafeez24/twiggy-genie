// AudioContext resamples the mic to 16 kHz. Emit 100 ms mono frames, including
// any last partial frame before "stop". Never copy microphone audio to speakers.
class TwiggyPCM extends AudioWorkletProcessor {
  constructor() {
    super();
    this.frame = new DataView(new ArrayBuffer(3200));
    this.n = this.total = 0;
    this.done = false;
    this.port.onmessage = () => this.end();
  }
  flush() {
    if (this.n) this.port.postMessage(this.frame.buffer.slice(0, this.n * 2));
    this.n = 0;
  }
  end() {
    if (this.done) return;
    this.done = true;
    this.flush();
    this.port.postMessage('stop');
  }
  process(inputs) {
    if (this.done) return false;
    const mono = inputs[0][0];
    if (!mono) return true;
    for (const sample of mono) {
      const value = Math.min(1, Math.max(-1, sample));
      this.frame.setInt16(this.n++ * 2, value < 0 ? value * 32768 : value * 32767, true);
      if (this.n === 1600) this.flush();
      if (++this.total === 320000) {
        this.end();
        return false;
      }
    }
    return true;
  }
}
registerProcessor('twiggy-pcm', TwiggyPCM);
