const id = new URLSearchParams(location.search).get("id");
const v = $("video"),
  canvas = $("canvas"),
  c = canvas.getContext("2d", { alpha: false });
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const num = (k) => +$(k).value;
const make = (tag, text) => {
  const el = document.createElement(tag);
  if (text != null) el.textContent = text;
  return el;
};
function button(el, text, fn) {
  const b = make("button", text);
  b.onclick = fn;
  el.append(b);
  return b;
}
const mb = (n) => (n / 1048576).toFixed(1) + " MB";
async function library() {
  $("library").hidden = false;
  const list = await tx((a) => a.getAll());
  $("info").textContent = list.length
    ? list.length +
      " projeto(s)  ·  " +
      mb(list.reduce((s, p) => s + p.size, 0)) +
      "  ·  Faça backup antes de remover a extensão."
    : "Abra um site e clique no ícone do Lume para gravar sua primeira apresentação.";
  if (list.length && window.showDirectoryPicker) {
    const backup = button(
      $("library"),
      "Salvar todos os originais ↓",
      async () => {
        let count = 0;
        try {
          const parent = await window.showDirectoryPicker({
            mode: "readwrite",
          });
          backup.disabled = true;
          const folder = await parent.getDirectoryHandle("Lume-" + Date.now(), {
            create: true,
          });
          for (const item of list) {
            const safe = item.name
              .replace(/[^a-zA-Z0-9À-ÿ _-]/g, "-")
              .slice(0, 64);
            const f = await folder.getFileHandle(
              String(count + 1).padStart(3, "0") + "-" + safe + ".webm",
              { create: true },
            );
            const data = await normalizeWebm(
              await tx((a, b) => b.get(item.id)),
            );
            await data.stream().pipeTo(await f.createWritable());
            backup.textContent = ++count + " de " + list.length + " salvos";
          }
        } catch (e) {
          if (e.name !== "AbortError")
            alert(count + " arquivos salvos. " + e.message);
        } finally {
          backup.disabled = false;
          backup.textContent = "Salvar todos os originais ↓";
        }
      },
    );
    $("cards").before(backup);
  }
  for (const p of list.sort((a, b) => b.created - a.created)) {
    const box = make("div");
    box.className = "card";
    const thumb = make("video");
    thumb.muted = true;
    thumb.preload = "metadata";
    const open = () => (location.href = "studio.html?id=" + p.id);
    thumb.onclick = open;
    const row = make("div");
    row.className = "row";
    box.append(
      thumb,
      make("b", p.name),
      make("p", p.duration.toFixed(1) + " s　·　" + mb(p.size)),
      row,
    );
    $("cards").append(box);
    const blob = await normalizeWebm(await tx((a, b) => b.get(p.id)));
    thumb.src = URL.createObjectURL(blob) + "#t=0.1";
    button(row, "Editar", open).className = "primary";
    button(row, "Original ↓", () => download(blob, p.name + ".webm"));
    button(row, "Excluir", async () => {
      if (confirm("Excluir definitivamente “" + p.name + "” e suas edições?")) {
        await tx((a, b) => {
          a.delete(p.id);
          b.delete(p.id);
        }, true);
        location.reload();
      }
    });
  }
}
let p,
  raw,
  wall,
  rect,
  exporting = false,
  animation,
  view,
  revision = 0;
const fields = [
  ...document.querySelectorAll("aside input:not([type=file]),aside select"),
];
function save() {
  for (const el of fields)
    p.settings[el.id] = el.type === "checkbox" ? el.checked : el.value;
  p.name = $("name").value.trim() || "Sem título";
  const n = ++revision;
  $("state").textContent = "Salvando…";
  tx((a) => a.put(p, id), true)
    .then(() => {
      if (n === revision) $("state").textContent = "Salvo localmente";
    })
    .catch(error);
}
function layout() {
  const ratio = num("ratio") || v.videoWidth / v.videoHeight;
  const size = exporting ? num("quality") : Math.min(1440, num("quality"));
  const even = (x) => 2 * Math.max(1, Math.round(x / 2));
  canvas.width = even(size * Math.min(1, ratio));
  canvas.height = even(size / Math.max(1, ratio));
  const w = canvas.width,
    h = canvas.height,
    s = size / 1920;
  const gap = (Math.min(w, h) * num("pad")) / 100,
    bar = $("frame").checked ? 40 * s : 0;
  const scale = Math.min(
    (w - 2 * gap) / v.videoWidth,
    (h - 2 * gap - bar) / v.videoHeight,
  );
  const W = v.videoWidth * scale,
    H = v.videoHeight * scale;
  rect = { w, h, W, H, s, bar, x: (w - W) / 2, y: (h - H + bar) / 2 };
  paint();
}
function paint(sample = null, t = v.currentTime) {
  if (exporting && !sample) return;
  if (!rect || (!sample && v.readyState < 2)) return;
  const { w, h, W, H, s, bar, x, y } = rect;
  const colors = {
    Névoa: ["#b7bbd7", "#f3e8dc"],
    Aurora: ["#5242c9", "#a3f4cb"],
    Pêssego: ["#ff9674", "#fff0bf"],
    Grafite: ["#393a42", "#101115"],
    Gradiente: [$("color").value, $("endColor").value],
  };
  const bg = $("bg").value;
  let color = $("color").value;
  if (colors[bg]) {
    color = c.createLinearGradient(0, 0, w, h);
    colors[bg].forEach((k, i) => color.addColorStop(i, k));
  }
  c.fillStyle = color;
  c.fillRect(0, 0, w, h);
  if (bg === "Imagem" && wall) {
    let k = Math.max(w / wall.width, h / wall.height);
    c.drawImage(
      wall,
      (w - wall.width * k) / 2,
      (h - wall.height * k) / 2,
      wall.width * k,
      wall.height * k,
    );
  }
  c.save();
  c.beginPath();
  c.roundRect(x, y - bar, W, H + bar, num("radius") * s);
  c.shadowColor = "rgba(0,0,0," + num("shadow") / 100 + ")";
  c.shadowBlur = 52 * s;
  c.shadowOffsetY = 16 * s;
  c.fillStyle = "#212226";
  c.fill();
  c.shadowColor = "transparent";
  c.clip();
  if (bar) {
    ["#ff635c", "#ffbd45", "#34c84b"].forEach((color, i) => {
      c.fillStyle = color;
      c.beginPath();
      c.arc(x + (21 + i * 20) * s, y - bar / 2, 6 * s, 0, 7);
      c.fill();
    });
  }
  const z = p.zooms.find((z) => t >= z.t && t < z.t + z.d);
  let k = 1,
    left = 0,
    top = 0;
  if (z) {
    const a = clamp(
      Math.min(t - z.t, z.t + z.d - t) / Math.min(0.48, z.d / 2),
      0,
      1,
    );
    k = 1 + (z.k - 1) * a * a * (3 - 2 * a);
    left = clamp(z.x - 0.5 / k, 0, 1 - 1 / k);
    top = clamp(z.y - 0.5 / k, 0, 1 - 1 / k);
  }
  view = { left, top, k };
  const draw = sample ? sample.draw.bind(sample, c) : c.drawImage.bind(c, v);
  draw(
    left * v.videoWidth,
    top * v.videoHeight,
    v.videoWidth / k,
    v.videoHeight / k,
    x,
    y,
    W,
    H,
  );
  c.restore();
  $("seek").value = t;
  $("time").value = t.toFixed(2) + " / " + p.duration.toFixed(2) + " s";
}
function seek(t) {
  v.pause();
  v.currentTime = clamp(t, 0, p.duration);
  $("seek").value = t;
}
function zoom(t, x = 0.5, y = 0.5, click = false) {
  const start = Math.max(0, t - (click ? 0.55 : 0));
  if (start >= p.duration - 0.05) return;
  p.zooms.push({
    t: +start.toFixed(3),
    d: Math.min(2.5, p.duration - start),
    k: 1.6,
    x,
    y,
  });
  timeline();
  save();
  seek(Math.min(p.duration - 0.01, start + 0.6));
}
function timeline() {
  const marks = $("marks"),
    rows = $("zooms");
  marks.replaceChildren();
  rows.replaceChildren();
  p.zooms.sort((a, b) => a.t - b.t);
  for (const q of p.points) {
    const b = button(marks, "", () => zoom(q.t, q.x, q.y, true));
    b.className = "point";
    b.title = "Criar zoom no clique · " + q.t.toFixed(2) + " s";
    b.style.left = clamp((q.t / p.duration) * 100, 0, 100) + "%";
  }
  for (const [i, z] of p.zooms.entries()) {
    const go = () => seek(z.t + Math.min(0.55, z.d / 2));
    const b = button(marks, "", go);
    b.style.left = (z.t / p.duration) * 100 + "%";
    b.style.width = (Math.min(z.d, p.duration - z.t) / p.duration) * 100 + "%";
    const row = make("div");
    row.className = "row";
    rows.append(row);
    button(row, "↗ " + (i + 1), go);
    for (const [key, title, min, max, m] of [
      ["t", "Início (s)", 0, p.duration - 0.01, 1],
      ["d", "Duração", 0.01, p.duration - z.t, 1],
      ["k", "Zoom ×", 1, 5, 1],
      ["x", "X %", 0, 100, 100],
      ["y", "Y %", 0, 100, 100],
    ]) {
      const l = make("label", title),
        input = make("input");
      input.type = "number";
      input.min = min;
      input.max = max;
      input.step = ".01";
      input.value = +(z[key] * m).toFixed(2);
      input.onchange = () => {
        z[key] = clamp(+input.value, min, max) / m;
        z.d = Math.min(z.d, p.duration - z.t);
        timeline();
        save();
        go();
      };
      l.append(input);
      row.append(l);
    }
    button(row, "Remover", () => {
      p.zooms.splice(i, 1);
      timeline();
      save();
      paint();
    });
  }
  $("tip").textContent = p.zooms.some(
    (z, i) => i && z.t < p.zooms[i - 1].t + p.zooms[i - 1].d,
  )
    ? "Há zooms sobrepostos. O primeiro tem prioridade. Ajuste o início ou a duração."
    : "Clique na imagem para criar um zoom com foco nesse ponto ou use um ponto verde para destacar um clique gravado.";
}
function loop() {
  cancelAnimationFrame(animation);
  paint();
  if (v.currentTime >= num("to") || v.ended) {
    v.pause();

    return;
  }
  if (!v.paused) animation = requestAnimationFrame(loop);
}
function lengthPreview() {
  const length = (num("to") - num("from")) / num("speed");
  $("length").textContent =
    "Original " +
    p.duration.toFixed(2) +
    " s  ·  Saída prevista " +
    length.toFixed(2) +
    " s";
}
function sync() {
  lengthPreview();
  for (const el of fields)
    if (el.type === "range") el.previousElementSibling.value = el.value;
  v.preservesPitch = false;
  v.playbackRate = num("speed");
  v.muted = $("mute").checked;
  layout();
}
async function editor() {
  p = await tx((a) => a.get(id));
  if (!p) return library();
  raw = await normalizeWebm(await tx((a, b) => b.get(id)));
  $("name").hidden = $("export").hidden = $("editor").hidden = false;
  $("name").value = p.name;
  $("name").oninput = save;
  $("raw").onclick = () => download(raw, p.name + ".webm");
  if (!p.settings.exportVersion) {
    p.settings.format = "MP4";
    p.settings.fps = "60";
    p.settings.exportVersion = 2;
  }
  $("to").value = p.duration;
  $("seek").max = p.duration;
  if (p.wall) wall = await createImageBitmap(p.wall);
  for (const el of fields) {
    if (el.id in p.settings)
      el[el.type === "checkbox" ? "checked" : "value"] = p.settings[el.id];
    el.oninput = () => {
      if (el.type === "number") return;
      if (
        ["color", "endColor"].includes(el.id) &&
        $("bg").value !== "Gradiente"
      )
        $("bg").value = el.id === "endColor" ? "Gradiente" : "Cor sólida";
      sync();
      save();
    };
    if (el.type === "number")
      el.onchange = () => {
        $("from").value = clamp(num("from"), 0, Math.max(0, p.duration - 0.05));
        $("to").value = clamp(
          num("to"),
          Math.min(p.duration, num("from") + 0.05),
          p.duration,
        );
        lengthPreview();
        seek(num(el.id));
        save();
      };
  }
  $("full").onclick = () => {
    $("from").value = 0;
    $("to").value = p.duration;
    $("speed").value = "1";
    sync();
    seek(0);
    save();
  };
  $("file").onchange = async () => {
    const file = $("file").files[0];
    if (!file) return;
    try {
      const bitmap = await createImageBitmap(file);
      wall?.close();
      wall = bitmap;
      p.wall = file;
      $("bg").value = "Imagem";
      save();
      paint();
    } catch {
      alert("Escolha uma imagem PNG, JPG ou WebP.");
    }
  };
  v.addEventListener("seeked", () => paint());
  v.onplay = () => {
    $("play").textContent = "Ⅱ";
    loop();
  };
  v.onpause = () => {
    $("play").textContent = "▶";
  };
  v.onended = loop;
  $("play").onclick = () => {
    if (!v.paused) return v.pause();
    if (
      v.ended ||
      v.currentTime >= num("to") - 0.01 ||
      v.currentTime < num("from")
    )
      v.currentTime = num("from");
    v.play().catch(error);
  };
  $("seek").oninput = () => seek(num("seek"));
  if (p.points.length) {
    const auto = button($("transport"), "Zoom nos cliques", () => {
      if (
        p.zooms.length &&
        !confirm("Substituir os zooms atuais por zooms nos cliques?")
      )
        return;
      p.zooms = [];
      let end = 0;
      for (const q of p.points) {
        const t = Math.max(0, q.t - 0.55),
          d = Math.min(2.1, p.duration - t);
        if (t < end || d < 0.15) continue;
        p.zooms.push({ x: q.x, y: q.y, t, d, k: 1.6 });
        end = t + d;
      }
      timeline();
      save();
      paint();
    });
    auto.title = "Cria zooms sem sobreposição";
  }
  button($("transport"), "Limpar zooms", () => {
    if (p.zooms.length && confirm("Remover todos os zooms?")) {
      p.zooms = [];
      timeline();
      save();
      paint();
    }
  });
  $("add").onclick = () => zoom(v.currentTime);
  canvas.onclick = (e) => {
    const b = canvas.getBoundingClientRect();
    const x = (((e.clientX - b.left) * rect.w) / b.width - rect.x) / rect.W;
    const y = (((e.clientY - b.top) * rect.h) / b.height - rect.y) / rect.H;
    if (x >= 0 && x <= 1 && y >= 0 && y <= 1 && view)
      zoom(v.currentTime, view.left + x / view.k, view.top + y / view.k);
  };
  $("export").onclick = render;
  v.onloadeddata = () => {
    sync();
    timeline();
    if (num("from")) seek(num("from"));
  };
  v.onerror = () =>
    alert("Não foi possível abrir a gravação. Use Baixar original.");
  v.src = URL.createObjectURL(raw);
}
(location.hash === "#record" ? record() : id ? editor() : library()).catch(
  error,
);
