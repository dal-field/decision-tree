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
      namedByOptionId: null,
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

  function hasLocalData() {
    try {
      return Boolean(localStorage.getItem(STORAGE_KEY));
    } catch (err) {
      return false;
    }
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
        namedByOptionId: node.namedByOptionId || null,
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
    const normalized = {
      id: process.id || uid("p"),
      name: String(process.name || "Untitled process"),
      isSample: Boolean(process.isSample),
      startNodeId: startNodeId,
      nodes: nodes,
      updatedAt: process.updatedAt || nowIso(),
    };
    repairDetachedOptionSteps(normalized);
    assignTitleOwners(normalized);
    return normalized;
  }

  function findOption(process, optionId) {
    if (!process || !optionId) return null;
    const ids = Object.keys(process.nodes);
    for (let i = 0; i < ids.length; i += 1) {
      const node = process.nodes[ids[i]];
      const option = node.options.find(function (item) {
        return item.id === optionId;
      });
      if (option) return { node: node, option: option };
    }
    return null;
  }

  function incomingOptions(process, nodeId) {
    const found = [];
    Object.keys(process.nodes).forEach(function (id) {
      process.nodes[id].options.forEach(function (option) {
        if (option.targetNodeId === nodeId) found.push(option);
      });
    });
    return found;
  }

  function assignTitleOwners(process) {
    Object.keys(process.nodes).forEach(function (id) {
      const node = process.nodes[id];
      if (id === process.startNodeId) {
        node.namedByOptionId = null;
        return;
      }
      const owner = node.namedByOptionId ? findOption(process, node.namedByOptionId) : null;
      if (owner && owner.option.targetNodeId === id) return;
      const incoming = incomingOptions(process, id);
      if (
        incoming.length === 1 &&
        (!node.title || node.title === incoming[0].label)
      ) {
        node.namedByOptionId = incoming[0].id;
        if (!node.title) node.title = incoming[0].label;
        return;
      }
      node.namedByOptionId = null;
    });
  }

  function claimTitle(process, option, node) {
    if (!process || !option || !node || node.id === process.startNodeId) return;
    node.namedByOptionId = option.id;
    node.title = option.label;
  }

  function syncTitleFromOption(process, option) {
    if (!option || !option.targetNodeId || !process.nodes[option.targetNodeId]) return;
    const target = process.nodes[option.targetNodeId];
    if (target.namedByOptionId !== option.id) return;
    target.title = option.label;
  }

  function syncOptionFromTitle(process, node) {
    if (!node || !node.namedByOptionId) return;
    const found = findOption(process, node.namedByOptionId);
    if (!found || found.option.targetNodeId !== node.id) {
      node.namedByOptionId = null;
      return;
    }
    found.option.label = node.title;
  }

  function releaseTitle(process, optionId) {
    Object.keys(process.nodes).forEach(function (id) {
      const node = process.nodes[id];
      if (node.namedByOptionId === optionId) node.namedByOptionId = null;
    });
  }

  function isContinuationOption(option) {
    return Boolean(option && option.id && String(option.id).indexOf("loop_") === 0);
  }

  function ownedNextNode(process, option) {
    if (!process || !option || !option.targetNodeId) return null;
    const node = process.nodes[option.targetNodeId];
    if (!node || node.id === process.startNodeId) return null;
    if (node.namedByOptionId === option.id) return node;
    const incoming = incomingOptions(process, node.id);
    if (
      incoming.length === 1 &&
      incoming[0].id === option.id &&
      String(node.title || "") === String(option.label || "")
    ) {
      return node;
    }
    return null;
  }

  function continuationOption(node) {
    if (!node || !Array.isArray(node.options)) return null;
    return (
      node.options.find(function (option) {
        return isContinuationOption(option);
      }) || null
    );
  }

  function destinationLabel(process, destId) {
    const dest = process.nodes[destId];
    const title = dest && String(dest.title || "").trim();
    return title || "Continue";
  }

  function setContinuation(process, node, destId) {
    if (!process || !node || !destId || !process.nodes[destId] || destId === node.id) return;
    const existing = continuationOption(node);
    const label = destinationLabel(process, destId);
    if (existing) {
      existing.targetNodeId = destId;
      existing.label = label;
      return;
    }
    const already = node.options.some(function (option) {
      return option.targetNodeId === destId;
    });
    if (already) return;
    const option = createOption(label, destId);
    option.id = "loop_" + uid("o");
    node.options.push(option);
  }

  function linkOptionToNode(process, option, destId) {
    if (!process || !option || !destId || !process.nodes[destId]) return;
    const owned = ownedNextNode(process, option);
    if (owned && destId !== owned.id) {
      setContinuation(process, owned, destId);
      return;
    }
    releaseTitle(process, option.id);
    option.targetNodeId = destId;
  }

  function linkDestinationId(process, option) {
    const owned = ownedNextNode(process, option);
    if (owned) {
      const continuation = continuationOption(owned);
      if (continuation && continuation.targetNodeId && process.nodes[continuation.targetNodeId]) {
        return continuation.targetNodeId;
      }
    }
    return option && option.targetNodeId ? option.targetNodeId : null;
  }

  function nodeIsUnlinked(process, nodeId) {
    if (!process || !nodeId || nodeId === process.startNodeId) return false;
    return incomingOptions(process, nodeId).length === 0;
  }

  function repairDetachedOptionSteps(process) {
    if (!process || !process.nodes) return false;
    let changed = false;
    const claimed = {};
    Object.keys(process.nodes).forEach(function (id) {
      process.nodes[id].options.forEach(function (option) {
        const label = String(option.label || "").trim();
        if (!label || !option.targetNodeId || !process.nodes[option.targetNodeId]) return;
        if (ownedNextNode(process, option)) return;
        const matches = Object.keys(process.nodes).filter(function (nodeId) {
          if (claimed[nodeId] || !nodeIsUnlinked(process, nodeId)) return false;
          return String(process.nodes[nodeId].title || "").trim() === label;
        });
        if (matches.length !== 1) return;
        const detached = process.nodes[matches[0]];
        const previousTarget = option.targetNodeId;
        option.targetNodeId = detached.id;
        detached.namedByOptionId = option.id;
        claimed[detached.id] = true;
        if (previousTarget !== detached.id) setContinuation(process, detached, previousTarget);
        changed = true;
      });
    });
    return changed;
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
        namedByOptionId: node.namedByOptionId || null,
        options: node.options.map(function (option) {
          const nextId = uid("o");
          return {
            id: isContinuationOption(option) ? "loop_" + nextId : nextId,
            label: option.label,
            targetNodeId: option.targetNodeId ? idMap[option.targetNodeId] || null : null,
            sourceOptionId: option.id,
          };
        }),
      };
    });
    const optionIdMap = {};
    Object.keys(nodes).forEach(function (newId) {
      nodes[newId].options.forEach(function (option) {
        optionIdMap[option.sourceOptionId] = option.id;
        delete option.sourceOptionId;
      });
    });
    Object.keys(nodes).forEach(function (newId) {
      const owner = nodes[newId].namedByOptionId;
      nodes[newId].namedByOptionId = owner ? optionIdMap[owner] || null : null;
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
    hasLocalData: hasLocalData,
    defaultState: defaultState,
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
    findOption: findOption,
    claimTitle: claimTitle,
    syncTitleFromOption: syncTitleFromOption,
    syncOptionFromTitle: syncOptionFromTitle,
    releaseTitle: releaseTitle,
    ownedNextNode: ownedNextNode,
    linkOptionToNode: linkOptionToNode,
    linkDestinationId: linkDestinationId,
    repairDetachedOptionSteps: repairDetachedOptionSteps,
    isContinuationOption: isContinuationOption,
  };
})(window);
