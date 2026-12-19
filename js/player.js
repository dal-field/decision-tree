(function (global) {
  function escapeHtml(value) {
    return global.DTTree.escapeHtml(value);
  }

  function createSession(process) {
    return {
      processId: process.id,
      currentNodeId: process.startNodeId,
      ended: false,
      endLabel: "",
      history: [],
    };
  }

  function currentNode(process, session) {
    return process.nodes[session.currentNodeId] || null;
  }

  function choose(process, session, optionId) {
    const node = currentNode(process, session);
    if (!node || session.ended) return session;
    const option = node.options.find(function (item) {
      return item.id === optionId;
    });
    if (!option) return session;
    session.history.push({
      nodeId: node.id,
      nodeTitle: node.title,
      optionId: option.id,
      optionLabel: option.label,
    });
    if (!option.targetNodeId || !process.nodes[option.targetNodeId]) {
      session.ended = true;
      session.endLabel = option.label;
      return session;
    }
    session.currentNodeId = option.targetNodeId;
    session.ended = false;
    session.endLabel = "";
    return session;
  }

  function back(session) {
    if (!session.history.length) return session;
    const last = session.history.pop();
    session.currentNodeId = last.nodeId;
    session.ended = false;
    session.endLabel = "";
    return session;
  }

  function restart(process, session) {
    session.currentNodeId = process.startNodeId;
    session.ended = false;
    session.endLabel = "";
    session.history = [];
    return session;
  }

  function render(container, process, session, handlers) {
    if (!process) {
      container.innerHTML = '<div class="empty-state">Create a process to play it.</div>';
      return;
    }
    const node = currentNode(process, session);
    if (!node) {
      container.innerHTML =
        '<div class="player-card"><p>This process has no start decision.</p></div>';
      return;
    }

    const crumbs = ['<ol class="breadcrumb"><li>' + escapeHtml(process.nodes[process.startNodeId].title) + "</li>"];
    session.history.forEach(function (step) {
      crumbs.push("<li>" + escapeHtml(step.optionLabel) + "</li>");
    });
    crumbs.push("</ol>");

    let body = "";
    if (session.ended) {
      body =
        '<div class="end-banner">This path ends the process' +
        (session.endLabel ? ": " + escapeHtml(session.endLabel) : "") +
        ".</div>";
    } else if (!node.options.length) {
      body = '<p class="muted">This decision has no options yet. Add some in the builder.</p>';
    } else {
      body =
        '<div class="choice-list">' +
        node.options
          .map(function (option, index) {
            return (
              '<button type="button" class="choice-btn" data-option-id="' +
              escapeHtml(option.id) +
              '">' +
              (index + 1) +
              ". " +
              escapeHtml(option.label) +
              "</button>"
            );
          })
          .join("") +
        "</div>";
    }

    container.innerHTML =
      '<article class="player-card">' +
      '<p class="player-kicker">' +
      escapeHtml(process.name) +
      (process.isSample ? " · Sample" : "") +
      "</p>" +
      crumbs.join("") +
      "<h2>" +
      escapeHtml(session.ended ? "Process complete" : node.title) +
      "</h2>" +
      '<p class="player-description">' +
      escapeHtml(session.ended ? "You can go back to retrace a choice, or start the process again." : node.description) +
      "</p>" +
      body +
      '<div class="player-nav">' +
      '<button type="button" class="btn" id="player-back"' +
      (session.history.length ? "" : " disabled") +
      ">Back</button>" +
      '<button type="button" class="btn" id="player-restart">Start over</button>' +
      '<button type="button" class="btn" id="player-edit">Edit in builder</button>' +
      "</div>" +
      "</article>";

    container.querySelectorAll("[data-option-id]").forEach(function (button) {
      button.addEventListener("click", function () {
        handlers.onChoose(button.getAttribute("data-option-id"));
      });
    });
    const backBtn = container.querySelector("#player-back");
    const restartBtn = container.querySelector("#player-restart");
    const editBtn = container.querySelector("#player-edit");
    if (backBtn) backBtn.addEventListener("click", handlers.onBack);
    if (restartBtn) restartBtn.addEventListener("click", handlers.onRestart);
    if (editBtn) editBtn.addEventListener("click", handlers.onEdit);
  }

  global.DTPlayer = {
    createSession: createSession,
    choose: choose,
    back: back,
    restart: restart,
    render: render,
  };
})(window);
