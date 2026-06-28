/**
 * Notion Visual Grid Enhancer — Media Engine
 *
 * Core module responsible for:
 *  • Detecting Notion-hosted image / media thumbnails in the DOM
 *  • Marking them with the .nvge-enhanced class
 *  • Rewriting image URLs to request higher-resolution variants when possible
 *
 * Wrapped in an IIFE to avoid polluting the global scope on notion.so.
 */

// eslint-disable-next-line no-unused-vars
const ImageEngine = (() => {
  'use strict';

  // ---- Configuration ----

  /** Patterns that identify Notion-hosted images / media */
  const NOTION_CDN_PATTERNS = [
    'secure.notion-static.com',
    'file.notion-static.com',
    'file.notion.com',
    'file.notion.so',
    'prod-files-secure',
    'prod-files-secure.s3',
    's3.us-west-2.amazonaws.com/secure.notion-static.com',
    'notion.so/image/',
    'www.notion.so/image/',
    'app.notion.com/image/',
    'notion.com/image/',
    'notion.site/image/',
    '/image/',
    '/api/v3/getSignedFileUrls',
  ];

  /**
   * View Registry — scalable map of Notion view types.
   *
   * Each entry has:
   *   • label  — human-readable name (for logging / future UI)
   *   • match  — function that returns true when an <img> lives inside
   *              that specific view type
   *
   * To support a new view, add an entry here and push its key into
   * ENABLED_VIEWS below.
   */
  const VIEW_REGISTRY = {
    table: {
      label: 'Table View',
      /**
       * Detection strategy (layered):
       *  1. Class-based: the image is inside a container whose class
       *     includes "table-view", "tableView", or similar table-only
       *     patterns.  These are the most reliable signal.
       *  2. ARIA-based fallback: the image is inside a role="row"
       *     within a role="grid" or role="table", AND it is NOT inside
       *     a gallery / board / list container (excluded by class).
       */
      match(img) {
        // --- Signal 1: table-specific class selectors ---
        if (img.closest(
          '[class*="table-view"], [class*="tableView"], [class*="table_view"], ' +
          '[class*="notion-table"], [class*="Table"]'
        )) {
          return true;
        }

        // --- Signal 2: ARIA row + grid/table, excluding other views ---
        const row = img.closest('[role="row"]');
        if (!row) return false;

        // Must be inside a grid or table ARIA container
        const gridOrTable = row.closest('[role="grid"], [role="table"]');
        if (!gridOrTable) return false;

        // Exclude known non-table views that also use role="grid"
        const NON_TABLE_PATTERNS =
          '[class*="gallery"], [class*="Gallery"],' +
          '[class*="board"], [class*="Board"],' +
          '[class*="list_view"], [class*="listView"],' +
          '[class*="calendar"], [class*="Calendar"],' +
          '[class*="timeline"], [class*="Timeline"]';
        if (img.closest(NON_TABLE_PATTERNS)) return false;

        return true;
      },
    },

    // Keep gallery / board / list disabled until each view has dedicated tests.
  };

  /**
   * Allow-list of enabled view keys.
   * Add or remove entries to control which views get enhanced thumbnails.
   * @type {string[]}
   */
  const ENABLED_VIEWS = ['table'];

  /** CSS class applied to processed images */
  const ENHANCED_CLASS = 'nvge-enhanced';

  /** CSS class for the entrance animation */
  const REVEAL_CLASS = 'nvge-reveal';

  /** Desired width (px) to request from Notion's image CDN */
  const HI_RES_WIDTH = 600;

  /** Batch size for requestAnimationFrame processing */
  const BATCH_SIZE = 20;

  /**
   * Max rendered dimension (px) below which an image is considered an
   * avatar / profile photo and should NOT be enhanced.
   */
  const AVATAR_MAX_PX = 32;

  /**
   * Selectors for containers that Notion uses to wrap profile / avatar
   * images (person property cells, user icons, mentions, etc.).
   */
  const AVATAR_CONTAINER_SELECTORS = [
    '[class*="avatar"]',
    '[class*="Avatar"]',
    '[class*="user"]',
    '[class*="User"]',
    '[class*="person"]',
    '[class*="Person"]',
    '[class*="presence"]',
    '[class*="Presence"]',
    '[class*="notion-user"]',
    '[class*="mention"]',
    '[class*="Mention"]',
  ];

  /** Combined avatar-container selector */
  const AVATAR_CONTAINER_SELECTOR = AVATAR_CONTAINER_SELECTORS.join(', ');

  /** Selector for elements that may render images / media without an <img> tag. */
  const VISUAL_NODE_SELECTOR =
    'img, [src], [srcset], [data-src], ' +
    '[style*="url(" i], [style*="/image/" i], [style*="notion-static" i], ' +
    '[style*="prod-files" i], [style*="s3" i]';

  /** Text fragments that indicate an attribute value may contain an image URL. */
  const SOURCE_HINTS = [
    'http://',
    'https://',
    '/image/',
    'notion-static',
    'prod-files',
    's3',
    'getSignedFileUrls',
  ];

  // ---- Internals ----

  /**
   * Extract URLs from a CSS background-image value.
   * @param {string} value
   * @returns {string[]}
   */
  function extractUrlsFromCssImage(value) {
    if (!value || value === 'none') return [];

    const urls = [];
    const pattern = /url\((['"]?)(.*?)\1\)/g;
    let match = pattern.exec(value);

    while (match) {
      if (match[2]) urls.push(match[2]);
      match = pattern.exec(value);
    }

    return urls;
  }

  /**
   * Extract URL-like values from an arbitrary attribute string.
   * @param {string} value
   * @returns {string[]}
   */
  function extractUrlsFromText(value) {
    if (!value) return [];

    const cssUrls = extractUrlsFromCssImage(value);
    if (cssUrls.length > 0) return cssUrls;

    if (SOURCE_HINTS.some((hint) => value.includes(hint))) {
      return value
        .split(',')
        .map((part) => part.trim().split(/\s+/)[0])
        .filter(Boolean);
    }

    return [];
  }

  /**
   * Get all URL-like media sources from an image, video, or background node.
   * @param {Element} element
   * @returns {string[]}
   */
  function getImageSources(element) {
    if (!element) return [];

    const sources = [];

    if (element.tagName === 'IMG') {
      sources.push(
        element.currentSrc,
        element.src,
        element.getAttribute('src'),
        element.getAttribute('srcset'),
        element.getAttribute('data-src')
      );
    }

    const inlineBackground = element.style && element.style.backgroundImage;
    sources.push(...extractUrlsFromCssImage(inlineBackground));

    const inlineStyle = element.getAttribute ? element.getAttribute('style') : '';
    sources.push(...extractUrlsFromCssImage(inlineStyle));

    if (element.attributes) {
      for (const attr of Array.from(element.attributes)) {
        sources.push(...extractUrlsFromText(attr.value));
      }
    }

    if (sources.length === 0) {
      const computedBackground = getComputedStyle(element).backgroundImage;
      sources.push(...extractUrlsFromCssImage(computedBackground));
    }

    return Array.from(new Set(sources.filter(Boolean)));
  }

  /**
   * Collect candidate media-rendering nodes under a root.
   * @param {Element|Document} root
   * @returns {Element[]}
   */
  function getVisualNodes(root) {
    if (!root) return [];

    const nodes = root.querySelectorAll
      ? Array.from(root.querySelectorAll(VISUAL_NODE_SELECTOR))
      : [];

    if (root.matches && root.matches(VISUAL_NODE_SELECTOR)) {
      nodes.unshift(root);
    }

    return Array.from(new Set(nodes));
  }

  /**
   * Check whether a media element lives inside any currently-enabled Notion view.
   * Iterates over ENABLED_VIEWS and delegates to the corresponding
   * VIEW_REGISTRY entry's match() function.
   * @param {HTMLImageElement} img
   * @returns {boolean}
   */
  function isInEnabledView(img) {
    return ENABLED_VIEWS.some((key) => {
      const view = VIEW_REGISTRY[key];
      return view && view.match(img);
    });
  }

  /**
   * Determine whether an image is an avatar / profile photo that
   * should NOT be enhanced.
   *
   * Uses three signals (any one is sufficient to skip):
   *  1. Rendered width or height ≤ AVATAR_MAX_PX
   *  2. The image or a near ancestor has border-radius ≈ 50% (circular)
   *  3. The image sits inside a known avatar/user/person container
   *
   * @param {HTMLImageElement} img
   * @returns {boolean}
   */
  function isAvatar(img) {
    // --- Signal 1: tiny rendered size ---
    const rect = img.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0 &&
        rect.width <= AVATAR_MAX_PX && rect.height <= AVATAR_MAX_PX) {
      return true;
    }

    // --- Signal 2: circular border-radius on the image or its parent ---
    const style = getComputedStyle(img);
    if (style.borderRadius === '50%' || style.borderRadius === '9999px') {
      return true;
    }
    // Also check the immediate parent (Notion often wraps the img in a div)
    if (img.parentElement) {
      const parentStyle = getComputedStyle(img.parentElement);
      if (parentStyle.borderRadius === '50%' || parentStyle.borderRadius === '9999px') {
        return true;
      }
    }

    // --- Signal 3: inside a known avatar / person container ---
    if (img.closest(AVATAR_CONTAINER_SELECTOR)) {
      return true;
    }

    return false;
  }

  // ---- Public API ----

  /**
   * Check whether a given visual element is Notion-hosted media.
   * @param {Element} element
   * @returns {boolean}
   */
  function isNotionImage(element) {
    return getImageSources(element).some((src) =>
      NOTION_CDN_PATTERNS.some((pattern) => src.includes(pattern))
    );
  }

  /**
   * Enhance the resolution of a Notion image by rewriting the width param.
   * Notion's S3/CDN URLs support a `width` query parameter — we bump it to
   * HI_RES_WIDTH to request a sharper variant.
   * @param {Element} element
   */
  function enhanceResolution(element) {
    function rewriteUrl(src) {
      try {
        const url = new URL(src);

        // Only touch URLs that already carry sizing params or look rewritable
        if (url.searchParams.has('width')) {
          const currentWidth = parseInt(url.searchParams.get('width'), 10);
          if (currentWidth < HI_RES_WIDTH) {
            url.searchParams.set('width', String(HI_RES_WIDTH));
            return url.toString();
          }
        } else if (
          url.hostname.includes('notion') ||
          url.pathname.includes('notion')
        ) {
          // For Notion proxy URLs (notion.so/image/...) that use the table= param
          if (url.searchParams.has('table') || url.searchParams.has('id')) {
            url.searchParams.set('width', String(HI_RES_WIDTH));
            return url.toString();
          }
        }
      } catch (_) {
        // Malformed URL — skip silently
      }

      return src;
    }

    if (element.tagName === 'IMG' && element.src) {
      element.src = rewriteUrl(element.src);
      return;
    }

    const backgroundImage =
      (element.style && element.style.backgroundImage) ||
      getComputedStyle(element).backgroundImage;

    if (backgroundImage && backgroundImage !== 'none') {
      element.style.backgroundImage = backgroundImage.replace(
        /url\((['"]?)(.*?)\1\)/g,
        (_match, quote, src) => {
          const rewritten = rewriteUrl(src);
          return `url(${quote || '"'}${rewritten}${quote || '"'})`;
        }
      );
    }
  }

  /**
   * Process a single visual media element:
   *  1. Skip if already enhanced
   *  2. Verify it is a Notion-hosted media element inside a database view
   *  3. Skip if it is a profile photo / avatar
   *  4. Mark with .nvge-enhanced
   *  5. Attempt hi-res URL rewrite
   * @param {Element} element
   */
  function processImage(element) {
    if (element.classList.contains(ENHANCED_CLASS)) return;
    if (!isNotionImage(element)) return;
    if (!isInEnabledView(element)) return; // ← only images in enabled views
    if (isAvatar(element)) return;       // ← skip profile photos / avatars

    element.classList.add(ENHANCED_CLASS, REVEAL_CLASS);

    // Remove reveal animation class after it completes
    element.addEventListener(
      'animationend',
      () => element.classList.remove(REVEAL_CLASS),
      { once: true }
    );

    enhanceResolution(element);
  }

  /**
   * Scan a DOM subtree for qualifying media and process it.
   * Only targets media inside enabled database views.
   * Uses requestAnimationFrame + batching to avoid layout thrashing.
   * @param {Element|Document} root - The subtree root to scan.
   */
  function processAll(root) {
    if (!root) return;

    const mediaNodes = getVisualNodes(root);

    if (mediaNodes.length === 0) return;

    // Process in batches via rAF to stay off the main thread's critical path
    let index = 0;

    function processBatch() {
      const end = Math.min(index + BATCH_SIZE, mediaNodes.length);
      for (; index < end; index++) {
        processImage(mediaNodes[index]);
      }
      if (index < mediaNodes.length) {
        requestAnimationFrame(processBatch);
      }
    }

    requestAnimationFrame(processBatch);
  }

  // ---- Expose public API ----

  return {
    isNotionImage,
    enhanceResolution,
    processImage,
    processAll,
  };
})();
