export function resolveShell(onPath: (exe: string) => boolean): {
  file: string
  baseArgs: string[]
} {
  return {
    file: onPath('pwsh.exe') ? 'pwsh.exe' : 'powershell.exe',
    baseArgs: ['-NoLogo', '-NoExit', '-Command']
  }
}
