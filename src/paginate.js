// Walk offset/limit pagination, returning the envelope shape with items merged.
// Lossless on data values; collapses transport-level pagination.
export async function paginateOffset({ fetchPage, itemsKey, totalKey = "total", pageSize = 100 }) {
  const all = [];
  let offset = 0;
  let envelope = null;

  while (true) {
    const page = await fetchPage({ limit: pageSize, offset });
    envelope = page;
    const items = page?.[itemsKey];
    if (!Array.isArray(items)) {
      throw new Error(`paginateOffset: expected array at "${itemsKey}", got ${typeof items}`);
    }
    all.push(...items);

    const total = page?.[totalKey];
    if (typeof total === "number" && all.length >= total) break;
    if (items.length < pageSize) break;
    offset += items.length;
  }

  return { ...envelope, [itemsKey]: all };
}
