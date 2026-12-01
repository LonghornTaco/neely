export type SessionId = string;
export type Status = 'idle' | 'working' | 'waiting' | 'finished';
export type LaunchMode = 'new' | 'continue' | 'resume';
export type Side = 'left' | 'right';
export interface DirEntry { id: string; name: string; path: string }
export interface SessionInfo {
  id: SessionId; dirName: string; dirPath: string;
  agentId: string; agentLabel: string;
  status: Status; statusSince: number; ended: boolean;
}
export const IPC = {
  listDirs: 'dirs:list', saveDirs: 'dirs:save', pickFolder: 'dirs:pick',
  launch: 'session:launch', write: 'session:write', resize: 'session:resize',
  close: 'session:close', focused: 'session:focused', list: 'session:list',
  data: 'session:data', updated: 'session:updated', removed: 'session:removed',
  clipboardText: 'clipboard:text', openExternal: 'shell:open',
} as const;
