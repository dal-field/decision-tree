(function (global) {
  const STORAGE_KEY = "decision-tree-app-v1";
  const FORMAT = "decision-tree-process";

  function uid(prefix) {
    return (
      prefix +
      "_" +
      Math.random().toString(36).slice(2, 8) +
      Date.now().toString(36).slice(-4)
    );
  }

  function nowIso() {
    return new Date().toISOString();
  }

  function createNode(title, description) {
    return {
      id: uid("n"),
      title: title || "Untitled decision",
      description: description || "",
      options: [],
    };
  }

  function createOption(label, targetNodeId) {
    return {
      id: uid("o"),
      label: label || "New option",
      targetNodeId: targetNodeId == null ? null : targetNodeId,
    };
  }

  function createProcess(name) {
    const start = createNode(
      "Start",
      "Describe what happens at the first decision in this process."
    );
    return {
      id: uid("p"),
      name: name || "Untitled process",
      isSample: false,
      startNodeId: start.id,
      nodes: { [start.id]: start },
      updatedAt: nowIso(),
    };
  }

  function sampleProcess() {
    const call = createNode(
      "A call comes in",
      "Greet the caller and find out why they are calling. This sample shows how a later answer can loop back to an earlier decision."
    );
    const existing = createNode(
      "Existing client needs help",
      "Ask what the client needs today. Several later branches return here after that part of the call is handled."
    );
    const inquiry = createNode(
      "New inquiry",
      "Collect the caller's name, phone number, and a short description of the matter."
    );
    const screen = createNode(
      "Screen the new matter",
      "Decide whether the office can help. If more facts are needed, send the caller back to intake."
    );
    const billing = createNode(
      "Billing question",
      "Look up the invoice, explain the balance, and answer the billing question."
    );
    const court = createNode(
      "Court date or deadline",
      "Confirm the date, time, and place. Offer a reschedule path if the current setting does not work."
    );
    const other = createNode(
      "Other request",
      "Write down the request and tell the caller when someone will follow up."
    );
    const reschedule = createNode(
      "Offer new times",
      "Give the next available times. If none of them work, return to the client's original question list."
    );

    call.options = [
      createOption("Existing client", existing.id),
      createOption("New inquiry", inquiry.id),
      createOption("Wrong number", null),
    ];
    existing.options = [
      createOption("Billing or invoice", billing.id),
      createOption("Court date or deadline", court.id),
      createOption("Something else", other.id),
    ];
    inquiry.options = [createOption("Details collected", screen.id)];
    screen.options = [
      createOption("We can help", existing.id),
      createOption("Need more facts", inquiry.id),
      createOption("We cannot help", null),
    ];
    billing.options = [
      createOption("Question resolved", null),
      createOption("Caller has another question", existing.id),
    ];
    court.options = [
      createOption("Date confirmed", null),
      createOption("Needs to reschedule", reschedule.id),
    ];
    other.options = [
      createOption("Follow-up promised", null),
      createOption("Caller has another question", existing.id),
    ];
    reschedule.options = [
      createOption("Time chosen", null),
      createOption("None of those work", existing.id),
    ];

    const nodes = {};
    [call, existing, inquiry, screen, billing, court, other, reschedule].forEach(
      function (node) {
        nodes[node.id] = node;
      }
    );

    return {
      id: uid("p"),
      name: "Sample: Front desk callback",
      isSample: true,
      startNodeId: call.id,
      nodes: nodes,
      updatedAt: nowIso(),
    };
  }

  function defaultState() {
    const sample = sampleProcess();
    return {
      version: 1,
      activeProcessId: sample.id,
      processes: [sample],
    };
  }

  function clone(value) {
    return JSON.parse(JSON.stringify(value));
  }

  function load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return defaultState();
      const parsed = JSON.parse(raw);
      if (!parsed || !Array.isArray(parsed.processes) || !parsed.processes.length) {
        return defaultState();
      }
      parsed.processes = parsed.processes.map(normalizeProcess).filter(Boolean);
      if (!parsed.processes.length) return defaultState();
      if (!parsed.processes.some(function (p) { return p.id === parsed.activeProcessId; })) {
        parsed.activeProcessId = parsed.processes[0].id;
      }
      return parsed;
    } catch (err) {
      console.warn("Could not load saved processes", err);
      return defaultState();
    }
  }

  function save(state) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  }

  function normalizeProcess(process) {
    if (!process || typeof process !== "object" || !process.nodes) return null;
    const nodes = {};
    Object.keys(process.nodes).forEach(function (id) {
      const node = process.nodes[id];
      if (!node || typeof node !== "object") return;
      nodes[id] = {
        id: id,
        title: String(node.title || "Untitled decision"),
        description: String(node.description || ""),
        options: Array.isArray(node.options)
          ? node.options.map(function (option) {
              return {
                id: option.id || uid("o"),
                label: String(option.label || "Option"),
                targetNodeId: option.targetNodeId || null,
              };
            })
          : [],
      };
    });
    const ids = Object.keys(nodes);
    if (!ids.length) return null;
    const startNodeId = nodes[process.startNodeId] ? process.startNodeId : ids[0];
    ids.forEach(function (id) {
      nodes[id].options.forEach(function (option) {
        if (option.targetNodeId && !nodes[option.targetNodeId]) {
          option.targetNodeId = null;
        }
      });
    });
    return {
      id: process.id || uid("p"),
      name: String(process.name || "Untitled process"),
      isSample: Boolean(process.isSample),
      startNodeId: startNodeId,
      nodes: nodes,
      updatedAt: process.updatedAt || nowIso(),
    };
  }

  function remapProcess(process, name) {
    const idMap = {};
    Object.keys(process.nodes).forEach(function (oldId) {
      idMap[oldId] = uid("n");
    });
    const nodes = {};
    Object.keys(process.nodes).forEach(function (oldId) {
      const node = process.nodes[oldId];
      const newId = idMap[oldId];
      nodes[newId] = {
        id: newId,
        title: node.title,
        description: node.description,
        options: node.options.map(function (option) {
          return {
            id: uid("o"),
            label: option.label,
            targetNodeId: option.targetNodeId ? idMap[option.targetNodeId] || null : null,
          };
        }),
      };
    });
    return {
      id: uid("p"),
      name: name || process.name,
      isSample: false,
      startNodeId: idMap[process.startNodeId],
      nodes: nodes,
      updatedAt: nowIso(),
    };
  }

  function exportPayload(process) {
    return {
      format: FORMAT,
      version: 1,
      exportedAt: nowIso(),
      process: clone(process),
    };
  }

  function importPayload(raw) {
    const data = typeof raw === "string" ? JSON.parse(raw) : raw;
    const process = data && data.process ? data.process : data;
    const normalized = normalizeProcess(process);
    if (!normalized) {
      throw new Error("That file is not a decision-tree process.");
    }
    const imported = remapProcess(normalized, normalized.name);
    imported.isSample = Boolean(normalized.isSample);
    if (imported.isSample && imported.name.indexOf("Sample:") !== 0) {
      imported.name = "Sample: " + imported.name;
    }
    return imported;
  }

  function touch(process) {
    process.updatedAt = nowIso();
    if (process.isSample) process.isSample = false;
  }

  function nodeList(process) {
    return Object.keys(process.nodes).map(function (id) {
      return process.nodes[id];
    });
  }

  global.DTStore = {
    STORAGE_KEY: STORAGE_KEY,
    uid: uid,
    createNode: createNode,
    createOption: createOption,
    createProcess: createProcess,
    sampleProcess: sampleProcess,
    load: load,
    save: save,
    clone: clone,
    normalizeProcess: normalizeProcess,
    remapProcess: remapProcess,
    exportPayload: exportPayload,
    importPayload: importPayload,
    touch: touch,
    nodeList: nodeList,
  };
})(window);
