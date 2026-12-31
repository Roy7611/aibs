import { useEffect, useState } from 'react'
import { Paperclip, X } from 'lucide-react'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'

function formatBytes(size: number): string {
  if (size < 1024) return `${size} B`
  if (size < 1024 * 1024) return `${Math.round(size / 1024)} KB`
  return `${(size / 1024 / 1024).toFixed(1)} MB`
}

function useImageUrl(file: File | null) {
  const [url, setUrl] = useState('')
  useEffect(() => {
    if (!file?.type.startsWith('image/')) { setUrl(''); return }
    const nextUrl = URL.createObjectURL(file)
    setUrl(nextUrl)
    return () => URL.revokeObjectURL(nextUrl)
  }, [file])
  return url
}

function AttachmentChip({ file, onRemove, onPreview }: { file: File; onRemove: () => void; onPreview: () => void }) {
  const imageUrl = useImageUrl(file)
  return <span className={`attachment-chip ${imageUrl ? 'image-attachment' : ''}`}>
    {imageUrl ? <button type="button" className="attachment-thumbnail" aria-label={`预览 ${file.name}`} onClick={onPreview}><img src={imageUrl} alt="" /></button> : <Paperclip size={13} />}
    <span>{file.name}<small>{formatBytes(file.size)}</small></span>
    <button type="button" aria-label={`移除 ${file.name}`} onClick={onRemove}><X size={13} /></button>
  </span>
}

export function ComposerAttachmentList({ files, onRemove }: { files: File[]; onRemove: (index: number) => void }) {
  const [preview, setPreview] = useState<File | null>(null)
  const previewUrl = useImageUrl(preview)
  if (!files.length) return null
  return <>
    <div className="attachment-list" aria-label="待发送附件">
      {files.map((file, index) => <AttachmentChip
        file={file}
        key={`${file.name}-${file.lastModified}-${index}`}
        onRemove={() => {
          if (preview === file) setPreview(null)
          onRemove(index)
        }}
        onPreview={() => setPreview(file)}
      />)}
    </div>
    <Dialog open={!!preview && !!previewUrl} onOpenChange={(open) => { if (!open) setPreview(null) }}>
      <DialogContent className="aibs-dialog attachment-preview-dialog">
        <DialogHeader><DialogTitle>{preview?.name || '截图预览'}</DialogTitle><DialogDescription>{preview ? `${formatBytes(preview.size)} · 发送前预览` : ''}</DialogDescription></DialogHeader>
        {previewUrl && <img src={previewUrl} alt={preview?.name || '待发送截图'} />}
      </DialogContent>
    </Dialog>
  </>
}
