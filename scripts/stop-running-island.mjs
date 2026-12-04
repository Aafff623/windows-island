import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

if (process.platform === "win32") {
  const native = fileURLToPath(new URL("../src-tauri/", import.meta.url));
  const target = process.env.CARGO_TARGET_DIR ?? path.join(native, "target");
  const executable = path.resolve(native, target, "debug", "ai-native-island.exe");
  execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", `
    $ErrorActionPreference = 'Stop'
    $expected = $env:ISLAND_DEV_EXE
    foreach ($candidate in Get-Process -Name 'ai-native-island' -ErrorAction SilentlyContinue) {
      if ($candidate.Path -ne $expected) { continue }
      Stop-Process -InputObject $candidate
      Wait-Process -InputObject $candidate -Timeout 5 -ErrorAction SilentlyContinue
      if (!$candidate.HasExited) { throw "The workspace debug process did not exit." }
    }
    exit 0
  `], { env: { ...process.env, ISLAND_DEV_EXE: executable }, stdio: "inherit", windowsHide: true });
}
