// node-pty's macOS prebuild ships spawn-helper without the execute bit, so
// every PTY spawn would fail with EACCES until it is restored.
import { chmodSync, existsSync } from 'node:fs'
for (const arch of ['arm64', 'x64']) {
  const helper = `node_modules/node-pty/prebuilds/darwin-${arch}/spawn-helper`
  if (existsSync(helper)) chmodSync(helper, 0o755)
}
