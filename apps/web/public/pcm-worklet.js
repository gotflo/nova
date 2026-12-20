// Le navigateur fournit un canal mono à la fréquence de l'appareil.
// Chaque échantillon couvre 16 000 unités de temps, chaque sortie en couvre
// sampleRate. La moyenne pondérée préserve la phase entre les blocs audio.
class NovaPcm extends AudioWorkletProcessor {
  constructor() {
    super();
    this.block = new Float32Array(640); // 40 ms à 16 kHz
    this.index = 0;
    this.sum = 0;
    this.weight = 0;
  }

  process(inputs, outputs) {
    // Certains moteurs omettent le canal d'entrée pendant un silence.
    // La sortie initialisée à zéro conserve alors la cadence de l'horloge.
    const mono = inputs[0]?.[0] ?? outputs[0]?.[0];
    if (!mono) return true;

    for (let i = 0; i < mono.length; i++) {
      let remaining = 16000;
      while (remaining > 0) {
        const part = Math.min(remaining, sampleRate - this.weight);
        this.sum += mono[i] * part;
        this.weight += part;
        remaining -= part;
        if (this.weight < sampleRate) continue;

        this.block[this.index++] = this.sum / sampleRate;
        this.sum = 0;
        this.weight = 0;
        if (this.index === this.block.length) {
          this.port.postMessage(this.block, [this.block.buffer]);
          this.block = new Float32Array(640);
          this.index = 0;
        }
      }
    }
    // La sortie reste à zéro, aucun retour du micro au haut-parleur.
    return true;
  }
}

registerProcessor("nova-pcm", NovaPcm);
