export function getSafeCustomerRedirect(
  destination: string | null,
  origin: string,
): string | null {
  if (!destination) return null;

  let url: URL;
  try {
    url = new URL(destination, origin);
  } catch {
    return null;
  }

  if (url.origin !== origin) return null;

  if (url.pathname === "/settings/register" && !url.search && !url.hash) {
    return url.pathname;
  }

  const destinationsWithoutQuery = new Set([
    "/home",
    "/queue",
    "/history",
    "/settings",
    "/settings/queue-codes",
    "/indox",
    "/inbox",
  ]);
  if (
    destinationsWithoutQuery.has(url.pathname) &&
    !url.search &&
    !url.hash
  ) {
    return url.pathname;
  }

  if (/^\/(home|queue)\/[A-Za-z0-9_-]+$/.test(url.pathname) && !url.hash) {
    if (!url.search) return url.pathname;

    const searchEntries = [...url.searchParams.entries()];
    if (
      /^\/(home|queue)\//.test(url.pathname) &&
      searchEntries.length === 1 &&
      searchEntries[0]?.[0] === "join" &&
      /^[A-Za-z0-9_-]+$/.test(searchEntries[0][1])
    ) {
      return `${url.pathname}?join=${encodeURIComponent(searchEntries[0][1])}`;
    }
  }

  return null;
}
