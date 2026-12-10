const queueCount = document.getElementById("queueCount");
const emptyState = document.getElementById("emptyState");
const imageGrid = document.getElementById("imageGrid");
const queueError = document.getElementById("queueError");
const discordStatus = document.getElementById("discordStatus");
const downloadStatus = document.getElementById("downloadStatus");
const clearButton = document.getElementById("clearButton");
const settingsButton = document.getElementById("settingsButton");

const discordLabels = {
  waiting: "Discord · в очереди",
  done: "Discord · отправлено",
  error: "Discord · ошибка отправки",
  skipped: "Discord · пропущено"
};

const downloadLabels = {
  waiting: "Файл · в очереди",
  done: "Файл · сохранён",
  error: "Файл · ошибка сохранения",
  skipped: "Файл · сохранение пропущено"
};

function makeStatus(state, labels) {
  const status = document.createElement("span");
  status.className = "image-status";
  status.dataset.state = state;
  status.textContent = labels[state] ?? labels.waiting;
  return status;
}

function renderQueue(queue) {
  queueCount.textContent = queue.length;
  emptyState.hidden = queue.length > 0;
  imageGrid.hidden = queue.length === 0;
  clearButton.disabled = queue.length === 0;
  const cards = queue.map((image, index) => {
    const card = document.createElement("li");
    card.className = "image-card";

    const thumbnail = document.createElement("img");
    thumbnail.src = image.imageUrl;
    thumbnail.alt = "";
    thumbnail.loading = "lazy";

    const details = document.createElement("div");
    details.className = "image-details";
    details.append(
      makeStatus(image.discordStatus ?? "waiting", discordLabels),
      makeStatus(image.downloadStatus ?? "waiting", downloadLabels)
    );

    const removeButton = document.createElement("button");
    removeButton.className = "button remove-image";
    removeButton.type = "button";
    removeButton.textContent = "×";
    removeButton.title = "Удалить из очереди";
    removeButton.setAttribute("aria-label", `Удалить пин ${index + 1} из очереди`);
    removeButton.addEventListener("click", () => updateQueue(image.id));

    card.append(thumbnail, details, removeButton);
    return card;
  });
  imageGrid.replaceChildren(...cards);
}

function renderDestinations({ webhook, saveImages, sendDiscord }) {
  const hasWebhook = Boolean(webhook?.trim());
  discordStatus.textContent = sendDiscord
    ? (hasWebhook ? "Вебхук настроен" : "Вебхук не задан")
    : "Отправка выключена";
  discordStatus.dataset.enabled = sendDiscord && hasWebhook;
  downloadStatus.textContent = saveImages ? "Сохранение включено" : "Сохранение выключено";
  downloadStatus.dataset.enabled = saveImages;
}

function showQueueError(message) {
  queueError.textContent = message;
  queueError.hidden = !message;
}

async function updateQueue(imageId) {
  try {
    showQueueError("");
    if (imageId === undefined) {
      await chrome.storage.local.set({ queue: [] });
      return;
    }
    const { queue } = await chrome.storage.local.get({ queue: [] });
    await chrome.storage.local.set({ queue: queue.filter(image => image.id !== imageId) });
  } catch {
    showQueueError("Не удалось обновить очередь");
  }
}

async function loadPopup() {
  try {
    const { queue, ...settings } = await chrome.storage.local.get({
      queue: [],
      webhook: "",
      saveImages: true,
      sendDiscord: true
    });
    renderQueue(queue);
    renderDestinations(settings);
  } catch {
    showQueueError("Не удалось загрузить очередь");
    discordStatus.textContent = "Настройки недоступны";
    downloadStatus.textContent = "Настройки недоступны";
  }
}

clearButton.addEventListener("click", () => updateQueue());
settingsButton.addEventListener("click", () => chrome.runtime.openOptionsPage());

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local") return;
  if (changes.queue) renderQueue(changes.queue.newValue ?? []);
  if (changes.webhook || changes.saveImages || changes.sendDiscord) {
    loadDestinations();
  }
});

async function loadDestinations() {
  try {
    const settings = await chrome.storage.local.get({ webhook: "", saveImages: true, sendDiscord: true });
    renderDestinations(settings);
  } catch {
    discordStatus.textContent = "Настройки недоступны";
    downloadStatus.textContent = "Настройки недоступны";
  }
}

loadPopup();
