/**
 * Notion Visual Grid Enhancer — Content Script Entry Point
 *
 * Orchestrates the extension on Notion pages:
 *  1. Loads saved size preference from chrome.storage.local
 *  2. Applies the data-nvge-size attribute to <html>
 *  3. Runs the initial image processing pass
 *  4. Starts the MutationObserver for dynamic content
 *  5. Listens for real-time setting changes from the popup
 */

(() => {
  'use strict';

  const isAuthSyncFrame = location.hostname === 'identity.notion.com';

  if (isAuthSyncFrame) {
    return;
  }

  // Prevent double-initialization when both background.js injection
  // and content_scripts declaration fire on the same tab.
  if (window.__nvgeInitialised) return;
  window.__nvgeInitialised = true;

  const STORAGE_KEY = 'nvgeSize';
  const DEFAULT_MODE = 'standard';

  /**
   * Apply the size mode to the document root element.
   * @param {string} mode - One of: compact, standard, large, full
   */
  function applyMode(mode) {
    document.documentElement.dataset.nvgeSize = mode;
  }

  /**
   * Initialise the extension.
   */
  function init() {
    // 1. Load saved preference
    chrome.storage.local.get([STORAGE_KEY], (result) => {
      const mode = result[STORAGE_KEY] || DEFAULT_MODE;
      applyMode(mode);

      // 2. Initial pass — process all existing media thumbnails
      ImageEngine.processAll(document.body);

      // 3. Start observing for dynamically loaded content
      NotionObserver.start();
    });

    // 4. React to setting changes from the popup in real time
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local') return;
      if (changes[STORAGE_KEY]) {
        const newMode = changes[STORAGE_KEY].newValue || DEFAULT_MODE;
        applyMode(newMode);

        // Re-process all media thumbnails (in case any need class updates)
        ImageEngine.processAll(document.body);
      }
    });
  }

  // Kick off
  init();
})();
