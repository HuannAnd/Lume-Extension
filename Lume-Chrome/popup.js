const $ = (id) => document.getElementById(id);
async function init() {
  const { run } = await chrome.storage.session.get("run");
  $("options").hidden = !!run;
  $("active").hidden = !run;
  const { opts = {} } = await chrome.storage.local.get("opts");
  const fields = [...document.querySelectorAll("input,select")];
  function change() {
    for (const el of fields) {
      opts[el.id] = el.type === "checkbox" ? el.checked : el.value;
      if (el.type === "range")
        el.previousElementSibling.value =
          el.value + (el.id === "size" ? " px" : "%");
    }
    $("cursor").hidden = opts.source === "display";
    $("native").hidden = !$("cursor").hidden;
    const original = opts.kind === "Original";
    for (const field of ["smooth", "size", "ring", "states"])
      $(field).disabled = original;
    $("samples").hidden = original || !opts.states;
    if (!$("samples").hidden)
      mountCursor({ ...opts, size: 28 }, null, $("samples"));
    chrome.storage.local.set({ opts });
  }
  for (const el of fields) {
    if (el.id in opts)
      el[el.type === "checkbox" ? "checked" : "value"] = opts[el.id];
    el.oninput = change;
  }
  change();
  $("library").onclick = () => chrome.tabs.create({ url: "studio.html" });
  $("stop").onclick = async () => {
    await chrome.runtime.sendMessage({ type: "stop" }).catch(() => {});
    window.close();
  };
  $("start").onclick = async () => {
    $("start").disabled = true;
    try {
      const [tab] = await chrome.tabs.query({
        active: true,
        currentWindow: true,
      });
      if (opts.source === "tab" && !/^https?:/.test(tab.url))
        throw Error("Abra um site HTTP ou HTTPS, incluindo localhost.");
      const result = await chrome.runtime.sendMessage({
        type: "launch",
        target: tab.id,
        opts,
      });
      if (result !== true) throw Error(result);
      window.close();
    } catch (e) {
      $("error").textContent = e.message;
      $("start").disabled = false;
    }
  };
}
init();
