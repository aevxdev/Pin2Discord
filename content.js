const BUTTON_CLASS = "pin2discord-floating";
const IMAGE_SELECTOR = 'img[src*="i.pinimg.com"], img[srcset*="i.pinimg.com"]';
const PIN_LINK_SELECTOR = 'a[href*="/pin/"]';
const CARD_SELECTOR = '[data-test-id="pin"], [data-grid-item="true"]';
const CARD_IMAGE_SELECTOR = '[data-test-id="pinrep-image"], [data-test-id="non-story-pin-image"]';
const CLOSEUP_IMAGE_SELECTOR = [
  '[data-test-id="closeup-image"]',
  '[data-test-id="pin-closeup-image"]',
  '[data-test-id="closeup-visual-container"]',
  '[data-test-id="closeup-body-image-container"]',
  '[data-test-id="visual-content-container"]',
  'img[elementtiming*="MainPinImage"]'
].join(", ");
const CLOSEUP_BODY_SELECTOR = [
  '[data-test-id="CloseupMainPin"]',
  '[data-test-id="closeup-body"]',
  '[data-test-id="closeup-body-style"]',
  '[data-test-id="closeup-body-portrait"]',
  '[data-test-id="closeup-container"]'
].join(", ");
const PIN_PATH = /^\/pin\/(\d+)(?:\/|$)/;
const PIN_LAYOUT_SELECTOR = [
  IMAGE_SELECTOR, CARD_SELECTOR, CARD_IMAGE_SELECTOR, CLOSEUP_IMAGE_SELECTOR,
  CLOSEUP_BODY_SELECTOR
].join(", ");
const pinButtons = new Map();

let animationFrame = null;
let observedElements = new Set();
let initialRenderTimer;

function getBestImageUrl(image) {
  const candidates = [];

  if (image.srcset) {
    image.srcset.split(",").forEach(entry => {
      const parts = entry.trim().split(/\s+/);
      const width = parseInt(parts[1]) || 0;

      if (parts[0]) {
        candidates.push({ url: parts[0], width });
      }
    });
  }

  candidates.push({
    url: image.currentSrc || image.src,
    width: 0
  });

  candidates.sort((a, b) => b.width - a.width);

  return (candidates[0]?.url || image.src)
    .replace(/\/\d+x\d+\//, "/originals/");
}

function getLinkedPin(link) {
  if (!link || !URL.canParse(link.href)) return null;

  const url = new URL(link.href);
  if (!/(^|\.)pinterest\.com$/.test(url.hostname)) return null;

  const pinId = url.pathname.match(PIN_PATH)?.[1];
  return pinId ? { pinId, sourceUrl: url.href } : null;
}

function getCardLinkedPin(card) {
  let pin = null;
  for (const link of card.querySelectorAll(PIN_LINK_SELECTOR)) {
    if (link.closest(CARD_SELECTOR) !== card) continue;

    const linkedPin = getLinkedPin(link);
    if (!linkedPin) continue;
    if (pin && pin.pinId !== linkedPin.pinId) return null;
    pin = linkedPin;
  }
  return pin;
}

function getPin(image) {
  const link = image.closest(PIN_LINK_SELECTOR);
  const linkedPin = getLinkedPin(link);
  const card = image.closest(CARD_SELECTOR);
  const cardId = image.closest('[data-test-pin-id]')?.dataset.testPinId;
  const cardImage = image.closest(CARD_IMAGE_SELECTOR);
  const closeupContainer = image.closest(CLOSEUP_IMAGE_SELECTOR)
    || image.closest(CLOSEUP_BODY_SELECTOR);
  const activePinId = location.pathname.match(PIN_PATH)?.[1];
  const isCloseup = Boolean(activePinId && closeupContainer
    && (!card || card.contains(closeupContainer))
    && (!linkedPin || linkedPin.pinId === activePinId)
    && (!cardId || cardId === activePinId));

  let container;
  let pinId = null;
  let sourceUrl = null;

  if (isCloseup) {
    container = closeupContainer;
    pinId = activePinId;
    sourceUrl = location.href;
  } else if (linkedPin) {
    container = cardImage || link;
    ({ pinId, sourceUrl } = linkedPin);
  } else if (cardId && /^\d+$/.test(cardId)) {
    container = cardImage || card || image.parentElement;
    pinId = cardId;
    sourceUrl = new URL(`/pin/${pinId}/`, location.origin).href;
  } else if (cardImage || card) {
    // У плитки может быть изображение раньше, чем Pinterest добавит ID или ссылку.
    container = cardImage || card;
    const cardPin = card && getCardLinkedPin(card);
    if (cardPin) ({ pinId, sourceUrl } = cardPin);
  }

  if (!container) return null;

  // Интерактивная кнопка должна находиться за пределами ссылки Pinterest.
  const anchor = container.closest("a");
  let host = anchor ? anchor.parentElement
    : container === image ? image.parentElement : container;
  while (host && getComputedStyle(host).display === "contents") {
    host = host.parentElement;
  }
  return host ? { host, pinId, sourceUrl, isCloseup } : null;
}

function createButton() {
  const button = document.createElement("button");

  button.className = BUTTON_CLASS;
  button.type = "button";
  button.textContent = "+ Pin2Discord";

  Object.assign(button.style, {
    position: "absolute",
    transform: "translateY(-100%)",
    zIndex: "999999",
    padding: "7px 10px",
    border: "none",
    borderRadius: "7px",
    background: "#5865F2",
    color: "#fff",
    fontSize: "11px",
    fontWeight: "600",
    cursor: "pointer",
    boxShadow: "0 2px 8px #0006",
    pointerEvents: "auto"
  });

  const record = {
    button,
    image: null
  };

  button.addEventListener("pointerdown", event => {
    event.preventDefault();
    event.stopPropagation();
  });

  button.addEventListener("click", async event => {
    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();

    if (button.disabled || !record.image?.isConnected) return;
    const pin = getPin(record.image);
    if (pin?.host !== button.parentElement) return;

    button.disabled = true;
    button.textContent = "Добавляем...";

    try {
      const response = await chrome.runtime.sendMessage({
        type: "ADD_TO_QUEUE",
        imageUrl: getBestImageUrl(record.image),
        sourceUrl: pin.sourceUrl,
        pinId: pin.pinId
      });

      if (!response?.success) {
        throw new Error(response?.error || "Ошибка добавления");
      }

      button.textContent = response.duplicate
        ? "Уже добавлено"
        : "✓ Добавлено";

    } catch (error) {
      console.error("Pin2Discord:", error);
      button.textContent = "Ошибка";
    }

    setTimeout(() => {
      button.disabled = false;
      button.textContent = "+ Pin2Discord";
    }, 1800);
  });

  return record;
}

function updateButtons() {
  const cards = new Map();
  const elements = new Set();

  for (const image of document.querySelectorAll(IMAGE_SELECTOR)) {
    elements.add(image);
    const pin = getPin(image);
    if (!pin) continue;

    const { host } = pin;
    elements.add(host);

    const rect = image.getBoundingClientRect();
    if (rect.width < 100 || rect.height < 100) continue;

    const area = rect.width * rect.height;
    if (!cards.has(host) || area > cards.get(host).area) {
      cards.set(host, { image, rect, area, isCloseup: pin.isCloseup });
    }
  }

  for (const element of observedElements) {
    if (elements.has(element)) continue;
    resizeObserver.unobserve(element);
  }
  for (const element of elements) {
    if (observedElements.has(element)) continue;
    resizeObserver.observe(element);
  }
  observedElements = elements;

  for (const [host, record] of pinButtons) {
    if (!cards.has(host)) {
      record.button.remove();
      pinButtons.delete(host);
    }
  }

  for (const [host, data] of cards) {
    let record = pinButtons.get(host);
    if (!record) {
      record = createButton();
      pinButtons.set(host, record);
    }

    record.image = data.image;
    const button = record.button;

    if (getComputedStyle(host).position === "static") {
      host.style.position = "relative";
    }
    if (button.parentElement !== host) host.appendChild(button);

    const hostRect = host.getBoundingClientRect();
    const left = data.rect.left - hostRect.left - host.clientLeft + 8;
    const bottom = data.rect.bottom - hostRect.top - host.clientTop - 8;
    button.style.left = `${left}px`;
    button.style.top = `${bottom}px`;
  }

  return cards;
}

function waitForInitialRender() {
  clearTimeout(initialRenderTimer);
  const deadline = performance.now() + 20_000;
  const pinPage = PIN_PATH.test(location.pathname);
  const previousImages = pinPage
    ? new Set(Array.from(pinButtons.values(), record => record.image))
    : null;

  function check() {
    const cards = updateButtons();
    const renderedCards = [...cards.values()];
    const ready = pinPage
      ? renderedCards.some(card => card.isCloseup)
        && renderedCards.some(card => !card.isCloseup && !previousImages.has(card.image))
      : cards.size > 0;
    if (ready || performance.now() >= deadline) return;
    initialRenderTimer = setTimeout(check, 500);
  }

  check();
}

function scheduleUpdate() {
  if (animationFrame !== null) return;

  animationFrame = requestAnimationFrame(() => {
    animationFrame = null;
    updateButtons();
  });
}

const resizeObserver = new ResizeObserver(scheduleUpdate);
const observer = new MutationObserver(records => {
  // Вставка своей кнопки и смена её текста не требуют повторного поиска пинов.
  const changed = records.some(({ target, type, attributeName, addedNodes, removedNodes }) => {
    if (target.closest?.(`.${BUTTON_CLASS}`)) return false;
    if (attributeName === "class" || attributeName === "style" || attributeName === "hidden") {
      return Boolean(target.closest(PIN_LAYOUT_SELECTOR));
    }
    if (type !== "childList" || removedNodes.length) return true;
    return Array.from(addedNodes).some(node => !node.classList?.contains(BUTTON_CLASS));
  });
  if (changed) scheduleUpdate();
});

observer.observe(document.documentElement, {
  childList: true,
  subtree: true,
  attributes: true,
  attributeFilter: ["src", "srcset", "href", "data-test-id", "data-test-pin-id",
    "data-grid-item", "elementtiming", "class", "style", "hidden"]
});

if (window.navigation) {
  window.navigation.addEventListener("currententrychange", waitForInitialRender);
} else {
  window.addEventListener("popstate", waitForInitialRender);
}
window.addEventListener("pageshow", event => {
  if (event.persisted) waitForInitialRender();
});
window.addEventListener("load", scheduleUpdate, { once: true });
document.addEventListener("load", event => {
  if (event.target.matches?.(IMAGE_SELECTOR)) scheduleUpdate();
}, true);
waitForInitialRender();
