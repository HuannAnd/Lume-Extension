const $ = (id) => document.getElementById(id);
const database = new Promise((resolve, reject) => {
  const req = indexedDB.open("lume", 1);
  req.onupgradeneeded = () => {
    for (const k of ["projects", "media"]) req.result.createObjectStore(k);
  };
  req.onsuccess = () => resolve(req.result);
  req.onerror = () => reject(req.error);
});
async function tx(fn, write = false) {
  const db = await database;
  return new Promise((resolve, reject) => {
    const t = db.transaction(
      ["projects", "media"],
      write ? "readwrite" : "readonly",
    );
    const q = fn(t.objectStore("projects"), t.objectStore("media"));
    t.oncomplete = () => resolve(q?.result);
    t.onabort = () => reject(t.error);
  });
}
function download(blob, name) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name.replace(/[\\/:*?"<>|]/g, "-");
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 120000);
}
async function fix(blob, duration) {
  return normalizeWebm(
    await ysFixWebmDuration(blob, duration, { logger: false }),
  );
}
function error(e) {
  console.error(e);
  $("state").textContent = "Erro ao salvar";
  alert(e.message || e);
}

// In Chrome's streaming WebM, each Cluster has an unknown size. Some duration
// writers inadvertently make the first Cluster enclose every following one.
// Restore streaming boundaries without touching frame bytes or timestamps.
async function normalizeWebm(blob) {
  if (!blob || !blob.type.startsWith("video/webm")) return blob;
  const header = new Uint8Array(await blob.slice(0, 65536).arrayBuffer());
  function read(offset, keepMarker) {
    const first = header[offset];
    if (!first) return null;
    const width = 1 + Math.clz32(first) - 24;
    if (offset + width > header.length) return null;
    let value = keepMarker ? first : first ^ (128 >> (width - 1));
    for (let j = 1; j < width; j++) value = value * 256 + header[offset + j];
    return { width, value };
  }
  function openSize(pos, n) {
    header.fill(255, pos, pos + n);
    header[pos] = 255 >> (n - 1);
  }
  let segment = null;
  for (let pos = 0; pos < header.length;) {
    const id = read(pos, true);
    if (!id) break;
    pos += id.width;
    const size = read(pos, false);
    if (!size) break;
    const end = pos + size.width + size.value;
    if (id.value === 0x18538067) {
      if (end !== blob.size) break;
      segment = [pos, size.width];
      pos += size.width;
    } else if (id.value === 0x1f43b675 && segment) {
      if (end !== blob.size) break;
      openSize(...segment);
      openSize(pos, size.width);
      return new Blob([header, blob.slice(header.length)], { type: blob.type });
    } else pos = end;
  }
  return blob;
}
