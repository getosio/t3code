import * as NodeURL from "node:url";

/**
 * The file an alias points at, relative to the module at `baseUrl`, as a
 * filesystem path. A URL's `pathname` stays percent-encoded, so a checkout
 * under a folder with a space in its name ("Application Support") named a
 * file that does not exist.
 */
export function aliasPath(relative: string, baseUrl: string): string {
  return NodeURL.fileURLToPath(new URL(relative, baseUrl));
}
