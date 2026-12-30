'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, ClipboardPaste, ImagePlus, UploadCloud, X } from 'lucide-react';

interface CaptureUploadProps {
  file: File | null;
  previewUrl: string | null;
  onSelectFile: (file: File | null) => void;
}

function normalizeImageFile(picked: File): File | null {
  if (!picked.type.startsWith('image/')) return null;
  const trimmedName = picked.name.trim();
  const isGenericName = !trimmedName || /^image(\.[a-z0-9]+)?$/i.test(trimmedName);
  if (!isGenericName) return picked;

  const rawExt = picked.type.split('/')[1]?.split('+')[0]?.toLowerCase() || 'png';
  const ext = rawExt === 'jpeg' ? 'jpg' : rawExt;
  return new File([picked], `pasted-image.${ext}`, {
    type: picked.type,
    lastModified: Date.now(),
  });
}

export function CaptureUpload({
  file,
  previewUrl,
  onSelectFile,
}: CaptureUploadProps) {
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const galleryInputRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [pasteNotice, setPasteNotice] = useState<string | null>(null);

  const selectNormalizedFile = useCallback(
    (picked: File | null | undefined) => {
      if (!picked) return;
      const normalized = normalizeImageFile(picked);
      if (!normalized) return;
      setPasteNotice(null);
      onSelectFile(normalized);
    },
    [onSelectFile]
  );

  const handleFileList = (files: FileList | null) => {
    selectNormalizedFile(files?.[0]);
  };

  useEffect(() => {
    const handleWindowPaste = (event: ClipboardEvent) => {
      const items = event.clipboardData?.items;
      if (items) {
        for (let i = 0; i < items.length; i += 1) {
          const item = items[i];
          if (item.type.startsWith('image/')) {
            const pasted = item.getAsFile();
            if (pasted) {
              event.preventDefault();
              selectNormalizedFile(pasted);
              return;
            }
          }
        }
      }

      const files = event.clipboardData?.files;
      if (files) {
        for (let i = 0; i < files.length; i += 1) {
          if (files[i].type.startsWith('image/')) {
            event.preventDefault();
            selectNormalizedFile(files[i]);
            return;
          }
        }
      }
    };

    window.addEventListener('paste', handleWindowPaste);
    return () => window.removeEventListener('paste', handleWindowPaste);
  }, [selectNormalizedFile]);

  const handlePasteFromClipboard = async () => {
    setPasteNotice(null);
    if (typeof navigator === 'undefined' || !navigator.clipboard?.read) {
      setPasteNotice(
        'Press Cmd+V / Ctrl+V directly on this page to paste a copied image or screenshot.'
      );
      return;
    }

    try {
      const items = await navigator.clipboard.read();
      for (const item of items) {
        const imageType = item.types.find((type) => type.startsWith('image/'));
        if (imageType) {
          const blob = await item.getType(imageType);
          const rawExt =
            imageType.split('/')[1]?.split('+')[0]?.toLowerCase() || 'png';
          const ext = rawExt === 'jpeg' ? 'jpg' : rawExt;
          const pastedFile = new File([blob], `pasted-image.${ext}`, {
            type: imageType,
            lastModified: Date.now(),
          });
          onSelectFile(pastedFile);
          return;
        }
      }

      setPasteNotice(
        'No image found on your clipboard — copy an image or screenshot first, then click Paste or press Cmd/Ctrl+V.'
      );
    } catch {
      setPasteNotice(
        'Clipboard access was blocked — press Cmd+V / Ctrl+V directly on this page to paste an image.'
      );
    }
  };

  return (
    <div className="space-y-3">
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={(e) => {
          handleFileList(e.target.files);
          e.target.value = '';
        }}
      />
      <input
        ref={galleryInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          handleFileList(e.target.files);
          e.target.value = '';
        }}
      />

      {previewUrl && file ? (
        <div className="gt-surface relative overflow-hidden rounded-2xl border shadow-sm">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={previewUrl}
            alt="Captured product preview"
            className="h-52 w-full object-cover"
          />
          <button
            type="button"
            onClick={() => onSelectFile(null)}
            aria-label="Remove photo"
            className="gt-btn-active absolute right-3 top-3 inline-flex h-9 w-9 items-center justify-center rounded-full shadow-md"
          >
            <X className="h-4 w-4" />
          </button>
          <div className="gt-surface-2 gt-border flex items-center justify-between border-t px-3.5 py-2 text-xs">
            <span className="gt-text truncate font-semibold">{file.name}</span>
            <span className="gt-text-muted shrink-0 pl-2">
              {(file.size / 1024).toFixed(0)} KB
            </span>
          </div>
        </div>
      ) : (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDragging(false);
            handleFileList(e.dataTransfer.files);
          }}
          className={`rounded-2xl border-2 border-dashed p-5 text-center transition ${
            isDragging ? 'gt-tone-parity' : 'gt-surface-2 gt-border'
          }`}
        >
          <div className="gt-tone-parity mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl border">
            <UploadCloud className="h-6 w-6" />
          </div>
          <p className="gt-text text-sm font-bold">
            Snap, upload, drag, or paste (Cmd/Ctrl+V) a photo or screenshot
          </p>
          <p className="gt-text-muted mt-1 text-xs">
            Works for product photos, webpage screenshots, ingredient lists, wash-care tags &amp; barcodes
          </p>

          <div className="mt-4 grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={() => cameraInputRef.current?.click()}
              className="gt-btn-accent inline-flex min-h-[2.75rem] items-center justify-center gap-1.5 rounded-xl px-2 py-2.5 text-xs font-bold shadow-sm transition sm:gap-2 sm:px-3 sm:text-sm"
            >
              <Camera className="h-4 w-4 shrink-0" />
              <span>Take Photo</span>
            </button>
            <button
              type="button"
              onClick={() => galleryInputRef.current?.click()}
              className="gt-btn-outline inline-flex min-h-[2.75rem] items-center justify-center gap-1.5 rounded-xl px-2 py-2.5 text-xs font-bold transition sm:gap-2 sm:px-3 sm:text-sm"
            >
              <ImagePlus className="h-4 w-4 shrink-0" />
              <span className="sm:hidden">Upload</span>
              <span className="hidden sm:inline">Upload Image</span>
            </button>
            <button
              type="button"
              onClick={handlePasteFromClipboard}
              className="gt-btn-outline inline-flex min-h-[2.75rem] items-center justify-center gap-1.5 rounded-xl px-2 py-2.5 text-xs font-bold transition sm:gap-2 sm:px-3 sm:text-sm"
            >
              <ClipboardPaste className="h-4 w-4 shrink-0" />
              <span className="sm:hidden">Paste</span>
              <span className="hidden sm:inline">Paste Image</span>
            </button>
          </div>

          {pasteNotice && (
            <p
              role="status"
              className="gt-tone-tradeoff mt-3 rounded-xl border px-3 py-2 text-xs font-medium"
            >
              {pasteNotice}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
