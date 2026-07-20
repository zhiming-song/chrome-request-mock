(function installResponseMockSwitcher(global) {
  if (global.__responseMockSwitcherInstalled) {
    return;
  }

  global.__responseMockSwitcherInstalled = true;

  const MESSAGE_SOURCE = "response-mock-switcher";
  const nativeFetch = global.fetch?.bind(global);
  const NativeRequest = global.Request;
  const NativeResponse = global.Response;
  const NativeXMLHttpRequest = global.XMLHttpRequest;
  const nativeOpen = NativeXMLHttpRequest?.prototype.open;
  const nativeSend = NativeXMLHttpRequest?.prototype.send;
  const nativeXhrStatusGetter = NativeXMLHttpRequest
    ? Object.getOwnPropertyDescriptor(NativeXMLHttpRequest.prototype, "status")?.get
    : null;

  let mockState = {
    listening: false,
    enabled: true,
    mode: "direct",
    rules: []
  };

  function createId() {
    return `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  }

  function sleep(ms) {
    return new Promise((resolve) => global.setTimeout(resolve, ms));
  }

  function safeJsonParse(value, fallback) {
    try {
      return JSON.parse(value);
    } catch (_) {
      return fallback;
    }
  }

  function parseHeaderText(headerText) {
    return String(headerText || "")
      .trim()
      .split(/\r?\n/)
      .filter(Boolean)
      .reduce((result, line) => {
        const colonIndex = line.indexOf(":");

        if (colonIndex > 0) {
          result[line.slice(0, colonIndex).trim().toLowerCase()] = line.slice(colonIndex + 1).trim();
        }

        return result;
      }, {});
  }

  function postRequestLog(log) {
    if (!mockState.listening) {
      return;
    }

    global.postMessage(
      {
        source: MESSAGE_SOURCE,
        type: "REQUEST_CAPTURED",
        payload: {
          id: createId(),
          pageUrl: global.location.href,
          timestamp: Date.now(),
          ...log
        }
      },
      "*"
    );
  }

  function headersToObject(headers) {
    const result = {};

    if (!headers || typeof headers.forEach !== "function") {
      return result;
    }

    headers.forEach((value, name) => {
      result[String(name).toLowerCase()] = value;
    });

    return result;
  }

  function normalizeMethod(method) {
    return String(method || "GET").toUpperCase();
  }

  function toAbsoluteUrl(url) {
    try {
      return new URL(String(url), global.location.href).href;
    } catch (_) {
      return String(url || "");
    }
  }

  function wildcardToRegExp(pattern) {
    const escaped = pattern.replace(/[|\\{}()[\]^$+?.]/g, "\\$&").replace(/\*/g, ".*");
    return new RegExp(`^${escaped}$`, "i");
  }

  function patternMatches(pattern, url) {
    const cleanPattern = String(pattern || "").trim();

    if (!cleanPattern) {
      return false;
    }

    if (cleanPattern.startsWith("/") && cleanPattern.lastIndexOf("/") > 0) {
      const lastSlashIndex = cleanPattern.lastIndexOf("/");
      const source = cleanPattern.slice(1, lastSlashIndex);
      const flags = cleanPattern.slice(lastSlashIndex + 1) || "i";

      try {
        return new RegExp(source, flags).test(url);
      } catch (_) {
        return false;
      }
    }

    return wildcardToRegExp(cleanPattern).test(url);
  }

  function normalizeHeaders(headers) {
    if (!headers || typeof headers !== "object" || Array.isArray(headers)) {
      return { "content-type": "application/json; charset=utf-8" };
    }

    return Object.entries(headers).reduce((result, [name, value]) => {
      if (name) {
        result[String(name).toLowerCase()] = String(value);
      }

      return result;
    }, {});
  }

  function createBody(rule) {
    if (typeof rule.body === "string") {
      return rule.body;
    }

    return JSON.stringify(rule.body ?? {}, null, 2);
  }

  function findMatchingRule(method, url) {
    if (!mockState.enabled) {
      return null;
    }

    const targetMethod = normalizeMethod(method);
    const absoluteUrl = toAbsoluteUrl(url);

    return mockState.rules.find((rule) => {
      if (!rule || rule.enabled === false) {
        return false;
      }

      const ruleMethod = normalizeMethod(rule.method || "ALL");
      const methodMatches = ruleMethod === "ALL" || ruleMethod === targetMethod;

      return methodMatches && patternMatches(rule.urlPattern, absoluteUrl);
    }) || null;
  }

  function getFetchMeta(input, init) {
    const request = NativeRequest && input instanceof NativeRequest ? input : null;

    return {
      url: request ? request.url : input,
      method: init?.method || request?.method || "GET"
    };
  }

  async function mockedFetch(input, init) {
    const meta = getFetchMeta(input, init);
    const rule = findMatchingRule(meta.method, meta.url);
    const startedAt = performance.now();

    if (!rule) {
      return nativeFetch(input, init).then((response) => {
        const duration = Math.round(performance.now() - startedAt);

        response.clone().text()
          .then((responseBody) => {
            postRequestLog({
              type: "fetch",
              method: normalizeMethod(meta.method),
              url: toAbsoluteUrl(meta.url),
              status: response.status,
              statusText: response.statusText,
              duration,
              mocked: false,
              responseHeaders: headersToObject(response.headers),
              responseBody
            });
          })
          .catch((error) => {
            postRequestLog({
              type: "fetch",
              method: normalizeMethod(meta.method),
              url: toAbsoluteUrl(meta.url),
              status: response.status,
              statusText: response.statusText,
              duration,
              mocked: false,
              responseHeaders: headersToObject(response.headers),
              responseBody: `无法读取响应体：${error.message}`
            });
          });

        return response;
      });
    }

    const realResponse = mockState.mode === "passthrough" ? await nativeFetch(input, init) : null;
    const delay = Math.max(0, Number(rule.delay || 0));

    if (delay > 0) {
      await sleep(delay);
    }

    const headers = normalizeHeaders(rule.headers);
    const body = createBody(rule);
    const status = Number(rule.status || 200);
    const statusText = rule.statusText || "OK";

    postRequestLog({
      type: "fetch",
      method: normalizeMethod(meta.method),
      url: toAbsoluteUrl(meta.url),
      status,
      statusText,
      duration: Math.round(performance.now() - startedAt),
      mocked: true,
      ruleName: rule.name || rule.urlPattern,
      responseHeaders: headers,
      responseBody: body
    });

    const mockedResponse = new NativeResponse(body, {
      status,
      statusText,
      headers
    });

    if (realResponse) {
      ["url", "redirected", "type"].forEach((property) => {
        Object.defineProperty(mockedResponse, property, {
          configurable: true,
          get: () => realResponse[property]
        });
      });
    }

    return mockedResponse;
  }

  function defineMockProperty(xhr, property, getter) {
    Object.defineProperty(xhr, property, {
      configurable: true,
      get: getter
    });
  }

  function dispatchXhrEvent(xhr, type) {
    xhr.dispatchEvent(new Event(type));

    const handler = xhr[`on${type}`];
    if (typeof handler === "function") {
      handler.call(xhr, new Event(type));
    }
  }

  function makeHeaderText(headers) {
    return Object.entries(headers)
      .map(([name, value]) => `${name}: ${value}`)
      .join("\r\n");
  }

  /**
   * 判断 XHR 是否已收到真实服务端响应，避免网络失败时错误返回 Mock。
   *
   * @param xhr 当前 XMLHttpRequest 实例。
   * @return 已收到真实响应时返回 true。
   */
  function hasRealXhrResponse(xhr) {
    if (!nativeXhrStatusGetter || xhr.readyState < 2) {
      return false;
    }

    try {
      return nativeXhrStatusGetter.call(xhr) > 0;
    } catch (_) {
      return false;
    }
  }

  function installXhrMock() {
    if (!NativeXMLHttpRequest || !nativeOpen || !nativeSend) {
      return;
    }

    NativeXMLHttpRequest.prototype.open = function open(method, url) {
      this.__responseMockSwitcherRequest = {
        method,
        url,
        startedAt: 0
      };

      return nativeOpen.apply(this, arguments);
    };

    NativeXMLHttpRequest.prototype.send = function send(body) {
      const request = this.__responseMockSwitcherRequest;
      const rule = request ? findMatchingRule(request.method, request.url) : null;
      const startedAt = performance.now();

      if (request) {
        request.startedAt = startedAt;
      }

      if (!rule) {
        this.addEventListener("loadend", () => {
          let responseText = "";

          try {
            responseText = this.responseType && this.responseType !== "text" ? "" : this.responseText;
          } catch (error) {
            responseText = `无法读取响应体：${error.message}`;
          }

          postRequestLog({
            type: "xhr",
            method: normalizeMethod(request?.method),
            url: toAbsoluteUrl(this.responseURL || request?.url || ""),
            status: this.status,
            statusText: this.statusText,
            duration: Math.round(performance.now() - startedAt),
            mocked: false,
            responseHeaders: parseHeaderText(this.getAllResponseHeaders()),
            responseBody: responseText
          });
        });

        return nativeSend.call(this, body);
      }

      if (mockState.mode === "passthrough") {
        const xhr = this;
        const headers = normalizeHeaders(rule.headers);
        const responseText = createBody(rule);
        const parsedJson = safeJsonParse(responseText, null);
        const status = Number(rule.status || 200);
        const statusText = rule.statusText || "OK";

        defineMockProperty(xhr, "status", () => (hasRealXhrResponse(xhr) ? status : 0));
        defineMockProperty(xhr, "statusText", () => (hasRealXhrResponse(xhr) ? statusText : ""));
        defineMockProperty(xhr, "responseText", () => (
          hasRealXhrResponse(xhr) && xhr.readyState >= 3 ? responseText : ""
        ));
        defineMockProperty(xhr, "response", () => {
          if (!hasRealXhrResponse(xhr) || xhr.readyState < 3) {
            return null;
          }

          return xhr.responseType === "json" ? parsedJson : responseText;
        });

        xhr.getAllResponseHeaders = () => (hasRealXhrResponse(xhr) ? makeHeaderText(headers) : "");
        xhr.getResponseHeader = (name) => (
          hasRealXhrResponse(xhr) ? headers[String(name || "").toLowerCase()] || null : null
        );
        xhr.addEventListener("loadend", () => {
          if (!hasRealXhrResponse(xhr)) {
            return;
          }

          postRequestLog({
            type: "xhr",
            method: normalizeMethod(request.method),
            url: toAbsoluteUrl(xhr.responseURL || request.url),
            status,
            statusText,
            duration: Math.round(performance.now() - startedAt),
            mocked: true,
            ruleName: rule.name || rule.urlPattern,
            responseHeaders: headers,
            responseBody: responseText
          });
        });

        return nativeSend.call(xhr, body);
      }

      const xhr = this;
      const headers = normalizeHeaders(rule.headers);
      const responseText = createBody(rule);
      const parsedJson = safeJsonParse(responseText, null);
      const status = Number(rule.status || 200);
      const delay = Math.max(0, Number(rule.delay || 0));
      const responseUrl = toAbsoluteUrl(request.url);
      const state = {
        readyState: 1,
        responseText: "",
        response: null,
        status: 0,
        statusText: ""
      };

      defineMockProperty(xhr, "readyState", () => state.readyState);
      defineMockProperty(xhr, "status", () => state.status);
      defineMockProperty(xhr, "statusText", () => state.statusText);
      defineMockProperty(xhr, "responseURL", () => responseUrl);
      defineMockProperty(xhr, "responseText", () => state.responseText);
      defineMockProperty(xhr, "response", () => state.response);

      xhr.getAllResponseHeaders = () => makeHeaderText(headers);
      xhr.getResponseHeader = (name) => headers[String(name || "").toLowerCase()] || null;

      global.setTimeout(() => {
        state.readyState = 2;
        state.status = status;
        state.statusText = rule.statusText || "OK";
        dispatchXhrEvent(xhr, "readystatechange");

        state.readyState = 3;
        state.responseText = responseText;
        dispatchXhrEvent(xhr, "readystatechange");

        state.readyState = 4;
        state.responseText = responseText;
        state.response = xhr.responseType === "json" ? parsedJson : responseText;
        postRequestLog({
          type: "xhr",
          method: normalizeMethod(request.method),
          url: responseUrl,
          status,
          statusText: state.statusText,
          duration: Math.round(performance.now() - startedAt),
          mocked: true,
          ruleName: rule.name || rule.urlPattern,
          responseHeaders: headers,
          responseBody: responseText
        });
        dispatchXhrEvent(xhr, "readystatechange");
        dispatchXhrEvent(xhr, "load");
        dispatchXhrEvent(xhr, "loadend");
      }, delay);

      return undefined;
    };
  }

  global.addEventListener("message", (event) => {
    if (event.source !== global || event.data?.source !== MESSAGE_SOURCE) {
      return;
    }

    if (event.data.type === "MOCK_STATE_UPDATE") {
      mockState = {
        listening: Boolean(event.data.payload?.listening),
        enabled: Boolean(event.data.payload?.enabled),
        mode: event.data.payload?.mode === "passthrough" ? "passthrough" : "direct",
        rules: Array.isArray(event.data.payload?.rules) ? event.data.payload.rules : []
      };
    }
  });

  if (nativeFetch && NativeResponse) {
    global.fetch = mockedFetch;
  }

  installXhrMock();

  global.postMessage(
    {
      source: MESSAGE_SOURCE,
      type: "MOCK_INTERCEPTOR_READY"
    },
    "*"
  );
})(window);
