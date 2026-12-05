import { createDnaTransition } from './dna-transition.js';

'use strict';

(() => {
  const stage = document.querySelector('[data-circuit-stage]');
  const board = stage?.querySelector('[data-circuit-board]');
  const orb = stage?.querySelector('[data-circuit-orb]');
  const svg = stage?.querySelector('.circuit-path');
  const nodes = stage ? [...stage.querySelectorAll('.circuit-node[data-node]')] : [];
  const dnaRoot = document.querySelector('[data-dna-stage]');
  const concepts = stage ? [...nodes, ...(dnaRoot ? [dnaRoot] : [])] : [];
  const panels = stage ? [...stage.querySelectorAll('[data-panel]')] : [];
  const footerStatus = document.querySelector('[data-circuit-footer-status]');
  const footerCount = footerStatus?.querySelector('[data-circuit-footer-count]');

  if (!stage || !board || !orb || !nodes.length || !panels.length) return;

  const compactQuery = window.matchMedia('(max-width: 700px)');
  const tabletQuery = window.matchMedia('(max-width: 900px)');
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const dna = createDnaTransition(dnaRoot, { reducedMotion });
  let dnaVisible = false;
  const nodeMap = new Map(concepts.map(node => [node.dataset.node, node]));
  const orderedNodes = [...concepts].sort((a, b) => Number(a.dataset.order) - Number(b.dataset.order));

  let currentIndex = 0;
  let transition = null;
  let animationFrame = 0;
  let gestureActive = false;
  let gestureTriggered = false;
  let gestureEndTimer = 0;
  let revealTimer = 0;
  let revealIndex = -1;
  let touchStart = null;
  let lastWheelAdvanceAt = -Infinity;

  // Keep a hard trackpad flick from advancing through multiple concepts.
  // This roughly spans the camera move plus the staged h1/h2/paragraph reveal.
  const MIN_WHEEL_ADVANCE_INTERVAL_MS = reducedMotion ? 320 : 1800;

  const visual = {
    x: Number(orderedNodes[0].dataset.x || 50),
    y: Number(orderedNodes[0].dataset.y || 50),
    focus: 1,
    progress: 0,
    cardIndex: 0,
    cardOpacity: 1
  };

  for (const node of nodes) {
    node.style.setProperty('--node-x', `${Number(node.dataset.x || 50)}%`);
    node.style.setProperty('--node-y', `${Number(node.dataset.y || 50)}%`);
  }

  if (footerStatus) {
    footerStatus.removeAttribute('hidden');
    footerStatus.style.setProperty('--wheel-ready-duration', `${MIN_WHEEL_ADVANCE_INTERVAL_MS}ms`);
  }


  function nodeFromId(id) {
    return nodeMap.get(id) || null;
  }

  function orderedIndex(node) {
    const index = orderedNodes.indexOf(node);
    return index < 0 ? 0 : index;
  }

  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function easeInOut(t) {
    const x = clamp(t, 0, 1);
    return x < .5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2;
  }

  function easeOut(t) {
    const x = clamp(t, 0, 1);
    return 1 - Math.pow(1 - x, 3);
  }

  function overviewScale() {
    return 1;
  }

  function focusedScale() {
    if (compactQuery.matches) return 2.80;
    if (tabletQuery.matches) return 2.15;
    return 1.62;
  }

  function isDnaStage(index) {
    return orderedNodes[index]?.dataset.node === 'dna';
  }

  function targetFocus(index) {
    return index === 0 || isDnaStage(index) ? 0 : 1;
  }

  function updateDnaState(index) {
    const showDna = isDnaStage(index);

    stage.classList.toggle('is-dna-stage', showDna);
    document.body.classList.toggle('is-dna-stage', showDna);

    if (dnaRoot) {
      dnaRoot.setAttribute('aria-hidden', String(!showDna));
    }

    if (showDna === dnaVisible) return;
    dnaVisible = showDna;

    if (showDna) dna?.enter();
    else dna?.exit();
  }

  function updateNavigation(node) {
    const id = node?.dataset.node || 'hero';
    const projectIds = new Set(['algorithms', 'agentic-intelligence', 'scientific-data', 'verifiable-intelligence', 'computational-biology', 'systems-at-scale']);
    const target = projectIds.has(id) ? 'projects' : 'hero';

    for (const link of document.querySelectorAll('[data-concept-link]')) {
      if (link.dataset.conceptLink === target) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    }
  }

  function setCamera(xPercent, yPercent, focus) {
    const width = stage.clientWidth;
    const height = stage.clientHeight;
    const overview = overviewScale();
    const focused = focusedScale();
    const cameraFocus = clamp(focus, 0, 1);
    const scale = lerp(overview, focused, cameraFocus);

    const x = xPercent / 100 * width;
    const y = yPercent / 100 * height;
    const targetX = width * .5;
    const targetY = height * (compactQuery.matches ? .43 : .46);

    const overviewX = (width - width * overview) / 2;
    const overviewY = (height - height * overview) / 2;
    const focusedX = targetX - x * focused;
    const focusedY = targetY - y * focused;
    const translateX = lerp(overviewX, focusedX, cameraFocus);
    const translateY = lerp(overviewY, focusedY, cameraFocus);

    stage.style.setProperty('--camera-scale', scale.toFixed(4));
    stage.style.setProperty('--camera-x', `${translateX.toFixed(2)}px`);
    stage.style.setProperty('--camera-y', `${translateY.toFixed(2)}px`);
  }

  function setCardState(index, opacity) {
    const cardIndex = clamp(index, 0, orderedNodes.length - 1);
    const activeNode = orderedNodes[cardIndex];
    const activeId = activeNode.dataset.node;
    const cardOpacity = isDnaStage(cardIndex) ? 0 : clamp(opacity, 0, 1);

    visual.cardIndex = cardIndex;
    visual.cardOpacity = cardOpacity;
    stage.style.setProperty('--read-opacity', cardOpacity.toFixed(4));

    panels.forEach(panel => {
      const open = panel.dataset.panel === activeId;
      panel.classList.toggle('is-active', open);
      panel.setAttribute('aria-hidden', String(!open));
    });
  }

  function panelForIndex(index) {
    const node = orderedNodes[clamp(index, 0, orderedNodes.length - 1)];
    return panels.find(panel => panel.dataset.panel === node?.dataset.node) || null;
  }

  function prepareCardReveal(index) {
    if (revealTimer) {
      window.clearTimeout(revealTimer);
      revealTimer = 0;
      panelForIndex(revealIndex)?.classList.remove('is-revealing');
      panelForIndex(revealIndex)?.classList.add('is-revealed');
    }

    revealIndex = -1;
    const panel = panelForIndex(index);
    panel?.classList.remove('is-revealing', 'is-revealed');
  }

  function markCardRevealed(index) {
    const panel = panelForIndex(index);
    if (!panel) return;

    if (revealIndex === index) return;
    panel.classList.remove('is-revealing');
    panel.classList.add('is-revealed');
  }

  function startCardReveal(index) {
    const panel = panelForIndex(index);
    if (!panel) return;

    if (revealTimer) window.clearTimeout(revealTimer);

    revealIndex = index;
    panel.classList.remove('is-revealing', 'is-revealed');

    if (reducedMotion) {
      panel.classList.add('is-revealed');
      revealIndex = -1;
      updateFooterStatus();
      return;
    }

    // Force a fresh animation when revisiting a concept.
    void panel.offsetWidth;
    panel.classList.add('is-revealing');
    updateFooterStatus();

    revealTimer = window.setTimeout(() => {
      panel.classList.remove('is-revealing');
      panel.classList.add('is-revealed');
      revealTimer = 0;
      revealIndex = -1;
      updateFooterStatus();
    }, 1060);
  }

  function updateFooterStatus() {
    if (!footerStatus || !footerCount) return;
    footerCount.textContent = `${currentIndex + 1}/${orderedNodes.length}`;
  }

  function restartWheelReadyBar() {
    if (!footerStatus) return;
    footerStatus.style.setProperty('--wheel-ready-duration', `${MIN_WHEEL_ADVANCE_INTERVAL_MS}ms`);
    footerStatus.classList.remove('is-cooling');
    void footerStatus.offsetWidth;
    footerStatus.classList.add('is-cooling');
  }

  function applyVisualState() {
    orb.style.setProperty('--orb-x', `${visual.x.toFixed(3)}%`);
    orb.style.setProperty('--orb-y', `${visual.y.toFixed(3)}%`);
    setCamera(visual.x, visual.y, visual.focus);
    setCardState(visual.cardIndex, visual.cardOpacity);

    const activeNode = orderedNodes[visual.cardIndex];
    nodes.forEach(item => {
      const active = item === activeNode;
      const selected = item === orderedNodes[currentIndex];
      item.classList.toggle('is-active', active);
      item.classList.toggle('is-selected', selected);
      item.querySelector('.circuit-node__trigger')?.setAttribute('aria-expanded', String(active));
    });

    stage.classList.toggle('has-focus', targetFocus(visual.cardIndex) === 1);
    updateNavigation(activeNode);
    updateFooterStatus();
  }

  function renderIdle({ reveal = true } = {}) {
    const index = currentIndex;
    const selected = orderedNodes[currentIndex];

    visual.x = Number(selected.dataset.x || 50);
    visual.y = Number(selected.dataset.y || 50);
    visual.focus = targetFocus(currentIndex);
    visual.progress = currentIndex / (orderedNodes.length - 1);
    visual.cardIndex = index;
    visual.cardOpacity = isDnaStage(index) ? 0 : 1;
    applyVisualState();

    if (reveal) markCardRevealed(index);
  }

  function sampleTransition(now) {
    if (!transition) return false;

    const elapsed = now - transition.start;
    const t = clamp(elapsed / transition.duration, 0, 1);
    const destination = orderedNodes[transition.to];
    const travel = easeInOut(t);
    const destinationFocus = targetFocus(transition.to);
    const destinationProgress = transition.to / (orderedNodes.length - 1);

    visual.x = lerp(transition.fromX, Number(destination.dataset.x || 50), travel);
    visual.y = lerp(transition.fromY, Number(destination.dataset.y || 50), travel);
    visual.focus = lerp(transition.fromFocus, destinationFocus, easeOut(t));
    visual.progress = lerp(transition.fromProgress, destinationProgress, travel);

    const closeEnd = isDnaStage(transition.to) ? .34 : .26;
    const openStart = .64;

    if (t < openStart) {
      visual.cardIndex = transition.fromCardIndex;
      visual.cardOpacity = transition.fromCardOpacity
        * (1 - easeOut(clamp(t / closeEnd, 0, 1)));
    } else {
      visual.cardIndex = transition.to;
      visual.cardOpacity = easeOut(clamp((t - openStart) / (1 - openStart), 0, 1));
    }

    applyVisualState();

    if (t >= 1) {
      transition = null;
      animationFrame = 0;

      renderIdle({ reveal: false });
      startCardReveal(currentIndex);
      return false;
    }

    return true;
  }

  function renderTransition(now) {
    if (!sampleTransition(now)) return;
    animationFrame = window.requestAnimationFrame(renderTransition);
  }

  function startNodeTransition(target, { updateHistory = true } = {}) {
    prepareCardReveal(target);
    currentIndex = target;
    updateDnaState(target);

    transition = {
      to: target,
      fromX: visual.x,
      fromY: visual.y,
      fromFocus: visual.focus,
      fromProgress: visual.progress,
      fromCardIndex: visual.cardIndex,
      fromCardOpacity: visual.cardOpacity,
      start: performance.now(),
      duration: reducedMotion ? 100 : (compactQuery.matches ? 680 : 760)
    };

    if (currentIndex === 0) dna?.preload();
    if (updateHistory) writeUrl(orderedNodes[currentIndex]);

    if (animationFrame) window.cancelAnimationFrame(animationFrame);
    animationFrame = window.requestAnimationFrame(renderTransition);
    updateFooterStatus();
    return true;
  }

  function transitionTo(targetIndex, { updateHistory = true } = {}) {
    const target = clamp(targetIndex, 0, orderedNodes.length - 1);
    if (target === currentIndex) return false;

    // Capture the current visual state before retargeting.
    if (transition) sampleTransition(performance.now());
    return startNodeTransition(target, { updateHistory });
  }

  function moveAdjacent(direction) {
    const next = currentIndex + direction;
    const target = next >= orderedNodes.length ? 0 : Math.max(0, next);
    return transitionTo(target, { updateHistory: true });
  }

  function selectNode(node) {
    return transitionTo(orderedIndex(node), { updateHistory: true });
  }

	function writeUrl(node) {
	  const id = node?.dataset.node;
	  const basePath = window.location.pathname;
	  const url = !id || id === 'hero'
	    ? basePath
	    : `${basePath}?concept=${encodeURIComponent(id)}`;
	
	  window.history.replaceState({ concept: id || 'hero' }, '', url);
	}

  function markGestureActivity() {
    const isNewGesture = !gestureActive;

    if (isNewGesture) {
      gestureActive = true;
      gestureTriggered = false;
    }

    window.clearTimeout(gestureEndTimer);
    gestureEndTimer = window.setTimeout(() => {
      gestureActive = false;
      gestureTriggered = false;
      updateFooterStatus();
    }, 180);

    updateFooterStatus();
    return isNewGesture;
  }

  stage.addEventListener('wheel', event => {
    const delta = Math.abs(event.deltaY) >= Math.abs(event.deltaX) ? event.deltaY : event.deltaX;
    if (Math.abs(delta) < .5) return;

    event.preventDefault();
    markGestureActivity();

    if (gestureTriggered) return;

    // One gesture gets one attempt. If it arrives inside the minimum interval,
    // consume the gesture rather than allowing its momentum tail to fire later.
    gestureTriggered = true;

    const now = performance.now();
    const elapsed = now - lastWheelAdvanceAt;
    if (elapsed < MIN_WHEEL_ADVANCE_INTERVAL_MS) {
      updateFooterStatus();
      return;
    }

    if (moveAdjacent(delta > 0 ? 1 : -1)) {
      lastWheelAdvanceAt = now;
      restartWheelReadyBar();
      updateFooterStatus();
    }
  }, { passive: false });

  for (const node of nodes) {
    const trigger = node.querySelector('.circuit-node__trigger');
    if (!trigger) continue;

    trigger.addEventListener('click', event => {
      event.stopPropagation();
      selectNode(node);
      updateFooterStatus();
    });
  }

  stage.addEventListener('touchstart', event => {
    const touch = event.changedTouches[0];
    touchStart = { x: touch.clientX, y: touch.clientY };
  }, { passive: true });

  stage.addEventListener('touchend', event => {
    if (!touchStart) return;

    const touch = event.changedTouches[0];
    const dx = touch.clientX - touchStart.x;
    const dy = touch.clientY - touchStart.y;
    touchStart = null;

    if (Math.hypot(dx, dy) < 36) return;
    const dominant = Math.abs(dy) >= Math.abs(dx) ? dy : dx;
    moveAdjacent(dominant < 0 ? 1 : -1);
    updateFooterStatus();
  }, { passive: true });

  window.addEventListener('keydown', event => {
    if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;

    if (['ArrowRight', 'ArrowDown', 'PageDown', ' '].includes(event.key)) {
      event.preventDefault();
      moveAdjacent(1);
      updateFooterStatus();
    } else if (['ArrowLeft', 'ArrowUp', 'PageUp'].includes(event.key)) {
      event.preventDefault();
      moveAdjacent(-1);
      updateFooterStatus();
    } else if (event.key === 'Home') {
      event.preventDefault();
      transitionTo(0, { updateHistory: true });
      updateFooterStatus();
    } else if (event.key === 'End') {
      event.preventDefault();
      transitionTo(orderedNodes.length - 1, { updateHistory: true });
      updateFooterStatus();
    }
  });

  document.addEventListener('click', event => {
    const link = event.target.closest('[data-concept-link]');
    if (!link || window.location.pathname !== '/') return;

    const id = link.dataset.conceptLink;
    const target = id === 'projects' ? nodeFromId('algorithms') : nodeFromId(id);
    if (!target) return;

    event.preventDefault();
    selectNode(target);
    updateFooterStatus();
  });

  function restoreFromUrl() {
    if (animationFrame) {
      window.cancelAnimationFrame(animationFrame);
      animationFrame = 0;
    }

    transition = null;
    if (revealTimer) {
      window.clearTimeout(revealTimer);
      revealTimer = 0;
      revealIndex = -1;
    }

    const requested = new URLSearchParams(window.location.search).get('concept');
    const target = requested ? nodeFromId(requested) : nodeFromId('hero');
    currentIndex = orderedIndex(target || nodeFromId('hero') || orderedNodes[0]);

    if (currentIndex === 0) dna?.preload();
    updateDnaState(currentIndex);
    renderIdle();
  }

  window.addEventListener('popstate', restoreFromUrl);
  window.addEventListener('resize', () => {
    dna?.resize();

    if (transition) sampleTransition(performance.now());
    else renderIdle();
  });

  window.addEventListener('pagehide', event => {
    if (!event.persisted) dna?.destroy();
  });

  if (svg && !reducedMotion) {
    const selectors = [
      '#module-01 #C21 polyline:nth-of-type(2)',
      '#module-01 #C17 polyline:nth-of-type(5)',
      '#module-02 #C10 polyline:nth-of-type(2)',
      '#module-02 #C5 polyline:nth-of-type(3)',
      '#module-03 #C11 polyline:nth-of-type(1)',
      '#module-03 #C3 polyline:nth-of-type(2)',
      '#module-04 #C19 polyline:nth-of-type(3)',
      '#module-05 #C13 polyline:nth-of-type(2)'
    ];

    selectors.forEach((selector, index) => {
      const source = svg.querySelector(selector);
      if (!source || typeof source.getTotalLength !== 'function') return;

      const signal = source.cloneNode(false);
      signal.removeAttribute('id');
      signal.removeAttribute('style');
      signal.classList.add('signal-trace');
      signal.setAttribute('stroke-dashoffset', '0');
      source.parentNode.appendChild(signal);

      const length = signal.getTotalLength();
      const pulse = Math.max(10, Math.min(30, length * .16));
      const gap = Math.max(42, length - pulse);
      signal.style.strokeDasharray = `${pulse} ${gap}`;

      signal.animate(
        [
          { strokeDashoffset: '0', strokeOpacity: .18 },
          { strokeDashoffset: `${-length}px`, strokeOpacity: .96 }
        ],
        {
          duration: 6200 + index * 820,
          delay: index * -920,
          iterations: Infinity,
          easing: 'linear'
        }
      );
    });
  }

  restoreFromUrl();
})();
