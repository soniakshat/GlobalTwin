'use client';

import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Barcode,
  Camera,
  ImagePlus,
  Loader2,
  RefreshCw,
  ScanLine,
  X,
} from 'lucide-react';

interface BarcodeScannerModalProps {
  open: boolean;
  onClose: () => void;
  onDetected: (barcode: string) => void;
}

interface CameraOption {
  id: string;
  label: string;
}

type ScannerStatus = 'starting' | 'scanning' | 'error';

const READER_ID = 'gt-barcode-reader';
const FILE_READER_ID = 'gt-barcode-file-reader';

function isPermissionError(err: unknown): boolean {
  if (!err) return false;
  const name =
    typeof err === 'object' && 'name' in err ? String((err as { name?: unknown }).name) : '';
  const message =
    err instanceof Error ? err.message : typeof err === 'string' ? err : String(err);
  return (
    name === 'NotAllowedError' ||
    name === 'PermissionDeniedError' ||
    /permission|notallowed/i.test(message)
  );
}

function formatCameraError(err: unknown): string {
  const name =
    err && typeof err === 'object' && 'name' in err
      ? String((err as { name?: unknown }).name)
      : '';
  const message =
    err instanceof Error ? err.message : typeof err === 'string' ? err : '';

  if (isPermissionError(err)) {
    return 'Camera permission was denied. Allow camera access in your browser settings and tap Retry, or scan from a photo below.';
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError' || /not found/i.test(message)) {
    return 'No camera was found on this device. You can scan from a photo or enter a barcode/SKU manually below.';
  }
  if (name === 'NotReadableError' || /could not start video source|in use/i.test(message)) {
    return 'Camera is already in use by another app or tab. Close it and tap Retry, or scan from a photo below.';
  }
  return message || 'Unable to start live camera feed.';
}

async function getSupportedFormats() {
  const { Html5QrcodeSupportedFormats } = await import('html5-qrcode');
  return [
    Html5QrcodeSupportedFormats.QR_CODE,
    Html5QrcodeSupportedFormats.EAN_13,
    Html5QrcodeSupportedFormats.EAN_8,
    Html5QrcodeSupportedFormats.UPC_A,
    Html5QrcodeSupportedFormats.UPC_E,
    Html5QrcodeSupportedFormats.CODE_128,
    Html5QrcodeSupportedFormats.CODE_39,
    Html5QrcodeSupportedFormats.ITF,
    Html5QrcodeSupportedFormats.DATA_MATRIX,
  ];
}

export function BarcodeScannerModal({
  open,
  onClose,
  onDetected,
}: BarcodeScannerModalProps) {
  const [manualCode, setManualCode] = useState('');
  const [status, setStatus] = useState<ScannerStatus>('starting');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [isInsecureHttp, setIsInsecureHttp] = useState(false);
  const [photoScanning, setPhotoScanning] = useState(false);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [cameras, setCameras] = useState<CameraOption[]>([]);
  const [selectedCameraId, setSelectedCameraId] = useState<string | null>(null);
  const [currentCameraId, setCurrentCameraId] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);

  const onDetectedRef = useRef(onDetected);
  const onCloseRef = useRef(onClose);
  const detectedRef = useRef(false);
  const photoInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    onDetectedRef.current = onDetected;
    onCloseRef.current = onClose;
  }, [onDetected, onClose]);

  useEffect(() => {
    if (!open) {
      setStatus('starting');
      setCameraError(null);
      setIsInsecureHttp(false);
      setPhotoError(null);
      return;
    }

    let cancelled = false;
    let scanner: import('html5-qrcode').Html5Qrcode | null = null;
    detectedRef.current = false;

    const safeStopAndClear = async (instance: import('html5-qrcode').Html5Qrcode | null) => {
      if (!instance) return;
      try {
        if (instance.isScanning) {
          await instance.stop();
        }
      } catch {
        // Ignore stop errors during teardown
      }
      try {
        instance.clear();
      } catch {
        // Ignore clear errors during teardown
      }
    };

    const startScanner = async () => {
      setStatus('starting');
      setCameraError(null);
      setPhotoError(null);

      if (typeof window === 'undefined') return;

      const insecureContext = !window.isSecureContext;
      if (insecureContext || !navigator.mediaDevices?.getUserMedia) {
        if (!cancelled) {
          setIsInsecureHttp(insecureContext);
          setStatus('error');
          setCameraError(
            insecureContext
              ? 'Mobile browsers block live camera streaming on plain http:// local network addresses. Tap Scan Barcode / QR from Photo below (works right now over HTTP), or start the server with npm run dev:https for live camera.'
              : 'Live camera API is unavailable in this browser. Tap Scan Barcode / QR from Photo below or enter the code manually.'
          );
        }
        return;
      }

      setIsInsecureHttp(false);

      try {
        const [{ Html5Qrcode }, formatsToSupport] = await Promise.all([
          import('html5-qrcode'),
          getSupportedFormats(),
        ]);
        if (cancelled) return;

        const container = document.getElementById(READER_ID);
        if (!container) return;
        container.innerHTML = '';

        const instance = new Html5Qrcode(READER_ID, {
          formatsToSupport,
          verbose: false,
        });
        scanner = instance;

        const scanConfig = {
          fps: 10,
          qrbox: (viewfinderWidth: number, viewfinderHeight: number) => {
            const edge = Math.floor(Math.min(viewfinderWidth, viewfinderHeight) * 0.72);
            const size = Math.max(150, Math.min(edge, 250));
            return { width: size, height: size };
          },
        };

        const handleDecoded = (decodedText: string) => {
          if (detectedRef.current || cancelled) return;
          const trimmed = decodedText.trim();
          if (!trimmed) return;
          detectedRef.current = true;
          void safeStopAndClear(instance).finally(() => {
            onDetectedRef.current(trimmed);
            onCloseRef.current();
          });
        };

        const handleFrameError = () => {
          // Ignore per-frame decode misses while scanning continuously
        };

        if (selectedCameraId) {
          setCurrentCameraId(selectedCameraId);
          await instance.start(selectedCameraId, scanConfig, handleDecoded, handleFrameError);
        } else {
          let started = false;
          let deviceList: CameraOption[] = [];

          try {
            const rawDevices = await Html5Qrcode.getCameras();
            if (cancelled) return;
            deviceList = rawDevices.map((d) => ({
              id: d.id,
              label: d.label || 'Camera',
            }));
            setCameras(deviceList);
          } catch (err) {
            if (cancelled) return;
            if (isPermissionError(err)) {
              throw err;
            }
          }

          if (deviceList.length > 0) {
            const rearCamera = deviceList.find((c) => /back|rear|environment/i.test(c.label));
            const chosen = rearCamera ?? deviceList[0];
            setCurrentCameraId(chosen.id);
            await instance.start(chosen.id, scanConfig, handleDecoded, handleFrameError);
            started = true;
          }

          if (!started) {
            try {
              await instance.start(
                { facingMode: 'environment' },
                scanConfig,
                handleDecoded,
                handleFrameError
              );
            } catch (envErr) {
              if (cancelled || isPermissionError(envErr)) {
                throw envErr;
              }
              await instance.start(
                { facingMode: 'user' },
                scanConfig,
                handleDecoded,
                handleFrameError
              );
            }
          }
        }

        if (cancelled) {
          await safeStopAndClear(instance);
          return;
        }

        setStatus('scanning');
      } catch (err) {
        if (cancelled) return;
        await safeStopAndClear(scanner);
        scanner = null;
        setStatus('error');
        setCameraError(formatCameraError(err));
      }
    };

    void startScanner();

    return () => {
      cancelled = true;
      const toStop = scanner;
      scanner = null;
      void safeStopAndClear(toStop);
    };
  }, [open, selectedCameraId, retryCount]);

  if (!open) return null;

  const handlePhotoScan = async (file: File | undefined) => {
    if (!file) return;
    setPhotoScanning(true);
    setPhotoError(null);
    let fileScanner: import('html5-qrcode').Html5Qrcode | null = null;
    try {
      const [{ Html5Qrcode }, formatsToSupport] = await Promise.all([
        import('html5-qrcode'),
        getSupportedFormats(),
      ]);
      const el = document.getElementById(FILE_READER_ID);
      if (el) el.innerHTML = '';
      fileScanner = new Html5Qrcode(FILE_READER_ID, {
        formatsToSupport,
        verbose: false,
      });
      const decoded = await fileScanner.scanFile(file, false);
      const trimmed = decoded.trim();
      if (!trimmed) {
        throw new Error('Empty decode result');
      }
      onDetectedRef.current(trimmed);
      onCloseRef.current();
    } catch {
      setPhotoError(
        'No readable QR code or barcode found in that photo. Try a sharper, closer shot or enter the code manually.'
      );
    } finally {
      if (fileScanner) {
        try {
          fileScanner.clear();
        } catch {
          // Ignore clear errors
        }
      }
      setPhotoScanning(false);
      if (photoInputRef.current) {
        photoInputRef.current.value = '';
      }
    }
  };

  const handleSwitchCamera = () => {
    if (cameras.length < 2) return;
    const activeId = selectedCameraId ?? currentCameraId;
    const currentIndex = cameras.findIndex((c) => c.id === activeId);
    const nextCamera = cameras[(currentIndex + 1) % cameras.length];
    setSelectedCameraId(nextCamera.id);
  };

  const submitCode = (code: string) => {
    const trimmed = code.trim();
    if (!trimmed) return;
    onDetected(trimmed);
    setManualCode('');
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/60 p-0 backdrop-blur-xs sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="QR code and barcode scanner"
    >
      {/* Hidden native camera/photo input — works on plain HTTP over local LAN! */}
      <input
        ref={photoInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={(e) => {
          void handlePhotoScan(e.target.files?.[0]);
        }}
      />
      {/* Separate isolated DOM element for file-based decoding */}
      <div id={FILE_READER_ID} className="hidden" />

      <div className="flex max-h-[90vh] w-full max-w-md flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl sm:rounded-3xl">
        <div className="flex shrink-0 items-center justify-between border-b border-slate-100 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-teal-50 text-teal-700">
              <ScanLine className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                Scan QR Code / Barcode
              </h2>
              <p className="text-[11px] text-slate-500">
                Live camera or photo capture &middot; QR, EAN-13, UPC &amp; SKU
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close scanner"
            className="inline-flex h-8 w-8 items-center justify-center rounded-full text-slate-500 hover:bg-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 overflow-y-auto p-5">
          {/* Isolated camera container: html5-qrcode owns #gt-barcode-reader exclusively */}
          <div className="relative min-h-[260px] w-full overflow-hidden rounded-2xl bg-slate-950">
            <div id={READER_ID} className="w-full" />

            {status === 'starting' && (
              <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-950/90 px-4 text-center text-white">
                <Loader2 className="mb-2.5 h-6 w-6 animate-spin text-teal-400" />
                <p className="text-xs font-semibold text-white">
                  Starting live camera...
                </p>
                <p className="mt-1 max-w-[240px] text-[11px] text-slate-400">
                  Allow camera access when prompted to scan a QR code or barcode.
                </p>
              </div>
            )}

            {status === 'error' && (
              <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-950 px-5 text-center text-white">
                <AlertCircle className="mb-2 h-6 w-6 text-amber-400" />
                <p className="text-xs font-semibold text-white">
                  {isInsecureHttp ? 'Live camera blocked on HTTP' : 'Camera unavailable'}
                </p>
                <p className="mt-1 max-w-[300px] text-[11px] leading-relaxed text-slate-300">
                  {cameraError}
                </p>
                <div className="mt-3.5 flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    disabled={photoScanning}
                    onClick={() => photoInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-teal-500 disabled:opacity-60"
                  >
                    {photoScanning ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <ImagePlus className="h-3.5 w-3.5" />
                    )}
                    {photoScanning ? 'Reading...' : 'Scan Barcode / QR from Photo'}
                  </button>
                  {!isInsecureHttp && (
                    <button
                      type="button"
                      onClick={() => setRetryCount((c) => c + 1)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-white/25 bg-white/10 px-3 py-2 text-xs font-semibold text-white transition hover:bg-white/20"
                    >
                      <Camera className="h-3.5 w-3.5" />
                      Retry Camera
                    </button>
                  )}
                </div>
              </div>
            )}

            {status === 'scanning' && cameras.length > 1 && (
              <button
                type="button"
                onClick={handleSwitchCamera}
                className="absolute right-3 top-3 z-10 inline-flex items-center gap-1 rounded-full bg-slate-950/75 px-2.5 py-1.5 text-[11px] font-semibold text-white backdrop-blur-xs transition hover:bg-slate-900"
                aria-label="Switch camera"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Switch
              </button>
            )}
          </div>

          {/* Photo fallback CTA even when live camera is active */}
          {status === 'scanning' && (
            <button
              type="button"
              disabled={photoScanning}
              onClick={() => photoInputRef.current?.click()}
              className="flex w-full items-center justify-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 disabled:opacity-60"
            >
              {photoScanning ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-teal-700" />
              ) : (
                <ImagePlus className="h-3.5 w-3.5 text-teal-700" />
              )}
              {photoScanning ? 'Decoding photo...' : 'Scan from Photo Instead'}
            </button>
          )}

          {photoError && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] text-rose-800"
            >
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-600" />
              <span>{photoError}</span>
            </div>
          )}

          {/* Direct numeric/SKU input */}
          <div className="border-t border-slate-100 pt-3">
            <label className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              Or type barcode / article SKU manually
            </label>
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Barcode className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  inputMode="text"
                  value={manualCode}
                  onChange={(e) => setManualCode(e.target.value)}
                  placeholder="Enter barcode or SKU"
                  className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-9 pr-3 text-sm text-slate-900 outline-none focus:border-teal-500 focus:ring-2 focus:ring-teal-500/20"
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      submitCode(manualCode);
                    }
                  }}
                />
              </div>
              <button
                type="button"
                onClick={() => submitCode(manualCode)}
                className="rounded-xl bg-slate-900 px-4 text-xs font-semibold text-white hover:bg-slate-800"
              >
                Use
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
