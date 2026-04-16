document.addEventListener("DOMContentLoaded", function () {
  const widgetElements = document.querySelectorAll(".calendar-widget");

  widgetElements.forEach(function (widgetElement, widgetIndex) {
    initializeCalendarWidget(widgetElement, widgetIndex);
  });
});

function initializeCalendarWidget(widgetElement, widgetIndex) {
  const statusElement = getWidgetPart(widgetElement, "status");
  const monthlyElement = getWidgetPart(widgetElement, "monthly");
  const monthLabelElement = getWidgetPart(widgetElement, "month-label");
  const calendarGridElement = getWidgetPart(widgetElement, "grid");
  const previousMonthButton = getWidgetPart(widgetElement, "prev");
  const nextMonthButton = getWidgetPart(widgetElement, "next");
  const todayButton = getWidgetPart(widgetElement, "today");
  const previewElement = getWidgetPart(widgetElement, "preview");
  const previewDateElement = getWidgetPart(widgetElement, "preview-date");
  const previewListElement = getWidgetPart(widgetElement, "preview-list");
  const modalElement = getWidgetPart(widgetElement, "modal");
  const modalDateElement = getWidgetPart(widgetElement, "modal-date");
  const modalTitleElement = getWidgetPart(widgetElement, "modal-title");
  const modalContentElement = getWidgetPart(widgetElement, "modal-content");
  const modalCloseButton = getWidgetPart(widgetElement, "modal-close");
  const modalDialogElement = modalElement ? modalElement.querySelector(".calendar-modal__dialog") : null;

  if (!statusElement || !monthlyElement || !monthLabelElement || !calendarGridElement || !previousMonthButton || !nextMonthButton || !todayButton || !previewElement || !previewDateElement || !previewListElement || !modalElement || !modalDateElement || !modalTitleElement || !modalContentElement || !modalCloseButton || !modalDialogElement) {
    return;
  }

  const modalTitleId = `calendar-modal-title-${widgetIndex + 1}`;
  modalTitleElement.id = modalTitleId;
  modalDialogElement.setAttribute("aria-labelledby", modalTitleId);

  const CALENDAR_CONFIG = {
    // Each widget instance can eventually point to a different calendar.
    // Example names for clarity: Calendar C and Calendar M.
    calendarName: widgetElement.dataset.calendarName || `Calendar ${widgetIndex + 1}`,
    calendarId: widgetElement.dataset.calendarId,
    apiKey: widgetElement.dataset.apiKey,
    maxResults: 250
  };

  let currentMonthDate = new Date();
  let currentMonthEvents = [];
  let currentEventsByDate = {};
  let previewCloseTimeout = null;
  let previousBodyOverflow = "";
  let activeRequestId = 0;
  const monthEventsCache = new Map();

  async function loadCalendarEvents() {
    if (!CALENDAR_CONFIG.apiKey) {
      showError("Add your Google API key and refresh the page.");
      return;
    }

    const visibleRange = getVisibleCalendarRange(currentMonthDate);
    const monthKey = getMonthCacheKey(visibleRange.monthStart);

    if (monthEventsCache.has(monthKey)) {
      const cachedMonth = monthEventsCache.get(monthKey);
      currentMonthEvents = cachedMonth.events;
      currentEventsByDate = cachedMonth.eventsByDate;
      renderMonthlyCalendar();
      return;
    }

    const calendarId = encodeURIComponent(CALENDAR_CONFIG.calendarId);
    const requestId = ++activeRequestId;
    setMonthLoadingState(true);

    const endpoint =
      `https://www.googleapis.com/calendar/v3/calendars/${calendarId}/events` +
      `?key=${encodeURIComponent(CALENDAR_CONFIG.apiKey)}` +
      `&singleEvents=true` +
      `&orderBy=startTime` +
      `&timeMin=${encodeURIComponent(visibleRange.start.toISOString())}` +
      `&timeMax=${encodeURIComponent(visibleRange.end.toISOString())}` +
      `&maxResults=${CALENDAR_CONFIG.maxResults}`;

    try {
      const response = await fetch(endpoint);

      if (!response.ok) {
        throw new Error(`Google Calendar returned ${response.status}`);
      }

      const data = await response.json();
      if (requestId !== activeRequestId) {
        return;
      }

      currentMonthEvents = Array.isArray(data.items) ? data.items : [];
      currentEventsByDate = groupEventsByDate(currentMonthEvents);
      monthEventsCache.set(monthKey, {
        events: currentMonthEvents,
        eventsByDate: currentEventsByDate
      });

      renderMonthlyCalendar();
    } catch (error) {
      if (requestId !== activeRequestId) {
        return;
      }

      console.error(`${CALENDAR_CONFIG.calendarName} load error:`, error);
      currentMonthEvents = [];
      currentEventsByDate = {};
      showError("We could not load the calendar right now.");
    } finally {
      if (requestId === activeRequestId) {
        setMonthLoadingState(false);
      }
    }
  }

  function renderMonthlyCalendar() {
    closeDayPreview();
    statusElement.hidden = true;
    monthlyElement.hidden = false;
    statusElement.classList.remove("calendar-status--error");

    const visibleRange = getVisibleCalendarRange(currentMonthDate);
    const monthStart = visibleRange.monthStart;
    const calendarStart = visibleRange.start;
    const calendarEnd = visibleRange.end;

    monthLabelElement.textContent = new Intl.DateTimeFormat("en-US", {
      month: "long",
      year: "numeric"
    }).format(monthStart);

    calendarGridElement.innerHTML = "";

    for (let day = new Date(calendarStart); day <= calendarEnd; day.setDate(day.getDate() + 1)) {
      const dayCell = document.createElement("div");
      const isOutsideMonth = day.getMonth() !== monthStart.getMonth();
      const isToday = formatDateKey(day) === formatDateKey(new Date());

      dayCell.className = isOutsideMonth
        ? "calendar-monthly__day calendar-monthly__day--outside"
        : "calendar-monthly__day";
      dayCell.classList.add("calendar-monthly__day--interactive");
      dayCell.setAttribute("role", "button");
      dayCell.setAttribute("tabindex", "0");

      const dateKey = formatDateKey(day);
      const dayEvents = currentEventsByDate[dateKey] || [];
      const fullDateLabel = formatFullDate(day);

      if (dayEvents.length > 0) {
        dayCell.classList.add("calendar-monthly__day--has-events");
      }

      if (isToday) {
        dayCell.classList.add("calendar-monthly__day--today");
      }

      dayCell.innerHTML = `
        <span class="calendar-monthly__day-number">${day.getDate()}</span>
      `;
      dayCell.setAttribute("aria-label", `${fullDateLabel}${dayEvents.length > 0 ? `, ${dayEvents.length} event${dayEvents.length === 1 ? "" : "s"}` : ", no events"}`);

      if (dayEvents.length > 0) {
        dayCell.addEventListener("mouseenter", function () {
          if (window.matchMedia("(hover: hover) and (pointer: fine)").matches) {
            openDayPreview(dayCell, dateKey);
          }
        });

        dayCell.addEventListener("mouseleave", function () {
          if (window.matchMedia("(hover: hover) and (pointer: fine)").matches) {
            schedulePreviewClose();
          }
        });
      }

      dayCell.addEventListener("click", function (event) {
        event.stopPropagation();

        if (dayEvents.length === 0) {
          closeDayPreview();
          return;
        }

        openDayPreview(dayCell, dateKey);
      });

      dayCell.addEventListener("keydown", function (event) {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();

          if (dayEvents.length > 0) {
            openDayPreview(dayCell, dateKey);
          } else {
            closeDayPreview();
          }
        }
      });

      calendarGridElement.appendChild(dayCell);
    }
  }

  function showError(message) {
    statusElement.hidden = false;
    monthlyElement.hidden = true;
    statusElement.textContent = message;
    statusElement.classList.add("calendar-status--error");
  }

  function setMonthLoadingState(isLoading) {
    monthlyElement.classList.toggle("calendar-monthly--loading", isLoading);
  }

  function openDayPreview(dayCell, dateKey) {
    const dayEvents = currentEventsByDate[dateKey] || [];

    if (dayEvents.length === 0) {
      closeDayPreview();
      return;
    }

    clearScheduledPreviewClose();
    previewDateElement.textContent = formatFullDate(new Date(`${dateKey}T12:00:00`));
    previewListElement.innerHTML = dayEvents.map(function (eventItem, index) {
      const eventTitle = escapeHtml(getEventDisplayTitle(eventItem));
      const timeLabel = escapeHtml(getEventTimeLabel(eventItem));

      return `
        <button class="calendar-day-preview__item" type="button" data-date-key="${dateKey}" data-event-index="${index}">
          <span class="calendar-day-preview__item-time">${timeLabel}</span>
          <span class="calendar-day-preview__item-title">${eventTitle}</span>
        </button>
      `;
    }).join("");

    previewElement.hidden = false;
    positionDayPreview(dayCell);
  }

function positionDayPreview(dayCell) {
  const widgetRect = widgetElement.getBoundingClientRect();
  const dayRect = dayCell.getBoundingClientRect();

  previewElement.style.left = "0px";
  previewElement.style.top = "0px";

  const previewRect = previewElement.getBoundingClientRect();
  const isDesktopHover = window.matchMedia("(hover: hover) and (pointer: fine)").matches;
  const gap = isDesktopHover ? -3 : 8;
  const edgePadding = 8;
  let left = dayRect.left - widgetRect.left;
  let top = dayRect.bottom - widgetRect.top + gap;

  const maxLeft = Math.max(edgePadding, widgetRect.width - previewRect.width - edgePadding);
  left = Math.max(edgePadding, Math.min(left, maxLeft));

  if (top + previewRect.height + edgePadding > widgetRect.height) {
    top = dayRect.top - widgetRect.top - previewRect.height - gap;
  }

  if (top < edgePadding) {
    top = edgePadding;
  }

  previewElement.style.left = `${left}px`;
  previewElement.style.top = `${top}px`;
}

function schedulePreviewClose() {
  clearScheduledPreviewClose();
  previewCloseTimeout = window.setTimeout(closeDayPreview, 220);
}

  function clearScheduledPreviewClose() {
    if (previewCloseTimeout) {
      window.clearTimeout(previewCloseTimeout);
      previewCloseTimeout = null;
    }
  }

  function closeDayPreview() {
    clearScheduledPreviewClose();
    previewElement.hidden = true;
    previewElement.style.left = "";
    previewElement.style.top = "";
    previewListElement.innerHTML = "";
  }

  function openEventModal(eventItem, selectedDate) {
    const eventTitle = escapeHtml(getEventDisplayTitle(eventItem));
    const timeLabel = escapeHtml(getEventTimeLabel(eventItem));
    const dateLabel = escapeHtml(formatFullDate(selectedDate));
    const location = eventItem.location
      ? `<p class="calendar-modal__meta-item"><span class="calendar-modal__meta-label">Location:</span> ${escapeHtml(eventItem.location)}</p>`
      : "";
    const descriptionHtml = formatEventDescriptionHtml(eventItem.description);
    const description = descriptionHtml
      ? `<div class="calendar-modal__description">${descriptionHtml}</div>`
      : "";
    const addToCalendarLink = buildGoogleCalendarAddLink(eventItem);

    modalDateElement.textContent = formatFullDate(selectedDate);
    modalTitleElement.textContent = getEventDisplayTitle(eventItem);
    modalContentElement.innerHTML = `
      <article class="calendar-modal__event">
        <h4 class="calendar-modal__event-title">${eventTitle}</h4>
        <div class="calendar-modal__meta">
          <p class="calendar-modal__meta-item"><span class="calendar-modal__meta-label">Date:</span> ${dateLabel}</p>
          <p class="calendar-modal__meta-item"><span class="calendar-modal__meta-label">Time:</span> ${timeLabel}</p>
          ${location}
        </div>
        ${description}
        <div class="calendar-modal__actions">
          <a class="calendar-modal__link" href="${addToCalendarLink}" target="_blank" rel="noopener noreferrer">Add to Google Calendar</a>
        </div>
      </article>
    `;

    previousBodyOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    modalElement.hidden = false;
    modalContentElement.scrollTop = 0;
    closeDayPreview();

    ensureModalVisibleOnMobile(modalDialogElement, modalElement);

    if (typeof modalDialogElement.focus === "function") {
      modalDialogElement.focus({ preventScroll: true });
    }
  }

  function closeDayModal() {
    modalElement.hidden = true;
    document.body.style.overflow = previousBodyOverflow;
  }

  previousMonthButton.addEventListener("click", function () {
    currentMonthDate = new Date(currentMonthDate.getFullYear(), currentMonthDate.getMonth() - 1, 1);
    loadCalendarEvents();
  });

  nextMonthButton.addEventListener("click", function () {
    currentMonthDate = new Date(currentMonthDate.getFullYear(), currentMonthDate.getMonth() + 1, 1);
    loadCalendarEvents();
  });

  todayButton.addEventListener("click", function () {
    currentMonthDate = new Date();
    loadCalendarEvents();
  });

  previewElement.addEventListener("mouseenter", clearScheduledPreviewClose);
  previewElement.addEventListener("mouseleave", function () {
    if (window.matchMedia("(hover: hover) and (pointer: fine)").matches) {
      schedulePreviewClose();
    }
  });

  previewListElement.addEventListener("click", function (event) {
    const previewButton = event.target.closest(".calendar-day-preview__item");

    if (!previewButton) {
      return;
    }

    event.stopPropagation();

    const dateKey = previewButton.getAttribute("data-date-key");
    const eventIndex = Number(previewButton.getAttribute("data-event-index"));
    const dayEvents = currentEventsByDate[dateKey] || [];
    const eventItem = dayEvents[eventIndex];

    if (!eventItem) {
      return;
    }

    openEventModal(eventItem, new Date(`${dateKey}T12:00:00`));
  });

  modalCloseButton.addEventListener("click", closeDayModal);
  document.addEventListener("click", function (event) {
    if (!previewElement.hidden && !previewElement.contains(event.target) && !calendarGridElement.contains(event.target)) {
      closeDayPreview();
    }

    if (modalElement.hidden) {
      return;
    }

    if (modalDialogElement.contains(event.target)) {
      return;
    }

    if (!modalElement.contains(event.target) || event.target.classList.contains("calendar-modal__backdrop")) {
      closeDayModal();
    }
  });

  document.addEventListener("keydown", function (event) {
    if (event.key === "Escape" && !previewElement.hidden) {
      closeDayPreview();
    }

    if (event.key === "Escape" && !modalElement.hidden) {
      closeDayModal();
    }
  });

  loadCalendarEvents();
}

function getWidgetPart(widgetElement, partName) {
  return widgetElement.querySelector(`[data-calendar-part="${partName}"]`);
}

function getVisibleCalendarRange(referenceDate) {
  const monthStart = new Date(referenceDate.getFullYear(), referenceDate.getMonth(), 1);
  const monthEnd = new Date(referenceDate.getFullYear(), referenceDate.getMonth() + 1, 0);
  const calendarStart = new Date(monthStart);
  const calendarEnd = new Date(monthEnd);

  calendarStart.setDate(monthStart.getDate() - monthStart.getDay());
  calendarEnd.setDate(monthEnd.getDate() + (6 - monthEnd.getDay()));
  calendarEnd.setHours(23, 59, 59, 999);

  return {
    monthStart: monthStart,
    start: calendarStart,
    end: calendarEnd
  };
}

function getMonthCacheKey(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

function groupEventsByDate(events) {
  const groupedEvents = {};

  events.forEach(function (eventItem) {
    const eventDates = getEventDateKeys(eventItem);

    eventDates.forEach(function (dateKey) {
      if (!groupedEvents[dateKey]) {
        groupedEvents[dateKey] = [];
      }

      groupedEvents[dateKey].push(eventItem);
    });
  });

  return groupedEvents;
}

function getEventDateKeys(eventItem) {
  const startValue = eventItem.start?.dateTime || eventItem.start?.date;
  const endValue = eventItem.end?.dateTime || eventItem.end?.date || startValue;
  const isAllDay = Boolean(eventItem.start?.date && !eventItem.start?.dateTime);
  const startDate = new Date(startValue);
  const endDate = new Date(endValue);
  const dateKeys = [];

  if (isAllDay) {
    endDate.setDate(endDate.getDate() - 1);
  }

  if (endDate < startDate) {
    return [formatDateKey(startDate)];
  }

  for (let day = new Date(startDate); day <= endDate; day.setDate(day.getDate() + 1)) {
    dateKeys.push(formatDateKey(day));
  }

  return dateKeys;
}

function formatDateKey(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");

  return `${year}-${month}-${day}`;
}

function getEventTimeLabel(eventItem) {
  const startValue = eventItem.start?.dateTime || eventItem.start?.date;
  const endValue = eventItem.end?.dateTime || eventItem.end?.date;
  const isAllDay = Boolean(eventItem.start?.date && !eventItem.start?.dateTime);

  return formatEventTime(startValue, endValue, isAllDay);
}

function ensureModalVisibleOnMobile(modalDialogElement, modalElement) {
  if (!window.matchMedia("(max-width: 640px)").matches) {
    return;
  }

  window.requestAnimationFrame(function () {
    const modalRect = modalDialogElement.getBoundingClientRect();
    const topPadding = 10;
    const stickyHeaderOffset = getStickyHeaderOffset(modalElement);
    const targetTop = stickyHeaderOffset + topPadding;
    let scrollOffset = 0;

    if (modalRect.top < targetTop) {
      scrollOffset = modalRect.top - targetTop;
    } else if (modalRect.bottom > window.innerHeight - topPadding) {
      scrollOffset = Math.min(
        modalRect.top - targetTop,
        modalRect.bottom - window.innerHeight + topPadding
      );
    }

    if (scrollOffset !== 0) {
      window.scrollBy({
        top: scrollOffset,
        behavior: "smooth"
      });
    }
  });
}

function getStickyHeaderOffset(modalElement) {
  const pageTopElements = Array.from(document.body.querySelectorAll("*")).filter(function (element) {
    if (!element || element === modalElement || modalElement.contains(element)) {
      return false;
    }

    const style = window.getComputedStyle(element);

    if ((style.position !== "fixed" && style.position !== "sticky") || style.display === "none" || style.visibility === "hidden") {
      return false;
    }

    const rect = element.getBoundingClientRect();

    if (rect.height <= 0 || rect.bottom <= 0) {
      return false;
    }

    return rect.top <= 0 || Number.parseFloat(style.top || "0") === 0;
  });

  return pageTopElements.reduce(function (maxOffset, element) {
    const rect = element.getBoundingClientRect();
    return Math.max(maxOffset, Math.min(rect.bottom, window.innerHeight * 0.35));
  }, 0);
}

function getEventDisplayTitle(eventItem) {
  if (eventItem.visibility === "private") {
    return "Private Event";
  }

  return eventItem.summary || "";
}

function buildGoogleCalendarAddLink(eventItem) {
  const title = getEventDisplayTitle(eventItem);
  const details = getPlainDescription(eventItem.description);
  const location = eventItem.location || "";
  const dates = getGoogleCalendarDates(eventItem);

  const parameters = new URLSearchParams({
    action: "TEMPLATE",
    text: title,
    dates: dates
  });

  if (details) {
    parameters.set("details", details);
  }

  if (location) {
    parameters.set("location", location);
  }

  return `https://calendar.google.com/calendar/render?${parameters.toString()}`;
}

function getGoogleCalendarDates(eventItem) {
  const isAllDay = Boolean(eventItem.start?.date && !eventItem.start?.dateTime);

  if (isAllDay) {
    const startDate = (eventItem.start?.date || "").replace(/-/g, "");
    const endDate = (eventItem.end?.date || eventItem.start?.date || "").replace(/-/g, "");

    return `${startDate}/${endDate}`;
  }

  const start = formatGoogleDateTime(eventItem.start?.dateTime || eventItem.start?.date);
  const end = formatGoogleDateTime(eventItem.end?.dateTime || eventItem.end?.dateTime || eventItem.start?.dateTime);

  return `${start}/${end}`;
}

function formatGoogleDateTime(dateString) {
  const date = new Date(dateString);

  return date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
}

function formatFullDate(date) {
  return new Intl.DateTimeFormat("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric"
  }).format(date);
}

function formatEventTime(startValue, endValue, isAllDay) {
  if (isAllDay) return "All day";

  const start = new Date(startValue);
  const end = new Date(endValue);

  const timeFormat = new Intl.DateTimeFormat("en-US", {
    hour: "numeric",
    minute: "2-digit"
  });

  return `${timeFormat.format(start)} - ${timeFormat.format(end)}`;
}

function getPlainDescription(description) {
  if (!description) return "";

  const descriptionContainer = document.createElement("div");
  descriptionContainer.innerHTML = description;
  const textContent = descriptionContainer.textContent || descriptionContainer.innerText || "";

  return textContent.replace(/\s{2,}/g, " ").trim();
}

function formatEventDescriptionHtml(description) {
  if (!description) {
    return "";
  }

  const descriptionContainer = document.createElement("div");
  descriptionContainer.innerHTML = description;

  const html = serializeDescriptionNodes(Array.from(descriptionContainer.childNodes))
    .replace(/(?:<br>\s*){3,}/g, "<br><br>")
    .trim();

  if (html) {
    return html;
  }

  return linkifyText(escapeHtml(getPlainDescription(description)));
}

function serializeDescriptionNodes(nodes) {
  return nodes.map(function (node) {
    return serializeDescriptionNode(node);
  }).join("");
}

function serializeDescriptionNode(node) {
  if (node.nodeType === Node.TEXT_NODE) {
    return linkifyText(escapeHtml(node.textContent || ""));
  }

  if (node.nodeType !== Node.ELEMENT_NODE) {
    return "";
  }

  const tagName = node.tagName.toLowerCase();

  if (tagName === "br") {
    return "<br>";
  }

  if (tagName === "a") {
    const href = node.getAttribute("href") || "";

    if (/^https?:\/\//i.test(href)) {
      const linkText = serializeDescriptionNodes(Array.from(node.childNodes)) || escapeHtml(href);
      return `<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${linkText}</a>`;
    }

    return serializeDescriptionNodes(Array.from(node.childNodes));
  }

  const content = serializeDescriptionNodes(Array.from(node.childNodes));

  if (tagName === "p" || tagName === "div") {
    return content ? `${content}<br><br>` : "";
  }

  if (tagName === "ul" || tagName === "ol") {
    const items = Array.from(node.children).map(function (child) {
      const itemContent = serializeDescriptionNodes(Array.from(child.childNodes)).trim();
      return itemContent ? `&#8226; ${itemContent}` : "";
    }).filter(Boolean);

    return items.length > 0 ? `${items.join("<br>")}<br><br>` : "";
  }

  if (tagName === "li") {
    return serializeDescriptionNodes(Array.from(node.childNodes));
  }

  return content;
}

function linkifyText(text) {
  return text.replace(/(https?:\/\/[^\s<]+)/gi, function (url) {
    return `<a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(url)}</a>`;
  });
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}
