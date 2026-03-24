/**
 * Notion Visual Grid Enhancer — Popup Script
 *
 * Handles the popup UI interactions:
 *  • Reads the current size mode from chrome.storage.local
 *  • Highlights the active option
 *  • Saves the new selection on click
 */

(() => {
  'use strict';

  const STORAGE_KEY = 'nvgeSize';
  const DEFAULT_MODE = 'standard';

  const options = document.querySelectorAll('.size-option');
  const resetBtn = document.getElementById('reset-btn');

  /**
   * Highlight the active size option in the UI.
   * @param {string} mode
   */
  function setActive(mode) {
    options.forEach((opt) => {
      if (opt.dataset.size === mode) {
        opt.classList.add('active');
      } else {
        opt.classList.remove('active');
      }
    });
  }

  /**
   * Save the selected mode to chrome.storage.local.
   * @param {string} mode
   */
  function saveMode(mode) {
    chrome.storage.local.set({ [STORAGE_KEY]: mode });
  }

  // ---- Initialise ----

  // Load saved preference and highlight active option
  chrome.storage.local.get([STORAGE_KEY], (result) => {
    const mode = result[STORAGE_KEY] || DEFAULT_MODE;
    setActive(mode);
  });

  // ---- Event Listeners ----

  // Size option click
  options.forEach((opt) => {
    opt.addEventListener('click', () => {
      const mode = opt.dataset.size;
      setActive(mode);
      saveMode(mode);
    });
  });

  // Reset to default
  resetBtn.addEventListener('click', (e) => {
    e.preventDefault();
    setActive(DEFAULT_MODE);
    saveMode(DEFAULT_MODE);
  });
})();
