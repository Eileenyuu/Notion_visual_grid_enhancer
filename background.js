/**
 * Notion Visual Grid Enhancer — Background Service Worker
 *
 * Automatically injects content scripts and styles into any already-open
 * Notion tabs when the extension is first installed or re-enabled.
 *
 * This eliminates the need for users to manually reload their Notion tabs.
 */

chrome.runtime.onInstalled.addListener(async () => {
  const notionUrlPatterns = [
    'https://app.notion.com/*',
    'https://notion.com/*',
    'https://*.notion.com/*',
    'https://notion.so/*',
    'https://*.notion.so/*',
    'https://notion.site/*',
    'https://*.notion.site/*',
  ];

  // Find all Notion tabs that are already open
  const tabs = await chrome.tabs.query({ url: notionUrlPatterns });

  for (const tab of tabs) {
    try {
      // Inject the CSS first
      await chrome.scripting.insertCSS({
        target: { tabId: tab.id },
        files: ['styles.css'],
      });

      // Then inject the JS files in the correct dependency order
      await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        files: ['image-engine.js', 'observer.js', 'content.js'],
      });

      console.log(`[NVGE] Injected into existing tab: ${tab.url}`);
    } catch (err) {
      // Tab may have been closed or be a restricted page — skip silently
      console.warn(`[NVGE] Could not inject into tab ${tab.id}:`, err.message);
    }
  }
});
