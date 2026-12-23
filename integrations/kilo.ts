import { spawnSync } from "node:child_process"
import { homedir } from "node:os"
import { join } from "node:path"

// Approved lessons from zakera. The first message of a session asks once; the answer joins the system
// prompt of every call in that session. Copy this file to ~/.config/kilo/plugin/zakera.ts.
const ZAKERA = process.env.ZAKERA_BIN || join(homedir(), ".zakera/bin/zakera")

export const ZakeraPlugin = async ({ directory }: { directory: string }) => {
  const memory = new Map<string, string>()
  return {
    "chat.message": async ({ sessionID }: any, output: any) => {
      if (memory.has(sessionID)) return
      const prompt = output.parts.map((part: any) => (part.type === "text" ? part.text : "")).filter(Boolean).join("\n")
      try {
        const result = spawnSync(ZAKERA, ["hook", "first-turn", "--runtime=kilo"], {
          input: JSON.stringify({ cwd: directory, prompt }), encoding: "utf8", timeout: 5000,
        })
        // No answer in time, or an empty one: nothing is kept, so the next message asks again.
        if (result.status === 0 && result.stdout.trim()) memory.set(sessionID, JSON.parse(result.stdout).context ?? "")
      } catch {
        // Memory is an extra: the turn goes on without it.
      }
    },
    "experimental.chat.system.transform": async ({ sessionID }: any, output: any) => {
      const context = sessionID ? memory.get(sessionID) : ""
      if (context) output.system.push(context)
    },
  }
}

export default ZakeraPlugin
