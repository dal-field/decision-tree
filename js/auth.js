(function (global) {
  const SESSION_KEY = "decision-tree-session-v1";
  const MIGRATED_KEY = "decision-tree-local-migrated-v1";

  function apiBase() {
    return (global.DT_CONFIG && global.DT_CONFIG.apiBaseUrl) || "";
  }

  function readSession() {
    try {
      const raw = localStorage.getItem(SESSION_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || !parsed.token || !parsed.expiresAt) return null;
      if (Number(parsed.expiresAt) <= Date.now()) {
        clearSession();
        return null;
      }
      return parsed;
    } catch (err) {
      return null;
    }
  }

  function writeSession(session) {
    localStorage.setItem(
      SESSION_KEY,
      JSON.stringify({
        token: session.token,
        expiresAt: session.expiresAt,
        email: session.user && session.user.email,
        userId: session.user && session.user.id,
      })
    );
  }

  function clearSession() {
    localStorage.removeItem(SESSION_KEY);
  }

  function localMigrated() {
    return localStorage.getItem(MIGRATED_KEY) === "1";
  }

  function markLocalMigrated() {
    localStorage.setItem(MIGRATED_KEY, "1");
  }

  async function request(path, options) {
    const base = apiBase();
    if (!base) {
      const error = new Error("Sign-in is not configured.");
      error.code = "not-configured";
      throw error;
    }
    const headers = Object.assign({ "Content-Type": "application/json" }, (options && options.headers) || {});
    const session = readSession();
    if (session && session.token) {
      headers.Authorization = "Bearer " + session.token;
    }
    const response = await fetch(base + path, {
      method: (options && options.method) || "GET",
      headers: headers,
      body: options && options.body ? JSON.stringify(options.body) : undefined,
    });
    let data = null;
    try {
      data = await response.json();
    } catch (err) {
      data = null;
    }
    if (!response.ok) {
      const error = new Error((data && data.error) || "Request failed.");
      error.status = response.status;
      throw error;
    }
    return data;
  }

  global.DTAuth = {
    apiBase: apiBase,
    readSession: readSession,
    writeSession: writeSession,
    clearSession: clearSession,
    localMigrated: localMigrated,
    markLocalMigrated: markLocalMigrated,
    requestCode: function (email) {
      return request("/auth/request-code", { method: "POST", body: { email: email } });
    },
    verify: function (email, code) {
      return request("/auth/verify", { method: "POST", body: { email: email, code: code } });
    },
    session: function () {
      return request("/auth/session");
    },
    signOut: function () {
      return request("/auth/sign-out", { method: "POST", body: {} });
    },
    getState: function () {
      return request("/state");
    },
    putState: function (state) {
      return request("/state", { method: "PUT", body: state });
    },
    migrate: function (state) {
      return request("/migrate", { method: "POST", body: { state: state } });
    },
  };
})(window);
