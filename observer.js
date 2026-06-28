/**
 * Notion Visual Grid Enhancer — DOM Observer
 *
 * Wraps MutationObserver to detect media that Notion loads dynamically
 * (virtual scrolling, lazy loading, route changes).
 *
 * Debounces mutation callbacks to coalesce rapid DOM changes.
 */

// eslint-disable-next-line no-unused-vars
const NotionObserver = (() => {
  'use strict';

  // ---- Configuration ----

  /** Debounce delay (ms) for coalescing mutations */
  const DEBOUNCE_MS = 50;

  /** Nodes likely to contain Notion media URLs. */
  const VISUAL_NODE_SELECTOR =
    'img, [src], [srcset], [data-src], [style*="url(" i], ' +
    '[style*="/image/" i], [style*="notion-static" i], ' +
    '[style*="prod-files" i], [style*="s3" i]';

  // ---- State ----

  let observer = null;
  let debounceTimer = null;
  let pendingNodes = [];

  // ---- Internals ----

  /**
   * Flush the pending node queue through ImageEngine.processAll.
   */
  function flush() {
    if (pendingNodes.length === 0) return;

    // De-duplicate: process each node once
    const nodes = pendingNodes;
    pendingNodes = [];

    for (const node of nodes) {
      if (node.nodeType === Node.ELEMENT_NODE) {
        ImageEngine.processAll(node);
      }
    }
  }

  /**
   * Schedule a debounced flush.
   */
  function scheduleFlush() {
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(flush, DEBOUNCE_MS);
  }

  /**
   * MutationObserver callback.
   * Extracts added nodes and media whose lazy-load attributes changed.
   * @param {MutationRecord[]} mutations
   */
  function onMutation(mutations) {
    for (const mutation of mutations) {
      if (mutation.type === 'childList') {
        for (const node of mutation.addedNodes) {
          if (node.nodeType === Node.ELEMENT_NODE) {
            pendingNodes.push(node);
          }
        }
      } else if (
        mutation.type === 'attributes' &&
        mutation.target.nodeType === Node.ELEMENT_NODE
      ) {
        const target = mutation.target;
        if (
          target.tagName === 'IMG' ||
          (target.matches && target.matches(VISUAL_NODE_SELECTOR)) ||
          target.querySelector(VISUAL_NODE_SELECTOR)
        ) {
          pendingNodes.push(target);
        }
      }
    }

    if (pendingNodes.length > 0) {
      scheduleFlush();
    }
  }

  // ---- Public API ----

  /**
   * Start observing DOM mutations on document.body.
   */
  function start() {
    if (observer) return; // Already running

    observer = new MutationObserver(onMutation);
    observer.observe(document.body, {
      attributes: true,
      attributeFilter: ['src', 'srcset', 'class', 'style'],
      childList: true,
      subtree: true,
    });
  }

  /**
   * Stop observing and clean up.
   */
  function stop() {
    if (!observer) return;

    observer.disconnect();
    observer = null;
    clearTimeout(debounceTimer);
    debounceTimer = null;
    pendingNodes = [];
  }

  return { start, stop };
})();
