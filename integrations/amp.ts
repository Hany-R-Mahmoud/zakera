import { spawnSync } from "node:child_process"
import { homedir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import type { PluginAPI } from "@ampcode/plugin"

// Approved lessons from zakera. zakera answers only the first message of a thread; later messages get
// nothing. Copy this file to ~/.config/amp/plugins/zakera.ts.
const ZAKERA = process.env.ZAKERA_BIN || join(homedir(), ".zakera/bin/zakera")

export default function (amp: PluginAPI) {
  amp.on("agent.start", async (event) => {
    try {
      const root = amp.system?.workspaceRoot
      const cwd = root ? fileURLToPath(String(root)) : process.cwd()
      const result = spawnSync(ZAKERA, ["hook", "first-turn", "--runtime=amp"], {
        input: JSON.stringify({ session_id: event.thread.id, cwd, prompt: event.message }), encoding: "utf8", timeout: 5000,
      })
      const content = JSON.parse(result.stdout || "{}").context
      return content ? { message: { content } } : undefined
    } catch {
      return undefined // Memory is an extra: the turn goes on without it.
    }
  })
}
