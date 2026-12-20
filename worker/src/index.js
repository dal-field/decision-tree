const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const OTP_TTL_MS = 10 * 60 * 1000;
const OTP_MAX_ATTEMPTS = 5;
const OTP_COOLDOWN_MS = 60 * 1000;
const OTP_PER_EMAIL_HOUR = 5;
const OTP_PER_IP_HOUR = 20;
const OTP_GLOBAL_DAY = 180;
const MAX_STATE_BYTES = 900_000;
const MAX_PROCESSES = 50;
const encoder = new TextEncoder();

export default {
  async fetch(request, env) {
    try {
      return await handleRequest(request, env);
    } catch (error) {
      console.error(
        JSON.stringify({
          message: "unhandled error",
          error: error instanceof Error ? error.message : "unknown",
        })
      );
      return json({ error: "Something went wrong." }, 500, request, env);
    }
  },
};

async function handleRequest(request, env) {
  if (request.method === "OPTIONS") {
    return corsResponse(request, env, new Response(null, { status: 204 }));
  }

  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, "") || "/";

  if (request.method === "GET" && (path === "/" || path === "/health")) {
    return json({ ok: true }, 200, request, env);
  }

  if (!env.AUTH_PEPPER) {
    return json({ error: "Server is not configured." }, 500, request, env);
  }

  if (request.method === "POST" && path === "/auth/request-code") {
    return requestCode(request, env);
  }
  if (request.method === "POST" && path === "/auth/verify") {
    return verifyCode(request, env);
  }
  if (request.method === "POST" && path === "/auth/sign-out") {
    return signOut(request, env);
  }
  if (request.method === "GET" && path === "/auth/session") {
    return readSession(request, env);
  }
  if (request.method === "GET" && path === "/state") {
    return getState(request, env);
  }
  if (request.method === "PUT" && path === "/state") {
    return putState(request, env);
  }
  if (request.method === "POST" && path === "/migrate") {
    return migrateLocal(request, env);
  }

  return json({ error: "Not found." }, 404, request, env);
}

async function requestCode(request, env) {
  const body = await readJson(request);
  const email = normalizeEmail(body && body.email);
  if (!email) {
    return json({ error: "Enter a valid email." }, 400, request, env);
  }

  const now = Date.now();
  const ip = clientIp(request);
  const limited = await checkRateLimits(env, email, ip, now);
  if (limited) {
    return json({ error: limited }, 429, request, env);
  }

  const code = randomDigits(6);
  const codeHash = await hmacHex(env.AUTH_PEPPER, "otp:" + email + ":" + code);
  const challengeId = crypto.randomUUID();

  await env.DB.batch([
    env.DB.prepare(
      "UPDATE otp_challenges SET consumed_at = ? WHERE email = ? AND consumed_at IS NULL"
    ).bind(now, email),
    env.DB.prepare(
      `INSERT INTO otp_challenges (id, email, code_hash, expires_at, attempts, consumed_at, created_at)
       VALUES (?, ?, ?, ?, 0, NULL, ?)`
    ).bind(challengeId, email, codeHash, now + OTP_TTL_MS, now),
  ]);

  try {
    const fromEmail = env.EMAIL_FROM || "signin@litflow.io";
    const fromName = env.EMAIL_FROM_NAME || "Decision Tree";
    const sent = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: "Bearer " + env.RESEND_API_KEY,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: fromName + " <" + fromEmail + ">",
        to: [email],
        subject: "Your Decision Tree sign-in code",
        text:
          "Your Decision Tree sign-in code is " +
          code +
          ".\n\nIt expires in 10 minutes. If you did not ask for this, you can ignore this email.",
        html:
          "<p>Your Decision Tree sign-in code is <strong>" +
          code +
          "</strong>.</p><p>It expires in 10 minutes. If you did not ask for this, you can ignore this email.</p>",
      }),
    });
    if (!sent.ok) {
      const detail = await sent.text();
      throw new Error("Resend send failed (" + sent.status + "): " + detail.slice(0, 300));
    }
  } catch (error) {
    console.error(
      JSON.stringify({
        message: "email send failed",
        error: error instanceof Error ? error.message : "unknown",
      })
    );
    await env.DB.prepare("UPDATE otp_challenges SET consumed_at = ? WHERE id = ?")
      .bind(now, challengeId)
      .run();
    return json({ error: "Could not send a sign-in code." }, 502, request, env);
  }

  return json(
    { ok: true, message: "If that email can receive mail, a code was sent." },
    200,
    request,
    env
  );
}

async function verifyCode(request, env) {
  const body = await readJson(request);
  const email = normalizeEmail(body && body.email);
  const code = String((body && body.code) || "").trim();
  if (!email || !/^\d{6}$/.test(code)) {
    return json({ error: "Enter the 6-digit code." }, 400, request, env);
  }

  const now = Date.now();
  const challenge = await env.DB.prepare(
    `SELECT id, code_hash, expires_at, attempts, consumed_at
     FROM otp_challenges
     WHERE email = ?
     ORDER BY created_at DESC
     LIMIT 1`
  )
    .bind(email)
    .first();

  if (!challenge || challenge.consumed_at || challenge.expires_at <= now) {
    return json({ error: "That code is not valid." }, 401, request, env);
  }
  if (challenge.attempts >= OTP_MAX_ATTEMPTS) {
    return json({ error: "That code is not valid." }, 401, request, env);
  }

  const expected = await hmacHex(env.AUTH_PEPPER, "otp:" + email + ":" + code);
  const matches = await timingSafeEqualHex(expected, challenge.code_hash);
  if (!matches) {
    const attempts = challenge.attempts + 1;
    await env.DB.prepare(
      "UPDATE otp_challenges SET attempts = ?, consumed_at = CASE WHEN ? >= ? THEN ? ELSE consumed_at END WHERE id = ?"
    )
      .bind(attempts, attempts, OTP_MAX_ATTEMPTS, now, challenge.id)
      .run();
    return json({ error: "That code is not valid." }, 401, request, env);
  }

  await env.DB.prepare("UPDATE otp_challenges SET consumed_at = ? WHERE id = ?")
    .bind(now, challenge.id)
    .run();

  let user = await env.DB.prepare("SELECT id, email FROM users WHERE email = ?")
    .bind(email)
    .first();
  if (!user) {
    const userId = crypto.randomUUID();
    await env.DB.prepare(
      "INSERT INTO users (id, email, created_at, local_migrated_at) VALUES (?, ?, ?, NULL)"
    )
      .bind(userId, email, now)
      .run();
    user = { id: userId, email: email };
  }

  const token = randomToken();
  const tokenHash = await hmacHex(env.AUTH_PEPPER, "session:" + token);
  const expiresAt = now + SESSION_TTL_MS;
  await env.DB.prepare(
    `INSERT INTO sessions (id, user_id, token_hash, expires_at, created_at, last_seen_at)
     VALUES (?, ?, ?, ?, ?, ?)`
  )
    .bind(crypto.randomUUID(), user.id, tokenHash, expiresAt, now, now)
    .run();

  return json(
    {
      token: token,
      expiresAt: expiresAt,
      user: { id: user.id, email: user.email },
    },
    200,
    request,
    env
  );
}

async function signOut(request, env) {
  const session = await authenticate(request, env);
  if (session) {
    await env.DB.prepare("DELETE FROM sessions WHERE id = ?").bind(session.sessionId).run();
  }
  return json({ ok: true }, 200, request, env);
}

async function readSession(request, env) {
  const session = await authenticate(request, env);
  if (!session) {
    return json({ error: "Sign in required." }, 401, request, env);
  }
  return json(
    {
      user: { id: session.userId, email: session.email },
      expiresAt: session.expiresAt,
    },
    200,
    request,
    env
  );
}

async function getState(request, env) {
  const session = await authenticate(request, env);
  if (!session) {
    return json({ error: "Sign in required." }, 401, request, env);
  }
  const state = await loadUserState(env, session.userId);
  return json(state, 200, request, env);
}

async function putState(request, env) {
  const session = await authenticate(request, env);
  if (!session) {
    return json({ error: "Sign in required." }, 401, request, env);
  }
  const raw = await request.text();
  if (raw.length > MAX_STATE_BYTES) {
    return json({ error: "Saved processes are too large." }, 413, request, env);
  }
  let body;
  try {
    body = JSON.parse(raw);
  } catch (err) {
    return json({ error: "Could not read saved processes." }, 400, request, env);
  }
  const normalized = normalizeState(body);
  if (!normalized) {
    return json({ error: "Could not read saved processes." }, 400, request, env);
  }
  await saveUserState(env, session.userId, normalized);
  return json({ ok: true }, 200, request, env);
}

async function migrateLocal(request, env) {
  const session = await authenticate(request, env);
  if (!session) {
    return json({ error: "Sign in required." }, 401, request, env);
  }

  const user = await env.DB.prepare(
    "SELECT id, local_migrated_at FROM users WHERE id = ?"
  )
    .bind(session.userId)
    .first();
  if (!user) {
    return json({ error: "Sign in required." }, 401, request, env);
  }

  const existing = await loadUserState(env, session.userId);
  if (user.local_migrated_at) {
    return json({ migrated: false, state: existing }, 200, request, env);
  }

  const raw = await request.text();
  if (raw.length > MAX_STATE_BYTES) {
    return json({ error: "Saved processes are too large." }, 413, request, env);
  }
  let body = {};
  try {
    body = raw ? JSON.parse(raw) : {};
  } catch (err) {
    return json({ error: "Could not read saved processes." }, 400, request, env);
  }

  const incoming = normalizeState(body && body.state ? body.state : body);
  const now = Date.now();
  if (existing.processes.length === 0 && incoming && incoming.processes.length) {
    await saveUserState(env, session.userId, incoming);
  }
  await env.DB.prepare("UPDATE users SET local_migrated_at = ? WHERE id = ?")
    .bind(now, session.userId)
    .run();

  const state = await loadUserState(env, session.userId);
  return json({ migrated: true, state: state }, 200, request, env);
}

async function authenticate(request, env) {
  const header = request.headers.get("Authorization") || "";
  const match = header.match(/^Bearer\s+([A-Fa-f0-9]{64})$/);
  if (!match) return null;
  const tokenHash = await hmacHex(env.AUTH_PEPPER, "session:" + match[1]);
  const now = Date.now();
  const row = await env.DB.prepare(
    `SELECT sessions.id AS session_id, sessions.user_id, sessions.expires_at, users.email
     FROM sessions
     JOIN users ON users.id = sessions.user_id
     WHERE sessions.token_hash = ?`
  )
    .bind(tokenHash)
    .first();
  if (!row || row.expires_at <= now) {
    if (row) {
      await env.DB.prepare("DELETE FROM sessions WHERE id = ?").bind(row.session_id).run();
    }
    return null;
  }
  await env.DB.prepare("UPDATE sessions SET last_seen_at = ? WHERE id = ?")
    .bind(now, row.session_id)
    .run();
  return {
    sessionId: row.session_id,
    userId: row.user_id,
    email: row.email,
    expiresAt: row.expires_at,
  };
}

async function loadUserState(env, userId) {
  const rows = await env.DB.prepare(
    "SELECT id, payload FROM processes WHERE user_id = ? ORDER BY updated_at DESC"
  )
    .bind(userId)
    .all();
  const processes = [];
  for (const row of rows.results || []) {
    try {
      const parsed = JSON.parse(row.payload);
      if (parsed && parsed.id === row.id) processes.push(parsed);
    } catch (err) {
      console.error(JSON.stringify({ message: "invalid process payload", userId: userId }));
    }
  }
  const meta = await env.DB.prepare(
    "SELECT active_process_id FROM user_state WHERE user_id = ?"
  )
    .bind(userId)
    .first();
  const activeProcessId =
    meta && processes.some(function (process) { return process.id === meta.active_process_id; })
      ? meta.active_process_id
      : processes[0]
        ? processes[0].id
        : null;
  return {
    version: 1,
    activeProcessId: activeProcessId,
    processes: processes,
  };
}

async function saveUserState(env, userId, state) {
  const now = Date.now();
  const statements = [
    env.DB.prepare("DELETE FROM processes WHERE user_id = ?").bind(userId),
  ];
  state.processes.forEach(function (process) {
    statements.push(
      env.DB.prepare(
        `INSERT INTO processes (user_id, id, name, payload, updated_at)
         VALUES (?, ?, ?, ?, ?)`
      ).bind(userId, process.id, process.name, JSON.stringify(process), process.updatedAt)
    );
  });
  statements.push(
    env.DB.prepare(
      `INSERT INTO user_state (user_id, active_process_id, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT(user_id) DO UPDATE SET
         active_process_id = excluded.active_process_id,
         updated_at = excluded.updated_at`
    ).bind(userId, state.activeProcessId, now)
  );
  await env.DB.batch(statements);
}

function normalizeState(input) {
  if (!input || typeof input !== "object" || !Array.isArray(input.processes)) return null;
  if (input.processes.length > MAX_PROCESSES) return null;
  const processes = [];
  const seen = {};
  input.processes.forEach(function (process) {
    const normalized = normalizeProcess(process);
    if (!normalized || seen[normalized.id]) return;
    seen[normalized.id] = true;
    processes.push(normalized);
  });
  if (!processes.length && input.processes.length) return null;
  const activeProcessId = processes.some(function (process) {
    return process.id === input.activeProcessId;
  })
    ? input.activeProcessId
    : processes[0]
      ? processes[0].id
      : null;
  return {
    version: 1,
    activeProcessId: activeProcessId,
    processes: processes,
  };
}

function normalizeProcess(process) {
  if (!process || typeof process !== "object" || !process.nodes || typeof process.nodes !== "object") {
    return null;
  }
  const id = String(process.id || "").slice(0, 80);
  if (!id) return null;
  const nodes = {};
  Object.keys(process.nodes).forEach(function (nodeId) {
    const node = process.nodes[nodeId];
    if (!node || typeof node !== "object") return;
    const cleanId = String(nodeId).slice(0, 80);
    nodes[cleanId] = {
      id: cleanId,
      title: node.title == null ? "" : String(node.title).slice(0, 120),
      description: node.description == null ? "" : String(node.description).slice(0, 8000),
      namedByOptionId: node.namedByOptionId ? String(node.namedByOptionId).slice(0, 80) : null,
      borderColor: cleanNodeColor(node.borderColor, true),
      backgroundColor: cleanNodeColor(node.backgroundColor, false),
      options: Array.isArray(node.options)
        ? node.options.slice(0, 50).map(function (option) {
            return {
              id: String((option && option.id) || "").slice(0, 80),
              label: option && option.label != null ? String(option.label).slice(0, 80) : "",
              targetNodeId: option && option.targetNodeId ? String(option.targetNodeId).slice(0, 80) : null,
            };
          }).filter(function (option) { return option.id; })
        : [],
    };
  });
  const ids = Object.keys(nodes);
  if (!ids.length) return null;
  const startNodeId = nodes[process.startNodeId] ? String(process.startNodeId) : ids[0];
  return {
    id: id,
    name: String(process.name || "Untitled process").slice(0, 80),
    isSample: Boolean(process.isSample),
    startNodeId: startNodeId,
    nodes: nodes,
    updatedAt: process.updatedAt ? String(process.updatedAt).slice(0, 40) : new Date().toISOString(),
  };
}

async function checkRateLimits(env, email, ip, now) {
  const checks = [
    { key: "otp:cooldown:" + email, windowMs: OTP_COOLDOWN_MS, max: 1, message: "Wait a minute before requesting another code." },
    { key: "otp:email-hour:" + email, windowMs: 60 * 60 * 1000, max: OTP_PER_EMAIL_HOUR, message: "Too many codes requested. Try again later." },
    { key: "otp:ip-hour:" + ip, windowMs: 60 * 60 * 1000, max: OTP_PER_IP_HOUR, message: "Too many codes requested. Try again later." },
    { key: "otp:global-day:" + utcDay(now), windowMs: 24 * 60 * 60 * 1000, max: OTP_GLOBAL_DAY, message: "Sign-in email limit reached. Try again tomorrow." },
  ];

  for (const check of checks) {
    const row = await env.DB.prepare(
      "SELECT window_start, count FROM rate_limits WHERE key = ?"
    )
      .bind(check.key)
      .first();
    if (row && now - row.window_start < check.windowMs && row.count >= check.max) {
      return check.message;
    }
  }

  const statements = checks.map(function (check) {
    return env.DB.prepare(
      `INSERT INTO rate_limits (key, window_start, count)
       VALUES (?, ?, 1)
       ON CONFLICT(key) DO UPDATE SET
         count = CASE WHEN ? - window_start >= ? THEN 1 ELSE count + 1 END,
         window_start = CASE WHEN ? - window_start >= ? THEN ? ELSE window_start END`
    ).bind(check.key, now, now, check.windowMs, now, check.windowMs, now);
  });
  await env.DB.batch(statements);
  return null;
}

function utcDay(now) {
  return new Date(now).toISOString().slice(0, 10);
}

function clientIp(request) {
  return (
    request.headers.get("CF-Connecting-IP") ||
    request.headers.get("X-Forwarded-For") ||
    "local"
  )
    .split(",")[0]
    .trim()
    .slice(0, 80);
}

function cleanNodeColor(value, isBorder) {
  if (value == null || value === "") return null;
  const hex = String(value).trim().toLowerCase();
  if (!/^#[0-9a-f]{6}$/.test(hex)) return null;
  if (isBorder && (hex === "#1c1c1c" || hex === "#000000")) return null;
  if (!isBorder && hex === "#ffffff") return null;
  return hex;
}

function normalizeEmail(value) {
  const email = String(value || "")
    .trim()
    .toLowerCase();
  if (email.length < 3 || email.length > 254) return null;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return null;
  return email;
}

function randomDigits(length) {
  let out = "";
  const bytes = new Uint8Array(length);
  while (out.length < length) {
    crypto.getRandomValues(bytes);
    for (let i = 0; i < bytes.length && out.length < length; i += 1) {
      if (bytes[i] >= 250) continue;
      out += String(bytes[i] % 10);
    }
  }
  return out;
}

function randomToken() {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Array.from(bytes)
    .map(function (byte) {
      return byte.toString(16).padStart(2, "0");
    })
    .join("");
}

async function hmacHex(secret, value) {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(value));
  return hex(signature);
}

async function timingSafeEqualHex(left, right) {
  const leftHash = await crypto.subtle.digest("SHA-256", encoder.encode(String(left || "")));
  const rightHash = await crypto.subtle.digest("SHA-256", encoder.encode(String(right || "")));
  return crypto.subtle.timingSafeEqual(leftHash, rightHash);
}

function hex(buffer) {
  return Array.from(new Uint8Array(buffer))
    .map(function (byte) {
      return byte.toString(16).padStart(2, "0");
    })
    .join("");
}

async function readJson(request) {
  try {
    return await request.json();
  } catch (err) {
    return null;
  }
}

function allowedOrigin(request, env) {
  const origin = request.headers.get("Origin");
  if (!origin) return null;
  const configured = String(env.ALLOWED_ORIGINS || "")
    .split(",")
    .map(function (item) { return item.trim(); })
    .filter(Boolean);
  if (configured.indexOf(origin) !== -1) return origin;
  if (/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) return origin;
  return null;
}

function corsHeaders(request, env) {
  const origin = allowedOrigin(request, env);
  const headers = {
    "Access-Control-Allow-Methods": "GET,POST,PUT,OPTIONS",
    "Access-Control-Allow-Headers": "Authorization,Content-Type",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin",
  };
  if (origin) headers["Access-Control-Allow-Origin"] = origin;
  return headers;
}

function corsResponse(request, env, response) {
  const headers = new Headers(response.headers);
  const extra = corsHeaders(request, env);
  Object.keys(extra).forEach(function (key) {
    headers.set(key, extra[key]);
  });
  return new Response(response.body, { status: response.status, headers: headers });
}

function json(body, status, request, env) {
  return corsResponse(
    request,
    env,
    new Response(JSON.stringify(body), {
      status: status,
      headers: { "Content-Type": "application/json; charset=utf-8" },
    })
  );
}
