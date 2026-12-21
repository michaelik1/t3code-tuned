import * as NodeServices from "@effect/platform-node/NodeServices";
import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";

import * as HostProcess from "@t3tools/shared/HostProcess";
import {
  InstalledCodexWindowsAppsPackages,
  repairStaleCodexWindowsAppsPaths,
} from "./CodexWindowsAppsRepair.ts";

const makeTempDir = Effect.fn("CodexWindowsAppsRepair.test.makeTempDir")(function* (
  prefix: string,
) {
  const fileSystem = yield* FileSystem.FileSystem;
  return yield* fileSystem.makeTempDirectoryScoped({ prefix });
});

const writeTextFile = Effect.fn("CodexWindowsAppsRepair.test.writeTextFile")(function* (
  filePath: string,
  contents: string,
) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  yield* fileSystem.makeDirectory(path.dirname(filePath), { recursive: true });
  yield* fileSystem.writeFileString(filePath, contents);
});

it.layer(NodeServices.layer)("CodexWindowsAppsRepair", (it) => {
  describe("repairStaleCodexWindowsAppsPaths", () => {
    it.effect("repairs stale OpenAI.Codex paths in config.toml and bundled .mcp.json", () =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const root = yield* makeTempDir("t3code-codex-winapps-");
        const fakeWindowsApps = path.join(root, "WindowsApps");
        const oldPkg = "OpenAI.Codex_26.1212.4238.0_x64__2p2nqsd0c76g0";
        const newPkg = "OpenAI.Codex_26.1215.2850.0_x64__2p2nqsd0c76g0";
        const sharedHome = path.join(root, ".codex");

        // Only the new package directory exists.
        yield* fileSystem.makeDirectory(path.join(fakeWindowsApps, newPkg), { recursive: true });

        // Use a Windows-style drive path when running on Windows; otherwise test with an explicit C:\-style dir in memory.
        const winAppsBackslash = fakeWindowsApps.replace(/\//g, "\\");
        const winAppsDoubleBackslash = winAppsBackslash.replace(/\\/g, "\\\\");

        if (!/^[A-Za-z]:\\/.test(winAppsBackslash)) {
          // On non-Windows hosts temp dirs don't have drive letters; verify no-op safety.
          const count = yield* repairStaleCodexWindowsAppsPaths(sharedHome).pipe(
            Effect.provideService(HostProcess.Platform, "linux"),
          );
          expect(count).toBe(0);
          return;
        }

        const configPath = path.join(sharedHome, "config.toml");
        const mcpJsonPath = path.join(
          sharedHome,
          "plugins",
          "cache",
          "openai-bundled",
          "unified-computer-use",
          "26.1201.41126",
          ".mcp.json",
        );

        yield* writeTextFile(
          configPath,
          [
            `notify = [ "${winAppsDoubleBackslash}\\\\${oldPkg}\\\\app\\\\resources\\\\codex-computer-use.exe", "turn-ended" ]`,
            `[mcp_servers.node_repl]`,
            `command = '${winAppsBackslash}\\${oldPkg}\\app\\resources\\cua_node\\bin\\node_repl.exe'`,
            `NODE_REPL_TRUSTED_CODE_PATHS = 'C:\\Users\\me\\.codex;${winAppsBackslash}\\${oldPkg}\\app\\resources\\cua_node\\bin\\node_modules'`,
          ].join("\n"),
        );

        yield* writeTextFile(
          mcpJsonPath,
          JSON.stringify(
            {
              mcpServers: {
                cua_repl: {
                  command: `${winAppsBackslash}\\${oldPkg}\\app\\resources\\cua_node\\bin\\node_repl.exe`,
                },
              },
            },
            null,
            2,
          ),
        );

        const updated = yield* repairStaleCodexWindowsAppsPaths(sharedHome).pipe(
          Effect.provideService(HostProcess.Platform, "win32"),
          Effect.provideService(InstalledCodexWindowsAppsPackages, async () => [
            "OpenAI.Codex_26.1210.1000.0_x64__2p2nqsd0c76g0",
            newPkg,
          ]),
        );

        expect(updated).toBe(2);

        const nextConfig = yield* fileSystem.readFileString(configPath);
        expect(nextConfig).not.toContain(oldPkg);
        expect(nextConfig).toContain(`${winAppsDoubleBackslash}\\\\${newPkg}\\\\app`);
        expect(nextConfig).toContain(`'${winAppsBackslash}\\${newPkg}\\app`);
        expect(nextConfig).toContain(`;${winAppsBackslash}\\${newPkg}\\app`);

        const nextMcp = yield* fileSystem.readFileString(mcpJsonPath);
        expect(nextMcp).not.toContain(oldPkg);
        expect(nextMcp).toContain(newPkg);
      }),
    );

    it.effect("is a no-op when referenced package still exists on disk", () =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const root = yield* makeTempDir("t3code-codex-winapps-fresh-");
        const fakeWindowsApps = path.join(root, "WindowsApps");
        const currentPkg = "OpenAI.Codex_26.1215.2850.0_x64__2p2nqsd0c76g0";
        const sharedHome = path.join(root, ".codex");

        yield* fileSystem.makeDirectory(path.join(fakeWindowsApps, currentPkg), {
          recursive: true,
        });

        const winAppsBackslash = fakeWindowsApps.replace(/\//g, "\\");
        if (!/^[A-Za-z]:\\/.test(winAppsBackslash)) return;

        const configPath = path.join(sharedHome, "config.toml");
        const original = `command = '${winAppsBackslash}\\${currentPkg}\\app\\resources\\node_repl.exe'\n`;
        yield* writeTextFile(configPath, original);

        let readerCalled = false;
        const updated = yield* repairStaleCodexWindowsAppsPaths(sharedHome).pipe(
          Effect.provideService(HostProcess.Platform, "win32"),
          Effect.provideService(InstalledCodexWindowsAppsPackages, async () => {
            readerCalled = true;
            return ["OpenAI.Codex_26.1220.0.0_x64__2p2nqsd0c76g0"];
          }),
        );

        expect(updated).toBe(0);
        expect(readerCalled).toBe(false);
        expect(yield* fileSystem.readFileString(configPath)).toBe(original);
      }),
    );
  });
});
