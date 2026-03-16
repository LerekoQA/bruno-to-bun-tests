/**
 * Find a specific cookie from the set-cookie response header.
 * Handles both single-cookie (string) and multi-cookie (array) responses.
 */
function findCookie(res, name) {
  const cookies = res.getHeader("set-cookie");
  if (Array.isArray(cookies)) {
    return cookies.find(c => c.startsWith(name + "="));
  }
  return cookies && cookies.startsWith(name + "=") ? cookies : undefined;
}

module.exports = { findCookie };
