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
  const VIEWPORT_CONTENT = "width=device-width, initial-scale=1, maximum-scale=1";
  const PINCH_TREE_COMMIT = 0.62;
  const PINCH_CARD_COMMIT = 0.98;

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
    treeStepMenu: document.getElementById("tree-step-menu"),
    treeDuplicateBtn: document.getElementById("tree-duplicate-btn"),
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
    pinchZoom: document.getElementById("pinch-zoom"),
    pinchChrome: document.getElementById("pinch-chrome"),
    pinchWorld: document.getElementById("pinch-world"),
    pinchCardLayer: document.getElementById("pinch-card-layer"),
    viewport: document.querySelector('meta[name="viewport"]'),
  };

  let treeCamera = null;
  let pinch = null;
  let pinchOrigin = null;
  let pinchAnim = 0;
  let wheelZoom = null;
  let treePan = null;
  let suppressTreeClick = false;
  let treeMenuNodeId = null;
  let treePlace = null;
  let treePress = null;
  const TREE_LONG_PRESS_MS = 480;
  const TREE_DROP_PX = 46;
  const WHEEL_IDLE_MS = 320;
  const WHEEL_ZOOM_SENSITIVITY = 0.0028;
  const WHEEL_PINCH_SENSITIVITY = 0.01;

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

  window.DTFlushSave = function () {
    clearTimeout(saveTimer);
    if (!auth.readSession()) return Promise.resolve();
    return flushSave();
  };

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
    return node ? node.title || "Title" : "Missing step";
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

  function leapProgress(t) {
    return easeInOutCubic(Math.min(1, Math.max(0, t)));
  }

  function leapAltitude(t) {
    return Math.sin(Math.PI * leapProgress(t));
  }

  function leapTravel(t) {
    return 0.5 - 0.5 * Math.cos(Math.PI * leapProgress(t));
  }

  function leapShown(alt) {
    return Math.min(1, Math.max(0, alt));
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
    tree.applyNodeLook(el, node);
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
        applyChange();
        render();
        const destCard = els.cardStage.querySelector(".card");
        const destRect = destCard ? readRect(destCard) : sourceRect;
        const destClone = destCard ? cloneCard(destCard, destRect) : sourceClone;
        sourceClone.remove();
        els.leapWorld.innerHTML = "";
        placeScreenCard(sourceClone, sourceRect);
        placeScreenCard(destClone, destRect);
        destClone.style.opacity = "0";
        els.leapWorld.appendChild(sourceClone);
        els.leapWorld.appendChild(destClone);
        fillChrome(els.leapChrome, currentChromePieces());
        els.leapChrome.style.opacity = "0";
        applyLeapCamera({ scale: 1, x: 0, y: 0 });

        const duration = 720;
        const started = performance.now();

        function placeAirCard(clone, rect, alt) {
          const scale = lerp(1, 0.62, alt);
          clone.style.left = rect.left + (rect.width * (1 - scale)) / 2 + "px";
          clone.style.top = rect.top + (rect.height * (1 - scale)) / 2 - alt * 36 + "px";
          clone.style.width = rect.width + "px";
          clone.style.height = rect.height + "px";
          clone.style.transform = "scale(" + scale + ")";
          clone.style.transformOrigin = "top left";
        }

        function frame(now) {
          const t = Math.min(1, (now - started) / duration);
          const alt = leapAltitude(t);
          const shown = leapShown(alt);
          placeAirCard(sourceClone, sourceRect, alt);
          placeAirCard(destClone, destRect, alt);
          sourceClone.style.opacity = String(t < 0.5 ? 1 : shown);
          destClone.style.opacity = String(t < 0.5 ? shown : 1);
          if (t < 1) {
            window.requestAnimationFrame(frame);
            return;
          }
          const landedRect = destCard ? readRect(destCard) : destRect;
          placeScreenCard(destClone, landedRect);
          destClone.style.opacity = "1";
          els.stepTransition.appendChild(destClone);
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
      const airScale = Math.min(airBothCam.scale, airToCam.scale);
      const fromCenter = {
        x: fromBox.x + fromBox.width / 2,
        y: fromBox.y + fromBox.height / 2,
      };
      const toCenter = {
        x: toBox.x + toBox.width / 2,
        y: toBox.y + toBox.height / 2,
      };
      const fromScreen = {
        x: sourceRect.left + sourceRect.width / 2,
        y: sourceRect.top + sourceRect.height / 2,
      };
      const toScreen = {
        x: destRect.left + destRect.width / 2,
        y: destRect.top + destRect.height / 2,
      };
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
        frame(started);

        function frame(now) {
          const t = Math.min(1, (now - started) / duration);
          const travel = leapTravel(t);
          const alt = leapAltitude(t);
          const scale = lerp(1, airScale, alt);
          const focusX = lerp(fromCenter.x, toCenter.x, travel);
          const focusY = lerp(fromCenter.y, toCenter.y, travel);
          const screenX = lerp(fromScreen.x, toScreen.x, travel);
          const screenY = lerp(fromScreen.y, toScreen.y, travel);
          applyLeapCamera({
            scale: scale,
            x: screenX - focusX * scale,
            y: screenY - focusY * scale,
          });

          const shown = leapShown(alt);
          sourceClone.style.opacity = String(t < 0.5 ? 1 : shown);
          destClone.style.opacity = String(t < 0.5 ? shown : 1);
          els.leapWorld.querySelectorAll(".leap-node, .leap-edges").forEach(function (el) {
            el.style.opacity = String(shown);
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
      els.cardStage.innerHTML = '<div class="empty-state">This process has no start step.</div>';
      return;
    }

    els.cardStage.innerHTML =
      '<article class="card">' +
      '<textarea class="card-title" id="card-title" rows="1" maxlength="120" placeholder="Title" aria-label="Title">' +
      tree.escapeHtml(node.title) +
      "</textarea>" +
      '<div class="card-description-block">' +
      '<div class="card-description-view" id="card-description-view" tabindex="0" role="button" aria-label="Edit step description"></div>' +
      '<textarea class="card-description" id="card-description" placeholder="Step description..." hidden>' +
      tree.escapeHtml(node.description) +
      "</textarea>" +
      '<div class="card-description-tools">' +
      '<button type="button" class="quiet-btn desc-link-btn" id="desc-link-btn">Add link</button>' +
      "</div>" +
      '<div class="desc-link-editor" id="desc-link-editor" hidden>' +
      '<input id="desc-link-url" type="text" inputmode="url" placeholder="https://" aria-label="Link URL" />' +
      '<button type="button" class="quiet-btn" id="desc-link-save">Save</button>' +
      '<button type="button" class="quiet-btn" id="desc-link-remove" hidden>Remove</button>' +
      "</div>" +
      "</div>" +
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
      stepColorControls(node) +
      "</article>";

    const card = els.cardStage.querySelector(".card");
    tree.applyNodeLook(card, node);
    applyOptionLooks(process, node, card);
    bindStepColors(process, node, card);

    const titleInput = document.getElementById("card-title");
    const descriptionInput = document.getElementById("card-description");
    titleInput.addEventListener("input", function () {
      const cleaned = titleInput.value.replace(/[\r\n]+/g, " ");
      if (cleaned !== titleInput.value) titleInput.value = cleaned;
      node.title = titleInput.value;
      store.syncOptionFromTitle(process, node);
      store.touch(process);
      persist();
      renderPath(process);
      autosizeTitle(titleInput);
    });
    titleInput.addEventListener("keydown", function (event) {
      if (event.key !== "Enter") return;
      event.preventDefault();
      const descriptionView = document.getElementById("card-description-view");
      if (descriptionView) descriptionView.focus();
      else if (descriptionInput) descriptionInput.focus();
    });
    autosizeTitle(titleInput);
    descriptionInput.addEventListener("input", function () {
      node.description = descriptionInput.value;
      store.touch(process);
      persist();
    });
    autosize(descriptionInput);
    descriptionInput.addEventListener("input", function () {
      autosize(descriptionInput);
    });
    bindDescriptionLinks(process, node, descriptionInput);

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

  function destinationNode(process, option) {
    if (!process || !option || !option.targetNodeId) return null;
    return process.nodes[option.targetNodeId] || null;
  }

  function applyOptionLooks(process, node, card) {
    if (!process || !node || !card) return;
    node.options.forEach(function (option) {
      const row = card.querySelector('[data-option-row="' + option.id + '"]');
      if (!row) return;
      const dest = destinationNode(process, option);
      const body = row.querySelector(".option-body");
      const go = row.querySelector(".option-go");
      tree.applyNodeLook(body, dest);
      tree.applyNodeLook(go, dest);
    });
  }

  function colorSwatchHex(palette, value, fallback) {
    const match = palette.find(function (color) {
      return color.value === value;
    });
    return (match && match.hex) || fallback;
  }

  function stepColorControls(node) {
    const border = store.normalizeBorderColor(node.borderColor);
    const background = store.normalizeBackgroundColor(node.backgroundColor);
    return (
      '<div class="step-colors">' +
      '<div class="step-color-row">' +
      colorChip("border", "Border", colorSwatchHex(store.BORDER_COLORS, border, "#1c1c1c"), !border) +
      colorChip(
        "background",
        "Background",
        colorSwatchHex(store.BACKGROUND_COLORS, background, "#ffffff"),
        !background
      ) +
      "</div>" +
      colorPalette("border", store.BORDER_COLORS, border) +
      colorPalette("background", store.BACKGROUND_COLORS, background) +
      "</div>"
    );
  }

  function colorChip(kind, label, hex, isDefault) {
    return (
      '<button type="button" class="color-chip" data-color-kind="' +
      kind +
      '" aria-expanded="false" aria-label="' +
      label +
      ' color">' +
      '<span class="color-chip-swatch' +
      (isDefault ? " is-default" : "") +
      '" style="background:' +
      hex +
      '"></span>' +
      label +
      "</button>"
    );
  }

  function colorPalette(kind, palette, current) {
    return (
      '<div class="color-palette" data-color-palette="' +
      kind +
      '" hidden>' +
      palette
        .map(function (color) {
          const selected = color.value === current;
          return (
            '<button type="button" class="color-swatch' +
            (selected ? " is-current" : "") +
            (color.value ? "" : " is-default") +
            '" data-pick-color="' +
            kind +
            '" data-color-value="' +
            tree.escapeHtml(color.value || "") +
            '" style="background:' +
            color.hex +
            '" aria-label="' +
            tree.escapeHtml(color.label) +
            '" title="' +
            tree.escapeHtml(color.label) +
            '"></button>'
          );
        })
        .join("") +
      "</div>"
    );
  }

  function bindStepColors(process, node, card) {
    if (!card) return;
    const root = card.querySelector(".step-colors");
    if (!root) return;

    function closePalettes() {
      root.querySelectorAll("[data-color-palette]").forEach(function (palette) {
        palette.hidden = true;
      });
      root.querySelectorAll("[data-color-kind]").forEach(function (chip) {
        chip.setAttribute("aria-expanded", "false");
      });
    }

    function refreshChips() {
      const border = store.normalizeBorderColor(node.borderColor);
      const background = store.normalizeBackgroundColor(node.backgroundColor);
      const borderChip = root.querySelector('[data-color-kind="border"] .color-chip-swatch');
      const backgroundChip = root.querySelector('[data-color-kind="background"] .color-chip-swatch');
      if (borderChip) {
        borderChip.style.background = colorSwatchHex(store.BORDER_COLORS, border, "#1c1c1c");
        borderChip.classList.toggle("is-default", !border);
      }
      if (backgroundChip) {
        backgroundChip.style.background = colorSwatchHex(store.BACKGROUND_COLORS, background, "#ffffff");
        backgroundChip.classList.toggle("is-default", !background);
      }
      root.querySelectorAll("[data-pick-color]").forEach(function (swatch) {
        const kind = swatch.getAttribute("data-pick-color");
        const value = swatch.getAttribute("data-color-value") || null;
        const current = kind === "border" ? border : background;
        swatch.classList.toggle("is-current", (value || null) === current);
      });
    }

    root.querySelectorAll("[data-color-kind]").forEach(function (chip) {
      chip.addEventListener("click", function () {
        const kind = chip.getAttribute("data-color-kind");
        const palette = root.querySelector('[data-color-palette="' + kind + '"]');
        const open = palette && palette.hidden;
        closePalettes();
        if (palette && open) {
          palette.hidden = false;
          chip.setAttribute("aria-expanded", "true");
        }
      });
    });

    root.querySelectorAll("[data-pick-color]").forEach(function (swatch) {
      swatch.addEventListener("click", function () {
        const kind = swatch.getAttribute("data-pick-color");
        const value = swatch.getAttribute("data-color-value") || null;
        if (kind === "border") node.borderColor = store.normalizeBorderColor(value);
        else node.backgroundColor = store.normalizeBackgroundColor(value);
        tree.applyNodeLook(card, node);
        store.touch(process);
        persist();
        refreshChips();
        closePalettes();
      });
    });
  }

  function safeDescriptionHref(raw) {
    let value = String(raw || "").trim();
    if (!value || /[\s<>"']/.test(value)) return null;
    if (/^www\./i.test(value)) value = "https://" + value;
    if (/^https?:\/\//i.test(value) || /^mailto:/i.test(value) || /^tel:/i.test(value)) return value;
    return null;
  }

  function trimUrlMatch(value) {
    return String(value || "").replace(/[),.;:!?]+$/g, "");
  }

  function parseDescription(text) {
    const source = String(text || "");
    const parts = [];
    const pattern = /\[([^\]]+)\]\(([^)\s]+)\)|(?:https?:\/\/|www\.)[^\s<]+/gi;
    let last = 0;
    let match;
    while ((match = pattern.exec(source))) {
      if (match.index > last) parts.push({ type: "text", text: source.slice(last, match.index) });
      if (match[1] != null) {
        const href = safeDescriptionHref(match[2]);
        if (href) parts.push({ type: "link", text: match[1], href: href, raw: match[0] });
        else parts.push({ type: "text", text: match[0] });
      } else {
        const raw = trimUrlMatch(match[0]);
        const href = safeDescriptionHref(raw);
        if (href) {
          parts.push({ type: "link", text: raw, href: href, raw: raw });
          if (raw.length < match[0].length) parts.push({ type: "text", text: match[0].slice(raw.length) });
        } else {
          parts.push({ type: "text", text: match[0] });
        }
      }
      last = match.index + match[0].length;
    }
    if (last < source.length) parts.push({ type: "text", text: source.slice(last) });
    return parts;
  }

  function renderDescriptionHtml(text) {
    const parts = parseDescription(text);
    if (!String(text || "").trim()) {
      return '<span class="card-description-placeholder">Step description...</span>';
    }
    return parts
      .map(function (part) {
        if (part.type !== "link") return tree.escapeHtml(part.text).replace(/\n/g, "<br>");
        return (
          '<a href="' +
          tree.escapeHtml(part.href) +
          '" target="_blank" rel="noopener noreferrer">' +
          tree.escapeHtml(part.text) +
          "</a>"
        );
      })
      .join("");
  }

  function findMarkdownLinkAt(text, index) {
    const pattern = /\[([^\]]+)\]\(([^)\s]+)\)/g;
    let match;
    while ((match = pattern.exec(String(text || "")))) {
      const start = match.index;
      const end = start + match[0].length;
      if (index >= start && index <= end) {
        return { start: start, end: end, label: match[1], href: match[2], raw: match[0] };
      }
    }
    return null;
  }

  function bindDescriptionLinks(process, node, descriptionInput) {
    const view = document.getElementById("card-description-view");
    const linkBtn = document.getElementById("desc-link-btn");
    const editor = document.getElementById("desc-link-editor");
    const urlInput = document.getElementById("desc-link-url");
    const saveBtn = document.getElementById("desc-link-save");
    const removeBtn = document.getElementById("desc-link-remove");
    if (!view || !linkBtn || !editor || !urlInput || !saveBtn || !removeBtn) return;

    let editingLink = null;

    function showView() {
      view.innerHTML = renderDescriptionHtml(node.description);
      view.hidden = false;
      descriptionInput.hidden = true;
    }

    function showEdit() {
      descriptionInput.hidden = false;
      view.hidden = true;
      autosize(descriptionInput);
      descriptionInput.focus();
    }

    function closeEditor() {
      editor.hidden = true;
      editingLink = null;
      removeBtn.hidden = true;
      urlInput.value = "";
    }

    function openEditor(link) {
      editingLink = link || null;
      editor.hidden = false;
      urlInput.value = link && link.href ? link.href : "";
      removeBtn.hidden = !link;
      urlInput.focus();
      urlInput.select();
    }

    function currentLinkTarget() {
      const value = descriptionInput.value;
      const start = descriptionInput.selectionStart;
      const end = descriptionInput.selectionEnd;
      const existing = findMarkdownLinkAt(value, start) || (end !== start ? findMarkdownLinkAt(value, end) : null);
      if (existing) return existing;
      return { start: start, end: end, label: value.slice(start, end), href: "", raw: "" };
    }

    showView();

    view.addEventListener("click", function (event) {
      if (event.target.closest("a")) return;
      showEdit();
    });
    view.addEventListener("keydown", function (event) {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        showEdit();
      }
    });
    descriptionInput.addEventListener("blur", function () {
      window.setTimeout(function () {
        if (editor.contains(document.activeElement) || document.activeElement === linkBtn) return;
        node.description = descriptionInput.value;
        showView();
      }, 0);
    });
    linkBtn.addEventListener("mousedown", function (event) {
      event.preventDefault();
    });
    linkBtn.addEventListener("click", function () {
      if (descriptionInput.hidden) showEdit();
      const target = currentLinkTarget();
      openEditor(target.raw ? target : null);
    });
    saveBtn.addEventListener("click", function () {
      const href = safeDescriptionHref(urlInput.value);
      if (!href) {
        toast("Use an http, https, mailto, or tel link");
        return;
      }
      if (descriptionInput.hidden) showEdit();
      const target = editingLink && editingLink.raw ? editingLink : currentLinkTarget();
      const value = descriptionInput.value;
      const label = (target.label || "").trim() || href;
      const insert = "[" + label.replace(/[\[\]]/g, "") + "](" + href + ")";
      descriptionInput.value = value.slice(0, target.start) + insert + value.slice(target.end);
      node.description = descriptionInput.value;
      store.touch(process);
      persist();
      autosize(descriptionInput);
      closeEditor();
      showView();
    });
    removeBtn.addEventListener("click", function () {
      if (!editingLink || !editingLink.raw) return;
      const value = descriptionInput.hidden ? node.description : descriptionInput.value;
      descriptionInput.value = value.slice(0, editingLink.start) + editingLink.label + value.slice(editingLink.end);
      node.description = descriptionInput.value;
      store.touch(process);
      persist();
      closeEditor();
      showView();
    });
  }

  function autosize(textarea) {
    textarea.style.height = "auto";
    textarea.style.height = Math.max(72, textarea.scrollHeight) + "px";
  }

  function autosizeTitle(textarea) {
    if (!textarea) return;
    textarea.style.height = "auto";
    textarea.style.height = textarea.scrollHeight + "px";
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
          (item.id === store.linkDestinationId(process, option) ? ' class="is-current"' : "") +
          ">" +
          tree.escapeHtml(item.title || "Title") +
          (item.id === process.startNodeId ? " · start" : "") +
          (item.id === node.id ? " · this step" : "") +
          "</button>"
        );
      })
      .join("");
    openModal(
      "Where this option leads",
      '<div class="dest-list">' +
        '<button type="button" data-dest-new="1">A new step</button>' +
        buttons +
        '<button type="button" data-dest-end="1"' +
        (!option.targetNodeId ? ' class="is-current"' : "") +
        ">End the process</button>" +
        "</div>",
      [{ label: "Cancel", onClick: closeModal }]
    );

    els.modalBody.querySelectorAll("[data-dest-node]").forEach(function (button) {
      button.addEventListener("click", function () {
        store.linkOptionToNode(process, option, button.getAttribute("data-dest-node"));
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
      els.treeCanvas.innerHTML = '<div class="empty-state tree-empty">No steps yet</div>';
      return;
    }
    tree.render(els.treeCanvas, process, session.currentNodeId, function (nodeId) {
      resetPageZoom();
      treeCamera = null;
      session.currentNodeId = nodeId;
      session.ended = false;
      session.endLabel = "";
      session.history = [];
      setPage("cards");
    });
    if (treeCamera) applyTreeCamera(treeCamera);
    else fitTree();
  }

  function clearTreeCameraStyles() {
    if (!els.treeFit) return;
    els.treeFit.classList.remove("is-camera");
    els.treeFit.style.left = "";
    els.treeFit.style.top = "";
  }

  function applyTreeCamera(camera) {
    const canvas = els.treeCanvas;
    const fit = els.treeFit;
    const scroll = els.treeScroll;
    if (!canvas || !fit || !scroll || !camera) return;
    const width = canvas.offsetWidth || 1;
    const height = canvas.offsetHeight || 1;
    const scrollRect = scroll.getBoundingClientRect();
    canvas.style.transform = "scale(" + camera.scale + ")";
    fit.classList.add("is-camera");
    fit.style.width = Math.ceil(width * camera.scale) + "px";
    fit.style.height = Math.ceil(height * camera.scale) + "px";
    fit.style.left = camera.x - scrollRect.left + "px";
    fit.style.top = camera.y - scrollRect.top + "px";
  }

  function fitTree() {
    const canvas = els.treeCanvas;
    const fit = els.treeFit;
    const scroll = els.treeScroll;
    if (!canvas || !fit || !scroll || page !== "tree") return;
    if (treeCamera) {
      applyTreeCamera(treeCamera);
      return;
    }
    clearTreeCameraStyles();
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

  function setPage(next, keepTreeCamera) {
    page = next;
    closeTreeStepMenu();
    cancelTreePlace();
    if (next !== "tree" || !keepTreeCamera) {
      treeCamera = null;
      suppressTreeClick = false;
    }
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

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function touchDistance(a, b) {
    return Math.hypot(a.x - b.x, a.y - b.y);
  }

  function touchCenter(a, b) {
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  }

  function treeLayout(process) {
    return process ? tree.layoutProcess(process) : null;
  }

  function fittedTreeCamera(process) {
    const layout = treeLayout(process);
    if (!layout) return null;
    const topbar = document.querySelector(".topbar");
    const top = topbar ? topbar.getBoundingClientRect().bottom : 54;
    const mobile = window.innerWidth <= 640;
    const padX = mobile ? 8 : 16;
    const padTop = mobile ? 8 : 12;
    const padBottom = mobile ? 12 : 16;
    const availW = Math.max(window.innerWidth - 8, 1);
    const availH = Math.max(window.innerHeight - top - padTop - padBottom - 8, 1);
    const scale = Math.min(availW / layout.width, availH / layout.height, 1);
    return { scale: scale, x: padX, y: top + padTop };
  }

  function readTreeCamera() {
    if (treeCamera) return { scale: treeCamera.scale, x: treeCamera.x, y: treeCamera.y };
    const canvas = els.treeCanvas;
    const fit = els.treeFit;
    if (!canvas || !fit || page !== "tree") return fittedTreeCamera(activeProcess());
    const fitRect = fit.getBoundingClientRect();
    const transform = canvas.style.transform || "";
    const match = /scale\(([^)]+)\)/.exec(transform);
    const scale = match ? Number(match[1]) : 1;
    return { scale: scale || 1, x: fitRect.left, y: fitRect.top };
  }

  function cardCameraFor(process, nodeId, cardRect) {
    const layout = treeLayout(process);
    const pos = layout && layout.positions[nodeId];
    if (!pos || !cardRect) return null;
    const scale = cardRect.width / tree.NODE_W;
    return {
      scale: scale,
      x: cardRect.left + cardRect.width / 2 - (pos.x + tree.NODE_W / 2) * scale,
      y: cardRect.top + cardRect.height / 2 - (pos.y + tree.NODE_H / 2) * scale,
    };
  }

  function nodeScreenCenter(process, nodeId, camera) {
    const layout = treeLayout(process);
    const pos = layout && layout.positions[nodeId];
    if (!pos || !camera) return null;
    return {
      x: camera.x + (pos.x + tree.NODE_W / 2) * camera.scale,
      y: camera.y + (pos.y + tree.NODE_H / 2) * camera.scale,
    };
  }

  function nearestTreeNode(process, camera, point) {
    const layout = treeLayout(process);
    if (!layout || !camera || !point) return session.currentNodeId;
    let bestId = session.currentNodeId;
    let best = Infinity;
    Object.keys(layout.positions).forEach(function (id) {
      const center = nodeScreenCenter(process, id, camera);
      if (!center) return;
      const dist = Math.hypot(center.x - point.x, center.y - point.y);
      if (dist < best) {
        best = dist;
        bestId = id;
      }
    });
    return bestId;
  }

  function previewCardRect(nodeId, keepHistory) {
    const process = activeProcess();
    const previousSession = session;
    const previousPage = page;
    if (!keepHistory) {
      session = {
        processId: process.id,
        currentNodeId: nodeId,
        ended: false,
        endLabel: "",
        history: [],
      };
    }
    const cardsWereHidden = els.cardsPage.hidden;
    const treeWasHidden = els.treePage.hidden;
    els.cardsPage.hidden = false;
    els.treePage.hidden = true;
    renderPath(process);
    renderBack(process);
    renderCard(process);
    const card = els.cardStage.querySelector(".card");
    const rect = card ? readRect(card) : null;
    const clone = card && rect ? cloneCard(card, rect) : null;
    session = previousSession;
    page = previousPage;
    els.cardsPage.hidden = cardsWereHidden;
    els.treePage.hidden = treeWasHidden;
    if (previousPage === "cards") {
      renderPath(process);
      renderBack(process);
      renderCard(process);
    }
    return { rect: rect, clone: clone };
  }

  function pinchChromePieces() {
    return [document.querySelector(".topbar"), els.path, els.cardToolbar];
  }

  function setPinchChrome(opacity) {
    els.pinchChrome.style.opacity = String(opacity);
    const pieces = els.pinchChrome.querySelectorAll(".leap-chrome-piece");
    pieces.forEach(function (piece, index) {
      if (index === 0) piece.style.opacity = "1";
      else piece.style.opacity = String(opacity);
    });
    els.pinchChrome.style.opacity = "1";
  }

  function showPinchOverlay(process, focusId, cardClone) {
    els.pinchChrome.innerHTML = "";
    els.pinchWorld.innerHTML = "";
    els.pinchCardLayer.innerHTML = "";
    const cardsWereHidden = els.cardsPage.hidden;
    if (page === "tree") els.cardsPage.hidden = false;
    fillChrome(els.pinchChrome, pinchChromePieces());
    if (page === "tree") els.cardsPage.hidden = cardsWereHidden;
    const canvas = document.createElement("div");
    canvas.className = "pinch-canvas tree-canvas";
    els.pinchWorld.appendChild(canvas);
    els.pinchZoom.hidden = false;
    tree.render(canvas, process, focusId, function () {});
    canvas.querySelectorAll("marker").forEach(function (marker) {
      marker.id = "pinch-" + marker.id;
    });
    canvas.querySelectorAll("path[marker-end]").forEach(function (path) {
      const marker = path.getAttribute("marker-end") || "";
      path.setAttribute("marker-end", marker.replace("url(#", "url(#pinch-"));
    });
    if (cardClone) {
      cardClone.classList.add("leap-card");
      const title = cardClone.querySelector(".card-title");
      if (title) {
        const mirror = document.createElement("h3");
        mirror.className = "pinch-title";
        mirror.textContent = title.value || "Title";
        title.insertAdjacentElement("afterend", mirror);
      }
      els.pinchCardLayer.appendChild(cardClone);
    }
    els.app.classList.add("is-pinching");
  }

  function hidePinchOverlay() {
    els.pinchZoom.hidden = true;
    els.pinchChrome.innerHTML = "";
    els.pinchWorld.innerHTML = "";
    els.pinchCardLayer.innerHTML = "";
    els.app.classList.remove("is-pinching");
  }

  function smoothstep(t) {
    const x = clamp(t, 0, 1);
    return x * x * (3 - 2 * x);
  }

  function morphFromRatio(ratio) {
    return smoothstep((1 - ratio) / (1 - PINCH_TREE_COMMIT));
  }

  function lerpBox(from, to, t) {
    return {
      x: lerp(from.x, to.x, t),
      y: lerp(from.y, to.y, t),
      w: lerp(from.w, to.w, t),
      h: lerp(from.h, to.h, t),
    };
  }

  function nodeScreenBox(process, nodeId, camera) {
    const layout = treeLayout(process);
    const pos = layout && layout.positions[nodeId];
    if (!pos || !camera) return null;
    return {
      x: camera.x + pos.x * camera.scale,
      y: camera.y + pos.y * camera.scale,
      w: tree.NODE_W * camera.scale,
      h: tree.NODE_H * camera.scale,
    };
  }

  function pinchCardBox(process) {
    const center = nodeScreenCenter(process, pinch.focusId, pinch.camera);
    const ratio = pinch.camera.scale / pinch.cardCamera.scale;
    const blend = pinch.slotBlend;
    const width = pinch.cardRect.width * ratio;
    const height = pinch.cardRect.height * ratio;
    const slotX = pinch.cardRect.left + pinch.cardRect.width / 2;
    const slotY = pinch.cardRect.top + pinch.cardRect.height / 2;
    const cx = lerp(center.x, slotX, blend);
    const cy = lerp(center.y, slotY, blend);
    const drawW = lerp(width, pinch.cardRect.width, blend);
    const drawH = lerp(height, pinch.cardRect.height, blend);
    return { x: cx - drawW / 2, y: cy - drawH / 2, w: drawW, h: drawH };
  }

  function layoutBoxFromScreen(box, camera) {
    return {
      x: (box.x - camera.x) / camera.scale,
      y: (box.y - camera.y) / camera.scale,
      w: box.w / camera.scale,
      h: box.h / camera.scale,
    };
  }

  function paintPinchEdges(canvas, process, focusLayout) {
    const layout = treeLayout(process);
    if (!layout) return;
    canvas.querySelectorAll(".tree-svg path[data-from-id]").forEach(function (path) {
      const fromId = path.getAttribute("data-from-id");
      const toId = path.getAttribute("data-to-id");
      const fromPos = layout.positions[fromId];
      const toPos = layout.positions[toId];
      if (!fromPos || !toPos) return;
      const from = fromId === pinch.focusId ? focusLayout : { x: fromPos.x, y: fromPos.y, w: tree.NODE_W, h: tree.NODE_H };
      const to = toId === pinch.focusId ? focusLayout : { x: toPos.x, y: toPos.y, w: tree.NODE_W, h: tree.NODE_H };
      const loop = layout.ranks[toId] <= layout.ranks[fromId];
      path.setAttribute("d", tree.edgePath(from, to, loop));
      if (loop && tree.alignLoopDash) tree.alignLoopDash(path);
    });
  }

  function readCardFace(card) {
    const title = card.querySelector(".card-title");
    const desc =
      card.querySelector(".card-description-view:not([hidden])") || card.querySelector(".card-description");
    const style = getComputedStyle(card);
    const titleStyle = title ? getComputedStyle(title) : null;
    const descStyle = desc ? getComputedStyle(desc) : null;
    return {
      padTop: parseFloat(style.paddingTop) || 0,
      padRight: parseFloat(style.paddingRight) || 0,
      padBottom: parseFloat(style.paddingBottom) || 0,
      padLeft: parseFloat(style.paddingLeft) || 0,
      radius: parseFloat(style.borderRadius) || 0,
      border: parseFloat(style.borderTopWidth) || 1,
      titleSize: titleStyle ? parseFloat(titleStyle.fontSize) || 24 : 24,
      titleLine: titleStyle ? titleStyle.lineHeight : "1.25",
      titleMargin: titleStyle ? parseFloat(titleStyle.marginBottom) || 0 : 0,
      titleWidth: title ? title.clientWidth : 0,
      descMargin: descStyle ? parseFloat(descStyle.marginBottom) || 0 : 0,
      descHeight: desc ? desc.offsetHeight : 0,
    };
  }

  function paintFocusCard(card, focusBox, morph, node) {
    if (!pinch.cardFace) pinch.cardFace = readCardFace(card);
    const face = pinch.cardFace;
    const cardScale = pinch.cardCamera.scale;
    const scale = focusBox.w / pinch.cardRect.width;
    const layoutH = scale ? focusBox.h / scale : pinch.cardRect.height;
    const nodeFace = morph > 0.001;
    card.classList.toggle("is-node-face", nodeFace);
    card.style.left = focusBox.x + "px";
    card.style.top = focusBox.y + "px";
    card.style.width = pinch.cardRect.width + "px";
    card.style.height = layoutH + "px";
    card.style.transformOrigin = "0 0";
    card.style.transform = "scale(" + scale + ")";
    card.style.opacity = "1";
    const process = activeProcess();
    const focusNode = process && process.nodes[pinch.focusId];
    tree.applyNodeLook(card, focusNode);
    if (!nodeFace) {
      card.style.padding = "";
      card.style.borderRadius = "";
      card.style.borderWidth = "";
      const title = card.querySelector(".pinch-title");
      if (title) title.removeAttribute("style");
      card.querySelectorAll(".card-description, .card-description-view").forEach(function (desc) {
        desc.removeAttribute("style");
      });
      card.querySelectorAll(".option-body, .option-label, .option-list, .option-row, .option-go").forEach(function (el) {
        el.removeAttribute("style");
      });
      applyOptionLooks(process, focusNode, card);
      return;
    }
    const faceScale = pinch.cardRect.width / tree.NODE_W;
    const nodeTitle = node && node.querySelector("h3");
    let nodeTitleInset = 44;
    if (node && nodeTitle) {
      const nodeRect = node.getBoundingClientRect();
      const titleRect = nodeTitle.getBoundingClientRect();
      const nodeScale = nodeRect.width / Math.max(node.offsetWidth, 1);
      if (nodeScale) nodeTitleInset = (titleRect.top - nodeRect.top) / nodeScale;
    }
    const borderWidth = lerp(face.border, cardScale, morph);
    const nodePadTop = Math.max(0, nodeTitleInset * faceScale - borderWidth);
    const padTop = lerp(face.padTop, nodePadTop, morph);
    const padRight = lerp(face.padRight, 12 * cardScale, morph);
    const padBottom = lerp(face.padBottom, 12 * cardScale, morph);
    const padLeft = lerp(face.padLeft, 12 * cardScale, morph);
    card.style.padding = padTop + "px " + padRight + "px " + padBottom + "px " + padLeft + "px";
    card.style.borderRadius = lerp(face.radius, 14 * cardScale, morph) + "px";
    card.style.borderWidth = borderWidth + "px";
    const title = card.querySelector(".pinch-title");
    const nodeFont = nodeTitle ? parseFloat(getComputedStyle(nodeTitle).fontSize) || 15.68 : 15.68;
    const nodeTitleWidth = nodeTitle ? nodeTitle.clientWidth : 184;
    if (title) {
      if (!face.titleWidth) face.titleWidth = title.clientWidth || pinch.cardRect.width - face.padLeft - face.padRight;
      const cardLine = face.titleSize * 1.25;
      let nodeLinePx = nodeFont * 1.2;
      if (nodeTitle) {
        const probe = document.createElement("span");
        probe.textContent = "Ag";
        probe.style.cssText = "position:absolute;visibility:hidden;font:" + getComputedStyle(nodeTitle).font;
        nodeTitle.appendChild(probe);
        nodeLinePx = probe.getBoundingClientRect().height || nodeLinePx;
        probe.remove();
      }
      const nodeScaleNow = node ? node.getBoundingClientRect().width / Math.max(node.offsetWidth, 1) : 1;
      const nodeLineLayout = nodeScaleNow ? (nodeLinePx / nodeScaleNow) * faceScale : nodeFont * faceScale * 1.2;
      title.style.fontSize = lerp(face.titleSize, nodeFont * faceScale, morph) + "px";
      title.style.lineHeight = lerp(cardLine, nodeLineLayout, morph) + "px";
      title.style.margin = "0 0 " + lerp(face.titleMargin, 0, morph) + "px";
      title.style.padding = "0";
      title.style.fontWeight = "700";
      title.style.width = "100%";
      title.style.textAlign = morph < 0.22 ? "left" : "center";
    }
    const nodeStyle = node ? getComputedStyle(node) : null;
    if (nodeStyle && morph > 0.7) {
      card.style.borderColor = nodeStyle.borderTopColor;
      card.style.background = nodeStyle.backgroundColor;
    }
    const desc =
      card.querySelector(".card-description-view:not([hidden])") || card.querySelector(".card-description");
    card.querySelectorAll(".card-description-tools, .desc-link-editor").forEach(function (el) {
      el.hidden = true;
    });
    if (desc) {
      const descFade = 1 - smoothstep(morph / 0.42);
      desc.style.display = "block";
      desc.style.opacity = String(descFade);
      desc.style.height = face.descHeight * descFade + "px";
      desc.style.minHeight = "0px";
      desc.style.marginBottom = face.descMargin * descFade + "px";
      desc.style.overflow = "hidden";
    }
    const chromeFade = 1 - smoothstep(morph / 0.5);
    card.querySelectorAll(".option-link, .option-remove, .option-go, .add-option, .step-colors").forEach(function (el) {
      el.style.display = chromeFade < 0.02 ? "none" : "";
      el.style.opacity = String(chromeFade);
    });
    card.querySelectorAll(".option-row").forEach(function (row) {
      const optionId = row.getAttribute("data-option-row");
      const option = focusNode && focusNode.options.find(function (item) {
        return item.id === optionId;
      });
      const dest = destinationNode(process, option);
      const body = row.querySelector(".option-body");
      const go = row.querySelector(".option-go");
      tree.applyNodeLook(body, dest);
      tree.applyNodeLook(go, dest);
      if (body) {
        if (!(body.classList.contains("has-custom-border") && chromeFade >= 0.02)) {
          body.style.borderColor = "rgba(0,0,0," + 0.08 * chromeFade + ")";
        }
        if (chromeFade < 0.02) body.style.background = "transparent";
        body.style.padding = chromeFade < 0.5 ? "0px" : "";
      }
      if (go) {
        if (chromeFade < 0.02) {
          go.style.borderColor = "transparent";
          go.style.background = "transparent";
          go.style.boxShadow = "none";
        }
      }
    });
    const list = card.querySelector(".option-list");
    if (list) {
      list.style.marginTop = lerp(0, 8 * cardScale, morph) + "px";
      list.style.paddingLeft = lerp(0, 16 * cardScale, morph) + "px";
      list.style.gap = lerp(8, 0, morph) + "px";
    }
    const nodeItems = node ? Array.prototype.map.call(node.querySelectorAll("li"), function (item) {
      return item.textContent;
    }) : [];
    card.querySelectorAll(".option-label").forEach(function (el, index) {
      if (el.dataset.cardLabel == null) el.dataset.cardLabel = el.value;
      el.value = morph > 0.72 && nodeItems[index] ? nodeItems[index] : el.dataset.cardLabel;
      el.style.fontSize = lerp(16, 0.78 * 16 * cardScale, morph) + "px";
      el.style.lineHeight = morph > 0.48 ? "normal" : "";
      el.style.padding = morph > 0.48 ? "0px" : "";
      el.style.color = morph > 0.45 ? "var(--muted)" : "";
    });
    card.querySelectorAll(".option-row").forEach(function (el, index) {
      if (morph > 0.72 && nodeItems.length && index >= nodeItems.length) {
        el.style.display = "none";
        return;
      }
      if (morph > 0.48) {
        el.style.display = "list-item";
        el.style.listStyle = "disc";
        el.style.margin = "0";
      } else {
        el.style.display = "";
        el.style.listStyle = "";
        el.style.margin = "";
      }
    });
  }

  function paintPinch() {
    if (!pinch) return;
    const process = activeProcess();
    const canvas = els.pinchWorld.querySelector(".pinch-canvas");
    const card = els.pinchCardLayer.querySelector(".leap-card");
    if (!process || !canvas) return;
    const fit = pinch.fitCamera;
    const cardScale = pinch.cardCamera.scale;
    const scale = pinch.camera.scale;
    const ratio = scale / cardScale;
    const neighbor = ratio >= 0.94 ? 0 : clamp((0.94 - ratio) / 0.22, 0, 1);
    const morph = pinch.morph == null ? morphFromRatio(ratio) : pinch.morph;
    pinch.morph = morph;
    const cardBox = pinch.cardRect ? pinchCardBox(process) : null;
    const nodeBox = nodeScreenBox(process, pinch.focusId, pinch.camera);
    const focusBox = cardBox && nodeBox ? lerpBox(cardBox, nodeBox, morph) : nodeBox;
    const focusLayout = focusBox ? layoutBoxFromScreen(focusBox, pinch.camera) : null;
    const nodeLook = smoothstep((morph - 0.35) / 0.65);
    canvas.style.transform =
      "translate(" + pinch.camera.x + "px, " + pinch.camera.y + "px) scale(" + scale + ")";
    canvas.querySelectorAll(".tree-node").forEach(function (node) {
      const id = node.getAttribute("data-node-id");
      if (id === pinch.focusId) {
        node.style.opacity = "0";
        node.style.transform = "";
        return;
      }
      node.style.opacity = String(neighbor);
    });
    const badge = canvas.querySelector(".start-badge");
    if (badge && focusLayout && pinch.focusId === process.startNodeId) {
      const badgeW = badge.offsetWidth;
      const badgeH = badge.offsetHeight;
      badge.style.left = focusLayout.x + (focusLayout.w - badgeW) / 2 + "px";
      badge.style.top = focusLayout.y - badgeH - 14 + "px";
      badge.style.opacity = String(nodeLook);
    } else if (badge) {
      badge.style.opacity = String(neighbor);
    }
    canvas.querySelectorAll(".end-badge").forEach(function (endBadge) {
      const endId = endBadge.getAttribute("data-node-id");
      if (focusLayout && endId === pinch.focusId) {
        const endW = endBadge.offsetWidth;
        endBadge.style.left = focusLayout.x + (focusLayout.w - endW) / 2 + "px";
        endBadge.style.top = focusLayout.y + focusLayout.h + 14 + "px";
        endBadge.style.opacity = String(nodeLook);
        return;
      }
      endBadge.style.opacity = String(neighbor);
    });
    if (focusLayout) paintPinchEdges(canvas, process, focusLayout);
    const svg = canvas.querySelector(".tree-svg");
    if (svg) svg.style.opacity = String(neighbor);
    const focusNode = canvas.querySelector('.tree-node[data-node-id="' + pinch.focusId + '"]');
    if (card && pinch.cardRect && focusBox) paintFocusCard(card, focusBox, morph, focusNode);
    const chromeFade = 1 - smoothstep(morph / 0.45);
    setPinchChrome(chromeFade);
    const treeTab = els.pinchChrome.querySelector('[data-page="tree"]');
    const cardsTab = els.pinchChrome.querySelector('[data-page="cards"]');
    if (treeTab && cardsTab) {
      treeTab.style.opacity = String(0.45 + 0.55 * nodeLook);
      cardsTab.style.opacity = String(0.45 + 0.55 * (1 - nodeLook));
      treeTab.classList.toggle("is-active", nodeLook >= 0.5);
      cardsTab.classList.toggle("is-active", nodeLook < 0.5);
    }
    pinch.fitScale = fit.scale;
  }

  function cameraFromPinch(startCamera, startCenter, startDist, center, dist, minScale, maxScale) {
    const ratio = startDist > 0 ? dist / startDist : 1;
    const scale = clamp(startCamera.scale * ratio, minScale, maxScale);
    const worldX = (startCenter.x - startCamera.x) / startCamera.scale;
    const worldY = (startCenter.y - startCamera.y) / startCamera.scale;
    return {
      scale: scale,
      x: center.x - worldX * scale,
      y: center.y - worldY * scale,
    };
  }

  function slotBlendFor(scale, cardScale, zoomingIn) {
    if (!zoomingIn) return scale >= cardScale * 0.995 ? 1 : 0;
    const start = cardScale * 0.78;
    if (scale <= start) return 0;
    return clamp((scale - start) / (cardScale - start), 0, 1);
  }

  function blendedCamera(fingerCamera, cardCamera, blend) {
    if (!blend) return fingerCamera;
    return {
      scale: lerp(fingerCamera.scale, cardCamera.scale, blend),
      x: lerp(fingerCamera.x, cardCamera.x, blend),
      y: lerp(fingerCamera.y, cardCamera.y, blend),
    };
  }

  function beginPinch(center, dist) {
    if (pinch || transitioning || treePlace || !els.modalBackdrop.hidden || !els.app || els.app.hidden) return false;
    const process = activeProcess();
    if (!process || !processHasCreatedCards(process) || session.ended) return false;
    const fitCamera = fittedTreeCamera(process);
    if (!fitCamera) return false;
    els.app.classList.add("is-pinching");

    let focusId = session.currentNodeId;
    let cardRect = null;
    let cardClone = null;
    let startCamera = null;
    let keepHistory = true;

    if (page === "cards") {
      const card = els.cardStage.querySelector(".card");
      if (!card) return false;
      cardRect = readRect(card);
      cardClone = cloneCard(card, cardRect);
      startCamera = cardCameraFor(process, focusId, cardRect);
      pinchOrigin = {
        nodeId: focusId,
        history: session.history.slice(),
        ended: session.ended,
        endLabel: session.endLabel,
      };
    } else if (page === "tree") {
      startCamera = readTreeCamera();
      focusId = nearestTreeNode(process, startCamera, center);
      keepHistory = Boolean(pinchOrigin && pinchOrigin.nodeId === focusId);
      const preview = previewCardRect(focusId, keepHistory);
      cardRect = preview.rect;
      cardClone = preview.clone;
    } else {
      els.app.classList.remove("is-pinching");
      return false;
    }

    const cardCam = cardCameraFor(process, focusId, cardRect);
    if (!startCamera || !cardCam || !cardRect) {
      els.app.classList.remove("is-pinching");
      return false;
    }
    pinch = {
      focusId: focusId,
      keepHistory: keepHistory,
      cardRect: cardRect,
      cardCamera: cardCam,
      fitCamera: fitCamera,
      startCamera: startCamera,
      startCenter: center,
      startDist: dist,
      camera: startCamera,
      fingerCamera: startCamera,
      slotBlend: page === "cards" ? 1 : 0,
      morph: page === "cards" ? 0 : 1,
      fromPage: page,
      fromWheel: false,
      settling: false,
      fitScale: fitCamera.scale,
    };
    // A pinch must own the gesture. Tree pan keeps the pre-pinch camera and the
    // finger-down point, so leaving it active makes the next move jump the view.
    cancelTreePan();
    suppressTreeClick = true;
    showPinchOverlay(process, focusId, cardClone);
    paintPinch();
    return true;
  }

  function updatePinch(center, dist) {
    if (!pinch) return;
    const maxScale = pinch.cardCamera.scale;
    const minScale = Math.min(pinch.fitCamera.scale, pinch.startCamera.scale);
    const finger = cameraFromPinch(
      pinch.startCamera,
      pinch.startCenter,
      pinch.startDist,
      center,
      dist,
      minScale,
      maxScale
    );
    const zoomingIn = finger.scale > pinch.startCamera.scale + 0.001 || pinch.fromPage === "tree";
    const blend = slotBlendFor(finger.scale, maxScale, pinch.fromPage === "tree" || finger.scale >= pinch.startCamera.scale);
    pinch.fingerCamera = finger;
    pinch.slotBlend = pinch.fromPage === "cards" && finger.scale < pinch.startCamera.scale ? 0 : blend;
    if (pinch.fromPage === "cards" && finger.scale >= pinch.startCamera.scale * 0.995) pinch.slotBlend = 1;
    pinch.camera = blendedCamera(finger, pinch.cardCamera, pinch.slotBlend);
    pinch.morph = morphFromRatio(pinch.camera.scale / pinch.cardCamera.scale);
    paintPinch();
  }

  function landOnTree(camera) {
    stopWheelZoom();
    pinchAnim += 1;
    if (pinch) {
      pinch.morph = 1;
      pinch.settling = false;
      paintPinch();
    }
    treeCamera = { scale: camera.scale, x: camera.x, y: camera.y };
    setPage("tree", true);
    hidePinchOverlay();
    pinch = null;
  }

  function landOnCards() {
    stopWheelZoom();
    pinchAnim += 1;
    const process = activeProcess();
    if (pinch && pinch.keepHistory && pinchOrigin && pinchOrigin.nodeId === pinch.focusId) {
      session.currentNodeId = pinchOrigin.nodeId;
      session.history = pinchOrigin.history.slice();
      session.ended = pinchOrigin.ended;
      session.endLabel = pinchOrigin.endLabel;
    } else if (pinch) {
      session.currentNodeId = pinch.focusId;
      session.ended = false;
      session.endLabel = "";
      session.history = [];
    }
    treeCamera = null;
    setPage("cards");
    hidePinchOverlay();
    pinch = null;
    if (process) render();
  }

  function settlePinch(targetCamera, thenLand) {
    if (!pinch) return;
    const anim = ++pinchAnim;
    pinch.settling = true;
    if (prefersReducedMotion()) {
      pinch.camera = targetCamera;
      pinch.slotBlend = thenLand === "cards" ? 1 : 0;
      pinch.morph = thenLand === "cards" ? 0 : 1;
      paintPinch();
      if (thenLand === "cards") landOnCards();
      else landOnTree(targetCamera);
      return;
    }
    const from = {
      scale: pinch.camera.scale,
      x: pinch.camera.x,
      y: pinch.camera.y,
    };
    const fromBlend = pinch.slotBlend;
    const toBlend = thenLand === "cards" ? 1 : 0;
    const fromMorph = pinch.morph == null ? 0 : pinch.morph;
    const toMorph = thenLand === "cards" ? 0 : 1;
    const started = performance.now();
    const duration = 160;
    function frame(now) {
      if (!pinch || anim !== pinchAnim) return;
      const t = Math.min(1, (now - started) / duration);
      const eased = easeInOutCubic(t);
      pinch.camera = {
        scale: lerp(from.scale, targetCamera.scale, eased),
        x: lerp(from.x, targetCamera.x, eased),
        y: lerp(from.y, targetCamera.y, eased),
      };
      pinch.slotBlend = lerp(fromBlend, toBlend, eased);
      pinch.morph = lerp(fromMorph, toMorph, eased);
      paintPinch();
      if (t < 1) {
        window.requestAnimationFrame(frame);
        return;
      }
      if (thenLand === "cards") landOnCards();
      else landOnTree(targetCamera);
    }
    window.requestAnimationFrame(frame);
  }

  function finishPinch() {
    stopWheelZoom();
    if (!pinch) return;
    const cardScale = pinch.cardCamera.scale;
    const scale = pinch.fingerCamera.scale;
    if (pinch.fromPage === "cards") {
      if (scale >= cardScale * PINCH_TREE_COMMIT) {
        settlePinch(pinch.cardCamera, "cards");
        return;
      }
      landOnTree(pinch.fingerCamera);
      return;
    }
    if (scale >= cardScale * PINCH_CARD_COMMIT) {
      settlePinch(pinch.cardCamera, "cards");
      return;
    }
    if (pinch.slotBlend > 0.02 || scale > cardScale * 0.62) {
      settlePinch(pinch.fingerCamera, "tree");
      return;
    }
    landOnTree(pinch.fingerCamera);
  }

  function activeTouches(event) {
    return Array.prototype.map.call(event.touches, function (touch) {
      return { x: touch.clientX, y: touch.clientY, id: touch.identifier };
    });
  }

  function onTouchStart(event) {
    if (event.touches.length !== 2) return;
    cancelTreeLongPress();
    closeTreeStepMenu();
    const points = activeTouches(event);
    if (beginPinch(touchCenter(points[0], points[1]), touchDistance(points[0], points[1]))) {
      event.preventDefault();
    }
  }

  function onTouchMove(event) {
    if (!pinch || event.touches.length < 2) return;
    const points = activeTouches(event);
    updatePinch(touchCenter(points[0], points[1]), touchDistance(points[0], points[1]));
    event.preventDefault();
  }

  function onTouchEnd(event) {
    if (!pinch) return;
    if (event.touches.length >= 2) return;
    finishPinch();
  }

  function wheelDeltaPixels(event) {
    let dx = event.deltaX;
    let dy = event.deltaY;
    if (event.deltaMode === 1) {
      dx *= 16;
      dy *= 16;
    } else if (event.deltaMode === 2) {
      dx *= window.innerWidth;
      dy *= window.innerHeight;
    }
    return { dx: dx, dy: dy };
  }

  function elementCanScroll(el, dx, dy) {
    if (!el || el === document.body || el === document.documentElement) return false;
    const style = window.getComputedStyle(el);
    if (dy) {
      const overflowY = style.overflowY;
      const scrollableY = overflowY === "auto" || overflowY === "scroll" || overflowY === "overlay";
      if (scrollableY && el.scrollHeight > el.clientHeight + 1) {
        if (dy < 0 && el.scrollTop > 0) return true;
        if (dy > 0 && el.scrollTop + el.clientHeight < el.scrollHeight - 1) return true;
      }
    }
    if (dx) {
      const overflowX = style.overflowX;
      const scrollableX = overflowX === "auto" || overflowX === "scroll" || overflowX === "overlay";
      if (scrollableX && el.scrollWidth > el.clientWidth + 1) {
        if (dx < 0 && el.scrollLeft > 0) return true;
        if (dx > 0 && el.scrollLeft + el.clientWidth < el.scrollWidth - 1) return true;
      }
    }
    return false;
  }

  function wheelShouldStayNative(event, delta) {
    const target = event.target;
    if (
      target &&
      target.closest &&
      (target.closest(".menu-wrap") || target.closest(".modal-backdrop") || target.closest(".modal"))
    ) {
      return true;
    }
    let node = target && target.nodeType === 1 ? target : target && target.parentElement;
    while (node && node !== document.body) {
      if (elementCanScroll(node, delta.dx, delta.dy)) return true;
      node = node.parentElement;
    }
    return false;
  }

  function stopWheelZoom() {
    if (!wheelZoom) return;
    if (wheelZoom.raf) window.cancelAnimationFrame(wheelZoom.raf);
    if (wheelZoom.idle) clearTimeout(wheelZoom.idle);
    wheelZoom = null;
  }

  function applyPinchScaleAround(center, nextScale) {
    if (!pinch || !center) return;
    const maxScale = pinch.cardCamera.scale;
    const minScale = Math.min(pinch.fitCamera.scale, pinch.startCamera.scale);
    const scale = clamp(nextScale, minScale, maxScale);
    const from = pinch.fingerCamera || pinch.camera;
    if (!from || !from.scale) return;
    const worldX = (center.x - from.x) / from.scale;
    const worldY = (center.y - from.y) / from.scale;
    const finger = {
      scale: scale,
      x: center.x - worldX * scale,
      y: center.y - worldY * scale,
    };
    const blend = slotBlendFor(
      finger.scale,
      maxScale,
      pinch.fromPage === "tree" || finger.scale >= pinch.startCamera.scale
    );
    pinch.fingerCamera = finger;
    pinch.slotBlend = pinch.fromPage === "cards" && finger.scale < pinch.startCamera.scale ? 0 : blend;
    if (pinch.fromPage === "cards" && finger.scale >= pinch.startCamera.scale * 0.995) pinch.slotBlend = 1;
    pinch.camera = blendedCamera(finger, pinch.cardCamera, pinch.slotBlend);
    pinch.morph = morphFromRatio(pinch.camera.scale / pinch.cardCamera.scale);
    paintPinch();
  }

  function tickWheelZoom(now) {
    if (!wheelZoom || !pinch) {
      wheelZoom = null;
      return;
    }
    const dt = Math.min(34, Math.max(8, now - wheelZoom.lastFrame));
    wheelZoom.lastFrame = now;
    const current = pinch.fingerCamera.scale;
    const target = wheelZoom.targetScale;
    if (prefersReducedMotion() || Math.abs(target - current) < 0.0012) {
      applyPinchScaleAround(wheelZoom.center, target);
      wheelZoom.raf = 0;
      return;
    }
    const follow = 1 - Math.exp(-dt / 48);
    applyPinchScaleAround(wheelZoom.center, lerp(current, target, follow));
    wheelZoom.raf = window.requestAnimationFrame(tickWheelZoom);
  }

  function queueWheelFinish() {
    if (!wheelZoom) return;
    clearTimeout(wheelZoom.idle);
    wheelZoom.idle = setTimeout(finishWheelZoom, WHEEL_IDLE_MS);
  }

  function finishWheelZoom() {
    if (!wheelZoom) return;
    if (!pinch) {
      stopWheelZoom();
      return;
    }
    const current = pinch.fingerCamera.scale;
    if (wheelZoom.raf || Math.abs(current - wheelZoom.targetScale) > 0.002) {
      if (!wheelZoom.raf) {
        wheelZoom.lastFrame = performance.now();
        wheelZoom.raf = window.requestAnimationFrame(tickWheelZoom);
      }
      wheelZoom.idle = setTimeout(finishWheelZoom, 48);
      return;
    }
    applyPinchScaleAround(wheelZoom.center, wheelZoom.targetScale);
    stopWheelZoom();
    finishPinch();
  }

  function onWheel(event) {
    if (transitioning || treePlace || !els.app || els.app.hidden) return;
    const delta = wheelDeltaPixels(event);
    const pinchGesture = Boolean(event.ctrlKey);
    if (!pinchGesture && Math.abs(delta.dy) < 0.2) return;
    if (!pinchGesture && !els.menuPanel.hidden) return;
    if (!pinchGesture && wheelShouldStayNative(event, delta)) return;
    if (!pinchGesture && Math.abs(delta.dx) > Math.abs(delta.dy) * 1.35) return;

    event.preventDefault();
    if (!els.modalBackdrop.hidden) return;
    if (pinch && !pinch.fromWheel) return;

    const center = { x: event.clientX, y: event.clientY };
    if (pinch && pinch.settling) {
      pinchAnim += 1;
      pinch.settling = false;
      pinch.fingerCamera = {
        scale: pinch.camera.scale,
        x: pinch.camera.x,
        y: pinch.camera.y,
      };
    }
    if (!pinch) {
      if (!beginPinch(center, 100)) return;
      pinch.fromWheel = true;
    }

    const sensitivity = pinchGesture ? WHEEL_PINCH_SENSITIVITY : WHEEL_ZOOM_SENSITIVITY;
    const factor = Math.exp(-clamp(delta.dy, -140, 140) * sensitivity);
    if (!wheelZoom) {
      wheelZoom = {
        center: center,
        targetScale: pinch.fingerCamera.scale,
        raf: 0,
        idle: 0,
        lastFrame: performance.now(),
      };
    }
    wheelZoom.center = center;
    const maxScale = pinch.cardCamera.scale;
    const minScale = Math.min(pinch.fitCamera.scale, pinch.startCamera.scale);
    wheelZoom.targetScale = clamp(wheelZoom.targetScale * factor, minScale, maxScale);
    if (!wheelZoom.raf) {
      wheelZoom.lastFrame = performance.now();
      if (prefersReducedMotion()) applyPinchScaleAround(center, wheelZoom.targetScale);
      else wheelZoom.raf = window.requestAnimationFrame(tickWheelZoom);
    }
    queueWheelFinish();
  }

  function closeTreeStepMenu() {
    treeMenuNodeId = null;
    if (els.treeStepMenu) els.treeStepMenu.hidden = true;
  }

  function cancelTreeLongPress() {
    if (!treePress) return;
    clearTimeout(treePress.timer);
    treePress = null;
  }

  function startTreeLongPress(event) {
    cancelTreeLongPress();
    if (event.pointerType === "mouse") return;
    const node = event.target.closest(".tree-node");
    if (!node) return;
    const id = node.getAttribute("data-node-id");
    treePress = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      nodeId: id,
      timer: setTimeout(function () {
        treePress = null;
        cancelTreePan();
        suppressTreeClick = true;
        openTreeStepMenu(id, event.clientX, event.clientY);
      }, TREE_LONG_PRESS_MS),
    };
  }

  function openTreeStepMenu(nodeId, clientX, clientY) {
    if (!nodeId || !els.treeStepMenu) return;
    treeMenuNodeId = nodeId;
    els.treeStepMenu.hidden = false;
    const width = els.treeStepMenu.offsetWidth || 140;
    const height = els.treeStepMenu.offsetHeight || 44;
    const left = Math.min(clientX, window.innerWidth - width - 8);
    const top = Math.min(clientY, window.innerHeight - height - 8);
    els.treeStepMenu.style.left = Math.max(8, left) + "px";
    els.treeStepMenu.style.top = Math.max(8, top) + "px";
  }

  function onTreeContextMenu(event) {
    if (page !== "tree" || pinch || treePlace) return;
    const node = event.target.closest(".tree-node");
    if (!node) return;
    event.preventDefault();
    cancelTreePan();
    suppressTreeClick = true;
    openTreeStepMenu(node.getAttribute("data-node-id"), event.clientX, event.clientY);
  }

  function ghostNodeElement(copy) {
    const ghost = document.createElement("div");
    ghost.className = "tree-node tree-dup-ghost";
    ghost.innerHTML =
      "<h3>" +
      tree.escapeHtml(copy.title || "Title") +
      "</h3>" +
      (copy.options.length
        ? "<ul>" +
          copy.options
            .slice(0, 3)
            .map(function (option) {
              return "<li>" + tree.escapeHtml(option.label || "Option") + " · end</li>";
            })
            .join("") +
          "</ul>"
        : "<p>No options yet</p>");
    tree.applyNodeLook(ghost, copy);
    return ghost;
  }

  function clearDropMarks() {
    els.treeCanvas.querySelectorAll(".is-drop-target").forEach(function (el) {
      el.classList.remove("is-drop-target");
    });
    const preview = els.treeCanvas.querySelector(".tree-dup-preview");
    if (preview) preview.remove();
  }

  function cancelTreePlace() {
    if (!treePlace) return;
    if (treePlace.ghost) treePlace.ghost.remove();
    clearDropMarks();
    treePlace = null;
    document.body.classList.remove("is-placing-step");
  }

  function canvasPoint(clientX, clientY) {
    const camera = readTreeCamera();
    if (!camera) return null;
    return {
      x: (clientX - camera.x) / camera.scale,
      y: (clientY - camera.y) / camera.scale,
      scale: camera.scale,
    };
  }

  function screenDistanceToPath(path, clientX, clientY) {
    const svg = path.ownerSVGElement;
    if (!svg || !svg.getScreenCTM) return Infinity;
    const ctm = svg.getScreenCTM();
    if (!ctm) return Infinity;
    const length = path.getTotalLength();
    let best = Infinity;
    const steps = Math.max(12, Math.ceil(length / 10));
    for (let i = 0; i <= steps; i += 1) {
      const point = path.getPointAtLength((length * i) / steps);
      const screenX = ctm.a * point.x + ctm.c * point.y + ctm.e;
      const screenY = ctm.b * point.x + ctm.d * point.y + ctm.f;
      const dist = Math.hypot(screenX - clientX, screenY - clientY);
      if (dist < best) best = dist;
    }
    return best;
  }

  function findDropTarget(clientX, clientY) {
    const process = activeProcess();
    if (!process) return null;
    let best = null;
    function consider(target, dist) {
      if (dist > TREE_DROP_PX) return;
      if (!best || dist < best.dist) best = { target: target, dist: dist };
    }

    const startBadge = els.treeCanvas.querySelector(".start-badge");
    const startNode = els.treeCanvas.querySelector('.tree-node[data-node-id="' + process.startNodeId + '"]');
    if (startBadge) {
      const rect = startBadge.getBoundingClientRect();
      consider({ type: "prepend" }, Math.hypot(clientX - (rect.left + rect.width / 2), clientY - (rect.top + rect.height / 2)));
    }
    if (startNode) {
      const rect = startNode.getBoundingClientRect();
      consider({ type: "prepend" }, Math.hypot(clientX - (rect.left + rect.width / 2), clientY - rect.top));
    }

    els.treeCanvas.querySelectorAll(".end-badge").forEach(function (badge) {
      const rect = badge.getBoundingClientRect();
      consider(
        { type: "append", nodeId: badge.getAttribute("data-node-id") },
        Math.hypot(clientX - (rect.left + rect.width / 2), clientY - (rect.top + rect.height / 2))
      );
    });
    Object.keys(process.nodes).forEach(function (id) {
      const node = process.nodes[id];
      if (!node || node.options.length) return;
      const el = els.treeCanvas.querySelector('.tree-node[data-node-id="' + id + '"]');
      if (!el) return;
      const rect = el.getBoundingClientRect();
      consider({ type: "append", nodeId: id }, Math.hypot(clientX - (rect.left + rect.width / 2), clientY - rect.bottom));
    });

    els.treeCanvas.querySelectorAll(".tree-svg path[data-from-id]").forEach(function (path) {
      const fromId = path.getAttribute("data-from-id");
      const toId = path.getAttribute("data-to-id");
      const from = process.nodes[fromId];
      if (!from) return;
      const option = from.options.find(function (item) {
        return item.targetNodeId === toId;
      });
      if (!option) return;
      consider(
        { type: "insert", fromId: fromId, optionId: option.id, toId: toId, path: path },
        screenDistanceToPath(path, clientX, clientY)
      );
    });
    return best ? best.target : null;
  }

  function paintDropPreview(target) {
    clearDropMarks();
    if (!target) return;
    const process = activeProcess();
    const layout = treeLayout(process);
    if (!layout) return;
    if (target.type === "prepend") {
      const start = els.treeCanvas.querySelector(".start-badge");
      const node = els.treeCanvas.querySelector('.tree-node[data-node-id="' + process.startNodeId + '"]');
      if (start) start.classList.add("is-drop-target");
      if (node) node.classList.add("is-drop-target");
    } else if (target.type === "append") {
      const node = els.treeCanvas.querySelector('.tree-node[data-node-id="' + target.nodeId + '"]');
      const badge = els.treeCanvas.querySelector('.end-badge[data-node-id="' + target.nodeId + '"]');
      if (node) node.classList.add("is-drop-target");
      if (badge) badge.classList.add("is-drop-target");
    } else if (target.type === "insert" && target.path) {
      target.path.classList.add("is-drop-target");
    }

    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("class", "tree-dup-preview");
    svg.setAttribute("viewBox", "0 0 " + layout.width + " " + layout.height);
    function addLine(fromId, toBox) {
      const from = layout.positions[fromId];
      if (!from || !toBox) return;
      const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
      path.setAttribute("d", tree.edgePath(from, toBox, false));
      svg.appendChild(path);
    }
    const ghostBox = treePlace && treePlace.canvasPoint
      ? {
          x: treePlace.canvasPoint.x - tree.NODE_W / 2,
          y: treePlace.canvasPoint.y - tree.NODE_H / 2,
          w: tree.NODE_W,
          h: tree.NODE_H,
        }
      : null;
    if (target.type === "insert") {
      addLine(target.fromId, ghostBox);
      const to = layout.positions[target.toId];
      if (ghostBox && to) {
        const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
        path.setAttribute("d", tree.edgePath(ghostBox, to, layout.ranks[target.toId] <= layout.ranks[target.fromId]));
        svg.appendChild(path);
      }
    } else if (target.type === "append") {
      addLine(target.nodeId, ghostBox);
    } else if (target.type === "prepend" && ghostBox) {
      const start = layout.positions[process.startNodeId];
      if (start) {
        const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
        path.setAttribute("d", tree.edgePath(ghostBox, start, false));
        svg.appendChild(path);
      }
    }
    els.treeCanvas.appendChild(svg);
  }

  function updateTreePlace(clientX, clientY) {
    if (!treePlace) return;
    treePlace.x = clientX;
    treePlace.y = clientY;
    treePlace.canvasPoint = canvasPoint(clientX, clientY);
    if (treePlace.ghost) {
      treePlace.ghost.style.left = clientX + "px";
      treePlace.ghost.style.top = clientY + "px";
    }
    treePlace.target = findDropTarget(clientX, clientY);
    paintDropPreview(treePlace.target);
  }

  function beginTreeDuplicate() {
    const process = activeProcess();
    const source = process && treeMenuNodeId ? process.nodes[treeMenuNodeId] : null;
    closeTreeStepMenu();
    if (!process || !source) return;
    cancelTreePlace();
    const copy = store.duplicateStepCopy(source);
    const ghost = ghostNodeElement(copy);
    document.body.appendChild(ghost);
    treePlace = {
      copy: copy,
      ghost: ghost,
      target: null,
      x: 0,
      y: 0,
      canvasPoint: null,
    };
    document.body.classList.add("is-placing-step");
    suppressTreeClick = true;
  }

  function finishTreePlace() {
    if (!treePlace) return;
    const process = activeProcess();
    const target = treePlace.target;
    const copy = treePlace.copy;
    cancelTreePlace();
    if (!process || !target) return;
    if (!store.placeDuplicate(process, copy, target)) return;
    persist();
    renderTree(process);
  }

  function onTreePlacePointerMove(event) {
    if (!treePlace) return;
    updateTreePlace(event.clientX, event.clientY);
  }

  function onTreePlacePointerUp(event) {
    if (!treePlace) return;
    updateTreePlace(event.clientX, event.clientY);
    finishTreePlace();
  }

  function cancelTreePan() {
    if (!treePan) {
      if (els.treeScroll) els.treeScroll.classList.remove("is-panning");
      return;
    }
    treePan = null;
    if (els.treeScroll) els.treeScroll.classList.remove("is-panning");
    window.removeEventListener("pointermove", onTreePointerMove);
    window.removeEventListener("pointerup", onTreePointerUp);
    window.removeEventListener("pointercancel", onTreePointerUp);
  }

  function onTreePointerDown(event) {
    if (page !== "tree" || pinch) return;
    if (treePlace) {
      if (event.pointerType === "mouse" && event.button !== 0) return;
      event.preventDefault();
      updateTreePlace(event.clientX, event.clientY);
      return;
    }
    if (event.pointerType === "mouse" && event.button !== 0) return;
    startTreeLongPress(event);
    // Extra fingers belong to pinch zoom, not pan. Taking over pan here stores
    // the camera from before the pinch and later applies the whole finger travel.
    if (treePan && event.pointerId !== treePan.id) return;
    if (treePan) cancelTreePan();
    suppressTreeClick = false;
    treePan = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      cameraX: treeCamera ? treeCamera.x : 0,
      cameraY: treeCamera ? treeCamera.y : 0,
      moved: false,
      hit: event.target.closest(".tree-node, .start-badge, .end-badge"),
    };
    window.addEventListener("pointermove", onTreePointerMove);
    window.addEventListener("pointerup", onTreePointerUp);
    window.addEventListener("pointercancel", onTreePointerUp);
  }

  function onTreePointerMove(event) {
    if (treePress && event.pointerId === treePress.id) {
      if (Math.hypot(event.clientX - treePress.x, event.clientY - treePress.y) > 8) cancelTreeLongPress();
    }
    if (pinch || !treePan || event.pointerId !== treePan.id) return;
    const dx = event.clientX - treePan.x;
    const dy = event.clientY - treePan.y;
    if (!treePan.moved && Math.hypot(dx, dy) < 6) return;
    if (!treePan.moved) {
      treePan.moved = true;
      els.treeScroll.classList.add("is-panning");
    }
    if (!treeCamera) return;
    treeCamera.x = treePan.cameraX + dx;
    treeCamera.y = treePan.cameraY + dy;
    applyTreeCamera(treeCamera);
  }

  function onTreePointerUp(event) {
    if (treeMenuNodeId) {
      suppressTreeClick = true;
      cancelTreeLongPress();
      if (treePan && event.pointerId === treePan.id) cancelTreePan();
      return;
    }
    if (!treePan || event.pointerId !== treePan.id) return;
    const hit = treePan.hit;
    const moved = treePan.moved;
    cancelTreePan();
    const openedMenu = Boolean(treeMenuNodeId);
    cancelTreeLongPress();
    if (openedMenu || suppressTreeClick) {
      suppressTreeClick = true;
      return;
    }
    if (moved) suppressTreeClick = true;
    else if (hit) {
      hit.click();
      suppressTreeClick = true;
    }
  }

  function onTreeClickCapture(event) {
    if (!suppressTreeClick) return;
    suppressTreeClick = false;
    event.preventDefault();
    event.stopPropagation();
  }

  document.addEventListener("touchstart", onTouchStart, { passive: false });
  document.addEventListener("touchmove", onTouchMove, { passive: false });
  document.addEventListener("touchend", onTouchEnd);
  document.addEventListener("touchcancel", onTouchEnd);
  document.addEventListener("gesturestart", function (event) {
    event.preventDefault();
  });
  window.addEventListener("wheel", onWheel, { passive: false });
  els.treeScroll.addEventListener("pointerdown", onTreePointerDown);
  els.treeScroll.addEventListener("click", onTreeClickCapture, true);
  els.treeScroll.addEventListener("contextmenu", onTreeContextMenu);
  els.treeDuplicateBtn.addEventListener("click", function (event) {
    event.stopPropagation();
    beginTreeDuplicate();
  });
  document.addEventListener("pointermove", onTreePlacePointerMove);
  document.addEventListener("pointerup", onTreePlacePointerUp);
  document.addEventListener("click", function (event) {
    if (!els.treeStepMenu.hidden && !event.target.closest("#tree-step-menu")) closeTreeStepMenu();
  });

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
      toast("A process needs at least one step");
      return;
    }
    closeMenu();
    confirmAction(
      "Delete step",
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
      closeTreeStepMenu();
      cancelTreePlace();
    }
  });

  window.addEventListener("resize", function () {
    if (page !== "tree") return;
    if (treeCamera) {
      const fitted = fittedTreeCamera(activeProcess());
      if (fitted && treeCamera.scale < fitted.scale) treeCamera.scale = fitted.scale;
      applyTreeCamera(treeCamera);
      return;
    }
    fitTree();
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
    remote.processes = remote.processes
      .map(function (process) {
        return store.normalizeProcess(process);
      })
      .filter(Boolean);
    if (!remote.processes.length) {
      remote = store.defaultState();
    }
    if (!remote.processes.some(function (process) { return process.id === remote.activeProcessId; })) {
      remote.activeProcessId = remote.processes[0].id;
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
