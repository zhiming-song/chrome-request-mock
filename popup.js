const STORAGE_KEYS = {
  listening: "mockSwitcherListening",
  enabled: "mockSwitcherEnabled",
  mode: "mockSwitcherMode",
  rules: "mockSwitcherRules",
  requests: "mockSwitcherRequests"
};

const DEFAULT_HEADERS = {
  "content-type": "application/json; charset=utf-8"
};

const SAMPLE_BODY = JSON.stringify(
  {
    code: 0,
    message: "ok",
    data: {
      id: 10001,
      name: "mock user",
      role: "tester"
    }
  },
  null,
  2
);

const FORBIDDEN_CURL_HEADERS = new Set([
  "accept-encoding",
  "connection",
  "content-length",
  "cookie",
  "host",
  "origin",
  "referer",
  "sec-fetch-dest",
  "sec-fetch-mode",
  "sec-fetch-site",
  "sec-fetch-user",
  "sec-ch-ua",
  "sec-ch-ua-mobile",
  "sec-ch-ua-platform",
  "user-agent"
]);

const elements = {
  listenButton: document.querySelector("#listenButton"),
  pinButton: document.querySelector("#pinButton"),
  tabs: document.querySelectorAll(".tab-button"),
  monitorPanel: document.querySelector("#monitorPanel"),
  rulesPanel: document.querySelector("#rulesPanel"),
  requestCount: document.querySelector("#requestCount"),
  clearRequestsButton: document.querySelector("#clearRequestsButton"),
  requestFilter: document.querySelector("#requestFilter"),
  methodFilter: document.querySelector("#methodFilter"),
  statusFilter: document.querySelector("#statusFilter"),
  requestList: document.querySelector("#requestList"),
  selectedTitle: document.querySelector("#selectedTitle"),
  detailMeta: document.querySelector("#detailMeta"),
  detailHeaders: document.querySelector("#detailHeaders"),
  detailBody: document.querySelector("#detailBody"),
  createMockFromRequestButton: document.querySelector("#createMockFromRequestButton"),
  enabledToggle: document.querySelector("#enabledToggle"),
  mockMode: document.querySelector("#mockMode"),
  curlInput: document.querySelector("#curlInput"),
  fetchButton: document.querySelector("#fetchButton"),
  ruleList: document.querySelector("#ruleList"),
  ruleForm: document.querySelector("#ruleForm"),
  ruleId: document.querySelector("#ruleId"),
  ruleName: document.querySelector("#ruleName"),
  ruleMethod: document.querySelector("#ruleMethod"),
  ruleStatus: document.querySelector("#ruleStatus"),
  ruleUrlPattern: document.querySelector("#ruleUrlPattern"),
  ruleDelay: document.querySelector("#ruleDelay"),
  ruleBody: document.querySelector("#ruleBody"),
  resetButton: document.querySelector("#resetButton"),
  sampleButton: document.querySelector("#sampleButton"),
  statusText: document.querySelector("#statusText")
};

let listening = false;
let rules = [];
let requests = [];
let selectedRequestId = "";

function createId() {
  if (crypto.randomUUID) {
    return crypto.randomUUID();
  }

  return `rule-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function setStatus(message) {
  elements.statusText.textContent = message;

  if (message) {
    setTimeout(() => {
      if (elements.statusText.textContent === message) {
        elements.statusText.textContent = "";
      }
    }, 2600);
  }
}

function setActiveTab(tabName) {
  elements.tabs.forEach((button) => {
    button.classList.toggle("active", button.dataset.tab === tabName);
  });

  elements.monitorPanel.classList.toggle("active", tabName === "monitor");
  elements.rulesPanel.classList.toggle("active", tabName === "rules");
}

function formatTime(timestamp) {
  return new Date(timestamp || Date.now()).toLocaleTimeString("zh-CN", {
    hour12: false,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit"
  });
}

function formatBody(body) {
  if (typeof body !== "string") {
    return JSON.stringify(body ?? {}, null, 2);
  }

  try {
    return JSON.stringify(JSON.parse(body), null, 2);
  } catch (_) {
    return body;
  }
}

function getRequestTitle(request) {
  try {
    const url = new URL(request.url);
    return `${url.pathname}${url.search}`;
  } catch (_) {
    return request.url || "unknown";
  }
}

function getFilteredRequests() {
  const keyword = elements.requestFilter.value.trim().toLowerCase();
  const method = elements.methodFilter.value;
  const status = elements.statusFilter.value.trim();

  return requests.filter((request) => {
    const methodMatches = method === "ALL" || request.method === method;
    const statusMatches = !status || String(request.status || "").startsWith(status);
    const keywordMatches = !keyword || String(request.url || "").toLowerCase().includes(keyword);

    return methodMatches && statusMatches && keywordMatches;
  });
}

function updateListenButton() {
  elements.listenButton.textContent = listening ? "停止" : "开始";
  elements.listenButton.classList.toggle("stop-button", listening);
}

function renderRequests() {
  const filteredRequests = getFilteredRequests();
  elements.requestCount.textContent = `${filteredRequests.length} / ${requests.length} 条`;
  elements.requestList.replaceChildren();

  if (filteredRequests.length === 0) {
    const empty = document.createElement("div");
    empty.className = "empty-state";
    empty.textContent = listening ? "暂无请求，刷新或操作当前页面。" : "点击开始后监听页面请求。";
    elements.requestList.appendChild(empty);
    renderSelectedRequest();
    return;
  }

  filteredRequests.forEach((request) => {
    const item = document.createElement("button");
    item.type = "button";
    item.className = "request-item";
    item.classList.toggle("active", request.id === selectedRequestId);
    item.dataset.requestId = request.id;

    const top = document.createElement("span");
    top.className = "request-topline";

    const method = document.createElement("span");
    method.className = `method-badge method-${String(request.method || "GET").toLowerCase()}`;
    method.textContent = request.method || "GET";

    const status = document.createElement("span");
    status.className = `status-code ${Number(request.status) >= 400 ? "bad" : "good"}`;
    status.textContent = request.status || "---";

    const time = document.createElement("span");
    time.className = "request-time";
    time.textContent = formatTime(request.timestamp);

    top.append(method, status, time);

    const url = document.createElement("span");
    url.className = "request-url-line";
    url.textContent = getRequestTitle(request);

    const meta = document.createElement("span");
    meta.className = "request-small";
    meta.textContent = `${request.type || "request"} · ${request.duration ?? 0}ms${request.mocked ? " · mock" : ""}`;

    item.append(top, url, meta);
    elements.requestList.appendChild(item);
  });

  renderSelectedRequest();
}

function renderSelectedRequest() {
  const selectedRequest = requests.find((request) => request.id === selectedRequestId);

  if (!selectedRequest) {
    elements.selectedTitle.textContent = "选择一个请求";
    elements.detailMeta.textContent = "点击左侧请求查看响应内容";
    elements.detailHeaders.textContent = "{}";
    elements.detailBody.value = "";
    elements.createMockFromRequestButton.disabled = true;
    return;
  }

  elements.selectedTitle.textContent = getRequestTitle(selectedRequest);
  elements.detailMeta.textContent = `${selectedRequest.method} ${selectedRequest.status} · ${formatTime(selectedRequest.timestamp)} · ${selectedRequest.duration ?? 0}ms`;
  elements.detailHeaders.textContent = JSON.stringify(selectedRequest.responseHeaders || {}, null, 2);
  elements.detailBody.value = formatBody(selectedRequest.responseBody || "");
  elements.createMockFromRequestButton.disabled = false;
}

function normalizeRuleFromForm() {
  const status = Number(elements.ruleStatus.value || 200);
  const delay = Number(elements.ruleDelay.value || 0);
  const urlPattern = elements.ruleUrlPattern.value.trim();

  if (!urlPattern) {
    throw new Error("请填写 URL 匹配");
  }

  if (!Number.isInteger(status) || status < 100 || status > 599) {
    throw new Error("状态码必须在 100 到 599 之间");
  }

  if (!Number.isFinite(delay) || delay < 0) {
    throw new Error("延迟毫秒不能小于 0");
  }

  return {
    id: elements.ruleId.value || createId(),
    name: elements.ruleName.value.trim() || urlPattern,
    enabled: true,
    method: elements.ruleMethod.value,
    urlPattern,
    status,
    delay,
    headers: DEFAULT_HEADERS,
    body: elements.ruleBody.value
  };
}

function saveRuleState() {
  return chrome.storage.local.set({
    [STORAGE_KEYS.enabled]: elements.enabledToggle.checked,
    [STORAGE_KEYS.mode]: elements.mockMode.value,
    [STORAGE_KEYS.rules]: rules
  });
}

function fillForm(rule) {
  elements.ruleId.value = rule.id || "";
  elements.ruleName.value = rule.name || "";
  elements.ruleMethod.value = rule.method || "ALL";
  elements.ruleStatus.value = rule.status || 200;
  elements.ruleUrlPattern.value = rule.urlPattern || "";
  elements.ruleDelay.value = rule.delay || 0;
  elements.ruleBody.value = rule.body || SAMPLE_BODY;
}

function resetForm() {
  fillForm({
    method: "ALL",
    status: 200,
    delay: 0,
    body: SAMPLE_BODY
  });
}

function createRuleButton(text, action, ruleId, extraClass = "") {
  const button = document.createElement("button");
  button.type = "button";
  button.className = `icon-button ${extraClass}`.trim();
  button.textContent = text;
  button.dataset.action = action;
  button.dataset.ruleId = ruleId;
  return button;
}

function renderRules() {
  elements.ruleList.replaceChildren();

  if (rules.length === 0) {
    const empty = document.createElement("div");
    empty.className = "empty-state";
    empty.textContent = "暂无规则，可从请求详情一键创建。";
    elements.ruleList.appendChild(empty);
    return;
  }

  rules.forEach((rule) => {
    const card = document.createElement("article");
    card.className = "rule-card";

    const title = document.createElement("div");
    title.className = "rule-name";
    title.textContent = rule.name || rule.urlPattern;

    const actions = document.createElement("div");
    actions.className = "rule-actions";
    actions.append(
      createRuleButton(rule.enabled === false ? "启用" : "停用", "toggle", rule.id),
      createRuleButton("编辑", "edit", rule.id),
      createRuleButton("删除", "delete", rule.id, "danger-button")
    );

    const meta = document.createElement("div");
    meta.className = "rule-meta";
    meta.textContent = `${rule.enabled === false ? "已停用" : "已启用"} · ${rule.method || "ALL"} · ${rule.status || 200}`;

    const url = document.createElement("div");
    url.className = "rule-url";
    url.textContent = rule.urlPattern;

    card.append(title, actions, meta, url);
    elements.ruleList.appendChild(card);
  });
}

function isForbiddenCurlHeader(name) {
  return FORBIDDEN_CURL_HEADERS.has(String(name || "").toLowerCase());
}

function parseCurl(raw) {
  const text = raw
    .replace(/\\\r?\n/g, " ")
    .replace(/\r?\n/g, " ")
    .trim();
  const tokens = [];
  let current = "";
  let inSingle = false;
  let inDouble = false;

  for (let index = 0; index < text.length; index++) {
    const ch = text[index];

    if (ch === "'" && !inDouble) {
      inSingle = !inSingle;
      continue;
    }

    if (ch === '"' && !inSingle) {
      inDouble = !inDouble;
      continue;
    }

    if (/\s/.test(ch) && !inSingle && !inDouble) {
      if (current) {
        tokens.push(current);
        current = "";
      }
      continue;
    }

    current += ch;
  }

  if (current) {
    tokens.push(current);
  }

  const result = {
    url: "",
    method: "GET",
    headers: {},
    body: null
  };
  let index = tokens[0]?.toLowerCase() === "curl" ? 1 : 0;

  while (index < tokens.length) {
    const token = tokens[index];

    if (token === "-X" || token === "--request") {
      result.method = (tokens[++index] || "GET").toUpperCase();
    } else if (token === "-H" || token === "--header") {
      const headerRaw = tokens[++index] || "";
      const colonIndex = headerRaw.indexOf(":");

      if (colonIndex > 0) {
        const name = headerRaw.slice(0, colonIndex).trim().toLowerCase();
        const value = headerRaw.slice(colonIndex + 1).trim();

        if (!isForbiddenCurlHeader(name)) {
          result.headers[name] = value;
        }
      }
    } else if (["-d", "--data", "--data-raw", "--data-binary", "--data-ascii"].includes(token)) {
      result.body = tokens[++index] || null;

      if (result.method === "GET") {
        result.method = "POST";
      }
    } else if (!token.startsWith("-") && !result.url) {
      result.url = token;
    }

    index++;
  }

  return result;
}

async function loadState() {
  const state = await chrome.storage.local.get({
    [STORAGE_KEYS.listening]: false,
    [STORAGE_KEYS.enabled]: true,
    [STORAGE_KEYS.mode]: "direct",
    [STORAGE_KEYS.rules]: [],
    [STORAGE_KEYS.requests]: []
  });

  listening = Boolean(state[STORAGE_KEYS.listening]);
  elements.enabledToggle.checked = Boolean(state[STORAGE_KEYS.enabled]);
  elements.mockMode.value = state[STORAGE_KEYS.mode] === "passthrough" ? "passthrough" : "direct";
  rules = Array.isArray(state[STORAGE_KEYS.rules]) ? state[STORAGE_KEYS.rules] : [];
  requests = Array.isArray(state[STORAGE_KEYS.requests]) ? state[STORAGE_KEYS.requests] : [];
  updateListenButton();
  renderRules();
  renderRequests();
  resetForm();
}

elements.tabs.forEach((button) => {
  button.addEventListener("click", () => setActiveTab(button.dataset.tab));
});

elements.listenButton.addEventListener("click", async () => {
  listening = !listening;
  await chrome.storage.local.set({ [STORAGE_KEYS.listening]: listening });
  updateListenButton();
  setStatus(listening ? "已开始监听，刷新页面可捕获首屏请求。" : "已停止监听");
});

elements.clearRequestsButton.addEventListener("click", async () => {
  await chrome.runtime.sendMessage({ type: "CLEAR_REQUESTS" });
  selectedRequestId = "";
  requests = [];
  renderRequests();
  setStatus("请求列表已清空");
});

[elements.requestFilter, elements.methodFilter, elements.statusFilter].forEach((element) => {
  element.addEventListener("input", renderRequests);
});

elements.requestList.addEventListener("click", (event) => {
  const item = event.target.closest(".request-item");

  if (!item) {
    return;
  }

  selectedRequestId = item.dataset.requestId;
  renderRequests();
});

elements.createMockFromRequestButton.addEventListener("click", () => {
  const selectedRequest = requests.find((request) => request.id === selectedRequestId);

  if (!selectedRequest) {
    return;
  }

  fillForm({
    name: `${selectedRequest.method} ${getRequestTitle(selectedRequest)}`,
    method: selectedRequest.method || "ALL",
    status: selectedRequest.status || 200,
    delay: 0,
    urlPattern: selectedRequest.url,
    body: formatBody(selectedRequest.responseBody || "")
  });
  setActiveTab("rules");
  setStatus("已从请求生成 mock 草稿，修改后保存即可生效。");
});

elements.enabledToggle.addEventListener("change", async () => {
  await saveRuleState();
  setStatus(elements.enabledToggle.checked ? "mock 已开启" : "mock 已关闭");
});

elements.mockMode.addEventListener("change", async () => {
  await saveRuleState();
  setStatus(elements.mockMode.value === "passthrough" ? "已切换为真实请求后替换" : "已切换为直接模拟");
});

elements.ruleForm.addEventListener("submit", async (event) => {
  event.preventDefault();

  try {
    const nextRule = normalizeRuleFromForm();
    const existingRule = rules.find((rule) => rule.id === nextRule.id);

    if (existingRule) {
      nextRule.enabled = existingRule.enabled !== false;
      rules = rules.map((rule) => (rule.id === nextRule.id ? nextRule : rule));
    } else {
      rules = [nextRule, ...rules];
    }

    await saveRuleState();
    renderRules();
    resetForm();
    setStatus("规则已保存，会实时同步到当前页面。必要时刷新目标页面。");
  } catch (error) {
    setStatus(error.message || "保存失败");
  }
});

elements.resetButton.addEventListener("click", resetForm);

elements.fetchButton.addEventListener("click", async () => {
  const raw = elements.curlInput.value.trim();

  if (!raw) {
    setStatus("请先粘贴 cURL 命令");
    return;
  }

  const parsed = parseCurl(raw);

  if (!parsed.url) {
    setStatus("未能解析出 URL");
    return;
  }

  if (!elements.ruleUrlPattern.value.trim()) {
    elements.ruleUrlPattern.value = parsed.url;
  }

  if (elements.ruleMethod.querySelector(`option[value="${parsed.method}"]`)) {
    elements.ruleMethod.value = parsed.method;
  }

  elements.fetchButton.disabled = true;
  elements.fetchButton.textContent = "请求中...";

  try {
    const fetchInit = {
      method: parsed.method,
      headers: parsed.headers,
      credentials: "include"
    };

    if (parsed.body) {
      fetchInit.body = parsed.body;
    }

    const res = await fetch(parsed.url, fetchInit);
    const contentType = res.headers.get("content-type") || "";

    if (contentType.includes("application/json")) {
      elements.ruleBody.value = JSON.stringify(await res.json(), null, 2);
    } else {
      elements.ruleBody.value = await res.text();
    }

    elements.ruleStatus.value = res.status;
    setStatus(`请求成功 ${res.status}，响应体已填入`);
  } catch (error) {
    setStatus(`请求失败：${error.message}`);
  } finally {
    elements.fetchButton.disabled = false;
    elements.fetchButton.textContent = "解析并发请求";
  }
});

elements.sampleButton.addEventListener("click", () => {
  fillForm({
    name: "示例用户接口",
    method: "GET",
    status: 200,
    delay: 200,
    urlPattern: "*://jsonplaceholder.typicode.com/todos/1*",
    body: SAMPLE_BODY
  });
});

elements.ruleList.addEventListener("click", async (event) => {
  const button = event.target.closest("button[data-action]");

  if (!button) {
    return;
  }

  const ruleId = button.dataset.ruleId;
  const action = button.dataset.action;
  const targetRule = rules.find((rule) => rule.id === ruleId);

  if (!targetRule) {
    return;
  }

  if (action === "edit") {
    fillForm(targetRule);
    return;
  }

  if (action === "delete") {
    rules = rules.filter((rule) => rule.id !== ruleId);
  }

  if (action === "toggle") {
    rules = rules.map((rule) => (
      rule.id === ruleId ? { ...rule, enabled: rule.enabled === false } : rule
    ));
  }

  await saveRuleState();
  renderRules();
  setStatus("规则已更新");
});

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName !== "local") {
    return;
  }

  if (changes[STORAGE_KEYS.listening]) {
    listening = Boolean(changes[STORAGE_KEYS.listening].newValue);
    updateListenButton();
  }

  if (changes[STORAGE_KEYS.rules]) {
    rules = Array.isArray(changes[STORAGE_KEYS.rules].newValue) ? changes[STORAGE_KEYS.rules].newValue : [];
    renderRules();
  }

  if (changes[STORAGE_KEYS.enabled]) {
    elements.enabledToggle.checked = Boolean(changes[STORAGE_KEYS.enabled].newValue);
  }

  if (changes[STORAGE_KEYS.mode]) {
    elements.mockMode.value = changes[STORAGE_KEYS.mode].newValue === "passthrough" ? "passthrough" : "direct";
  }

  if (changes[STORAGE_KEYS.requests]) {
    requests = Array.isArray(changes[STORAGE_KEYS.requests].newValue) ? changes[STORAGE_KEYS.requests].newValue : [];
    renderRequests();
  }
});

loadState();

let pipWindow = null;
let unpinByButton = false;

function copyStylesIntoPip(targetWindow) {
  document.querySelectorAll('link[rel="stylesheet"], style').forEach((node) => {
    targetWindow.document.head.appendChild(node.cloneNode(true));
  });
}

async function togglePin() {
  if (!("documentPictureInPicture" in window)) {
    setStatus("当前浏览器不支持钉住，请升级到 Chrome 116+");
    return;
  }

  if (pipWindow) {
    unpinByButton = true;
    pipWindow.close();
    return;
  }

  unpinByButton = false;

  const shell = document.querySelector(".shell");

  if (!shell) {
    return;
  }

  try {
    pipWindow = await window.documentPictureInPicture.requestWindow({
      width: Math.min(900, Math.round(window.innerWidth || 900)),
      height: Math.min(760, Math.round(window.innerHeight || 760))
    });
  } catch (error) {
    setStatus(`钉住失败：${error.message}`);
    pipWindow = null;
    return;
  }

  copyStylesIntoPip(pipWindow);
  pipWindow.document.body.append(shell);
  elements.pinButton.classList.add("active");
  elements.pinButton.title = "取消钉住";
  setStatus("已钉在桌面最前，可拖动悬浮窗");

  // 将 PiP 窗口移动到与弹出窗口相同的初始位置（屏幕右上角）
  try {
    const PANEL_WIDTH = 900;
    const PANEL_HEIGHT = 760;
    const MARGIN = 16;
    const displays = await chrome.system.display.getInfo();
    const primary = displays.find((d) => d.isPrimary) || displays[0];
    const area = primary.workArea;
    let targetLeft = area.left + area.width - PANEL_WIDTH - MARGIN;
    if (targetLeft < area.left) {
      targetLeft = area.left + MARGIN;
    }
    const targetTop = area.top + MARGIN;

    const placePip = () => {
      if (!pipWindow) {
        return;
      }
      try {
        pipWindow.resizeTo(PANEL_WIDTH, PANEL_HEIGHT);
        pipWindow.moveTo(targetLeft, targetTop);
      } catch (_) {
        // Ignore positioning errors.
      }
    };

    // PiP 窗口刚打开时位置可能未生效，加载后多次重试定位
    pipWindow.addEventListener("pageshow", placePip, { once: true });
    placePip();
    [50, 150, 350].forEach((delay) => setTimeout(placePip, delay));
  } catch (_) {
    // Ignore if positioning is unavailable.
  }

  let hostWindowId = null;

  try {
    const hostWindow = await chrome.windows.getCurrent();
    hostWindowId = hostWindow.id;
    await chrome.windows.update(hostWindowId, { state: "minimized" });
  } catch (_) {
    // Ignore if host window cannot be minimized.
  }

  pipWindow.addEventListener("pagehide", async () => {
    pipWindow = null;

    // 点击 PiP 窗口的关闭按钮（非「取消钉住」）：彻底关闭整个面板
    if (!unpinByButton) {
      if (hostWindowId !== null) {
        try {
          await chrome.windows.remove(hostWindowId);
        } catch (_) {
          // Ignore if host window was already closed.
        }
      }
      return;
    }

    document.body.append(shell);
    elements.pinButton.classList.remove("active");
    elements.pinButton.title = "将面板钉在桌面最前";

    if (hostWindowId !== null) {
      try {
        await chrome.windows.update(hostWindowId, { state: "normal", focused: true });
      } catch (_) {
        // Ignore if host window was closed.
      }
    }

    setStatus("已取消钉住");
  });
}

elements.pinButton.addEventListener("click", togglePin);
