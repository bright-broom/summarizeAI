import type { ReactNode } from 'react'
import {
  Button, Dialog, Heading, Label, ListBox, ListBoxItem, Modal, ModalOverlay, Popover, ProgressBar, Select, SelectValue,
  Switch, UNSTABLE_Toast as Toast, UNSTABLE_ToastContent as ToastContent, UNSTABLE_ToastQueue as ToastQueue,
  UNSTABLE_ToastRegion as ToastRegion, Text,
} from 'react-aria-components'
import { Chevron } from './icons'
import type { Download } from './useEngine'

export const toasts = new ToastQueue<string>({ maxVisibleToasts: 2 })
export const Toasts = () => (
  <ToastRegion queue={toasts} className="toasts">
    {({ toast }) => (
      <Toast toast={toast} className="toast">
        <ToastContent><Text slot="title">{toast.content}</Text></ToastContent>
      </Toast>
    )}
  </ToastRegion>
)

export async function copy(text: string, what: string) {
  try {
    await navigator.clipboard.writeText(text)
    toasts.add(`${what}をコピーしました`, { timeout: 2400 })
  } catch {
    toasts.add('コピーできませんでした。文字を選んでコピーしてください', { timeout: 4000 })
  }
}

export function Toggle({ isSelected, onChange, children }: { isSelected: boolean; onChange: (v: boolean) => void; children: ReactNode }) {
  return (
    <Switch className="switch" isSelected={isSelected} onChange={onChange}>
      <span className="track"><span className="knob" /></span>
      {children}
    </Switch>
  )
}

export function Choice<T extends string>({ label, value, onChange, options }: {
  label: string
  value: T
  onChange: (v: T) => void
  options: { id: T; name: string; note: string }[]
}) {
  return (
    <Select className="select" value={value} onChange={(k) => k && onChange(k as T)}>
      <Label>{label}</Label>
      <Button className="select-button"><SelectValue>{({ selectedText }) => selectedText}</SelectValue><Chevron /></Button>
      <Popover className="popover">
        <ListBox items={options}>
          {(o) => (
            <ListBoxItem id={o.id} textValue={o.name} className="option">
              <Text slot="label">{o.name}</Text>
              <Text slot="description">{o.note}</Text>
            </ListBoxItem>
          )}
        </ListBox>
      </Popover>
    </Select>
  )
}

const mb = (n: number) => `${Math.round(n / 1e6).toLocaleString()} MB`

export function DownloadBar({ d, note }: { d: Download; note?: string }) {
  return (
    <ProgressBar className="download" value={d.total ? (d.loaded / d.total) * 100 : 0} isIndeterminate={!d.total}>
      {({ percentage, valueText }) => (
        <>
          <div className="download-head">
            <Label>{d.what === 'asr' ? '文字起こしの AI を取り込み中' : '要約の AI を取り込み中'}</Label>
            <span>{valueText}</span>
          </div>
          <div className="download-track"><div style={{ width: `${percentage ?? 0}%` }} /></div>
          <p>{mb(d.loaded)} / {mb(d.total)}。初回だけの取り込みです。{note}</p>
        </>
      )}
    </ProgressBar>
  )
}

export function Confirm({ isOpen, title, body, action, onConfirm, onClose }: {
  isOpen: boolean
  title: string
  body: string
  action: string
  onConfirm: () => void
  onClose: () => void
}) {
  return (
    <ModalOverlay className="overlay" isOpen={isOpen} onOpenChange={(o) => !o && onClose()} isDismissable>
      <Modal className="modal">
        <Dialog role="alertdialog">
          <Heading slot="title">{title}</Heading>
          <p>{body}</p>
          <div className="modal-actions">
            <Button className="btn quiet" onPress={onClose} autoFocus>やめる</Button>
            <Button className="btn danger" onPress={() => { onConfirm(); onClose() }}>{action}</Button>
          </div>
        </Dialog>
      </Modal>
    </ModalOverlay>
  )
}
