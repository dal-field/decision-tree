import { spawn } from "node:child_process";
import { mkdtempSync, writeFileSync, readFileSync, existsSync, readdirSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const persistDir = mkdtempSync(join(tmpdir(), "decision-tree-d1-"));
const port = 8787;
const base = "http://127.0.0.1:" + port;
const pepper = "local-test-pepper-" + Date.now();

writeFileSync(join(root, ".dev.vars"), "AUTH_PEPPER=" + pepper + "\n");

function run(command, args, options = {}) {
  return new Promise(function (resolve, reject) {
    const child = spawn(command, args, {
      cwd: root,
      stdio: options.stdio || "inherit",
      env: process.env,
    });
    child.on("exit", function (code) {
      if (code === 0) resolve();
      else reject(new Error(command + " " + args.join(" ") + " exited " + code));
    });
  });
}

async function waitForHealth() {
  for (let i = 0; i < 60; i += 1) {
    try {
      const response = await fetch(base + "/health");
      if (response.ok) return;
    } catch (err) {
      /* still starting */
    }
    await delay(500);
  }
  throw new Error("Worker did not start");
}

function collectEmailBodies(logText) {
  const bodies = [];
  const regex = /Your Decision Tree sign-in code is (\d{6})/g;
  let match;
  while ((match = regex.exec(logText))) bodies.push(match[1]);
  return bodies;
}

function findLatestCode(logText) {
  const fromLog = collectEmailBodies(logText);
  if (fromLog.length) return fromLog[fromLog.length - 1];

  const searchRoots = ["/tmp", persistDir, join(root, ".wrangler")];
  let newest = null;
  function walk(dir) {
    if (!existsSync(dir)) return;
    let entries = [];
    try {
      entries = readdirSync(dir);
    } catch (err) {
      return;
    }
    entries.forEach(function (name) {
      const path = join(dir, name);
      let stats;
      try {
        stats = statSync(path);
      } catch (err) {
        return;
      }
      if (stats.isDirectory()) {
        if (name === "email-text" || name === "files" || dir.includes("miniflare") || dir.includes("email")) {
          walk(path);
        } else if (dir === "/tmp" && (name.startsWith("miniflare") || name.includes("email"))) {
          walk(path);
        }
        return;
      }
      if (!stats.isFile()) return;
      if (!path.includes("email")) return;
      let text = "";
      try {
        text = readFileSync(path, "utf8");
      } catch (err) {
        return;
      }
      const match = text.match(/sign-in code is (\d{6})/);
      if (match && (!newest || stats.mtimeMs > newest.mtimeMs)) {
        newest = { code: match[1], mtimeMs: stats.mtimeMs };
      }
    });
  }
  searchRoots.forEach(walk);
  return newest ? newest.code : null;
}

async function api(path, options = {}) {
  const headers = Object.assign({ "Content-Type": "application/json" }, options.headers || {});
  const response = await fetch(base + path, {
    method: options.method || "GET",
    headers: headers,
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  const data = await response.json().catch(function () { return null; });
  return { status: response.status, data: data };
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function sampleState(name) {
  const nodeId = "n_" + name;
  const processId = "p_" + name;
  return {
    version: 1,
    activeProcessId: processId,
    processes: [
      {
        id: processId,
        name: name,
        isSample: false,
        startNodeId: nodeId,
        nodes: {
          [nodeId]: {
            id: nodeId,
            title: name,
            description: "",
            namedByOptionId: null,
            options: [],
          },
        },
        updatedAt: new Date().toISOString(),
      },
    ],
  };
}

async function requestAndReadCode(email, log) {
  const before = collectEmailBodies(log.text).length;
  const requested = await api("/auth/request-code", { method: "POST", body: { email: email } });
  assert(requested.status === 200, "request-code failed for " + email + ": " + JSON.stringify(requested.data));
  for (let i = 0; i < 20; i += 1) {
    const codes = collectEmailBodies(log.text);
    if (codes.length > before) return codes[codes.length - 1];
    const fileCode = findLatestCode(log.text);
    if (fileCode && codes.length === before) {
      // Prefer a newly written email file after this request.
    }
    await delay(250);
    const again = findLatestCode(log.text);
    if (again && collectEmailBodies(log.text).length === before) {
      // keep waiting for log if possible
    }
    if (collectEmailBodies(log.text).length > before) {
      return collectEmailBodies(log.text).slice(-1)[0];
    }
  }
  const fallback = findLatestCode(log.text);
  if (fallback) return fallback;
  throw new Error("Could not read simulated sign-in email for " + email + "\n" + log.text.slice(-2000));
}

async function signIn(email, log) {
  const code = await requestAndReadCode(email, log);
  const verified = await api("/auth/verify", { method: "POST", body: { email: email, code: code } });
  assert(verified.status === 200, "verify failed for " + email + ": " + JSON.stringify(verified.data));
  assert(verified.data.token && verified.data.token.length === 64, "session token missing");
  return verified.data;
}

const results = [];
function pass(name) {
  results.push(name);
  console.log("PASS  " + name);
}

await run("npx", ["wrangler", "d1", "migrations", "apply", "decision-tree-db", "--local", "--persist-to", persistDir]);

const log = { text: "" };
const worker = spawn(
  "npx",
  ["wrangler", "dev", "--local", "--ip", "127.0.0.1", "--port", String(port), "--persist-to", persistDir],
  { cwd: root, env: process.env }
);
worker.stdout.on("data", function (chunk) {
  const text = chunk.toString();
  log.text += text;
  process.stdout.write(text);
});
worker.stderr.on("data", function (chunk) {
  const text = chunk.toString();
  log.text += text;
  process.stderr.write(text);
});

let failed = false;
try {
  await waitForHealth();

  const unauth = await api("/state");
  assert(unauth.status === 401, "unauthenticated state read should fail");
  pass("unauthenticated process read is rejected");

  const emailA = "alice@example.com";
  const firstCode = await requestAndReadCode(emailA, log);
  const wrong = await api("/auth/verify", {
    method: "POST",
    body: { email: emailA, code: firstCode === "000000" ? "000001" : "000000" },
  });
  assert(wrong.status === 401, "wrong code should fail");
  pass("wrong code fails");

  const sessionA = await api("/auth/verify", {
    method: "POST",
    body: { email: emailA, code: firstCode },
  });
  assert(sessionA.status === 200, "first successful code should create the account");
  const thirtyDays = 30 * 24 * 60 * 60 * 1000;
  assert(
    sessionA.data.expiresAt - Date.now() >= thirtyDays - 5000,
    "session should last at least 30 days"
  );
  pass("new email creates an account");
  pass("session lasts at least 30 days");

  const tokenA = sessionA.data.token;
  const savedA = await api("/state", {
    method: "PUT",
    headers: { Authorization: "Bearer " + tokenA },
    body: sampleState("Alice private"),
  });
  assert(savedA.status === 200, "account A should save processes");

  const emailB = "bob@example.com";
  const sessionB = await signIn(emailB, log);
  const tokenB = sessionB.token;
  const savedB = await api("/state", {
    method: "PUT",
    headers: { Authorization: "Bearer " + tokenB },
    body: sampleState("Bob private"),
  });
  assert(savedB.status === 200, "account B should save processes");

  const readA = await api("/state", { headers: { Authorization: "Bearer " + tokenA } });
  const readB = await api("/state", { headers: { Authorization: "Bearer " + tokenB } });
  assert(readA.status === 200 && readB.status === 200, "both accounts should read their own state");
  assert(
    readA.data.processes.length === 1 && readA.data.processes[0].name === "Alice private",
    "account A should only see Alice's process"
  );
  assert(
    readB.data.processes.length === 1 && readB.data.processes[0].name === "Bob private",
    "account B should only see Bob's process"
  );

  const overwrite = await api("/state", {
    method: "PUT",
    headers: { Authorization: "Bearer " + tokenB },
    body: sampleState("Bob overwrite attempt"),
  });
  assert(overwrite.status === 200, "account B write should succeed for B");
  const readAAfter = await api("/state", { headers: { Authorization: "Bearer " + tokenA } });
  assert(
    readAAfter.data.processes[0].name === "Alice private",
    "account B must not change account A's processes"
  );
  pass("two accounts cannot see or change each other's processes");

  const inspect = await runCapture("npx", [
    "wrangler",
    "d1",
    "execute",
    "decision-tree-db",
    "--local",
    "--persist-to",
    persistDir,
    "--json",
    "--command",
    "SELECT email FROM users ORDER BY email; SELECT code_hash FROM otp_challenges; SELECT token_hash, expires_at, created_at FROM sessions;",
  ]);
  const dump = inspect;
  assert(!dump.includes(firstCode), "one-time codes must not be stored in plaintext");
  assert(!dump.includes(tokenA) && !dump.includes(tokenB), "session tokens must not be stored in plaintext");
  pass("codes and sessions are stored hashed");

  const signOut = await api("/auth/sign-out", {
    method: "POST",
    headers: { Authorization: "Bearer " + tokenA },
    body: {},
  });
  assert(signOut.status === 200, "sign out should succeed");
  const afterOut = await api("/state", { headers: { Authorization: "Bearer " + tokenA } });
  assert(afterOut.status === 401, "signed-out token should stop working");
  pass("sign out revokes the session");

  console.log("\nAll local Worker tests passed:");
  results.forEach(function (name) {
    console.log("- " + name);
  });
} catch (error) {
  failed = true;
  console.error("\nTEST FAILURE:", error && error.message ? error.message : error);
} finally {
  worker.kill("SIGTERM");
}

function runCapture(command, args) {
  return new Promise(function (resolve, reject) {
    const child = spawn(command, args, { cwd: root, env: process.env });
    let out = "";
    child.stdout.on("data", function (chunk) { out += chunk.toString(); });
    child.stderr.on("data", function (chunk) { out += chunk.toString(); });
    child.on("exit", function (code) {
      if (code === 0) resolve(out);
      else reject(new Error(out || command + " failed"));
    });
  });
}

process.exit(failed ? 1 : 0);
