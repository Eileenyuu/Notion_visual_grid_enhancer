/**
 * Notion Visual Grid Enhancer — Image Engine
 *
 * Core module responsible for:
 *  • Detecting Notion-hosted images in the DOM
 *  • Marking them with the .nvge-enhanced class
 *  • Rewriting image URLs to request higher-resolution variants
 *
 * Wrapped in an IIFE to avoid polluting the global scope on notion.so.
 */

// eslint-disable-next-line no-unused-vars
const ImageEngine = (() => {
  'use strict';

  // ---- Configuration ----

  /** Patterns that identify Notion-hosted images */
  const NOTION_CDN_PATTERNS = [
    'secure.notion-static.com',
    'prod-files-secure',
    's3.us-west-2.amazonaws.com/secure.notion-static.com',
    'notion.so/image/',
    'www.notion.so/image/',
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
          '[class*="table-view"], [class*="tableView"], [class*="table_view"]'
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

    // ---- Ready-to-enable view stubs (uncomment & add key to ENABLED_VIEWS) ----
    // gallery: {
    //   label: 'Gallery View',
    //   match(img) {
    //     return !!img.closest('[class*="gallery"], [class*="Gallery"]');
    //   },
    // },
    // board: {
    //   label: 'Board View',
    //   match(img) {
    //     return !!img.closest('[class*="board"], [class*="Board"]');
    //   },
    // },
    // list: {
    //   label: 'List View',
    //   match(img) {
    //     return !!img.closest('[class*="list_view"], [class*="listView"]');
    //   },
    // },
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

  // ---- Internals ----

  /**
   * Check whether an image lives inside any currently-enabled Notion view.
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
   * Check whether a given <img> element is a Notion-hosted image.
   * @param {HTMLImageElement} img
   * @returns {boolean}
   */
  function isNotionImage(img) {
    if (!img || !img.src) return false;
    const src = img.src;
    return NOTION_CDN_PATTERNS.some((pattern) => src.includes(pattern));
  }

  /**
   * Enhance the resolution of a Notion image by rewriting the width param.
   * Notion's S3/CDN URLs support a `width` query parameter — we bump it to
   * HI_RES_WIDTH to request a sharper variant.
   * @param {HTMLImageElement} img
   */
  function enhanceResolution(img) {
    try {
      const url = new URL(img.src);

      // Only touch URLs that already carry sizing params or look rewritable
      if (url.searchParams.has('width')) {
        const currentWidth = parseInt(url.searchParams.get('width'), 10);
        if (currentWidth < HI_RES_WIDTH) {
          url.searchParams.set('width', String(HI_RES_WIDTH));
          img.src = url.toString();
        }
      } else if (
        url.hostname.includes('notion') ||
        url.pathname.includes('notion')
      ) {
        // For Notion proxy URLs (notion.so/image/...) that use the table= param
        if (url.searchParams.has('table') || url.searchParams.has('id')) {
          url.searchParams.set('width', String(HI_RES_WIDTH));
          img.src = url.toString();
        }
      }
    } catch (_) {
      // Malformed URL — skip silently
    }
  }

  /**
   * Process a single image element:
   *  1. Skip if already enhanced
   *  2. Verify it is a Notion CDN image inside a database view
   *  3. Skip if it is a profile photo / avatar
   *  4. Mark with .nvge-enhanced
   *  5. Attempt hi-res URL rewrite
   * @param {HTMLImageElement} img
   */
  function processImage(img) {
    if (img.classList.contains(ENHANCED_CLASS)) return;
    if (!isNotionImage(img)) return;
    if (!isInEnabledView(img)) return; // ← only images in enabled views
    if (isAvatar(img)) return;       // ← skip profile photos / avatars

    img.classList.add(ENHANCED_CLASS, REVEAL_CLASS);

    // Remove reveal animation class after it completes
    img.addEventListener(
      'animationend',
      () => img.classList.remove(REVEAL_CLASS),
      { once: true }
    );

    enhanceResolution(img);
  }

  /**
   * Scan a DOM subtree for qualifying images and process them.
   * Only targets images inside database/collection views.
   * Uses requestAnimationFrame + batching to avoid layout thrashing.
   * @param {Element|Document} root - The subtree root to scan.
   */
  function processAll(root) {
    if (!root) return;

    const images = root.querySelectorAll
      ? Array.from(root.querySelectorAll('img'))
      : [];

    // If root itself is an <img>, include it
    if (root.tagName === 'IMG') {
      images.unshift(root);
    }

    if (images.length === 0) return;

    // Process in batches via rAF to stay off the main thread's critical path
    let index = 0;

    function processBatch() {
      const end = Math.min(index + BATCH_SIZE, images.length);
      for (; index < end; index++) {
        processImage(images[index]);
      }
      if (index < images.length) {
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
