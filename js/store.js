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
      title: title == null ? "" : String(title),
      description: description == null ? "" : String(description),
      options: [],
    };
  }

  function createOption(label, targetNodeId) {
    return {
      id: uid("o"),
      label: label == null ? "" : String(label),
      targetNodeId: targetNodeId == null ? null : targetNodeId,
    };
  }

  function createProcess(name) {
    const start = createNode("", "");
    return {
      id: uid("p"),
      name: name || "Untitled process",
      isSample: false,
      startNodeId: start.id,
      nodes: { [start.id]: start },
      updatedAt: nowIso(),
    };
  }

  function defaultState() {
    const process = createProcess("Untitled process");
    return {
      version: 1,
      activeProcessId: process.id,
      processes: [process],
    };
  }

  function isUntouchedSample(process) {
    return Boolean(process && process.isSample);
  }

  function dropUntouchedSamples(state) {
    const kept = state.processes.filter(function (process) {
      return !isUntouchedSample(process);
    });
    if (kept.length === state.processes.length) return state;
    if (!kept.length) return defaultState();
    state.processes = kept;
    if (!kept.some(function (process) { return process.id === state.activeProcessId; })) {
      state.activeProcessId = kept[0].id;
    }
    return state;
  }

  function clone(value) {
    return JSON.parse(JSON.stringify(value));
  }

  function load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return defaultState();
      let parsed = JSON.parse(raw);
      if (!parsed || !Array.isArray(parsed.processes) || !parsed.processes.length) {
        return defaultState();
      }
      parsed.processes = parsed.processes.map(normalizeProcess).filter(Boolean);
      if (!parsed.processes.length) return defaultState();
      parsed = dropUntouchedSamples(parsed);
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
        title: node.title == null ? "" : String(node.title),
        description: node.description == null ? "" : String(node.description),
        options: Array.isArray(node.options)
          ? node.options.map(function (option) {
              return {
                id: option.id || uid("o"),
                label: option.label == null ? "" : String(option.label),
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
