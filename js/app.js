(function () {
  const store = window.DTStore;
  const tree = window.DTTree;
  const player = window.DTPlayer;

  const state = store.load();
  let view = "builder";
  let selectedNodeId = activeProcess() ? activeProcess().startNodeId : null;
  let session = activeProcess() ? player.createSession(activeProcess()) : null;
  let toastTimer = null;

  const els = {
    sidebar: document.getElementById("sidebar"),
    sidebarToggle: document.getElementById("sidebar-toggle"),
    processList: document.getElementById("process-list"),
    processName: document.getElementById("process-name"),
    builderView: document.getElementById("builder-view"),
    playerView: document.getElementById("player-view"),
    treeCanvas: document.getElementById("tree-canvas"),
    editorPane: document.getElementById("editor-pane"),
    playerShell: document.getElementById("player-shell"),
    builderHint: document.getElementById("builder-hint"),
    toast: document.getElementById("toast"),
    modalBackdrop: document.getElementById("modal-backdrop"),
    modalTitle: document.getElementById("modal-title"),
    modalBody: document.getElementById("modal-body"),
    modalActions: document.getElementById("modal-actions"),
    importFile: document.getElementById("import-file"),
  };

  function activeProcess() {
    return (
      state.processes.find(function (process) {
        return process.id === state.activeProcessId;
      }) || null
    );
  }

  function persist() {
    store.save(state);
  }

  function toast(message) {
    els.toast.hidden = false;
    els.toast.textContent = message;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      els.toast.hidden = true;
    }, 2400);
  }

  function closeModal() {
    els.modalBackdrop.hidden = true;
    els.modalBody.innerHTML = "";
    els.modalActions.innerHTML = "";
  }

  function openModal(title, bodyHtml, actions) {
    els.modalTitle.textContent = title;
    els.modalBody.innerHTML = bodyHtml;
    els.modalActions.innerHTML = "";
    actions.forEach(function (action) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "btn" + (action.primary ? " btn-primary" : "") + (action.danger ? " btn-danger" : "");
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

  function ensureSelection(process) {
    if (!process) {
      selectedNodeId = null;
      return;
    }
    if (!selectedNodeId || !process.nodes[selectedNodeId]) {
      selectedNodeId = process.startNodeId;
    }
  }

  function renderProcessList() {
    els.processList.innerHTML = state.processes
      .map(function (process) {
        const count = Object.keys(process.nodes).length;
        return (
          '<li class="process-item' +
          (process.id === state.activeProcessId ? " is-active" : "") +
          '">' +
          '<button type="button" class="process-select" data-select-process="' +
          tree.escapeHtml(process.id) +
          '"><strong>' +
          tree.escapeHtml(process.name) +
          '</strong><div class="process-meta">' +
          count +
          " decision" +
          (count === 1 ? "" : "s") +
          "</div>" +
          (process.isSample ? '<span class="sample-badge">Sample process</span>' : "") +
          "</button>" +
          '<div class="process-actions">' +
          '<button type="button" class="btn" data-rename-process="' +
          tree.escapeHtml(process.id) +
          '">Rename</button>' +
          '<button type="button" class="btn" data-duplicate-process="' +
          tree.escapeHtml(process.id) +
          '">Duplicate</button>' +
          '<button type="button" class="btn btn-danger" data-delete-process="' +
          tree.escapeHtml(process.id) +
          '">Delete</button>' +
          "</div></li>"
        );
      })
      .join("");
  }

  function destinationControls(process, node, option) {
    const isEnd = !option.targetNodeId;
    const isExisting = Boolean(option.targetNodeId);
    const optionsHtml = store
      .nodeList(process)
      .map(function (item) {
        return (
          '<option value="' +
          tree.escapeHtml(item.id) +
          '"' +
          (item.id === option.targetNodeId ? " selected" : "") +
          ">" +
          tree.escapeHtml(item.title) +
          (item.id === process.startNodeId ? " (start)" : "") +
          "</option>"
        );
      })
      .join("");

    return (
      '<div class="dest-choices">' +
      '<label><input type="radio" name="dest-' +
      tree.escapeHtml(option.id) +
      '" data-dest="new" data-option-id="' +
      tree.escapeHtml(option.id) +
      '"' +
      (!isEnd && !isExisting ? " checked" : "") +
      " /><span>Continue to a new decision</span></label>" +
      '<label><input type="radio" name="dest-' +
      tree.escapeHtml(option.id) +
      '" data-dest="existing" data-option-id="' +
      tree.escapeHtml(option.id) +
      '"' +
      (isExisting ? " checked" : "") +
      " /><span>Send this option to an existing decision</span></label>" +
      '<label><input type="radio" name="dest-' +
      tree.escapeHtml(option.id) +
      '" data-dest="end" data-option-id="' +
      tree.escapeHtml(option.id) +
      '"' +
      (isEnd ? " checked" : "") +
      " /><span>End the process</span></label>" +
      "</div>" +
      (isExisting
        ? '<label>Existing decision<select data-existing-target="' +
          tree.escapeHtml(option.id) +
          '">' +
          optionsHtml +
          "</select></label>"
        : "")
    );
  }

  function renderEditor() {
    const process = activeProcess();
    ensureSelection(process);
    if (!process) {
      els.editorPane.innerHTML = '<div class="empty-state">Create a process to begin.</div>';
      return;
    }
    const node = process.nodes[selectedNodeId];
    if (!node) {
      els.editorPane.innerHTML = '<div class="empty-state">Select a decision on the map.</div>';
      return;
    }

    els.editorPane.innerHTML =
      "<h2>Edit decision</h2>" +
      '<p class="muted">' +
      (node.id === process.startNodeId ? "This is the start of the process." : "Players reach this decision from an option.") +
      "</p>" +
      '<div class="field"><label for="node-title">Title</label><input id="node-title" type="text" maxlength="120" value="' +
      tree.escapeHtml(node.title) +
      '" /></div>' +
      '<div class="field"><label for="node-description">What takes place</label><textarea id="node-description">' +
      tree.escapeHtml(node.description) +
      "</textarea></div>" +
      "<h2>Options</h2>" +
      '<p class="muted">Each option is a button in the player. Send it to a new decision, an existing decision, or the end of the process.</p>' +
      '<div class="option-list">' +
      node.options
        .map(function (option, index) {
          return (
            '<article class="option-card" data-option-card="' +
            tree.escapeHtml(option.id) +
            '">' +
            '<div class="option-head"><strong>Option ' +
            (index + 1) +
            '</strong><div class="option-tools">' +
            '<button type="button" class="btn" data-move-option="' +
            tree.escapeHtml(option.id) +
            '" data-dir="-1"' +
            (index === 0 ? " disabled" : "") +
            ">Up</button>" +
            '<button type="button" class="btn" data-move-option="' +
            tree.escapeHtml(option.id) +
            '" data-dir="1"' +
            (index === node.options.length - 1 ? " disabled" : "") +
            ">Down</button>" +
            '<button type="button" class="btn btn-danger" data-remove-option="' +
            tree.escapeHtml(option.id) +
            '">Remove</button>' +
            "</div></div>" +
            '<div class="field"><label>Button label</label><input type="text" maxlength="80" data-option-label="' +
            tree.escapeHtml(option.id) +
            '" value="' +
            tree.escapeHtml(option.label) +
            '" /></div>' +
            destinationControls(process, node, option) +
            "</article>"
          );
        })
        .join("") +
      "</div>" +
      '<div class="player-nav"><button type="button" class="btn btn-primary" id="add-option-btn">Add option</button></div>';

    const titleInput = document.getElementById("node-title");
    const descriptionInput = document.getElementById("node-description");
    titleInput.addEventListener("input", function () {
      node.title = titleInput.value;
      store.touch(process);
      persist();
      renderTreeOnly(false);
      renderProcessList();
    });
    descriptionInput.addEventListener("input", function () {
      node.description = descriptionInput.value;
      store.touch(process);
      persist();
    });

    els.editorPane.querySelectorAll("[data-option-label]").forEach(function (input) {
      input.addEventListener("input", function () {
        const option = node.options.find(function (item) {
          return item.id === input.getAttribute("data-option-label");
        });
        if (!option) return;
        option.label = input.value;
        store.touch(process);
        persist();
        renderTreeOnly(false);
      });
    });

    els.editorPane.querySelectorAll("[data-dest]").forEach(function (radio) {
      radio.addEventListener("change", function () {
        if (!radio.checked) return;
        applyDestination(process, node, radio.getAttribute("data-option-id"), radio.getAttribute("data-dest"));
      });
    });

    els.editorPane.querySelectorAll("[data-existing-target]").forEach(function (select) {
      select.addEventListener("change", function () {
        const option = node.options.find(function (item) {
          return item.id === select.getAttribute("data-existing-target");
        });
        if (!option) return;
        option.targetNodeId = select.value;
        store.touch(process);
        persist();
        renderBuilder();
      });
    });

    els.editorPane.querySelectorAll("[data-move-option]").forEach(function (button) {
      button.addEventListener("click", function () {
        moveOption(node, button.getAttribute("data-move-option"), Number(button.getAttribute("data-dir")));
        store.touch(process);
        persist();
        renderBuilder();
      });
    });

    els.editorPane.querySelectorAll("[data-remove-option]").forEach(function (button) {
      button.addEventListener("click", function () {
        node.options = node.options.filter(function (option) {
          return option.id !== button.getAttribute("data-remove-option");
        });
        store.touch(process);
        persist();
        renderBuilder();
      });
    });

    const addOptionBtn = document.getElementById("add-option-btn");
    if (addOptionBtn) {
      addOptionBtn.addEventListener("click", function () {
        node.options.push(store.createOption("New option", null));
        store.touch(process);
        persist();
        renderBuilder();
      });
    }
  }

  function applyDestination(process, node, optionId, dest) {
    const option = node.options.find(function (item) {
      return item.id === optionId;
    });
    if (!option) return;
    if (dest === "end") {
      option.targetNodeId = null;
    } else if (dest === "new") {
      const created = store.createNode(option.label || "Next decision", "Describe what happens next.");
      process.nodes[created.id] = created;
      option.targetNodeId = created.id;
      selectedNodeId = created.id;
    } else if (dest === "existing") {
      option.targetNodeId = process.startNodeId;
    }
    store.touch(process);
    persist();
    renderBuilder();
  }

  function moveOption(node, optionId, direction) {
    const index = node.options.findIndex(function (option) {
      return option.id === optionId;
    });
    const next = index + direction;
    if (index < 0 || next < 0 || next >= node.options.length) return;
    const swap = node.options[next];
    node.options[next] = node.options[index];
    node.options[index] = swap;
  }

  function renderTreeOnly(reveal) {
    const process = activeProcess();
    if (!process) {
      els.treeCanvas.innerHTML = '<div class="empty-state">No process selected.</div>';
      return;
    }
    tree.render(els.treeCanvas, process, selectedNodeId, function (nodeId) {
      selectedNodeId = nodeId;
      renderBuilder(true);
    });
    if (!reveal) return;
    const selected = els.treeCanvas.querySelector(".tree-node.is-selected");
    const scroll = document.getElementById("tree-scroll");
    if (!selected || !scroll) return;
    const left = selected.offsetLeft - (scroll.clientWidth - selected.offsetWidth) / 2;
    const top = selected.offsetTop - 12;
    scroll.scrollTo({ left: Math.max(0, left), top: Math.max(0, top) });
  }

  function renderBuilder(reveal) {
    const process = activeProcess();
    ensureSelection(process);
    els.processName.value = process ? process.name : "";
    els.builderHint.textContent = process
      ? process.isSample
        ? "This is the included sample. Loop-backs return to an earlier decision."
        : "Select a decision on the map, then edit its title, description, and options."
      : "";
    renderTreeOnly(reveal !== false);
    renderEditor();
  }

  function renderPlayer() {
    const process = activeProcess();
    if (!process) {
      player.render(els.playerShell, null, session, {});
      return;
    }
    if (!session || session.processId !== process.id) {
      session = player.createSession(process);
    }
    player.render(els.playerShell, process, session, {
      onChoose: function (optionId) {
        player.choose(process, session, optionId);
        renderPlayer();
      },
      onBack: function () {
        player.back(session);
        renderPlayer();
      },
      onRestart: function () {
        player.restart(process, session);
        renderPlayer();
      },
      onEdit: function () {
        setView("builder");
      },
    });
  }

  function render() {
    renderProcessList();
    if (view === "builder") renderBuilder();
    else renderPlayer();
  }

  function setView(next) {
    view = next;
    document.querySelectorAll(".view-btn").forEach(function (button) {
      button.classList.toggle("is-active", button.getAttribute("data-view") === view);
    });
    els.builderView.hidden = view !== "builder";
    els.playerView.hidden = view !== "player";
    if (view === "player") {
      const process = activeProcess();
      if (process) session = player.createSession(process);
      renderPlayer();
    } else {
      renderBuilder();
    }
  }

  function selectProcess(processId) {
    state.activeProcessId = processId;
    const process = activeProcess();
    selectedNodeId = process ? process.startNodeId : null;
    session = process ? player.createSession(process) : null;
    persist();
    els.sidebar.classList.remove("is-open");
    render();
  }

  function addProcess() {
    const process = store.createProcess("Untitled process");
    state.processes.push(process);
    selectProcess(process.id);
    toast("Process created");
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

  document.getElementById("new-process-btn").addEventListener("click", addProcess);
  document.getElementById("add-decision-btn").addEventListener("click", function () {
    const process = activeProcess();
    if (!process) return;
    const node = store.createNode("New decision", "Describe what takes place here.");
    process.nodes[node.id] = node;
    selectedNodeId = node.id;
    store.touch(process);
    persist();
    renderBuilder();
  });
  document.getElementById("set-start-btn").addEventListener("click", function () {
    const process = activeProcess();
    if (!process || !selectedNodeId) return;
    process.startNodeId = selectedNodeId;
    store.touch(process);
    persist();
    renderBuilder();
    toast("Start decision updated");
  });
  document.getElementById("delete-decision-btn").addEventListener("click", function () {
    const process = activeProcess();
    if (!process || !selectedNodeId) return;
    if (Object.keys(process.nodes).length === 1) {
      toast("A process needs at least one decision");
      return;
    }
    const node = process.nodes[selectedNodeId];
    confirmAction(
      "Delete decision",
      'Delete "' + node.title + '"? Options that pointed here will end the process.',
      "Delete",
      function () {
        Object.keys(process.nodes).forEach(function (id) {
          process.nodes[id].options.forEach(function (option) {
            if (option.targetNodeId === selectedNodeId) option.targetNodeId = null;
          });
        });
        delete process.nodes[selectedNodeId];
        if (process.startNodeId === selectedNodeId) {
          process.startNodeId = Object.keys(process.nodes)[0];
        }
        selectedNodeId = process.startNodeId;
        store.touch(process);
        persist();
        renderBuilder();
      }
    );
  });

  document.querySelectorAll(".view-btn").forEach(function (button) {
    button.addEventListener("click", function () {
      setView(button.getAttribute("data-view"));
    });
  });

  els.processName.addEventListener("change", function () {
    const process = activeProcess();
    if (!process) return;
    const name = els.processName.value.trim();
    if (!name) {
      els.processName.value = process.name;
      return;
    }
    process.name = name;
    store.touch(process);
    persist();
    renderProcessList();
  });

  els.processList.addEventListener("click", function (event) {
    const selectBtn = event.target.closest("[data-select-process]");
    const renameBtn = event.target.closest("[data-rename-process]");
    const duplicateBtn = event.target.closest("[data-duplicate-process]");
    const deleteBtn = event.target.closest("[data-delete-process]");
    const selectId = selectBtn && selectBtn.getAttribute("data-select-process");
    const renameId = renameBtn && renameBtn.getAttribute("data-rename-process");
    const duplicateId = duplicateBtn && duplicateBtn.getAttribute("data-duplicate-process");
    const deleteId = deleteBtn && deleteBtn.getAttribute("data-delete-process");
    if (selectId) selectProcess(selectId);
    if (renameId) {
      const process = state.processes.find(function (item) {
        return item.id === renameId;
      });
      if (!process) return;
      promptText("Rename process", "Process name", process.name, function (name) {
        process.name = name;
        store.touch(process);
        persist();
        render();
      });
    }
    if (duplicateId) {
      const process = state.processes.find(function (item) {
        return item.id === duplicateId;
      });
      if (!process) return;
      const copy = store.remapProcess(process, process.name + " copy");
      state.processes.push(copy);
      selectProcess(copy.id);
      toast("Process duplicated");
    }
    if (deleteId) {
      const process = state.processes.find(function (item) {
        return item.id === deleteId;
      });
      if (!process) return;
      confirmAction("Delete process", 'Delete "' + process.name + '"?', "Delete", function () {
        state.processes = state.processes.filter(function (item) {
          return item.id !== deleteId;
        });
        if (!state.processes.length) {
          state.processes.push(store.createProcess("Untitled process"));
        }
        if (state.activeProcessId === deleteId) {
          state.activeProcessId = state.processes[0].id;
        }
        persist();
        selectProcess(state.activeProcessId);
        toast("Process deleted");
      });
    }
  });

  document.getElementById("export-btn").addEventListener("click", function () {
    const process = activeProcess();
    if (!process) return;
    const slug = process.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "process";
    download(slug + ".json", JSON.stringify(store.exportPayload(process), null, 2));
    toast("Process exported");
  });

  document.getElementById("import-btn").addEventListener("click", function () {
    els.importFile.click();
  });

  els.importFile.addEventListener("change", function () {
    const file = els.importFile.files && els.importFile.files[0];
    els.importFile.value = "";
    if (!file) return;
    const reader = new FileReader();
    reader.onload = function () {
      try {
        const imported = store.importPayload(String(reader.result || ""));
        if (state.processes.some(function (process) { return process.name === imported.name; })) {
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

  els.sidebarToggle.addEventListener("click", function () {
    els.sidebar.classList.toggle("is-open");
  });

  els.modalBackdrop.addEventListener("click", function (event) {
    if (event.target === els.modalBackdrop) closeModal();
  });

  document.addEventListener("keydown", function (event) {
    if (view !== "player") return;
    if (event.key === "Backspace" && session) {
      event.preventDefault();
      player.back(session);
      renderPlayer();
      return;
    }
    const number = Number(event.key);
    if (!session || session.ended || !number) return;
    const process = activeProcess();
    const node = process && process.nodes[session.currentNodeId];
    if (!node || !node.options[number - 1]) return;
    player.choose(process, session, node.options[number - 1].id);
    renderPlayer();
  });

  persist();
  render();
})();
