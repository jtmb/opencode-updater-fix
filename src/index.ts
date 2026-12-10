import { Plugin } from "@opencode/plugin"

// The GUI part (./gui-experimental) does all the work. A GUI plugin needs a
// server part to load at all, so this one is intentionally empty.
export default Plugin.define({
  id: "updater-fix",
  setup() {},
})
