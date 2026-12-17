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

  if (url.pathname === "/home" && !url.search && !url.hash) {
    return url.pathname;
  }

  if (!/^\/home\/[A-Za-z0-9_-]+$/.test(url.pathname) || url.hash) {
    return null;
  }

  const searchEntries = [...url.searchParams.entries()];
  if (
    searchEntries.length !== 1 ||
    searchEntries[0]?.[0] !== "join" ||
    !/^[A-Za-z0-9_-]+$/.test(searchEntries[0][1])
  ) {
    return null;
  }

  return `${url.pathname}?join=${encodeURIComponent(searchEntries[0][1])}`;
}
