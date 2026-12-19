(function (global) {
  // Set apiBaseUrl to the deployed Worker URL after the Worker exists.
  // Leave it empty until then. The app will not pretend sign-in works.
  // Example: "https://decision-tree-api.<your-subdomain>.workers.dev"
  const configured = "https://decision-tree-api.littlefield-contact.workers.dev";

  function resolveApiBaseUrl() {
    if (configured) return configured.replace(/\/+$/, "");
    const host = global.location && global.location.hostname;
    if (host === "localhost" || host === "127.0.0.1") {
      return "http://127.0.0.1:8787";
    }
    return "";
  }

  global.DT_CONFIG = {
    apiBaseUrl: resolveApiBaseUrl(),
  };
})(window);
