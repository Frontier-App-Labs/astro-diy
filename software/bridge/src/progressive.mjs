// The speech service normally sends a canonical PCM WAV with its exact frame count in the header.
// Other WAV layouts use the complete-file parser. Keep at most one sentence in this buffer.
export function progressiveWav(header, firstByteAt) {
  if (header.length < 44 || header.toString('ascii', 0, 4) !== 'RIFF'
      || header.toString('ascii', 8, 16) !== 'WAVEfmt ' || header.readUInt32LE(16) !== 16
      || header.readUInt16LE(20) !== 1 || header.readUInt16LE(34) !== 16
      || header.toString('ascii', 36, 40) !== 'data') return null;
  const channels = header.readUInt16LE(22), rate = header.readUInt32LE(24);
  const size = header.readUInt32LE(40), bytesPerSecond = rate * channels * 2;
  if (channels < 1 || channels > 2 || rate < 8000 || rate > 96000
      || !size || size % (channels * 2) || size > Math.min(bytesPerSecond * 90, 12 * 1024 * 1024)) return null;
  const pcm = Buffer.allocUnsafe(size);
  let received = 0, notify, failure, closed = false, initial = 0;
  function signal() { notify?.(); notify = null; }
  return {
    rate, channels, pcm,
    get received() { return received; },
    append(chunk) {
      const count = chunk.copy(pcm, received, 0, Math.min(chunk.length, size - received));
      if (!received) initial = count;
      received += count;
      signal();
    },
    ready(now) {
      const buffered = received / bytesPerSecond;
      if (buffered < 0.35 || received === size) return false;
      const elapsed = (now - firstByteAt) / 1000;
      if (elapsed < 0.04 || received <= initial) return false;
      const speed = (received - initial) / elapsed;
      // Leave enough headroom for a slower link to finish during playback.
      return (size - received) / speed * 1.4 + 0.25 < size / bytesPerSecond;
    },
    finish(error) {
      failure = error || (received < size && new Error('incomplete WAV'));
      closed = true;
      signal();
      if (failure) this.onFailure?.(failure);
      else this.onComplete?.();
      if (failure && !error) throw failure;
    },
    async *chunks() {
      let offset = 0;
      while (offset < size) {
        if (failure) throw failure;
        if (offset < received) {
          const end = received;
          yield pcm.subarray(offset, end);
          offset = end;
        } else if (closed) break;
        else await new Promise(resolve => { notify = resolve; });
      }
    }
  };
}
