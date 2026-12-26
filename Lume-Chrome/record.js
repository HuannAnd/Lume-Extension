async function record() {
  $("capture").hidden = false;
  const me = await chrome.tabs.getCurrent();
  const run = await chrome.runtime.sendMessage({ type: "ready" });
  history.replaceState(null, "", "studio.html");
  window.onpagehide = () => {
    chrome.runtime.sendMessage({ type: "abandon" }).catch(() => {});
  };
  const opts = run?.opts,
    tab = opts?.source === "tab";
  let rec,
    ctx,
    started,
    timer,
    stopping = false;
  const tracks = [],
    chunks = [],
    points = [];
  const keep = (s) => {
    tracks.push(...s.getTracks());
    return s;
  };
  const inject = () =>
    chrome.scripting.executeScript({
      target: { tabId: run.target },
      func: mountCursor,
      args: [opts, me.id],
    });
  function update(id, info) {
    if (id === run.target && info.status === "complete" && !stopping)
      inject().catch(() => stop());
  }
  function message(m, s) {
    if (m.type === "stop") stop();
    if (
      m.type === "point" &&
      s.tab?.id === run.target &&
      m.studio === me.id &&
      started &&
      !stopping
    )
      points.push({ x: m.x, y: m.y, t: Math.max(0, (m.at - started) / 1000) });
  }
  async function cleanup() {
    clearInterval(timer);
    chrome.tabs.onUpdated.removeListener(update);
    chrome.runtime.onMessage.removeListener(message);
    window.onbeforeunload = null;
    window.onpagehide = null;
    if (tab)
      await chrome.scripting
        .executeScript({
          target: { tabId: run.target },
          func: () => globalThis.lumeRemove?.(),
        })
        .catch(() => {});
    tracks.forEach((t) => t.stop());
    ctx?.close();
    await chrome.runtime.sendMessage({ type: "clear" });
    await chrome.tabs.update(me.id, { active: true });
  }
  function stop() {
    if (stopping || !rec) return;
    stopping = true;
    if (rec.state !== "inactive") rec.stop();
  }
  try {
    if (!opts) throw Error(run?.error || "Não foi possível abrir a captura.");
    if (!tab) {
      $("clock").textContent = "Tela ou janela";
      $("help").textContent =
        "Selecione a fonte no próximo diálogo. Para encerrar, use o botão de parar do Chrome.";
      const choose = document.createElement("button");
      choose.className = "primary";
      choose.textContent = "Escolher tela e gravar";
      $("capture").append(choose);
      await new Promise((resolve) => {
        choose.onclick = resolve;
      });
      choose.remove();
    }
    const fps = +opts.fps;
    const source = {
      chromeMediaSource: "tab",
      chromeMediaSourceId: run.stream,
    };
    const stream = keep(
      await (tab
        ? navigator.mediaDevices.getUserMedia({
            video: {
              mandatory: {
                ...source,
                maxWidth: 3840,
                maxHeight: 2160,
                maxFrameRate: fps,
              },
            },
            audio: opts.sound ? { mandatory: source } : false,
          })
        : navigator.mediaDevices.getDisplayMedia({
            video: { frameRate: fps },
            audio: opts.sound,
            selfBrowserSurface: "exclude",
          })),
    );
    const result = new MediaStream(stream.getVideoTracks());
    if (opts.mic || stream.getAudioTracks().length) {
      ctx = new AudioContext();
      const mix = ctx.createMediaStreamDestination();
      if (stream.getAudioTracks().length) {
        const node = ctx.createMediaStreamSource(stream);
        node.connect(mix);
        if (tab) node.connect(ctx.destination);
      }
      if (opts.mic) {
        await chrome.tabs.update(me.id, { active: true });
        const mic = keep(
          await navigator.mediaDevices.getUserMedia({
            audio: { noiseSuppression: true, echoCancellation: true },
          }),
        );
        ctx.createMediaStreamSource(mic).connect(mix);
        if (tab) await chrome.tabs.update(run.target, { active: true });
      }
      await ctx.resume();
      result.addTrack(mix.stream.getAudioTracks()[0]);
    }
    if (tab) {
      await inject();
      chrome.tabs.onUpdated.addListener(update);
    }
    rec = new MediaRecorder(result, {
      mimeType:
        "video/webm;codecs=vp8" +
        (result.getAudioTracks().length ? ",opus" : ""),
      videoBitsPerSecond: 16000000,
    });
    rec.ondataavailable = (e) => {
      if (e.data.size) chunks.push(e.data);
    };
    rec.onstop = async () => {
      stopping = true;
      const duration = Math.max(1, Date.now() - started);
      $("clock").textContent = "Salvando…";
      $("finish").hidden = true;
      await cleanup();
      const blob = await fix(
        new Blob(chunks, { type: "video/webm" }),
        duration,
      );
      try {
        if (!blob.size)
          throw Error("A captura não produziu vídeo. Tente novamente.");
        const p = {
          id: crypto.randomUUID(),
          created: started,
          name: "Site · " + new Date(started).toLocaleString("pt-BR"),
          duration: duration / 1000,
          points,
          zooms: [],
          settings: { fps: opts.fps },
          size: blob.size,
          audio: !!result.getAudioTracks().length,
        };
        await tx((a, b) => {
          a.put(p, p.id);
          b.put(blob, p.id);
        }, true);
        location.replace("studio.html?id=" + p.id);
      } catch (e) {
        $("clock").textContent = "Falha ao salvar";
        $("help").textContent = e.message;
        if (blob.size) download(blob, "Lume-original.webm");
      }
    };
    stream.getVideoTracks()[0].onended = stop;
    if (!stream.active) throw Error("Captura encerrada.");
    $("finish").onclick = stop;
    $("finish").hidden = false;
    chrome.runtime.onMessage.addListener(message);
    rec.start(1000);
    started = Date.now();
    window.onbeforeunload = (e) => {
      e.preventDefault();
      e.returnValue = true;
    };
    chrome.action.setBadgeBackgroundColor({ color: "#cc3429" });
    chrome.action.setBadgeText({ text: "REC" });
    $("help").textContent =
      "Alt + Shift + X para parar. Mantenha esta aba aberta.";
    function tick() {
      $("clock").textContent =
        "Gravando · " + Math.floor((Date.now() - started) / 1000) + " s";
    }
    tick();
    timer = setInterval(tick, 500);
  } catch (e) {
    await cleanup();
    $("clock").textContent = "Captura indisponível";
    $("help").textContent =
      e.message +
      " — Tente novamente em um site comum. Verifique as permissões ou desative o microfone.";
  }
}
