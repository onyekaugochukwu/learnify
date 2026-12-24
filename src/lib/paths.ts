/**
 * Every school-scoped URL is built here. To move to subdomains later,
 * change this function and the school resolver in the [school] layout.
 */
export function schoolPath(slug: string, path = "") {
  return `/s/${slug}${path}`;
}
