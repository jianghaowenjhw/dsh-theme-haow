// Host entry: registers Haow's profile-scoped style store over DSH's owner-only
// Connection RPC channel. No tools, prompts, model calls, or extra network
// ports. Importing or activating this module touches no files; the client's
// load/save RPC calls do all disk work inside the current profile directory.
import { registerHaowStorage } from './src/storage.js'

export function apply(ctx) {
  registerHaowStorage(ctx)
}
