// @effect-diagnostics nodeBuiltinImport:off - resolves a real file in a checkout path on disk.
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeURL from "node:url";

import { expect, it } from "vite-plus/test";

import { aliasPath } from "../vite/aliasPath";

it("resolves an alias to a loadable file when the checkout path contains spaces", async () => {
  const root = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "t3 alias path "));
  try {
    const target = NodePath.join(root, "src", "fonts-cjk.ts");
    await NodeFSP.mkdir(NodePath.dirname(target), { recursive: true });
    await NodeFSP.writeFile(target, "export const CJK_FONT_ASSET_URLS = undefined;\n");
    const configUrl = NodeURL.pathToFileURL(NodePath.join(root, "vite.config.ts")).href;

    const resolved = aliasPath("./src/fonts-cjk.ts", configUrl);

    expect(resolved).toBe(target);
    expect(await NodeFSP.readFile(resolved, "utf8")).toContain("CJK_FONT_ASSET_URLS");
  } finally {
    await NodeFSP.rm(root, { recursive: true, force: true });
  }
});
