const MESSAGE_SOURCE = "response-mock-switcher";
const STORAGE_KEYS = {
  listening: "mockSwitcherListening",
  enabled: "mockSwitcherEnabled",
  mode: "mockSwitcherMode",
  rules: "mockSwitcherRules"
};

function cleanupLegacyDock() {
  const legacySelectors = [
    "#response-mock-switcher-dock",
    "#response-mock-switcher-panel",
    "#responseMockSwitcherDock",
    "#responseMockSwitcherPanel",
    "[data-response-mock-switcher-dock]"
  ];

  document.querySelectorAll(legacySelectors.join(",")).forEach((node) => node.remove());

  const originalMarginRight = document.documentElement.dataset.responseMockSwitcherOriginalMarginRight;

  if (document.body) {
    if (typeof originalMarginRight === "string") {
      document.body.style.marginRight = originalMarginRight;
    } else {
      document.body.style.removeProperty("margin-right");
    }
  }

  delete document.documentElement.dataset.responseMockSwitcherOriginalMarginRight;
}

function injectInterceptor() {
  const container = document.documentElement || document.head || document.body;

  if (!container) {
    requestAnimationFrame(injectInterceptor);
    return;
  }

  const script = document.createElement("script");
  script.src = chrome.runtime.getURL("page-interceptor.js");
  script.onload = () => script.remove();
  container.appendChild(script);
}

function normalizeRules(rules) {
  if (!Array.isArray(rules)) {
    return [];
  }

  return rules.filter((rule) => rule && typeof rule.urlPattern === "string");
}

function sendStateToPage() {
  chrome.storage.local.get(
    {
      [STORAGE_KEYS.listening]: false,
      [STORAGE_KEYS.enabled]: true,
      [STORAGE_KEYS.mode]: "direct",
      [STORAGE_KEYS.rules]: []
    },
    (state) => {
      window.postMessage(
        {
          source: MESSAGE_SOURCE,
          type: "MOCK_STATE_UPDATE",
          payload: {
            listening: Boolean(state[STORAGE_KEYS.listening]),
            enabled: Boolean(state[STORAGE_KEYS.enabled]),
            mode: state[STORAGE_KEYS.mode] === "passthrough" ? "passthrough" : "direct",
            rules: normalizeRules(state[STORAGE_KEYS.rules])
          }
        },
        "*"
      );
    }
  );
}

window.addEventListener("message", (event) => {
  if (event.data?.source !== MESSAGE_SOURCE) {
    return;
  }

  if (event.source !== window) {
    return;
  }

  if (event.data.type === "MOCK_INTERCEPTOR_READY") {
    sendStateToPage();
  }

  if (event.data.type === "REQUEST_CAPTURED") {
    chrome.runtime.sendMessage({
      type: "REQUEST_CAPTURED",
      payload: event.data.payload
    });
  }
});

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName !== "local") {
    return;
  }

  if (
    changes[STORAGE_KEYS.listening]
    || changes[STORAGE_KEYS.enabled]
    || changes[STORAGE_KEYS.mode]
    || changes[STORAGE_KEYS.rules]
  ) {
    sendStateToPage();
  }
});

cleanupLegacyDock();
injectInterceptor();
sendStateToPage();
