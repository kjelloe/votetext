'use strict';

// WAV header inspection for uploaded narration takes (the voice studio, routes/studio.js) and a PCM16 encoder
// the tests use to build fixtures. Pure functions over Buffers; no file access. wavInfo accepts the first bytes of a
// file plus the file's total length, so a listing need not read every take; dataOffset lets the upload route store
// a canonical 44-byte header in front of the samples whatever chunks the sender put before them.

const RATES = [44100, 48000];

function wavInfo(buf, totalLength = buf && buf.length) {
    if (!Buffer.isBuffer(buf) || buf.length < 44) return { error: 'Not a WAV file' };
    if (buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE') return { error: 'Not a WAV file' };
    let off = 12, fmt = null, dataLength = null, dataOffset = null;
    while (off + 8 <= buf.length) {
        const id = buf.toString('ascii', off, off + 4);
        const size = buf.readUInt32LE(off + 4);
        if (id === 'fmt ' && off + 24 <= buf.length) {
            fmt = { format: buf.readUInt16LE(off + 8), channels: buf.readUInt16LE(off + 10), rate: buf.readUInt32LE(off + 12), bits: buf.readUInt16LE(off + 22) };
        }
        if (id === 'data') { dataOffset = off + 8; dataLength = Math.min(size, totalLength - dataOffset); break; }
        off += 8 + size + (size % 2);
    }
    if (!fmt || dataLength === null) return { error: 'Not a WAV file' };
    if (fmt.format !== 1 || fmt.bits !== 16) return { error: 'The take must be 16-bit PCM' };
    if (fmt.channels !== 1) return { error: 'The take must be mono' };
    if (!RATES.includes(fmt.rate)) return { error: 'The take must be 44.1 or 48 kHz' };
    const frames = Math.floor(dataLength / 2);
    return { rate: fmt.rate, channels: 1, bits: 16, frames, duration: frames / fmt.rate, dataOffset };
}

function wavHeader(dataLength, rate, channels = 1) {
    const header = Buffer.alloc(44);
    header.write('RIFF', 0); header.writeUInt32LE(36 + dataLength, 4); header.write('WAVE', 8);
    header.write('fmt ', 12); header.writeUInt32LE(16, 16); header.writeUInt16LE(1, 20); header.writeUInt16LE(channels, 22);
    header.writeUInt32LE(rate, 24); header.writeUInt32LE(rate * channels * 2, 28); header.writeUInt16LE(channels * 2, 32); header.writeUInt16LE(16, 34);
    header.write('data', 36); header.writeUInt32LE(dataLength, 40);
    return header;
}

function encodeWav(samples, rate, channels = 1) {
    const data = Buffer.alloc(samples.length * 2);
    for (let i = 0; i < samples.length; i++) data.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(samples[i] * 32767))), i * 2);
    return Buffer.concat([wavHeader(data.length, rate, channels), data]);
}

module.exports = { wavInfo, wavHeader, encodeWav, RATES };
