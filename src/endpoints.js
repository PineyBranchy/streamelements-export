import { paginateOffset } from "./paginate.js";

export const fetchChannel = (c) => c.get("/channels/me");

export const fetchCommandsCustom = (c, ch) => c.get(`/bot/commands/${ch}`);
export const fetchCommandsDefault = (c, ch) => c.get(`/bot/commands/${ch}/default`);
export const fetchTimers = (c, ch) => c.get(`/bot/timers/${ch}`);
export const fetchModules = (c, ch) => c.get(`/bot/modules/${ch}`);
export const fetchSpamFilters = (c, ch) => c.get(`/bot/filters/${ch}`);
export const fetchBot = (c, ch) => c.get(`/bot/${ch}`);
export const fetchCounters = (c, ch) => c.get(`/bot/${ch}/counters`);
export const fetchLoyaltySettings = (c, ch) => c.get(`/loyalty/${ch}`);
export const fetchTipping = (c, ch) => c.get(`/tipping/${ch}`);
export const fetchStoreItems = (c, ch) => c.get(`/store/${ch}/items`);
export const fetchOverlaysList = (c, ch) => c.get(`/overlays/${ch}`);
export const fetchOverlayDetail = (c, ch, id) => c.get(`/overlays/${ch}/${id}`);

export const fetchQuotes = (c, ch) =>
  paginateOffset({
    fetchPage: ({ limit, offset }) => c.get(`/bot/quotes/${ch}`, { query: { limit, offset } }),
    itemsKey: "quotes",
    totalKey: "total",
    pageSize: 100,
  });

export const fetchPointsTop = (c, ch) =>
  paginateOffset({
    fetchPage: ({ limit, offset }) => c.get(`/points/${ch}/top`, { query: { limit, offset } }),
    itemsKey: "users",
    totalKey: "_total",
    pageSize: 1000,
  });

export const fetchPointsAlltime = (c, ch) =>
  paginateOffset({
    fetchPage: ({ limit, offset }) => c.get(`/points/${ch}/alltime`, { query: { limit, offset } }),
    itemsKey: "users",
    totalKey: "_total",
    pageSize: 1000,
  });

export const fetchUploadsInventory = (c, ch) =>
  paginateOffset({
    fetchPage: ({ limit, offset }) => c.get(`/uploads/${ch}`, { query: { limit, offset } }),
    itemsKey: "uploads",
    totalKey: "total",
    pageSize: 100,
  });
