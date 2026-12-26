const session = chrome.storage.session;
async function clear() {
  await session.remove("run");
  await chrome.action.setBadgeText({ text: "" });
}
async function abandon(id) {
  const { run } = await session.get("run");
  if (run?.studio === id) {
    if (run.opts.source === "tab")
      chrome.scripting
        .executeScript({
          target: { tabId: run.target },
          func: () => globalThis.lumeRemove?.(),
        })
        .catch(() => {});
    await clear();
  }
}
chrome.tabs.onRemoved.addListener(abandon);
chrome.commands.onCommand.addListener(() =>
  chrome.runtime.sendMessage({ type: "stop" }).catch(() => {}),
);
chrome.runtime.onMessage.addListener((m, s, reply) => {
  if (s.tab?.url && !s.url.startsWith(chrome.runtime.getURL(""))) return;
  if (m.type === "abandon") {
    abandon(s.tab.id).then(() => reply(true));
    return true;
  }
  if (m.type === "launch") {
    (async () => {
      if ((await session.get("run")).run)
        throw Error("Já existe uma gravação.");
      const t = await chrome.tabs.create({
        url: "studio.html#record",
        active: m.opts.source === "display",
      });
      await session.set({
        run: { studio: t.id, target: m.target, opts: m.opts },
      });
      return true;
    })().then(reply, (e) => reply(e.message));
    return true;
  }
  if (m.type === "ready") {
    (async () => {
      for (let i = 0; i < 30; i++) {
        let { run } = await session.get("run");
        if (run?.studio === s.tab.id) {
          if (run.opts.source === "tab")
            run.stream = await new Promise((resolve, reject) =>
              chrome.tabCapture.getMediaStreamId(
                { consumerTabId: s.tab.id, targetTabId: run.target },
                (id) =>
                  chrome.runtime.lastError
                    ? reject(Error(chrome.runtime.lastError.message))
                    : resolve(id),
              ),
            );
          return run;
        }
        await new Promise((r) => setTimeout(r, 100));
      }
      throw Error("Sessão expirada.");
    })().then(reply, (e) => reply({ error: e.message }));
    return true;
  }
  if (m.type === "clear") {
    session
      .get("run")
      .then(({ run }) => (run?.studio === s.tab.id ? clear() : null))
      .then(() => reply(true));
    return true;
  }
});
