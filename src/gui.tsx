import { app } from "electron"
import { Plugin } from "@opencode/plugin/gui"
import fs from "node:fs"
import { installPackage, writeDesktopEntry } from "./install"

declare const require: (id: string) => any

const MARKER = Symbol.for("opencode.updater-fix.patched")

const LOG_FILE = "/tmp/opencode/updater-fix.log"

const log = (...args: unknown[]) => {
  try {
    fs.appendFileSync(LOG_FILE, `${new Date().toISOString()} ${args.map(String).join(" ")}\n`)
  } catch {}
  console.log("[updater-fix]", ...args)
}

/** Reach the app's own module loader so we patch the electron-updater instance the updater UI talks to. */
function appRequire(): (id: string) => any {
  const anchor = `${process.resourcesPath}/app.asar/package.json`
  try {
    const { createRequire } = require("node:module")
    return createRequire(anchor)
  } catch {}
  const mainModule = (process as any).mainModule
  if (mainModule?.require) return mainModule.require.bind(mainModule)
  throw new Error("cannot reach the app's module loader")
}

export default Plugin.define({
  main(ctx) {
    try {
      const updater = appRequire()("electron-updater").autoUpdater

      if (!updater[MARKER]) {
        updater[MARKER] = true
        let installing = false

        updater.doInstall = function (this: any) {
          if (installing) return false
          installing = true

          const debPath: string | null = this.downloadedUpdateHelper?.file ?? this.installerPath
          const realQuit = app.quit
          // The updater quits the app right after doInstall returns. Hold that
          // quit until the install finishes so the app stays responsive.
          ;(app as any).quit = () => {}

          void (async () => {
            try {
              if (!debPath) throw new Error("no downloaded update package")
              const { version, execPath } = await installPackage(debPath)
              writeDesktopEntry(execPath)
              log("installed", version, "- relaunching", execPath)
              ;(app as any).quit = realQuit
              app.relaunch({ execPath })
              realQuit.call(app)
            } catch (error) {
              ;(app as any).quit = realQuit
              installing = false
              // Let the update button try again.
              this.quitAndInstallCalled = false
              log("install failed", error)
              this.dispatchError?.(error instanceof Error ? error : new Error(String(error)))
            }
          })()

          return true
        }
      }
      ctx.log.write("info", "updater install patched to user-level install")
    } catch (error) {
      ctx.log.write("error", `updater-fix not applied: ${String(error)}`)
    }
  },
})
