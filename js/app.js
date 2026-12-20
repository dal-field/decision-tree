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
  let transitioning = false;
  const VIEWPORT_CONTENT = "width=device-width, initial-scale=1";

  const els = {
    cardsPage: document.getElementById("cards-page"),
    treePage: document.getElementById("tree-page"),
    path: document.getElementById("path"),
    cardToolbar: document.getElementById("card-toolbar"),
    cardBackBtn: document.getElementById("card-back-btn"),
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
    bootScreen: document.getElementById("boot-screen"),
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
    stepTransition: document.getElementById("step-transition"),
    leapChrome: document.getElementById("leap-chrome"),
    leapWorld: document.getElementById("leap-world"),
    viewport: document.querySelector('meta[name="viewport"]'),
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

  function currentStepNodeId() {
    if (!session || session.ended) return null;
    return session.currentNodeId;
  }

  function parentNodeId(process) {
    if (!process || !session) return null;
    if (session.history.length) {
      return session.history[session.history.length - 1].nodeId;
    }
    if (session.ended) return null;
    const currentId = session.currentNodeId;
    if (!currentId || currentId === process.startNodeId) return null;
    const parents = [];
    Object.keys(process.nodes).forEach(function (id) {
      process.nodes[id].options.forEach(function (option) {
        if (option.targetNodeId === currentId && parents.indexOf(id) === -1) {
          parents.push(id);
        }
      });
    });
    if (!parents.length) return null;
    const layout = tree.layoutProcess(process);
    parents.sort(function (a, b) {
      const rankA = layout.ranks[a] == null ? 999 : layout.ranks[a];
      const rankB = layout.ranks[b] == null ? 999 : layout.ranks[b];
      return rankA - rankB;
    });
    return parents[0];
  }

  function prefersReducedMotion() {
    return Boolean(
      window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches
    );
  }

  function resetPageZoom() {
    const meta = els.viewport;
    if (!meta) return;
    meta.setAttribute("content", VIEWPORT_CONTENT + ", maximum-scale=1");
    void document.body.offsetHeight;
    window.setTimeout(function () {
      meta.setAttribute("content", VIEWPORT_CONTENT);
    }, 80);
  }

  function easeOutCubic(t) {
    return 1 - Math.pow(1 - t, 3);
  }

  function easeInOutCubic(t) {
    return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function lerpRect(a, b, t) {
    return {
      x: lerp(a.x, b.x, t),
      y: lerp(a.y, b.y, t),
      width: lerp(a.width, b.width, t),
      height: lerp(a.height, b.height, t),
    };
  }

  function unionBox(a, b) {
    if (!a) return b;
    if (!b) return a;
    const x = Math.min(a.x, b.x);
    const y = Math.min(a.y, b.y);
    return {
      x: x,
      y: y,
      width: Math.max(a.x + a.width, b.x + b.width) - x,
      height: Math.max(a.y + a.height, b.y + b.height) - y,
    };
  }

  function expandRect(rect, pad) {
    return {
      x: rect.x - pad,
      y: rect.y - pad,
      width: rect.width + pad * 2,
      height: rect.height + pad * 2,
    };
  }

  function readRect(el) {
    const rect = el.getBoundingClientRect();
    return {
      left: rect.left,
      top: rect.top,
      width: rect.width,
      height: rect.height,
    };
  }

  function cameraMatchingRect(worldRect, screenRect) {
    const scale = screenRect.width / Math.max(worldRect.width, 1);
    return {
      scale: scale,
      x: screenRect.left - worldRect.x * scale,
      y: screenRect.top - worldRect.y * scale,
    };
  }

  function cameraFitRect(worldRect, viewW, viewH, pad) {
    const width = Math.max(worldRect.width, 1);
    const height = Math.max(worldRect.height, 1);
    const scale = Math.min((viewW - pad * 2) / width, (viewH - pad * 2) / height);
    return {
      scale: scale,
      x: viewW / 2 - (worldRect.x + width / 2) * scale,
      y: viewH / 2 - (worldRect.y + height / 2) * scale,
    };
  }

  function lerpCamera(a, b, t) {
    const scale = Math.exp(lerp(Math.log(Math.max(a.scale, 0.001)), Math.log(Math.max(b.scale, 0.001)), t));
    return {
      scale: scale,
      x: lerp(a.x, b.x, t),
      y: lerp(a.y, b.y, t),
    };
  }

  function applyLeapCamera(camera) {
    els.leapWorld.style.transform =
      "translate(" + camera.x + "px, " + camera.y + "px) scale(" + camera.scale + ")";
  }

  function leapAltitude(t) {
    if (t < 0.30) return easeOutCubic(t / 0.30);
    if (t < 0.58) return 1;
    return 1 - easeInOutCubic((t - 0.58) / 0.42);
  }

  function leapTravel(t) {
    if (t < 0.26) return 0;
    if (t > 0.62) return 1;
    return easeInOutCubic((t - 0.26) / 0.36);
  }

  function copyFieldValues(source, clone) {
    const sourceFields = source.querySelectorAll("input, textarea");
    const cloneFields = clone.querySelectorAll("input, textarea");
    sourceFields.forEach(function (field, index) {
      if (cloneFields[index]) cloneFields[index].value = field.value;
    });
  }

  function cloneCard(card, rect) {
    const clone = card.cloneNode(true);
    clone.classList.add("leap-card");
    clone.removeAttribute("id");
    clone.querySelectorAll("[id]").forEach(function (el) {
      el.removeAttribute("id");
    });
    copyFieldValues(card, clone);
    clone.style.left = "0px";
    clone.style.top = "0px";
    clone.style.width = rect.width + "px";
    clone.style.height = rect.height + "px";
    clone.querySelectorAll("input, textarea, button").forEach(function (el) {
      el.tabIndex = -1;
      if (el.tagName === "INPUT" || el.tagName === "TEXTAREA") el.readOnly = true;
    });
    return clone;
  }

  function cloneChromePiece(el) {
    if (!el || el.hidden) return null;
    const rect = readRect(el);
    if (!rect.width || !rect.height) return null;
    const clone = el.cloneNode(true);
    clone.classList.add("leap-chrome-piece");
    clone.removeAttribute("id");
    clone.querySelectorAll("[id]").forEach(function (node) {
      node.removeAttribute("id");
    });
    clone.style.left = rect.left + "px";
    clone.style.top = rect.top + "px";
    clone.style.width = rect.width + "px";
    clone.style.height = rect.height + "px";
    return clone;
  }

  function fillChrome(target, pieces) {
    target.innerHTML = "";
    pieces.forEach(function (piece) {
      const clone = cloneChromePiece(piece);
      if (clone) target.appendChild(clone);
    });
  }

  function currentChromePieces() {
    return [document.querySelector(".topbar"), els.path, els.cardToolbar];
  }

  function placeBox(el, box) {
    el.style.left = box.x + "px";
    el.style.top = box.y + "px";
    el.style.width = box.width + "px";
    el.style.height = box.height + "px";
  }

  function neighborBox(layout, nodeId, fromPos, unit, size) {
    const pos = layout.positions[nodeId];
    if (!pos) return null;
    return {
      x: (pos.x - fromPos.x) * unit + (size.cardWidth - size.neighborWidth) / 2,
      y: (pos.y - fromPos.y) * unit + (size.cardHeight - size.neighborHeight) / 2,
      width: size.neighborWidth,
      height: size.neighborHeight,
    };
  }

  function cardWorldBox(layout, nodeId, fromPos, unit, size) {
    const pos = layout.positions[nodeId] || fromPos;
    return {
      x: (pos.x - fromPos.x) * unit,
      y: (pos.y - fromPos.y) * unit,
      width: size.width,
      height: size.height,
    };
  }

  function separateCards(fromBox, toBox) {
    const gap = 78;
    if (toBox.y >= fromBox.y && toBox.y < fromBox.y + fromBox.height + gap) {
      toBox.y = fromBox.y + fromBox.height + gap;
    } else if (toBox.y < fromBox.y && toBox.y + toBox.height > fromBox.y - gap) {
      toBox.y = fromBox.y - toBox.height - gap;
    }
    if (Math.abs(toBox.x - fromBox.x) < 8 && Math.abs(toBox.y - fromBox.y) < 8) {
      toBox.y = fromBox.y + fromBox.height + gap;
    }
    return toBox;
  }

  function edgeBetween(fromBox, toBox) {
    const x1 = fromBox.x + fromBox.width / 2;
    const y1 = fromBox.y + fromBox.height;
    const x2 = toBox.x + toBox.width / 2;
    const y2 = toBox.y;
    if (toBox.y >= fromBox.y) {
      const mid = (y1 + y2) / 2;
      return "M " + x1 + " " + y1 + " C " + x1 + " " + mid + ", " + x2 + " " + mid + ", " + x2 + " " + y2;
    }
    const startY = fromBox.y;
    const endY = toBox.y + toBox.height;
    const mid = (startY + endY) / 2;
    return "M " + x1 + " " + startY + " C " + x1 + " " + mid + ", " + x2 + " " + mid + ", " + x2 + " " + endY;
  }

  function makeNeighbor(process, nodeId) {
    const node = process.nodes[nodeId];
    const el = document.createElement("div");
    el.className = "leap-node";
    const options = (node.options || [])
      .slice(0, 3)
      .map(function (option) {
        return "<li>" + tree.escapeHtml(option.label || "Option") + "</li>";
      })
      .join("");
    el.innerHTML =
      "<h3>" +
      tree.escapeHtml(node.title || "Title") +
      "</h3>" +
      (options ? "<ul>" + options + "</ul>" : "<p>No options yet</p>");
    return el;
  }

  function placeScreenCard(clone, rect) {
    clone.style.left = rect.left + "px";
    clone.style.top = rect.top + "px";
    clone.style.width = rect.width + "px";
    clone.style.height = rect.height + "px";
    clone.style.transform = "none";
    clone.style.transformOrigin = "top left";
  }

  function placeScaledCard(clone, fullRect, screenRect) {
    const scale = screenRect.width / Math.max(fullRect.width, 1);
    clone.style.left = screenRect.left + "px";
    clone.style.top = screenRect.top + "px";
    clone.style.width = fullRect.width + "px";
    clone.style.height = fullRect.height + "px";
    clone.style.transformOrigin = "top left";
    clone.style.transform = Math.abs(scale - 1) < 0.001 ? "none" : "scale(" + scale + ")";
  }

  function lerpRect(a, b, t) {
    return {
      left: lerp(a.left, b.left, t),
      top: lerp(a.top, b.top, t),
      width: lerp(a.width, b.width, t),
      height: lerp(a.height, b.height, t),
    };
  }

  function clearLeap() {
    els.stepTransition.hidden = true;
    els.leapChrome.innerHTML = "";
    els.leapWorld.innerHTML = "";
    els.leapWorld.style.transform = "";
    els.leapWorld.style.visibility = "";
    els.leapChrome.style.opacity = "";
    els.stepTransition.querySelectorAll(".leap-chrome, .leap-card").forEach(function (el) {
      if (el !== els.leapChrome) el.remove();
    });
    els.app.classList.remove("is-leaping");
  }

  function fadeChrome(chrome, from, to, duration) {
    return new Promise(function (resolve) {
      const started = performance.now();
      function frame(now) {
        const t = Math.min(1, (now - started) / duration);
        chrome.style.opacity = String(from + (to - from) * easeInOutCubic(t));
        if (t < 1) {
          window.requestAnimationFrame(frame);
          return;
        }
        chrome.style.opacity = String(to);
        resolve();
      }
      window.requestAnimationFrame(frame);
    });
  }

  function playCardLeap(applyChange) {
    return new Promise(function (resolve) {
      const sourceCard = els.cardStage.querySelector(".card");
      if (!sourceCard) {
        applyChange();
        render();
        resolve();
        return;
      }
      const sourceRect = readRect(sourceCard);
      const sourceClone = cloneCard(sourceCard, sourceRect);
      els.leapWorld.innerHTML = "";
      els.leapChrome.innerHTML = "";
      fillChrome(els.leapChrome, currentChromePieces());
      placeScreenCard(sourceClone, sourceRect);
      els.stepTransition.appendChild(sourceClone);
      els.stepTransition.hidden = false;
      els.app.classList.add("is-leaping");
      applyLeapCamera({ scale: 1, x: 0, y: 0 });

      fadeChrome(els.leapChrome, 1, 0, 120).then(function () {
        sourceClone.remove();
        els.leapWorld.appendChild(sourceClone);
        placeBox(sourceClone, { x: 0, y: 0, width: sourceRect.width, height: sourceRect.height });
        applyLeapCamera(cameraMatchingRect({ x: 0, y: 0, width: sourceRect.width, height: sourceRect.height }, sourceRect));

        const duration = 720;
        const started = performance.now();
        let landed = false;
        let destClone = null;
        let destRect = null;
        let destCard = null;

        function frame(now) {
          const t = Math.min(1, (now - started) / duration);
          const alt = leapAltitude(t);
          if (!landed && t >= 0.46) {
            landed = true;
            applyChange();
            render();
            destCard = els.cardStage.querySelector(".card");
            destRect = destCard ? readRect(destCard) : sourceRect;
            destClone = destCard ? cloneCard(destCard, destRect) : sourceClone;
            els.leapWorld.innerHTML = "";
            els.leapWorld.appendChild(destClone);
            fillChrome(els.leapChrome, currentChromePieces());
            els.leapChrome.style.opacity = "0";
          }
          const active = destClone || sourceClone;
          const rect = destRect || sourceRect;
          const scale = lerp(1, 0.62, alt);
          active.style.left = rect.left + (rect.width * (1 - scale)) / 2 + "px";
          active.style.top = rect.top + (rect.height * (1 - scale)) / 2 - alt * 36 + "px";
          active.style.transform = "scale(" + scale + ")";
          active.style.transformOrigin = "top left";
          if (t < 1) {
            window.requestAnimationFrame(frame);
            return;
          }
          const landedRect = destCard ? readRect(destCard) : destRect || sourceRect;
          const landedClone = destClone || sourceClone;
          placeScreenCard(landedClone, landedRect);
          els.stepTransition.appendChild(landedClone);
          els.leapWorld.innerHTML = "";
          fadeChrome(els.leapChrome, 0, 1, 120).then(function () {
            clearLeap();
            resolve();
          });
        }

        window.requestAnimationFrame(frame);
      });
    });
  }

  function playLeapTransition(process, fromId, toId, applyChange) {
    return new Promise(function (resolve) {
      const sourceCard = els.cardStage.querySelector(".card");
      const layout = tree.layoutProcess(process);
      if (!sourceCard || !layout.positions[fromId] || (toId && !layout.positions[toId])) {
        playCardLeap(applyChange).then(resolve);
        return;
      }

      const sourceRect = readRect(sourceCard);
      const sourceClone = cloneCard(sourceCard, sourceRect);
      const fromPos = layout.positions[fromId];
      const unit = sourceRect.width / tree.NODE_W;
      const neighborSize = {
        cardWidth: sourceRect.width,
        cardHeight: sourceRect.height,
        neighborWidth: Math.max(168, sourceRect.width * 0.58),
        neighborHeight: Math.max(118, sourceRect.height * 0.42),
      };

      els.leapWorld.innerHTML = "";
      els.leapChrome.innerHTML = "";
      fillChrome(els.leapChrome, currentChromePieces());

      const fromBox = {
        x: 0,
        y: 0,
        width: sourceRect.width,
        height: sourceRect.height,
      };
      placeScreenCard(sourceClone, sourceRect);
      els.stepTransition.appendChild(sourceClone);

      const startCam = cameraMatchingRect(fromBox, sourceRect);
      els.stepTransition.hidden = false;
      els.app.classList.add("is-leaping");
      applyLeapCamera(startCam);

      applyChange();
      render();

      const destCard = els.cardStage.querySelector(".card");
      if (!destCard) {
        clearLeap();
        resolve();
        return;
      }
      const destRect = readRect(destCard);
      const destClone = cloneCard(destCard, destRect);
      const toBox = separateCards(
        fromBox,
        toId
          ? cardWorldBox(layout, toId, fromPos, unit, destRect)
          : {
              x: 0,
              y: fromBox.height + 78,
              width: destRect.width,
              height: destRect.height,
            }
      );
      placeBox(destClone, toBox);
      destClone.style.opacity = "0";
      sourceClone.style.opacity = "1";

      const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      svg.setAttribute("class", "leap-edges");
      const route = document.createElementNS("http://www.w3.org/2000/svg", "path");
      route.setAttribute("d", edgeBetween(fromBox, toBox));
      route.setAttribute("class", "is-route");
      svg.appendChild(route);
      svg.style.opacity = "0";

      const destChrome = document.createElement("div");
      destChrome.className = "leap-chrome";
      destChrome.style.opacity = "0";
      fillChrome(destChrome, currentChromePieces());
      els.stepTransition.appendChild(destChrome);

      const viewW = window.innerWidth;
      const viewH = window.innerHeight;
      const airPad = 36;
      const airBox = expandRect(unionBox(fromBox, toBox), 28);
      const airToCam = cameraFitRect(expandRect(toBox, 72), viewW, viewH, airPad);
      const airBothCam = cameraFitRect(airBox, viewW, viewH, airPad);
      const endCam = cameraMatchingRect(toBox, destRect);
      const duration = 860;

      fadeChrome(els.leapChrome, 1, 0, 120).then(function () {
        sourceClone.remove();
        placeBox(sourceClone, fromBox);
        els.leapWorld.appendChild(svg);
        Object.keys(layout.positions).forEach(function (nodeId) {
          if (nodeId === fromId || nodeId === toId) return;
          const box = neighborBox(layout, nodeId, fromPos, unit, neighborSize);
          if (!box) return;
          const neighbor = makeNeighbor(process, nodeId);
          neighbor.style.opacity = "0";
          placeBox(neighbor, box);
          els.leapWorld.appendChild(neighbor);
        });
        els.leapWorld.appendChild(sourceClone);
        els.leapWorld.appendChild(destClone);
        applyLeapCamera(startCam);

        const started = performance.now();
        let screenFinish = null;
        frame(started);

        function frame(now) {
          const t = Math.min(1, (now - started) / duration);
          const alt = leapAltitude(t);
          const travel = leapTravel(t);
          const land = t < 0.58 ? 0 : easeInOutCubic((t - 0.58) / 0.42);

          if (!screenFinish && land >= 0.78) {
            const current = destClone.getBoundingClientRect();
            screenFinish = {
              from: {
                left: current.left,
                top: current.top,
                width: current.width,
                height: current.height,
              },
              started: now,
            };
            destClone.style.opacity = "1";
            els.stepTransition.appendChild(destClone);
            els.leapWorld.style.visibility = "hidden";
          }

          if (screenFinish) {
            const target = readRect(destCard);
            const u = Math.min(1, (now - screenFinish.started) / 150);
            const screenRect = lerpRect(screenFinish.from, target, easeOutCubic(u));
            if (u < 1) placeScaledCard(destClone, target, screenRect);
            else placeScreenCard(destClone, target);
            els.leapChrome.style.opacity = "0";
            destChrome.style.opacity = "0";
            if (u < 1) {
              window.requestAnimationFrame(frame);
              return;
            }
            fadeChrome(destChrome, 0, 1, 120).then(function () {
              destChrome.remove();
              clearLeap();
              resolve();
            });
            return;
          }

          const airCam = lerpCamera(airBothCam, airToCam, travel);
          const groundCam = lerpCamera(startCam, endCam, travel);
          applyLeapCamera(lerpCamera(groundCam, airCam, alt));

          const reveal = Math.max(0, (alt - 0.52) / 0.36);
          const leave = land <= 0 ? 1 : Math.max(0, 1 - land / 0.26);
          sourceClone.style.opacity = String(leave);
          destClone.style.opacity = land > 0 ? "1" : String(Math.min(1, reveal));
          els.leapWorld.querySelectorAll(".leap-node, .leap-edges").forEach(function (el) {
            el.style.opacity = String(Math.min(1, reveal) * leave);
          });
          els.leapChrome.style.opacity = "0";
          destChrome.style.opacity = "0";

          if (t < 1) {
            window.requestAnimationFrame(frame);
            return;
          }

          const landedRect = readRect(destCard);
          destClone.style.opacity = "1";
          placeScreenCard(destClone, landedRect);
          els.stepTransition.appendChild(destClone);
          els.leapWorld.style.visibility = "hidden";
          fadeChrome(destChrome, 0, 1, 120).then(function () {
            destChrome.remove();
            clearLeap();
            resolve();
          });
        }

        window.requestAnimationFrame(frame);
      });
    });
  }

  function navigateWithTransition(fromId, toId, applyChange) {
    if (transitioning) return;
    if (prefersReducedMotion()) {
      applyChange();
      render();
      return;
    }
    transitioning = true;
    const process = activeProcess();
    const play =
      process && fromId && process.nodes[fromId]
        ? playLeapTransition(process, fromId, toId, applyChange)
        : playCardLeap(applyChange);
    play.then(function () {
      transitioning = false;
    });
  }

  function goToHistory(index) {
    const process = activeProcess();
    if (!process) return;
    const fromId = currentStepNodeId();
    let toId = process.startNodeId;
    let ended = false;
    if (index > 0) {
      const step = session.history[index - 1];
      const optionNode = process.nodes[step.nodeId];
      const option =
        optionNode &&
        optionNode.options.find(function (item) {
          return item.id === step.optionId;
        });
      if (!option || !option.targetNodeId || !process.nodes[option.targetNodeId]) {
        toId = null;
        ended = true;
      } else {
        toId = option.targetNodeId;
      }
    }
    navigateWithTransition(fromId, ended ? null : toId, function () {
      if (index <= 0) {
        session = createSession(process);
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
    });
  }

  function goBack() {
    const process = activeProcess();
    if (!process) return;
    const parentId = parentNodeId(process);
    if (!parentId) return;
    const fromId = currentStepNodeId();
    navigateWithTransition(fromId, parentId, function () {
      if (session.history.length) {
        session.history = session.history.slice(0, -1);
      }
      session.currentNodeId = parentId;
      session.ended = false;
      session.endLabel = "";
    });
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
          navigateWithTransition(null, process.startNodeId, function () {
            session = createSession(process);
          });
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
      '<textarea class="card-description" id="card-description" placeholder="Step description...">' +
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
    const fromId = node.id;
    const toId =
      option.targetNodeId && process.nodes[option.targetNodeId] ? option.targetNodeId : null;
    navigateWithTransition(fromId, toId, function () {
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
    });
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
      resetPageZoom();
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
      renderBack(process);
      renderCard(process);
    } else {
      renderTree(process);
    }
  }

  function renderBack(process) {
    const canBack = Boolean(parentNodeId(process));
    els.cardToolbar.hidden = !canBack;
    els.cardBackBtn.disabled = !canBack;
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

  els.cardBackBtn.addEventListener("click", function () {
    goBack();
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

  function showBoot() {
    els.bootScreen.hidden = false;
    els.authScreen.hidden = true;
    els.app.hidden = true;
  }

  function showAuth() {
    els.bootScreen.hidden = true;
    els.app.hidden = true;
    els.authScreen.hidden = false;
  }

  function showApp() {
    els.bootScreen.hidden = true;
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
      showBoot();
      await enterApp();
    } catch (err) {
      showAuth();
      setAuthError(els.authCodeError, (err && err.message) || "That code is not valid.");
    }
    els.authCodeSubmit.disabled = false;
  });

  document.getElementById("auth-back-btn").addEventListener("click", function () {
    showEmailStep();
  });

  async function boot() {
    showBoot();
    if (!auth.apiBase()) {
      showAuth();
      showMissingConfig();
      return;
    }
    const existing = auth.readSession();
    if (!existing) {
      showAuth();
      showEmailStep();
      return;
    }
    try {
      await auth.session();
      await enterApp();
    } catch (err) {
      auth.clearSession();
      showAuth();
      showEmailStep();
    }
  }

  boot();
})();
