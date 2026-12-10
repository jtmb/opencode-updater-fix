import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { execFile } from "node:child_process"
import { promisify } from "node:util"

const run = promisify(execFile)

export interface Installed {
  version: string
  execPath: string
}

/**
 * Install a downloaded OpenCode desktop package (.deb) into a user-writable
 * tree, so updates need no root. Returns the executable to relaunch.
 */
export async function installPackage(debPath: string): Promise<Installed> {
  if (!fs.existsSync(debPath)) throw new Error(`update package not found: ${debPath}`)

  const root = path.join(os.homedir(), ".local", "opt", "opencode")
  await fs.promises.mkdir(root, { recursive: true })
  // Stage on the same filesystem as the install target: /tmp is a small
  // tmpfs on many systems and cannot hold an unpacked desktop app.
  for (const stale of (await fs.promises.readdir(root)).filter((name) => name.startsWith(".staging-"))) {
    await fs.promises.rm(path.join(root, stale), { recursive: true, force: true })
  }
  const staging = await fs.promises.mkdtemp(path.join(root, ".staging-"))
  try {
    await run("bsdtar", ["-xf", debPath, "-C", staging])
    const dataTar = (await fs.promises.readdir(staging)).find((name) => name.startsWith("data.tar"))
    if (!dataTar) throw new Error(`no data.tar in ${debPath}`)
    await run("bsdtar", ["-xf", path.join(staging, dataTar), "-C", staging])

    const pkgApp = path.join(staging, "opt", "OpenCode")
    if (!fs.existsSync(pkgApp)) throw new Error(`no opt/OpenCode in ${debPath}`)

    const version = versionOf(pkgApp)
    const dest = path.join(root, version)
    const tmpDest = path.join(root, `.tmp-${version}-${Date.now()}`)
    await fs.promises.cp(pkgApp, tmpDest, { recursive: true })
    // The setuid helper cannot work in a user-owned tree; Chromium then uses
    // its user-namespace sandbox instead.
    try {
      await fs.promises.chmod(path.join(tmpDest, "chrome-sandbox"), 0o755)
    } catch {}

    await fs.promises.rm(dest, { recursive: true, force: true })
    await fs.promises.rename(tmpDest, dest)

    const current = path.join(root, "current")
    const linkTmp = path.join(root, `.current-${Date.now()}`)
    await fs.promises.symlink(dest, linkTmp)
    await fs.promises.rename(linkTmp, current)

    prune(root, dest)
    return { version, execPath: path.join(current, "ai.opencode") }
  } finally {
    await fs.promises.rm(staging, { recursive: true, force: true })
  }
}

/** Point the desktop launcher at the user-level install. */
export function writeDesktopEntry(execPath: string) {
  const dir = path.join(os.homedir(), ".local", "share", "applications")
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(
    path.join(dir, "ai.opencode.desktop"),
    [
      "[Desktop Entry]",
      "Name=OpenCode",
      `Exec=${execPath} %U`,
      "Terminal=false",
      "Type=Application",
      "Icon=ai.opencode",
      "StartupWMClass=ai.opencode.desktop",
      "MimeType=x-scheme-handler/opencode;",
      "Categories=Development;",
      "",
    ].join("\n"),
  )
}

function versionOf(pkgApp: string) {
  try {
    const raw = fs.readFileSync(path.join(pkgApp, "resources", "opencode-cli.version"), "utf8").trim()
    if (/^[0-9A-Za-z.-]+$/.test(raw)) return raw
  } catch {}
  return `update-${Date.now()}`
}

/** Keep the new version and the previous one, drop the rest. */
function prune(root: string, keep: string) {
  const versions = fs
    .readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith(".") && entry.name !== "current")
    .map((entry) => ({ name: entry.name, at: fs.statSync(path.join(root, entry.name)).mtimeMs }))
    .sort((a, b) => b.at - a.at)
  const kept = new Set([path.basename(keep), versions.find((v) => v.name !== path.basename(keep))?.name])
  for (const version of versions) {
    if (!kept.has(version.name)) fs.rmSync(path.join(root, version.name), { recursive: true, force: true })
  }
}
