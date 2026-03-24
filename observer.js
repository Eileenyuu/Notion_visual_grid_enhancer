/**
 * Notion Visual Grid Enhancer — DOM Observer
 *
 * Wraps MutationObserver to detect images that Notion loads dynamically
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
   * Extracts added nodes and queues them for batch processing.
   * @param {MutationRecord[]} mutations
   */
  function onMutation(mutations) {
    for (const mutation of mutations) {
      for (const node of mutation.addedNodes) {
        if (node.nodeType === Node.ELEMENT_NODE) {
          pendingNodes.push(node);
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
      childList: true,
      subtree: true,
    });

    // eslint-disable-next-line no-console
    console.log('[NVGE] Observer started');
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

    // eslint-disable-next-line no-console
    console.log('[NVGE] Observer stopped');
  }

  return { start, stop };
})();
