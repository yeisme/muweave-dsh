import { access, constants as fsConstants, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'

export async function resolveGoMuweaveBin(env: NodeJS.ProcessEnv = process.env): Promise<string | null> {
  const envBin = env.MUWEAVE_BIN
  const candidate =
    envBin !== undefined
      ? envBin.trim()
      : path.join(homedir(), '.yeisme', 'bin', 'muweave')
  if (!candidate) return null
  try {
    const info = await stat(candidate)
    if (!info.isFile()) return null
    await access(candidate, fsConstants.X_OK)
    return candidate
  } catch {
    return null
  }
}
