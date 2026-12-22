import * as NodeModule from "node:module";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";

import * as HostProcess from "@t3tools/shared/HostProcess";

// A single-executable server resolves packages on disk only through `require`.
const requireForKoffi = NodeModule.createRequire(import.meta.url);

class CodexWindowsAppsRegistryError extends Schema.TaggedError<CodexWindowsAppsRegistryError>()(
  "CodexWindowsAppsRegistryError",
  {
    cause: Schema.Defect(),
  },
) {}

const WINDOWS_APPS_PACKAGES_SUBKEY =
  "Software\\Classes\\Local Settings\\Software\\Microsoft\\Windows\\CurrentVersion\\AppModel\\Repository\\Packages";
const CODEX_PACKAGE_PREFIX = "OpenAI.Codex_";
const WINDOWS_APPS_CODEX_PACKAGE_RE =
  /([A-Za-z]:(?:\\{1,2}|\/)[^"'`;\r\n]*?WindowsApps)((?:\\{1,2}|\/))(OpenAI\.Codex_\d+(?:\.\d+)+_[A-Za-z0-9]+__[A-Za-z0-9]+)(?=(?:\\{1,2}|\/)|["'`\s]|$)/gi;
const CODEX_PACKAGE_VERSION_RE = /^OpenAI\.Codex_(\d+(?:\.\d+)*)_/i;

export type InstalledCodexPackagesReader = () => Promise<ReadonlyArray<string>>;

export const InstalledCodexWindowsAppsPackages = Context.Reference<
  InstalledCodexPackagesReader | undefined
>("@t3tools/server/provider/Drivers/InstalledCodexWindowsAppsPackages", {
  defaultValue: () => undefined,
});

function normalizeWindowsPath(rawPath: string): string {
  return rawPath.replace(/\\{2,}|\/+/g, "\\");
}

function compareCodexPackageVersionsDesc(left: string, right: string): number {
  const leftParts =
    CODEX_PACKAGE_VERSION_RE.exec(left)?.[1]
      ?.split(".")
      .map((part) => Number.parseInt(part, 10)) ?? [];
  const rightParts =
    CODEX_PACKAGE_VERSION_RE.exec(right)?.[1]
      ?.split(".")
      .map((part) => Number.parseInt(part, 10)) ?? [];
  const length = Math.max(leftParts.length, rightParts.length);
  for (let index = 0; index < length; index++) {
    const delta = (rightParts[index] ?? 0) - (leftParts[index] ?? 0);
    if (delta !== 0) return delta;
  }
  return right.localeCompare(left);
}

async function readInstalledCodexPackagesFromRegistry(): Promise<ReadonlyArray<string>> {
  const koffi = requireForKoffi("koffi") as typeof import("koffi");
  const advapi32 = koffi.load("advapi32.dll");
  const RegOpenKeyExW = advapi32.func("__stdcall", "RegOpenKeyExW", "int32", [
    "intptr_t",
    "str16",
    "uint32",
    "uint32",
    "void *",
  ]);
  const RegEnumKeyExW = advapi32.func("__stdcall", "RegEnumKeyExW", "int32", [
    "intptr_t",
    "uint32",
    "void *",
    "void *",
    "void *",
    "void *",
    "void *",
    "void *",
  ]);
  const RegCloseKey = advapi32.func("__stdcall", "RegCloseKey", "int32", ["intptr_t"]);

  const HKEY_CURRENT_USER = 0x80000001;
  const KEY_ENUMERATE_SUB_KEYS = 0x0008;
  const ERROR_NO_MORE_ITEMS = 259;

  const pointerSize = koffi.sizeof("void *");
  const hKeyBuf = Buffer.alloc(pointerSize);
  const openStatus = RegOpenKeyExW(
    HKEY_CURRENT_USER,
    WINDOWS_APPS_PACKAGES_SUBKEY,
    0,
    KEY_ENUMERATE_SUB_KEYS,
    hKeyBuf,
  );
  if (openStatus !== 0) return [];

  const hKey = pointerSize === 8 ? hKeyBuf.readBigUInt64LE(0) : hKeyBuf.readUInt32LE(0);
  try {
    const matches: Array<string> = [];
    const maxChars = 256;
    const nameBuf = Buffer.alloc(maxChars * 2);
    const lenBuf = Buffer.alloc(4);
    for (let index = 0; ; index++) {
      lenBuf.writeUInt32LE(maxChars, 0);
      const status = RegEnumKeyExW(hKey, index, nameBuf, lenBuf, null, null, null, null);
      if (status === ERROR_NO_MORE_ITEMS || status !== 0) break;
      const chars = lenBuf.readUInt32LE(0);
      const name = nameBuf.subarray(0, chars * 2).toString("utf16le");
      if (name.startsWith(CODEX_PACKAGE_PREFIX)) {
        matches.push(name);
      }
    }
    return matches;
  } finally {
    RegCloseKey(hKey);
  }
}

const collectBundledMcpJsonFiles = Effect.fn("CodexWindowsAppsRepair.collectBundledMcpJsonFiles")(
  function* (
    fileSystem: FileSystem.FileSystem,
    path: Path.Path,
    directoryPath: string,
    remainingDepth: number,
  ): Effect.fn.Return<ReadonlyArray<string>> {
    if (remainingDepth < 0) return [];
    const entries = yield* fileSystem
      .readDirectory(directoryPath)
      .pipe(Effect.orElseSucceed(() => [] as ReadonlyArray<string>));
    const results: Array<string> = [];
    for (const entry of entries) {
      const fullPath = path.join(directoryPath, entry);
      if (entry === ".mcp.json") {
        results.push(fullPath);
        continue;
      }
      if (remainingDepth === 0) continue;
      const isDirectory = yield* fileSystem.stat(fullPath).pipe(
        Effect.map((info) => info.type === "Directory"),
        Effect.orElseSucceed(() => false),
      );
      if (isDirectory) {
        const nested = yield* collectBundledMcpJsonFiles(
          fileSystem,
          path,
          fullPath,
          remainingDepth - 1,
        );
        results.push(...nested);
      }
    }
    return results;
  },
);

interface ReferencedWindowsAppsPackage {
  readonly windowsAppsDir: string;
  readonly packageName: string;
}

function extractReferencedCodexPackages(
  content: string,
): ReadonlyArray<ReferencedWindowsAppsPackage> {
  const seen = new Map<string, ReferencedWindowsAppsPackage>();
  for (const match of content.matchAll(WINDOWS_APPS_CODEX_PACKAGE_RE)) {
    const rawDir = match[1];
    const packageName = match[3];
    if (!rawDir || !packageName) continue;
    const windowsAppsDir = normalizeWindowsPath(rawDir);
    const key = `${windowsAppsDir.toLowerCase()}|${packageName.toLowerCase()}`;
    if (!seen.has(key)) {
      seen.set(key, { windowsAppsDir, packageName });
    }
  }
  return [...seen.values()];
}

export const repairStaleCodexWindowsAppsPaths = Effect.fn(
  "CodexWindowsAppsRepair.repairStaleCodexWindowsAppsPaths",
)(function* (
  sharedHomePath: string,
): Effect.fn.Return<number, never, FileSystem.FileSystem | Path.Path> {
  if (!(yield* HostProcess.isWindows)) return 0;

  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const customReader = yield* InstalledCodexWindowsAppsPackages;

  const bundledRoot = path.join(sharedHomePath, "plugins", "cache", "openai-bundled");
  const mcpJsonFiles = yield* collectBundledMcpJsonFiles(fileSystem, path, bundledRoot, 3);
  const candidateFiles = [path.join(sharedHomePath, "config.toml"), ...mcpJsonFiles];

  const fileContents: Array<{ readonly filePath: string; readonly content: string }> = [];
  const referencedByKey = new Map<string, ReferencedWindowsAppsPackage>();

  for (const filePath of candidateFiles) {
    const content = yield* fileSystem
      .readFileString(filePath)
      .pipe(Effect.orElseSucceed(() => undefined));
    if (content === undefined) continue;
    const references = extractReferencedCodexPackages(content);
    if (references.length === 0) continue;
    fileContents.push({ filePath, content });
    for (const ref of references) {
      const key = `${ref.windowsAppsDir.toLowerCase()}|${ref.packageName.toLowerCase()}`;
      referencedByKey.set(key, ref);
    }
  }

  if (referencedByKey.size === 0) return 0;

  const staleKeys = new Set<string>();
  const staleDirs = new Set<string>();
  for (const [key, ref] of referencedByKey) {
    const exists = yield* fileSystem
      .exists(path.join(ref.windowsAppsDir, ref.packageName))
      .pipe(Effect.orElseSucceed(() => false));
    if (!exists) {
      staleKeys.add(key);
      staleDirs.add(ref.windowsAppsDir);
    }
  }

  if (staleKeys.size === 0) return 0;

  const installedPackages = yield* Effect.tryPromise({
    try: () => (customReader ? customReader() : readInstalledCodexPackagesFromRegistry()),
    catch: (cause) => new CodexWindowsAppsRegistryError({ cause }),
  }).pipe(
    Effect.tapError((cause) =>
      Effect.logDebug("Could not query installed OpenAI.Codex WindowsApps packages.", { cause }),
    ),
    Effect.orElseSucceed(() => [] as ReadonlyArray<string>),
  );

  const sortedCandidates = [...new Set(installedPackages)]
    .filter((name) => name.startsWith(CODEX_PACKAGE_PREFIX))
    .toSorted(compareCodexPackageVersionsDesc);

  if (sortedCandidates.length === 0) return 0;

  const replacementByDir = new Map<string, string>();
  for (const dir of staleDirs) {
    for (const candidate of sortedCandidates) {
      const exists = yield* fileSystem
        .exists(path.join(dir, candidate))
        .pipe(Effect.orElseSucceed(() => false));
      if (exists) {
        replacementByDir.set(dir.toLowerCase(), candidate);
        break;
      }
    }
  }

  if (replacementByDir.size === 0) return 0;

  let updatedFileCount = 0;
  for (const { filePath, content } of fileContents) {
    const nextContent = content.replace(
      WINDOWS_APPS_CODEX_PACKAGE_RE,
      (fullMatch, rawDir: string, sep: string, packageName: string) => {
        const normalizedDir = normalizeWindowsPath(rawDir);
        const key = `${normalizedDir.toLowerCase()}|${packageName.toLowerCase()}`;
        if (!staleKeys.has(key)) return fullMatch;
        const replacement = replacementByDir.get(normalizedDir.toLowerCase());
        if (!replacement || replacement === packageName) return fullMatch;
        return `${rawDir}${sep}${replacement}`;
      },
    );

    if (nextContent === content) continue;

    const written = yield* fileSystem.writeFileString(filePath, nextContent).pipe(
      Effect.as(true),
      Effect.catch((cause) =>
        Effect.logWarning("Failed to update stale OpenAI.Codex WindowsApps paths.", {
          filePath,
          cause,
        }).pipe(Effect.as(false)),
      ),
    );
    if (written) {
      updatedFileCount += 1;
      yield* Effect.logInfo("Repaired stale OpenAI.Codex WindowsApps paths.", { filePath });
    }
  }

  return updatedFileCount;
});
