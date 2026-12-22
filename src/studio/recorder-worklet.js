// Hands every block of microphone samples (mono, float32) to the page, which keeps them while recording.
class RecorderProcessor extends AudioWorkletProcessor {
    process(inputs) {
        const channel = inputs[0] && inputs[0][0];
        if (channel && channel.length) {
            const copy = new Float32Array(channel.length);
            copy.set(channel);
            this.port.postMessage(copy, [copy.buffer]);
        }
        return true;
    }
}
registerProcessor('recorder', RecorderProcessor);
