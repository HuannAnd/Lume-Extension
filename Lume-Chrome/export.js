// Local WebCodecs pipeline. Output time depends only on the frame index.
const localAsset = (path) => new URL("vendor/" + path, location.href).href;
globalThis[Symbol.for("mediabunny:workerUrl")] = localAsset(
  "mediabunny.worker.js",
);
globalThis[Symbol.for("@mediabunny/aac-encoder:workerUrl")] = localAsset(
  "mediabunny-aac-encoder.worker.js",
);
let aacReady;
async function ensureAAC(M) {
  if (!aacReady)
    aacReady = (async () => {
      if (
        await M.canEncodeAudio("aac", {
          sampleRate: 48000,
          numberOfChannels: 2,
          bitrate: 160000,
        })
      )
        return;
      globalThis.Mediabunny = M;
      await new Promise((resolve, reject) => {
        const script = document.createElement("script");
        script.src = localAsset("mediabunny-aac-encoder.min.js");
        script.onload = resolve;
        script.onerror = () =>
          reject(Error("Não foi possível carregar o codificador AAC local."));
        document.head.append(script);
      });
      globalThis.MediabunnyAacEncoder.registerAacEncoder();
    })();
  return aacReady;
}
async function prepareSound(M, track, start, end, speed, seconds, signal) {
  const rate = 48000;
  // Keep the source timestamps, including any silence before the first packet.
  const context = new OfflineAudioContext(2, Math.round(rate * seconds), rate);
  const sink = new M.AudioBufferSink(track);
  let found = false;
  for await (const { buffer, timestamp } of sink.buffers(start, end)) {
    signal.throwIfAborted();
    const offset = Math.max(0, start - timestamp);
    if (timestamp >= end || offset >= buffer.duration) continue;
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = speed;
    source.connect(context.destination);
    source.start(
      Math.max(0, (timestamp - start) / speed),
      offset,
      Math.min(buffer.duration - offset, end - timestamp - offset),
    );
    found = true;
  }
  if (!found)
    throw Error(
      "A faixa de áudio está vazia neste intervalo. Selecione Sem áudio.",
    );
  return context.startRendering();
}
async function render() {
  if (exporting) return;
  if (!rect || v.readyState < 2)
    return alert("Aguarde o carregamento do vídeo.");
  const from = num("from"),
    to = num("to"),
    speed = num("speed"),
    fps = num("fps");
  const total = Math.max(1, Math.round(((to - from) * fps) / speed));
  if (!(
    from >= 0 &&
    to > from &&
    to <= p.duration &&
    [30, 60].includes(fps) &&
    speed > 0
  ))
    return alert("Confira início, fim, velocidade e FPS.");
  const mp4 = $("format").value === "MP4";
  const codec = mp4 ? "avc" : "vp9";
  const controller = new AbortController(),
    signal = controller.signal;
  let input,
    output,
    finalized = false;
  v.pause();
  cancelAnimationFrame(animation);
  exporting = true;
  $("progress").showModal();
  $("percent").textContent = "0%";
  const status = $("renderStatus");
  status.textContent =
    "Preparando " +
    (mp4 ? "MP4 • H.264" : "WebM • VP9") +
    " em " +
    fps +
    " FPS…";
  $("progress").oncancel = (e) => {
    e.preventDefault();
    controller.abort();
  };
  $("cancel").onclick = () => {
    controller.abort();
    status.textContent = "Cancelando…";
  };
  try {
    layout();
    const M = await import("./vendor/mediabunny.min.mjs");
    input = new M.Input({
      source: new M.BlobSource(raw),
      formats: [M.WEBM],
    });
    const track = await input.getPrimaryVideoTrack();
    if (!track || !(await track.canDecode()))
      throw Error("O navegador não conseguiu decodificar a gravação.");
    const audioTrack = $("mute").checked
      ? null
      : await input.getPrimaryAudioTrack();
    const { width, height } = canvas;
    const bitrate = Math.round(
      clamp(width * height * fps * 0.14, 4000000, 70000000),
    );
    const config = {
      width,
      height,
      frameRate: fps,
      bitrate,
      latencyMode: "quality",
    };
    let hardwareAcceleration = "no-preference";
    if (!(await M.canEncodeVideo(codec, config))) {
      hardwareAcceleration = "prefer-software";
      if (!(await M.canEncodeVideo(codec, { ...config, hardwareAcceleration })))
        throw Error(
          (mp4 ? "H.264" : "VP9") +
            " indisponível em " +
            width +
            " × " +
            height +
            " a " +
            fps +
            " FPS. Tente uma resolução menor ou atualize o Chrome.",
        );
    }
    if (audioTrack && mp4) await ensureAAC(M);
    signal.throwIfAborted();
    const target = new M.BufferTarget();
    output = new M.Output({
      target,
      format: mp4
        ? new M.Mp4OutputFormat({ fastStart: "in-memory" })
        : new M.WebMOutputFormat(),
    });
    const video = new M.CanvasSource(canvas, {
      codec,
      bitrate,
      keyFrameInterval: 2,
      latencyMode: "quality",
      hardwareAcceleration,
    });
    output.addVideoTrack(video, { frameRate: fps });
    const audio = audioTrack
      ? new M.AudioBufferSource({
          codec: mp4 ? "aac" : "opus",
          bitrate: 160000,
        })
      : null;
    if (audio) output.addAudioTrack(audio);
    const origin = Math.max(0, await input.getFirstTimestamp());
    const first = await track.getFirstTimestamp();
    const sink = new M.VideoSampleSink(track);
    function* timestamps() {
      for (let i = 0; i < total; i++)
        yield Math.max(first, origin + from + (i * speed) / fps);
    }
    let sound;
    if (audio) {
      status.textContent = "Sincronizando áudio…";
      sound = await prepareSound(
        M,
        audioTrack,
        origin + from,
        origin + to,
        speed,
        total / fps,
        signal,
      );
    }
    signal.throwIfAborted();
    await output.start();
    let i = 0,
      soundOffset = 0;
    for await (const sample of sink.samplesAtTimestamps(timestamps())) {
      if (!sample) throw Error("Quadro ausente na posição " + i + ".");
      try {
        signal.throwIfAborted();
        paint(sample, from + (i * speed) / fps);
        await video.add(i / fps, 1 / fps);
      } finally {
        sample.close();
      }
      i++;
      if (audio && (i % fps === 0 || i === total)) {
        const until = Math.round((i * sound.sampleRate) / fps);
        const part = new AudioBuffer({
          numberOfChannels: 2,
          length: until - soundOffset,
          sampleRate: sound.sampleRate,
        });
        for (let ch = 0; ch < 2; ch++)
          part.copyToChannel(
            sound.getChannelData(ch).subarray(soundOffset, until),
            ch,
          );
        await audio.add(part);
        soundOffset = until;
      }
      if (i % 6 === 0 || i === total) {
        $("percent").textContent = Math.floor((100 * i) / total) + "%";
        status.textContent =
          i +
          " de " +
          total +
          " quadros · " +
          fps +
          " FPS · " +
          (mp4 ? "H.264" : "VP9");
      }
    }
    if (i !== total)
      throw Error("Renderização incompleta. Nenhum arquivo parcial foi salvo.");
    signal.throwIfAborted();
    video.close();
    audio?.close();
    status.textContent = "Finalizando arquivo…";
    await output.finalize();
    finalized = true;
    signal.throwIfAborted();
    const result = new Blob([target.buffer], {
      type: mp4 ? "video/mp4" : "video/webm",
    });
    const check = new M.Input({
      source: new M.BlobSource(result),
      formats: [mp4 ? M.MP4 : M.WEBM],
    });
    try {
      const verified = await check.getPrimaryVideoTrack();
      if (!verified || (await verified.getCodec()) !== codec)
        throw Error("Codec inesperado. A exportação foi interrompida.");
      if (mp4) {
        status.textContent = "Conferindo quadros e FPS…";
        const slots = new Uint8Array(total);
        let count = 0;
        const sink = new M.EncodedPacketSink(verified);
        for await (const packet of sink.packets(undefined, undefined, {
          metadataOnly: true,
        })) {
          signal.throwIfAborted();
          const slot = Math.round(packet.timestamp * fps);
          if (
            slot < 0 ||
            slot >= total ||
            slots[slot] ||
            Math.abs(packet.timestamp - slot / fps) > 0.00001
          )
            throw Error(
              "Intervalo irregular entre quadros. Tente uma resolução menor.",
            );
          slots[slot] = 1;
          count++;
        }
        if (count !== total)
          throw Error("Faltam quadros na saída. Tente uma resolução menor.");
      }
      if (
        audio &&
        (await (await check.getPrimaryAudioTrack())?.getCodec()) !==
          (mp4 ? "aac" : "opus")
      )
        throw Error("A faixa de áudio não foi gravada.");
    } finally {
      check.dispose();
    }
    signal.throwIfAborted();
    download(result, p.name + (mp4 ? ".mp4" : ".webm"));
  } catch (e) {
    if (!signal.aborted) {
      console.error(e);
      alert("Não foi possível exportar. " + e.message);
    }
  } finally {
    if (output && !finalized) await output.cancel().catch(() => {});
    input?.dispose();
    exporting = false;
    $("progress").close();
    layout();
  }
}
