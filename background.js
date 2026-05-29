const STORAGE_KEYS = {
  requests: "mockSwitcherRequests"
};

const MAX_REQUESTS = 200;
const PANEL_STATE_KEY = "mockSwitcherPanelWindowId";

async function focusOrCreatePanelWindow() {
  const stored = await chrome.storage.local.get({ [PANEL_STATE_KEY]: null });
  const existingWindowId = stored[PANEL_STATE_KEY];

  if (existingWindowId) {
    try {
      await chrome.windows.update(existingWindowId, { focused: true, drawAttention: true });
      return;
    } catch (_) {
      // Window was closed, fall through to create a new one.
    }
  }

  const PANEL_WIDTH = 900;
  const PANEL_HEIGHT = 760;
  const MARGIN = 16;

  let left;
  let top = MARGIN;

  try {
    const displays = await chrome.system.display.getInfo();
    const primary = displays.find((d) => d.isPrimary) || displays[0];
    const area = primary.workArea;
    left = area.left + area.width - PANEL_WIDTH - MARGIN;
    top = area.top + MARGIN;
  } catch (_) {
    try {
      const current = await chrome.windows.getLastFocused();
      left = current.left + current.width - PANEL_WIDTH - MARGIN;
      top = current.top + MARGIN;
    } catch (__) {
      left = undefined;
    }
  }

  if (typeof left === "number" && left < 0) {
    left = MARGIN;
  }

  const panelWindow = await chrome.windows.create({
    url: chrome.runtime.getURL("popup.html"),
    type: "popup",
    width: PANEL_WIDTH,
    height: PANEL_HEIGHT,
    left,
    top
  });

  await chrome.storage.local.set({ [PANEL_STATE_KEY]: panelWindow.id });
}

chrome.action.onClicked.addListener(() => {
  focusOrCreatePanelWindow();
});

chrome.windows.onRemoved.addListener((windowId) => {
  chrome.storage.local.get({ [PANEL_STATE_KEY]: null }, (state) => {
    if (state[PANEL_STATE_KEY] === windowId) {
      chrome.storage.local.set({ [PANEL_STATE_KEY]: null });
    }
  });
});

function normalizeRequestLog(log, sender) {
  return {
    ...log,
    id: log.id || `${Date.now()}-${Math.random().toString(16).slice(2)}`,
    tabId: sender.tab?.id ?? null,
    pageUrl: sender.tab?.url || log.pageUrl || "",
    capturedAt: Date.now()
  };
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type === "REQUEST_CAPTURED") {
    chrome.storage.local.get({ [STORAGE_KEYS.requests]: [] }, (state) => {
      const requests = Array.isArray(state[STORAGE_KEYS.requests]) ? state[STORAGE_KEYS.requests] : [];
      const nextRequests = [normalizeRequestLog(message.payload || {}, sender), ...requests].slice(0, MAX_REQUESTS);

      chrome.storage.local.set({ [STORAGE_KEYS.requests]: nextRequests }, () => {
        sendResponse({ ok: true });
      });
    });

    return true;
  }

  if (message?.type === "CLEAR_REQUESTS") {
    chrome.storage.local.set({ [STORAGE_KEYS.requests]: [] }, () => {
      sendResponse({ ok: true });
    });

    return true;
  }

  return false;
});