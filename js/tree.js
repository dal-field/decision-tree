(function (global) {
  const NODE_W = 210;
  const NODE_H = 176;
  const GAP_X = 48;
  const GAP_Y = 176;
  const PAD_X = 72;
  const PAD_Y = 92;
  const BADGE_GAP = 14;
  const END_CLEARANCE = 80;

  function escapeHtml(value) {
    return String(value == null ? "" : value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function applyNodeLook(el, node) {
    if (!el) return;
    const store = global.DTStore;
    const border = store && store.normalizeBorderColor
      ? store.normalizeBorderColor(node && node.borderColor)
      : null;
    const background = store && store.normalizeBackgroundColor
      ? store.normalizeBackgroundColor(node && node.backgroundColor)
      : null;
    el.classList.toggle("has-custom-border", Boolean(border));
    el.classList.toggle("has-custom-background", Boolean(background));
    if (border) {
      el.style.borderColor = border;
      el.style.setProperty("--step-glow", border);
    } else {
      el.style.borderColor = "";
      el.style.removeProperty("--step-glow");
    }
    el.style.background = background || "";
    if (background) el.style.setProperty("--step-bg", background);
    else el.style.removeProperty("--step-bg");
  }

  function nodeHasContent(node) {
    if (!node) return false;
    if (String(node.title || "").trim()) return true;
    if (String(node.description || "").trim()) return true;
    return Array.isArray(node.options) && node.options.length > 0;
  }

  function isPointedTo(process, nodeId) {
    return Object.keys(process.nodes).some(function (id) {
      return process.nodes[id].options.some(function (option) {
        return option.targetNodeId === nodeId;
      });
    });
  }

  function shouldShowUnlinked(process, nodeId) {
    return nodeHasContent(process.nodes[nodeId]) || isPointedTo(process, nodeId);
  }

  function layoutProcess(process) {
    const ranks = {};
    const visited = {};
    const queue = [];
    const startId = process.startNodeId;
    if (process.nodes[startId]) {
      ranks[startId] = 0;
      visited[startId] = true;
      queue.push(startId);
    }

    while (queue.length) {
      const id = queue.shift();
      const node = process.nodes[id];
      if (!node) continue;
      node.options.forEach(function (option) {
        const target = option.targetNodeId;
        if (!target || !process.nodes[target] || visited[target]) return;
        visited[target] = true;
        ranks[target] = ranks[id] + 1;
        queue.push(target);
      });
    }

    const unreachable = Object.keys(process.nodes).filter(function (id) {
      return ranks[id] == null && shouldShowUnlinked(process, id);
    });
    let nextRank =
      Object.keys(ranks).reduce(function (max, id) {
        return Math.max(max, ranks[id]);
      }, -1) + 1;
    unreachable.forEach(function (id) {
      ranks[id] = nextRank;
    });
    if (unreachable.length) nextRank += 1;

    const rows = [];
    Object.keys(ranks).forEach(function (id) {
      const rank = ranks[id];
      if (!rows[rank]) rows[rank] = [];
      rows[rank].push(id);
    });

    const positions = {};
    let maxCols = 1;
    rows.forEach(function (row) {
      if (row && row.length > maxCols) maxCols = row.length;
    });
    const width = PAD_X * 2 + maxCols * NODE_W + Math.max(maxCols - 1, 0) * GAP_X;
    rows.forEach(function (row, rank) {
      if (!row) return;
      const rowWidth = row.length * NODE_W + (row.length - 1) * GAP_X;
      const startX = Math.max(PAD_X, (width - rowWidth) / 2);
      row.forEach(function (id, index) {
        positions[id] = {
          x: startX + index * (NODE_W + GAP_X),
          y: PAD_Y + rank * (NODE_H + GAP_Y),
          rank: rank,
        };
      });
    });

    const height = PAD_Y * 2 + Math.max(rows.length, 1) * NODE_H + Math.max(rows.length - 1, 0) * GAP_Y;
    return { ranks: ranks, positions: positions, width: width, height: height, unreachable: unreachable };
  }

  const FORWARD_ARROW = 16;
  const LOOP_ARROW = 19;
  const ARROW_STRAIGHT = 14;
  const LOOP_RAIL = 56;
  const LOOP_DASH = 6;
  const LOOP_GAP = 5;

  function edgePath(from, to, loop) {
    const fromW = from.w || NODE_W;
    const fromH = from.h || NODE_H;
    const toW = to.w || NODE_W;
    const toH = to.h || NODE_H;
    const x1 = from.x + fromW / 2;
    const y1 = from.y + fromH;
    const x2 = to.x + toW / 2;
    const y2 = to.y;
    if (!loop) {
      const dropY = y1 + END_CLEARANCE;
      const backY = y2 - FORWARD_ARROW;
      const gap = backY - dropY;
      const straight = Math.max(0, Math.min(ARROW_STRAIGHT, gap - 8));
      const approachY = backY - straight;
      const mid = (dropY + approachY) / 2;
      const curve =
        "M " +
        x1 +
        " " +
        y1 +
        " L " +
        x1 +
        " " +
        dropY +
        " C " +
        x1 +
        " " +
        mid +
        ", " +
        x2 +
        " " +
        mid +
        ", " +
        x2 +
        " " +
        approachY;
      return curve + " L " + x2 + " " + backY;
    }
    const side = from.x <= to.x ? -1 : 1;
    const rail =
      side < 0
        ? Math.min(from.x, to.x) - LOOP_RAIL
        : Math.max(from.x, to.x) + Math.max(fromW, toW) + LOOP_RAIL;
    const startX = side < 0 ? from.x : from.x + fromW;
    const tipX = side < 0 ? to.x : to.x + toW;
    const backX = side < 0 ? tipX - LOOP_ARROW : tipX + LOOP_ARROW;
    const startY = from.y + fromH / 2;
    const endY = to.y + toH / 2;
    const span = Math.abs(backX - rail);
    const straight = Math.max(0, Math.min(ARROW_STRAIGHT, span - 8));
    const approachX = side < 0 ? backX - straight : backX + straight;
    const curve =
      "M " +
      startX +
      " " +
      startY +
      " C " +
      rail +
      " " +
      startY +
      ", " +
      rail +
      " " +
      endY +
      ", " +
      approachX +
      " " +
      endY;
    return curve + " L " + backX + " " + endY;
  }

  function alignLoopDash(path) {
    if (!path || !path.getAttribute("stroke-dasharray")) return;
    const length = path.getTotalLength();
    const period = LOOP_DASH + LOOP_GAP;
    const endPos = LOOP_DASH - 0.05;
    const offset = (endPos - (length % period) + period) % period;
    path.setAttribute("stroke-dashoffset", String(offset));
  }

  function render(container, process, selectedId, onSelect) {
    const layout = layoutProcess(process);
    container.style.width = layout.width + "px";
    container.style.height = layout.height + "px";
    container.innerHTML = "";

    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("class", "tree-svg");
    svg.setAttribute("viewBox", "0 0 " + layout.width + " " + layout.height);
    svg.innerHTML =
      '<defs>' +
      '<marker id="arrow-forward" markerUnits="userSpaceOnUse" markerWidth="' +
      FORWARD_ARROW +
      '" markerHeight="' +
      FORWARD_ARROW +
      '" refX="0" refY="4" orient="auto" viewBox="0 0 8 8"><path d="M0,0 L8,4 L0,8 z" fill="#444"></path></marker>' +
      '<marker id="arrow-loop" markerUnits="userSpaceOnUse" markerWidth="' +
      LOOP_ARROW +
      '" markerHeight="' +
      LOOP_ARROW +
      '" refX="0" refY="4" orient="auto" viewBox="0 0 8 8"><path d="M0,0 L8,4 L0,8 z" fill="#8a5a12"></path></marker>' +
      "</defs>";

    Object.keys(process.nodes).forEach(function (id) {
      const node = process.nodes[id];
      const from = layout.positions[id];
      if (!from) return;
      node.options.forEach(function (option) {
        if (!option.targetNodeId || !layout.positions[option.targetNodeId]) return;
        const to = layout.positions[option.targetNodeId];
        const loop = layout.ranks[option.targetNodeId] <= layout.ranks[id];
        const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
        path.setAttribute("data-from-id", id);
        path.setAttribute("data-to-id", option.targetNodeId);
        path.setAttribute("d", edgePath(from, to, loop));
        path.setAttribute("fill", "none");
        path.setAttribute("stroke", loop ? "#8a5a12" : "#444");
        path.setAttribute("stroke-width", loop ? "2.4" : "2");
        if (loop) path.setAttribute("stroke-dasharray", LOOP_DASH + " " + LOOP_GAP);
        path.setAttribute("marker-end", loop ? "url(#arrow-loop)" : "url(#arrow-forward)");
        svg.appendChild(path);
        if (loop) alignLoopDash(path);
      });
    });

    container.appendChild(svg);

    Object.keys(process.nodes).forEach(function (id) {
      const node = process.nodes[id];
      const pos = layout.positions[id];
      if (!pos) return;
      const hasLoop = node.options.some(function (option) {
        return (
          option.targetNodeId &&
          layout.ranks[option.targetNodeId] != null &&
          layout.ranks[option.targetNodeId] <= layout.ranks[id]
        );
      });
      const button = document.createElement("button");
      button.type = "button";
      button.className =
        "tree-node" +
        (id === selectedId ? " is-selected" : "") +
        (id === process.startNodeId ? " is-start" : "");
      button.setAttribute("data-node-id", id);
      button.style.left = pos.x + "px";
      button.style.top = pos.y + "px";
      button.style.height = NODE_H + "px";
      applyNodeLook(button, node);
      const optionItems = node.options
        .slice(0, 3)
        .map(function (option) {
          const suffix = option.targetNodeId ? "" : " · end";
          return "<li>" + escapeHtml(option.label) + suffix + "</li>";
        })
        .join("");
      const extra =
        node.options.length > 3
          ? "<p>+" + (node.options.length - 3) + " more</p>"
          : "";
      if (id === process.startNodeId) {
        const badge = document.createElement("button");
        badge.type = "button";
        badge.className = "flag start-badge";
        badge.textContent = "Start";
        badge.addEventListener("click", function () {
          onSelect(id);
        });
        container.appendChild(badge);
        badge.style.left = pos.x + (NODE_W - badge.offsetWidth) / 2 + "px";
        badge.style.top = pos.y - badge.offsetHeight - BADGE_GAP + "px";
      }
      if (!node.options.length) {
        const endBadge = document.createElement("button");
        endBadge.type = "button";
        endBadge.className = "flag end-badge";
        endBadge.textContent = "End";
        endBadge.setAttribute("data-node-id", id);
        endBadge.addEventListener("click", function () {
          onSelect(id);
        });
        container.appendChild(endBadge);
        endBadge.style.left = pos.x + (NODE_W - endBadge.offsetWidth) / 2 + "px";
        endBadge.style.top = pos.y + NODE_H + BADGE_GAP + "px";
      }
      const flags =
        (hasLoop ? '<span class="flag loop">Loop</span>' : "") +
        (layout.unreachable.indexOf(id) !== -1 ? '<span class="flag">Unlinked</span>' : "");
      button.innerHTML =
        (flags ? '<div class="node-flags">' + flags + "</div>" : "") +
        "<h3>" +
        escapeHtml(node.title || "Title") +
        "</h3>" +
        (node.options.length
          ? "<ul>" + optionItems + "</ul>" + extra
          : "<p>No options yet</p>");
      button.addEventListener("click", function () {
        onSelect(id);
      });
      container.appendChild(button);
    });
  }

  global.DTTree = {
    render: render,
    layoutProcess: layoutProcess,
    edgePath: edgePath,
    alignLoopDash: alignLoopDash,
    escapeHtml: escapeHtml,
    applyNodeLook: applyNodeLook,
    NODE_W: NODE_W,
    NODE_H: NODE_H,
  };
})(window);
