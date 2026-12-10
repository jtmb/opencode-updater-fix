# updater-fix

**Make the update button in OpenCode Desktop actually work on Linux.**

[![platform: linux](https://img.shields.io/badge/platform-linux-1f6feb?style=flat-square)](#requirements)
[![root: not required](https://img.shields.io/badge/root-not%20required-2ea44f?style=flat-square)](#what-it-does)
[![license: MIT](https://img.shields.io/badge/license-MIT-blue?style=flat-square)](LICENSE)

> **Use case.** You run OpenCode Desktop on a distro that isn't Debian-based - Arch, Omarchy, Fedora, openSUSE - and its updater is stuck. The sidebar shows a download button, clicking it does nothing useful, and the log ends with:
>
> ```text
> Error: Neither dpkg nor apt command found. Cannot install .deb package.
> ```
>
> This plugin fixes that, once and for all, without root.

---

## The problem

OpenCode Desktop ships Linux updates as a `.deb`, and `electron-updater` installs them by shelling out to `dpkg` or `apt`. Those simply don't exist on Arch and friends, so the update can be *downloaded* but never *installed*. The button keeps coming back, the app stays on the old version.

You can't just `pacman -U` the `.deb` either - it's a Debian package, and the app lives in a root-owned directory.

## What it does

A tiny [OpenCode plugin](https://opencode.ai/docs/plugins/) that loads into the desktop app's main process and replaces only the *install* step of the updater. Instead of calling a package manager, it:

1. unpacks the update package the app already downloaded,
2. installs it into `~/.local/opt/opencode/<version>/`,
3. flips the `current` symlink to the new version,
4. points your desktop launcher at it,
5. relaunches the app.

No `sudo`, no password prompt, no package manager - and the app stays responsive while it runs.

```text
  sidebar button
        │
        ▼
  ┌───────────────┐    dpkg?  apt?   ┌──────────────────────────────┐
  │ built-in      │ ───────────────► │  ✗  update never installs    │
  │ updater       │                  └──────────────────────────────┘
  └───────┬───────┘
          │ patched by this plugin
          ▼
  ┌───────────────┐                  ┌──────────────────────────────┐
  │ unpack + copy │ ───────────────► │  ✓  ~/.local/opt/opencode/…  │
  │ relaunch      │                  │     app reopens, up to date  │
  └───────────────┘                  └──────────────────────────────┘
```

## Requirements

- Linux, with OpenCode Desktop installed from its `.deb` layout (`/opt/OpenCode`, `resources/package-type` = `deb`)
- `bsdtar` (part of libarchive - installed by default on Arch)
- ~1.5 GB free in your home directory while an update runs

## Install

The GUI bundle is committed, so no build step is needed.

```sh
git clone https://github.com/jtmb/opencode-updater-fix ~/.config/opencode/plugins/updater-fix
```

Add it to `~/.config/opencode/opencode.json` (keep anything already there):

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": ["./plugins/updater-fix"],
}
```

Restart the background service once so it picks the plugin up:

```sh
opencode service restart
```

That's it. The next time the sidebar shows an update, click it.

<details>
<summary><strong>Let your agent do it</strong></summary>

Paste this to your coding agent:

> Install the OpenCode plugin from https://github.com/jtmb/opencode-updater-fix :
>
> 1. `git clone https://github.com/jtmb/opencode-updater-fix ~/.config/opencode/plugins/updater-fix`
> 2. Add `"./plugins/updater-fix"` to the `plugins` array in `~/.config/opencode/opencode.json` (create the file with `{"$schema": "https://opencode.ai/config.json"}` if it doesn't exist; merge, don't overwrite).
> 3. Run `opencode service restart`.
> 4. Verify: the desktop app's main log should contain `updater install patched to user-level install`, or `/tmp/opencode/updater-fix.log` exists after the first update.

</details>

## Using it

- **Sidebar button** - the download icon that appears when an update is ready.
- **Settings → General → Updates → Check for updates** - the same flow from the settings page.

After the first update the app runs from `~/.local/opt/opencode/current`, and every later update lands there too. The original `/opt/OpenCode` install stays untouched as a fallback.

## Where things live

| Path | What |
| --- | --- |
| `~/.local/opt/opencode/<version>/` | installed app versions (the previous one is kept) |
| `~/.local/opt/opencode/current` | symlink to the active version |
| `~/.local/share/applications/ai.opencode.desktop` | launcher entry pointing at the active version |
| `/tmp/opencode/updater-fix.log` | what the plugin did, last run |
| `~/.config/ai.opencode.desktop/logs/` | the app's own logs |

## Rollback

```sh
# launch the original system-wide install
/opt/OpenCode/ai.opencode

# restore the system launcher
rm ~/.local/share/applications/ai.opencode.desktop

# stop loading the plugin
# remove "./plugins/updater-fix" from ~/.config/opencode/opencode.json
```

## How it works

OpenCode Desktop's updater UI is itself a GUI plugin, but the actual install is done by `electron-updater`'s `autoUpdater` singleton in the Electron main process. This plugin's GUI `main` setup resolves that exact module instance and shadows its `doInstall` method:

- the update package is the `.deb` already downloaded by the app (`downloadedUpdateHelper.file`),
- extraction is `bsdtar` for the outer `ar` archive and the inner `data.tar.*`,
- the app tree is copied to `~/.local/opt/opencode/<version>` and atomically swapped in,
- `app.relaunch({ execPath })` starts the new version after the old one exits.

The quit that the updater performs right after `doInstall` is held until the copy finishes, which is why the app doesn't freeze or show "not responding".

## Troubleshooting

| Symptom | Check |
| --- | --- |
| Button does nothing | Did you restart the service after installing? Check `/tmp/opencode/updater-fix.log`. |
| `no downloaded update package` | Use **Check for updates** first so the package is downloaded. |
| `Disk quota exceeded` | Free up space in your home directory - an update needs ~1.5 GB. |
| App won't start after an update | Launch `/opt/OpenCode/ai.opencode` or `~/.local/opt/opencode/current/ai.opencode` directly; the log will say why. |

## Development

```sh
npm install
npm run build   # or: npm run watch
```

The GUI bundle is `dist/gui-experimental.cjs` and it is committed, so end users never need a build step.

## License

[MIT](LICENSE)
