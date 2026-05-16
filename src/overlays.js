import { fetchOverlaysList, fetchOverlayDetail } from "./endpoints.js";

function extractOverlayIds(list) {
  let candidates;
  if (Array.isArray(list)) candidates = list;
  else if (Array.isArray(list?.docs)) candidates = list.docs;
  else if (Array.isArray(list?.overlays)) candidates = list.overlays;
  else if (Array.isArray(list?.items)) candidates = list.items;
  else return [];
  return candidates.map((o) => o?._id ?? o?.id).filter(Boolean);
}

export async function fetchAllOverlays(client, channelId, safeCall) {
  const list = await safeCall("overlays.list", () => fetchOverlaysList(client, channelId));
  if (!list) return { list: null, details: [] };

  const ids = extractOverlayIds(list);
  const details = await Promise.all(
    ids.map(async (id) => {
      const detail = await safeCall(
        "overlays.detail",
        () => fetchOverlayDetail(client, channelId, id),
        { overlayId: id },
      );
      return detail ? { id, detail } : null;
    }),
  );

  return { list, details: details.filter(Boolean) };
}
