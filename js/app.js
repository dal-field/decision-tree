(function () {
  const store = window.DTStore;
  const tree = window.DTTree;
  const auth = window.DTAuth;

  let state = store.defaultState();
  let page = "cards";
  let session = createSession(activeProcess());
  let toastTimer = null;
  let destOptionId = null;
  let saveTimer = null;
  let saveChain = Promise.resolve();
  let pendingEmail = "";

  const els = {
    cardsPage: document.getElementById("cards-page"),
    treePage: document.getElementById("tree-page"),
    path: document.getElementById("path"),
    cardStage: document.getElementById("card-stage"),
    treeCanvas: document.getElementById("tree-canvas"),
    treeFit: document.getElementById("tree-fit"),
    treeScroll: document.getElementById("tree-scroll"),
    processList: document.getElementById("process-list"),
    menuBtn: document.getElementById("menu-btn"),
    menuPanel: document.getElementById("menu-panel"),
    menuProcessName: document.getElementById("menu-process-name"),
    toast: document.getElementById("toast"),
    modalBackdrop: document.getElementById("modal-backdrop"),
    modalTitle: document.getElementById("modal-title"),
    modalBody: document.getElementById("modal-body"),
    modalActions: document.getElementById("modal-actions"),
    importFile: document.getElementById("import-file"),
    deleteCardBtn: document.getElementById("delete-card-btn"),
    app: document.getElementById("app"),
    authScreen: document.getElementById("auth-screen"),
    authMissing: document.getElementById("auth-missing"),
    authEmailForm: document.getElementById("auth-email-form"),
    authCodeForm: document.getElementById("auth-code-form"),
    authEmail: document.getElementById("auth-email"),
    authCode: document.getElementById("auth-code"),
    authEmailError: document.getElementById("auth-email-error"),
    authCodeError: document.getElementById("auth-code-error"),
    authCodeCopy: document.getElementById("auth-code-copy"),
    authEmailSubmit: document.getElementById("auth-email-submit"),
    authCodeSubmit: document.getElementById("auth-code-submit"),
  };

  function activeProcess() {
    return (
      state.processes.find(function (process) {
        return process.id === state.activeProcessId;
      }) || null
    );
  }

  function persist() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(flushSave, 300);
  }

  function flushSave() {
    saveChain = saveChain
      .then(function () {
        return auth.putState(state);
      })
      .catch(function (err) {
        if (err && err.status === 401) {
          auth.clearSession();
          showSignedOut();
          return;
        }
        toast((err && err.message) || "Could not save");
      });
    return saveChain;
  }

  function createSession(process) {
    return {
      processId: process ? process.id : null,
      currentNodeId: process ? process.startNodeId : null,
      ended: false,
      endLabel: "",
      history: [],
    };
  }

  function ensureSession(process) {
    if (!process) {
      session = createSession(null);
      return;
    }
    if (!session || session.processId !== process.id) {
      session = createSession(process);
    }
    if (!process.nodes[session.currentNodeId]) {
      session = createSession(process);
    }
  }

  function currentNode(process) {
    return process && session ? process.nodes[session.currentNodeId] : null;
  }

  function toast(message) {
    els.toast.hidden = false;
    els.toast.textContent = message;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      els.toast.hidden = true;
    }, 2200);
  }

  function closeMenu() {
    els.menuPanel.hidden = true;
    els.menuBtn.setAttribute("aria-expanded", "false");
  }

  function closeModal() {
    els.modalBackdrop.hidden = true;
    els.modalBody.innerHTML = "";
    els.modalActions.innerHTML = "";
    destOptionId = null;
  }

  function openModal(title, bodyHtml, actions) {
    els.modalTitle.textContent = title;
    els.modalBody.innerHTML = bodyHtml;
    els.modalActions.innerHTML = "";
    actions.forEach(function (action) {
      const button = document.createElement("button");
      button.type = "button";
      button.className =
        "btn" + (action.primary ? " btn-primary" : "") + (action.danger ? " btn-danger" : "");
      button.textContent = action.label;
      button.addEventListener("click", action.onClick);
      els.modalActions.appendChild(button);
    });
    els.modalBackdrop.hidden = false;
  }

  function confirmAction(title, message, confirmLabel, onConfirm) {
    openModal(title, "<p>" + tree.escapeHtml(message) + "</p>", [
      { label: "Cancel", onClick: closeModal },
      {
        label: confirmLabel,
        danger: true,
        onClick: function () {
          closeModal();
          onConfirm();
        },
      },
    ]);
  }

  function promptText(title, label, value, onSubmit) {
    openModal(
      title,
      '<div class="field"><label for="modal-input">' +
        tree.escapeHtml(label) +
        '</label><input id="modal-input" type="text" maxlength="80" value="' +
        tree.escapeHtml(value || "") +
        '" /></div>',
      [
        { label: "Cancel", onClick: closeModal },
        {
          label: "Save",
          primary: true,
          onClick: function () {
            const input = document.getElementById("modal-input");
            const next = (input && input.value.trim()) || "";
            if (!next) return;
            closeModal();
            onSubmit(next);
          },
        },
      ]
    );
    const input = document.getElementById("modal-input");
    if (input) {
      input.focus();
      input.select();
    }
  }

  function nodeTitle(process, nodeId) {
    const node = process.nodes[nodeId];
    return node ? node.title || "Title" : "Missing card";
  }

  function pathSegments(process) {
    const segments = [];
    if (!session.history.length) {
      segments.push({
        kind: "node",
        label: session.ended ? session.endLabel || "End" : nodeTitle(process, session.currentNodeId),
        historyIndex: 0,
        current: true,
      });
      return segments;
    }

    const first = session.history[0];
    segments.push({
      kind: "node",
      label: nodeTitle(process, first.nodeId),
      historyIndex: 0,
      current: false,
    });

    session.history.forEach(function (step, index) {
      const fromNode = process.nodes[step.nodeId];
      const liveOption =
        fromNode &&
        fromNode.options.find(function (item) {
          return item.id === step.optionId;
        });
      segments.push({
        kind: "option",
        label: (liveOption && liveOption.label) || step.optionLabel || "Option",
        historyIndex: index,
        current: false,
      });
      const isLast = index === session.history.length - 1;
      if (isLast && session.ended) {
        segments.push({
          kind: "end",
          label: "End",
          historyIndex: index,
          current: true,
        });
      } else {
        const destId = isLast ? session.currentNodeId : session.history[index + 1].nodeId;
        segments.push({
          kind: "node",
          label: nodeTitle(process, destId),
          historyIndex: index + 1,
          current: isLast,
        });
      }
    });
    return segments;
  }

  function collapsePath(segments) {
    const collapsed = [];
    segments.forEach(function (segment) {
      const previous = collapsed[collapsed.length - 1];
      if (previous && segment.kind === "node" && previous.label === segment.label) {
        if (segment.current) previous.current = true;
        previous.historyIndex = segment.historyIndex;
        previous.kind = segment.kind;
        return;
      }
      collapsed.push({
        kind: segment.kind,
        label: segment.label,
        historyIndex: segment.historyIndex,
        current: segment.current,
      });
    });
    return collapsed;
  }

  function goToHistory(index) {
    const process = activeProcess();
    if (!process) return;
    if (index <= 0) {
      session = createSession(process);
      render();
      return;
    }
    const step = session.history[index - 1];
    session.history = session.history.slice(0, index);
    const optionNode = process.nodes[step.nodeId];
    const option =
      optionNode &&
      optionNode.options.find(function (item) {
        return item.id === step.optionId;
      });
    if (!option || !option.targetNodeId || !process.nodes[option.targetNodeId]) {
      session.currentNodeId = step.nodeId;
      session.ended = true;
      session.endLabel = step.optionLabel;
    } else {
      session.currentNodeId = option.targetNodeId;
      session.ended = false;
      session.endLabel = "";
    }
    render();
  }

  function renderPath(process) {
    if (!process) {
      els.path.innerHTML = "";
      return;
    }
    const segments = collapsePath(pathSegments(process));
    els.path.innerHTML =
      "<ol>" +
      segments
        .map(function (segment, index) {
          return (
            "<li" +
            (segment.current ? ' class="is-current"' : "") +
            ">" +
            (index ? '<span class="sep">/</span>' : "") +
            '<button type="button" data-path-index="' +
            segment.historyIndex +
            '" data-path-kind="' +
            segment.kind +
            '">' +
            tree.escapeHtml(segment.label) +
            "</button></li>"
          );
        })
        .join("") +
      "</ol>";
  }

  function renderCard(process) {
    if (!process) {
      els.cardStage.innerHTML = '<div class="empty-state">Create a process from the menu.</div>';
      return;
    }
    if (session.ended) {
      els.cardStage.innerHTML =
        '<article class="card end-card">' +
        "<p>This path ends" +
        (session.endLabel ? ": " + tree.escapeHtml(session.endLabel) : "") +
        ".</p>" +
        '<button type="button" class="quiet-btn" id="restart-btn">Start over</button>' +
        "</article>";
      const restartBtn = document.getElementById("restart-btn");
      if (restartBtn) {
        restartBtn.addEventListener("click", function () {
          session = createSession(process);
          render();
        });
      }
      return;
    }

    const node = currentNode(process);
    if (!node) {
      els.cardStage.innerHTML = '<div class="empty-state">This process has no start card.</div>';
      return;
    }

    els.cardStage.innerHTML =
      '<article class="card">' +
      '<input class="card-title" id="card-title" type="text" maxlength="120" value="' +
      tree.escapeHtml(node.title) +
      '" placeholder="Title" aria-label="Title" />' +
      '<textarea class="card-description" id="card-description" placeholder="What takes place during this step">' +
      tree.escapeHtml(node.description) +
      "</textarea>" +
      '<div class="option-list">' +
      node.options
        .map(function (option) {
          return (
            '<div class="option-row" data-option-row="' +
            tree.escapeHtml(option.id) +
            '">' +
            '<div class="option-body">' +
            '<input class="option-label" type="text" maxlength="80" data-option-label="' +
            tree.escapeHtml(option.id) +
            '" value="' +
            tree.escapeHtml(option.label) +
            '" placeholder="Option" aria-label="Option" />' +
            '<button type="button" class="option-link" data-link="' +
            tree.escapeHtml(option.id) +
            '" aria-label="Where this option leads">Link</button>' +
            '<button type="button" class="option-remove" data-remove-option="' +
            tree.escapeHtml(option.id) +
            '" aria-label="Remove option">×</button>' +
            "</div>" +
            '<button type="button" class="option-go" data-choose="' +
            tree.escapeHtml(option.id) +
            '" aria-label="Open ' +
            tree.escapeHtml(option.label || "option") +
            '">→</button>' +
            "</div>"
          );
        })
        .join("") +
      "</div>" +
      '<button type="button" class="add-option" id="add-option-btn">+ Add option</button>' +
      "</article>";

    const titleInput = document.getElementById("card-title");
    const descriptionInput = document.getElementById("card-description");
    titleInput.addEventListener("input", function () {
      node.title = titleInput.value;
      store.syncOptionFromTitle(process, node);
      store.touch(process);
      persist();
      renderPath(process);
    });
    descriptionInput.addEventListener("input", function () {
      node.description = descriptionInput.value;
      store.touch(process);
      persist();
    });
    autosize(descriptionInput);
    descriptionInput.addEventListener("input", function () {
      autosize(descriptionInput);
    });

    els.cardStage.querySelectorAll("[data-option-label]").forEach(function (input) {
      input.addEventListener("input", function () {
        const option = node.options.find(function (item) {
          return item.id === input.getAttribute("data-option-label");
        });
        if (!option) return;
        option.label = input.value;
        store.syncTitleFromOption(process, option);
        store.touch(process);
        persist();
        renderPath(process);
      });
      input.addEventListener("keydown", function (event) {
        if (event.key === "Enter") {
          event.preventDefault();
          focusNextOption(input);
        }
      });
    });

    els.cardStage.querySelectorAll("[data-choose]").forEach(function (button) {
      button.addEventListener("click", function () {
        chooseOption(button.getAttribute("data-choose"));
      });
    });

    els.cardStage.querySelectorAll("[data-link]").forEach(function (button) {
      button.addEventListener("click", function () {
        openDestinationPicker(process, node, button.getAttribute("data-link"));
      });
    });

    els.cardStage.querySelectorAll("[data-remove-option]").forEach(function (button) {
      button.addEventListener("click", function () {
        const removedId = button.getAttribute("data-remove-option");
        node.options = node.options.filter(function (option) {
          return option.id !== removedId;
        });
        store.releaseTitle(process, removedId);
        store.touch(process);
        persist();
        renderCard(process);
      });
    });

    const addOptionBtn = document.getElementById("add-option-btn");
    if (addOptionBtn) {
      addOptionBtn.addEventListener("click", function () {
        addOption(process, node);
      });
    }
  }

  function autosize(textarea) {
    textarea.style.height = "auto";
    textarea.style.height = Math.max(72, textarea.scrollHeight) + "px";
  }

  function addOption(process, node) {
    const option = store.createOption("", null);
    const next = store.createNode("", "");
    process.nodes[next.id] = next;
    option.targetNodeId = next.id;
    node.options.push(option);
    store.claimTitle(process, option, next);
    store.touch(process);
    persist();
    renderCard(process);
    const inputs = els.cardStage.querySelectorAll("[data-option-label]");
    const last = inputs[inputs.length - 1];
    if (last) {
      last.focus();
      last.select();
    }
  }

  function focusNextOption(currentInput) {
    const inputs = Array.prototype.slice.call(
      els.cardStage.querySelectorAll("[data-option-label]")
    );
    const index = inputs.indexOf(currentInput);
    if (index >= 0 && index < inputs.length - 1) {
      inputs[index + 1].focus();
      inputs[index + 1].select();
      return;
    }
    const process = activeProcess();
    const node = currentNode(process);
    if (!process || !node) return;
    addOption(process, node);
  }

  function chooseOption(optionId) {
    const process = activeProcess();
    const node = currentNode(process);
    if (!process || !node || session.ended) return;
    const option = node.options.find(function (item) {
      return item.id === optionId;
    });
    if (!option) return;
    session.history.push({
      nodeId: node.id,
      nodeTitle: node.title,
      optionId: option.id,
      optionLabel: option.label,
    });
    if (!option.targetNodeId || !process.nodes[option.targetNodeId]) {
      session.ended = true;
      session.endLabel = option.label;
    } else {
      session.currentNodeId = option.targetNodeId;
      session.ended = false;
      session.endLabel = "";
    }
    render();
  }

  function openDestinationPicker(process, node, optionId) {
    const option = node.options.find(function (item) {
      return item.id === optionId;
    });
    if (!option) return;
    destOptionId = optionId;
    const buttons = store
      .nodeList(process)
      .map(function (item) {
        return (
          '<button type="button" data-dest-node="' +
          tree.escapeHtml(item.id) +
          '"' +
          (item.id === option.targetNodeId ? ' class="is-current"' : "") +
          ">" +
          tree.escapeHtml(item.title || "Title") +
          (item.id === process.startNodeId ? " · start" : "") +
          (item.id === node.id ? " · this card" : "") +
          "</button>"
        );
      })
      .join("");
    openModal(
      "Where this option leads",
      '<div class="dest-list">' +
        '<button type="button" data-dest-new="1">A new card</button>' +
        buttons +
        '<button type="button" data-dest-end="1"' +
        (!option.targetNodeId ? ' class="is-current"' : "") +
        ">End the process</button>" +
        "</div>",
      [{ label: "Cancel", onClick: closeModal }]
    );

    els.modalBody.querySelectorAll("[data-dest-node]").forEach(function (button) {
      button.addEventListener("click", function () {
        store.releaseTitle(process, option.id);
        option.targetNodeId = button.getAttribute("data-dest-node");
        store.touch(process);
        persist();
        closeModal();
        renderCard(process);
      });
    });
    const newBtn = els.modalBody.querySelector("[data-dest-new]");
    if (newBtn) {
      newBtn.addEventListener("click", function () {
        store.releaseTitle(process, option.id);
        const created = store.createNode(option.label, "");
        process.nodes[created.id] = created;
        option.targetNodeId = created.id;
        store.claimTitle(process, option, created);
        store.touch(process);
        persist();
        closeModal();
        renderCard(process);
      });
    }
    const endBtn = els.modalBody.querySelector("[data-dest-end]");
    if (endBtn) {
      endBtn.addEventListener("click", function () {
        store.releaseTitle(process, option.id);
        option.targetNodeId = null;
        store.touch(process);
        persist();
        closeModal();
        renderCard(process);
      });
    }
  }

  function cardHasContent(node) {
    if (!node) return false;
    if (String(node.title || "").trim()) return true;
    if (String(node.description || "").trim()) return true;
    return Array.isArray(node.options) && node.options.length > 0;
  }

  function processHasCreatedCards(process) {
    if (!process) return false;
    return Object.keys(process.nodes).some(function (id) {
      return cardHasContent(process.nodes[id]);
    });
  }

  function clearTreeCanvas() {
    els.treeCanvas.style.width = "";
    els.treeCanvas.style.height = "";
    els.treeCanvas.style.transform = "none";
    if (els.treeFit) {
      els.treeFit.style.width = "";
      els.treeFit.style.height = "";
    }
  }

  function renderTree(process) {
    if (!process || !processHasCreatedCards(process)) {
      clearTreeCanvas();
      els.treeCanvas.innerHTML = '<div class="empty-state tree-empty">No cards yet</div>';
      return;
    }
    tree.render(els.treeCanvas, process, session.currentNodeId, function (nodeId) {
      session.currentNodeId = nodeId;
      session.ended = false;
      session.endLabel = "";
      session.history = [];
      setPage("cards");
    });
    fitTree();
  }

  function fitTree() {
    const canvas = els.treeCanvas;
    const fit = els.treeFit;
    const scroll = els.treeScroll;
    if (!canvas || !fit || !scroll || page !== "tree") return;
    canvas.style.transform = "none";
    const width = canvas.offsetWidth || 1;
    const height = canvas.offsetHeight || 1;
    const availW = Math.max(scroll.clientWidth - 8, 1);
    const availH = Math.max(scroll.clientHeight - 8, 1);
    const scale = Math.min(availW / width, availH / height, 1);
    canvas.style.transform = "scale(" + scale + ")";
    fit.style.width = Math.ceil(width * scale) + "px";
    fit.style.height = Math.ceil(height * scale) + "px";
  }

  function renderProcessList() {
    const process = activeProcess();
    els.menuProcessName.textContent = process ? process.name : "No process";
    els.processList.innerHTML = state.processes
      .map(function (item) {
        return (
          "<li><button type=\"button\" data-select-process=\"" +
          tree.escapeHtml(item.id) +
          '"' +
          (item.id === state.activeProcessId ? ' class="is-active"' : "") +
          ">" +
          tree.escapeHtml(item.name) +
          "</button></li>"
        );
      })
      .join("");
    els.deleteCardBtn.hidden = !process || Object.keys(process.nodes).length < 2;
  }

  function render() {
    const process = activeProcess();
    ensureSession(process);
    renderProcessList();
    document.querySelectorAll(".tab").forEach(function (button) {
      button.classList.toggle("is-active", button.getAttribute("data-page") === page);
    });
    els.cardsPage.hidden = page !== "cards";
    els.treePage.hidden = page !== "tree";
    if (page === "cards") {
      renderPath(process);
      renderCard(process);
    } else {
      renderTree(process);
    }
  }

  function setPage(next) {
    page = next;
    closeMenu();
    render();
  }

  function selectProcess(processId) {
    state.activeProcessId = processId;
    session = createSession(activeProcess());
    persist();
    closeMenu();
    render();
  }

  function download(filename, text) {
    const blob = new Blob([text], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  document.querySelectorAll(".tab").forEach(function (button) {
    button.addEventListener("click", function () {
      setPage(button.getAttribute("data-page"));
    });
  });

  els.menuBtn.addEventListener("click", function (event) {
    event.stopPropagation();
    const open = els.menuPanel.hidden;
    els.menuPanel.hidden = !open;
    els.menuBtn.setAttribute("aria-expanded", open ? "true" : "false");
  });

  document.addEventListener("click", function (event) {
    if (!els.menuPanel.hidden && !event.target.closest(".menu-wrap")) closeMenu();
  });

  els.path.addEventListener("click", function (event) {
    const button = event.target.closest("[data-path-index]");
    if (!button) return;
    const kind = button.getAttribute("data-path-kind");
    const index = Number(button.getAttribute("data-path-index"));
    if (kind === "option") {
      goToHistory(index + 1);
      return;
    }
    goToHistory(index);
  });

  els.processList.addEventListener("click", function (event) {
    const button = event.target.closest("[data-select-process]");
    if (!button) return;
    selectProcess(button.getAttribute("data-select-process"));
  });

  document.getElementById("new-process-btn").addEventListener("click", function () {
    const process = store.createProcess("Untitled process");
    state.processes.push(process);
    selectProcess(process.id);
    toast("Process created");
  });

  document.getElementById("rename-process-btn").addEventListener("click", function () {
    const process = activeProcess();
    if (!process) return;
    closeMenu();
    promptText("Rename process", "Process name", process.name, function (name) {
      process.name = name;
      store.touch(process);
      persist();
      render();
    });
  });

  document.getElementById("duplicate-process-btn").addEventListener("click", function () {
    const process = activeProcess();
    if (!process) return;
    const copy = store.remapProcess(process, process.name + " copy");
    state.processes.push(copy);
    selectProcess(copy.id);
    toast("Process duplicated");
  });

  document.getElementById("delete-process-btn").addEventListener("click", function () {
    const process = activeProcess();
    if (!process) return;
    closeMenu();
    confirmAction("Delete process", 'Delete "' + process.name + '"?', "Delete", function () {
      state.processes = state.processes.filter(function (item) {
        return item.id !== process.id;
      });
      if (!state.processes.length) {
        state.processes.push(store.createProcess("Untitled process"));
      }
      selectProcess(state.processes[0].id);
      toast("Process deleted");
    });
  });

  document.getElementById("delete-card-btn").addEventListener("click", function () {
    const process = activeProcess();
    const node = currentNode(process);
    if (!process || !node) return;
    if (Object.keys(process.nodes).length === 1) {
      toast("A process needs at least one card");
      return;
    }
    closeMenu();
    confirmAction(
      "Delete card",
      'Delete "' + node.title + '"? Options that pointed here will end the process.',
      "Delete",
      function () {
        Object.keys(process.nodes).forEach(function (id) {
          process.nodes[id].options.forEach(function (option) {
            if (option.targetNodeId === node.id) option.targetNodeId = null;
          });
        });
        delete process.nodes[node.id];
        if (process.startNodeId === node.id) {
          process.startNodeId = Object.keys(process.nodes)[0];
        }
        session = createSession(process);
        store.touch(process);
        persist();
        render();
      }
    );
  });

  document.getElementById("export-btn").addEventListener("click", function () {
    const process = activeProcess();
    if (!process) return;
    const slug =
      process.name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "") || "process";
    download(slug + ".json", JSON.stringify(store.exportPayload(process), null, 2));
    closeMenu();
    toast("Process exported");
  });

  document.getElementById("import-btn").addEventListener("click", function () {
    closeMenu();
    els.importFile.click();
  });

  document.getElementById("sign-out-btn").addEventListener("click", function () {
    closeMenu();
    signOut();
  });

  els.importFile.addEventListener("change", function () {
    const file = els.importFile.files && els.importFile.files[0];
    els.importFile.value = "";
    if (!file) return;
    const reader = new FileReader();
    reader.onload = function () {
      try {
        const imported = store.importPayload(String(reader.result || ""));
        if (
          state.processes.some(function (process) {
            return process.name === imported.name;
          })
        ) {
          imported.name = imported.name + " (imported)";
        }
        state.processes.push(imported);
        selectProcess(imported.id);
        toast("Process imported");
      } catch (err) {
        toast(err.message || "Could not import that file");
      }
    };
    reader.readAsText(file);
  });

  els.modalBackdrop.addEventListener("click", function (event) {
    if (event.target === els.modalBackdrop) closeModal();
  });

  document.addEventListener("keydown", function (event) {
    if (event.key === "Escape") {
      closeModal();
      closeMenu();
    }
  });

  window.addEventListener("resize", function () {
    if (page === "tree") fitTree();
  });

  function setAuthError(el, message) {
    if (!message) {
      el.hidden = true;
      el.textContent = "";
      return;
    }
    el.hidden = false;
    el.textContent = message;
  }

  function showAuth() {
    els.app.hidden = true;
    els.authScreen.hidden = false;
  }

  function showApp() {
    els.authScreen.hidden = true;
    els.app.hidden = false;
    persist();
    render();
  }

  function showEmailStep() {
    els.authMissing.hidden = true;
    els.authEmailForm.hidden = false;
    els.authCodeForm.hidden = true;
    setAuthError(els.authEmailError, "");
    setAuthError(els.authCodeError, "");
    els.authEmail.focus();
  }

  function showCodeStep(email) {
    pendingEmail = email;
    els.authMissing.hidden = true;
    els.authEmailForm.hidden = true;
    els.authCodeForm.hidden = false;
    els.authCodeCopy.textContent = "Enter the code sent to " + email + ".";
    els.authCode.value = "";
    setAuthError(els.authCodeError, "");
    els.authCode.focus();
  }

  function showMissingConfig() {
    els.authMissing.hidden = false;
    els.authEmailForm.hidden = true;
    els.authCodeForm.hidden = true;
  }

  function showSignedOut() {
    state = store.defaultState();
    session = createSession(null);
    page = "cards";
    showAuth();
    if (!auth.apiBase()) showMissingConfig();
    else showEmailStep();
  }

  async function loadAccountState() {
    let remote = await auth.getState();
    if (!auth.localMigrated()) {
      const local = store.hasLocalData() ? store.load() : { version: 1, processes: [] };
      const result = await auth.migrate(local);
      remote = result.state || remote;
      auth.markLocalMigrated();
    }
    if (!remote.processes || !remote.processes.length) {
      remote = store.defaultState();
      await auth.putState(remote);
    }
    state = remote;
    session = createSession(activeProcess());
  }

  async function enterApp() {
    await loadAccountState();
    showApp();
  }

  async function signOut() {
    try {
      await flushSave();
    } catch (err) {
      /* keep going so the person can still leave */
    }
    try {
      await auth.signOut();
    } catch (err) {
      /* local sign-out still happens */
    }
    auth.clearSession();
    showSignedOut();
  }

  els.authEmailForm.addEventListener("submit", async function (event) {
    event.preventDefault();
    const email = String(els.authEmail.value || "").trim();
    setAuthError(els.authEmailError, "");
    els.authEmailSubmit.disabled = true;
    try {
      await auth.requestCode(email);
      showCodeStep(email);
    } catch (err) {
      setAuthError(els.authEmailError, (err && err.message) || "Could not send a code.");
    }
    els.authEmailSubmit.disabled = false;
  });

  els.authCodeForm.addEventListener("submit", async function (event) {
    event.preventDefault();
    const code = String(els.authCode.value || "").trim();
    setAuthError(els.authCodeError, "");
    els.authCodeSubmit.disabled = true;
    try {
      const result = await auth.verify(pendingEmail, code);
      auth.writeSession(result);
      await enterApp();
    } catch (err) {
      setAuthError(els.authCodeError, (err && err.message) || "That code is not valid.");
    }
    els.authCodeSubmit.disabled = false;
  });

  document.getElementById("auth-back-btn").addEventListener("click", function () {
    showEmailStep();
  });

  async function boot() {
    showAuth();
    if (!auth.apiBase()) {
      showMissingConfig();
      return;
    }
    const existing = auth.readSession();
    if (!existing) {
      showEmailStep();
      return;
    }
    try {
      await auth.session();
      await enterApp();
    } catch (err) {
      auth.clearSession();
      showEmailStep();
    }
  }

  boot();
})();
