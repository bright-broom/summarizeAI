import type { ReactNode } from 'react'

const Icon = ({ children }: { children: ReactNode }) => (
  <svg className="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {children}
  </svg>
)
export const Play = () => <Icon><path d="M8 5.5v13l10.5-6.5z" fill="currentColor" /></Icon>
export const Pause = () => <Icon><path d="M8 5v14M16 5v14" strokeWidth="3.5" /></Icon>
export const FileAudio = () => <Icon><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8zM14 3v5h5M9 14v3M12 12v6M15 14v2" /></Icon>
export const Check = () => <Icon><path d="m5 12.5 4.5 4.5L19 7.5" /></Icon>
export const Minus = () => <Icon><path d="M6 12h12" /></Icon>
export const Chevron = () => <Icon><path d="m6 9 6 6 6-6" /></Icon>
export const More = () => <Icon><path d="M5 12h.01M12 12h.01M19 12h.01" strokeWidth="3" /></Icon>
export const Back = () => <Icon><path d="M15 5l-7 7 7 7" /></Icon>
export const Search = () => <Icon><circle cx="11" cy="11" r="6.5" /><path d="m16 16 4.5 4.5" /></Icon>
export const Copy = () => <Icon><rect x="9" y="9" width="11" height="11" rx="2" /><path d="M5 15V6a2 2 0 0 1 2-2h8" /></Icon>
export const Spark = () => <Icon><path d="M12 4v5M12 15v5M4 12h5M15 12h5" /></Icon>
