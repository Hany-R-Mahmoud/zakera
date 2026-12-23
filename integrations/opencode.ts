import { spawnSync } from "node:child_process"
import { homedir } from "node:os"
import { join } from "node:path"
import type { Plugin } from "@opencode-ai/plugin"

// Approved lessons from zakera. The first message of a session asks once; the answer joins the system
// prompt of every call in that session. Copy this file to ~/.config/opencode/plugins/zakera.ts.
const ZAKERA = process.env.ZAKERA_BIN || join(homedir(), ".zakera/bin/zakera")

export const ZakeraPlugin: Plugin = async ({ directory }) => {
  const memory = new Map<string, string>()
  return {
    "chat.message": async ({ sessionID }, output) => {
      if (memory.has(sessionID)) return
      const prompt = output.parts.map((part) => (part.type === "text" ? part.text : "")).filter(Boolean).join("\n")
      try {
        const result = spawnSync(ZAKERA, ["hook", "first-turn", "--runtime=opencode"], {
          input: JSON.stringify({ cwd: directory, prompt }), encoding: "utf8", timeout: 5000,
        })
        // No answer in time, or an empty one: nothing is kept, so the next message asks again.
        if (result.status === 0 && result.stdout.trim()) memory.set(sessionID, JSON.parse(result.stdout).context ?? "")
      } catch {
        // Memory is an extra: the turn goes on without it.
      }
    },
    "experimental.chat.system.transform": async ({ sessionID }, output) => {
      const context = sessionID ? memory.get(sessionID) : ""
      if (context) output.system.push(context)
    },
  }
}

export default ZakeraPlugin
