import { describe, expect, it } from 'vitest'
import { toastIdentityCommands } from './toastIdentity'

describe('toastIdentityCommands', () => {
  it('names the app id and points it at the icon, for the current user only', () => {
    const icon = 'C:\\Users\\a b\\AppData\\Roaming\\neely\\toast-icon.png'
    expect(toastIdentityCommands('com.agentmanager', 'neely', icon)).toEqual([
      [
        'add',
        'HKCU\\Software\\Classes\\AppUserModelId\\com.agentmanager',
        '/v',
        'DisplayName',
        '/t',
        'REG_SZ',
        '/d',
        'neely',
        '/f'
      ],
      [
        'add',
        'HKCU\\Software\\Classes\\AppUserModelId\\com.agentmanager',
        '/v',
        'IconUri',
        '/t',
        'REG_SZ',
        '/d',
        icon,
        '/f'
      ]
    ])
  })
})
