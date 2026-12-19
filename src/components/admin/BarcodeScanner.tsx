import { useEffect, useRef, useState } from "react";
import { Camera, Flashlight, Keyboard, RefreshCw, X, ZoomIn } from "lucide-react";
import {
  GUIDE,
  decodeImageFile,
  describeCameraError,
  startScanner,
  type ScannerControls,
  type ZoomRange,
} from "@/lib/barcode-scanner";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type Props = {
  onDetected: (code: string, format: string) => void;
  onClose: () => void;
  onManual?: () => void;
};

export default function BarcodeScanner({ onDetected, onClose, onManual }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const controlsRef = useRef<ScannerControls | null>(null);
  const onDetectedRef = useRef(onDetected);
  onDetectedRef.current = onDetected;

  const [attempt, setAttempt] = useState(0);
  const [status, setStatus] = useState<"starting" | "scanning" | "error">("starting");
  const [error, setError] = useState("");
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [zoom, setZoom] = useState<ZoomRange | null>(null);
  const [zoomValue, setZoomValue] = useState(1);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoMsg, setPhotoMsg] = useState("");

  useEffect(() => {
    let cancelled = false;
    const video = videoRef.current;
    if (!video) return;
    setStatus("starting");
    setError("");
    setTorchOn(false);
    setZoom(null);

    startScanner({
      video,
      onDetected: (code, format) => onDetectedRef.current(code, format),
      onReady: () => {
        if (!cancelled) setStatus("scanning");
      },
    })
      .then((controls) => {
        if (cancelled) {
          controls.stop();
          return;
        }
        controlsRef.current = controls;
        setTorchSupported(controls.torchSupported);
        setZoom(controls.zoom);
        if (controls.zoom) setZoomValue(controls.zoom.initial);
      })
      .catch((e) => {
        if (cancelled) return;
        setError(describeCameraError(e));
        setStatus("error");
      });

    const release = () => controlsRef.current?.stop();
    window.addEventListener("pagehide", release);

    return () => {
      cancelled = true;
      window.removeEventListener("pagehide", release);
      controlsRef.current?.stop();
      controlsRef.current = null;
    };
  }, [attempt]);

  const toggleTorch = async () => {
    const next = !torchOn;
    if (await controlsRef.current?.setTorch(next)) setTorchOn(next);
  };

  const changeZoom = (value: number) => {
    setZoomValue(value);
    controlsRef.current?.setZoom(value);
  };

  const onPhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setPhotoBusy(true);
    setPhotoMsg("");
    try {
      const code = await decodeImageFile(file);
      if (code) {
        controlsRef.current?.stop();
        onDetectedRef.current(code, "photo");
      } else {
        setPhotoMsg(
          "Không đọc được mã trong ảnh. Hãy chụp gần hơn, đủ sáng và giữ mã vạch nằm ngang.",
        );
      }
    } catch {
      setPhotoMsg("Không xử lý được ảnh này. Hãy thử chụp lại.");
    } finally {
      setPhotoBusy(false);
    }
  };

  const goManual = () => {
    controlsRef.current?.stop();
    (onManual || onClose)();
  };

  return (
    <div
      className="fixed inset-0 z-[2000] flex flex-col bg-black"
      style={{ height: "100dvh" }}
    >
      <style>{`@keyframes kk-scan { 0% { top: 6%; } 50% { top: 92%; } 100% { top: 6%; } }`}</style>

      <video
        ref={videoRef}
        playsInline
        muted
        autoPlay
        className="absolute inset-0 h-full w-full object-cover"
        onClick={(e) => {
          const v = e.currentTarget;
          if (v.paused) v.play().catch(() => {});
          controlsRef.current?.refocus();
        }}
      />

      {status !== "error" && (
        <div
          className="pointer-events-none absolute left-1/2 top-1/2 rounded-xl"
          style={{
            width: `${GUIDE.widthFrac * 100}%`,
            height: `${GUIDE.heightFrac * 100}%`,
            transform: "translate(-50%, -50%)",
            boxShadow: "0 0 0 100vmax rgba(0,0,0,0.45)",
          }}
        >
          <span className="absolute left-0 top-0 h-7 w-7 rounded-tl-xl border-l-4 border-t-4 border-emerald-500" />
          <span className="absolute right-0 top-0 h-7 w-7 rounded-tr-xl border-r-4 border-t-4 border-emerald-500" />
          <span className="absolute bottom-0 left-0 h-7 w-7 rounded-bl-xl border-b-4 border-l-4 border-emerald-500" />
          <span className="absolute bottom-0 right-0 h-7 w-7 rounded-br-xl border-b-4 border-r-4 border-emerald-500" />
          {status === "scanning" && (
            <span
              className="absolute left-[4%] h-0.5 w-[92%] bg-red-500/90"
              style={{ animation: "kk-scan 2.2s ease-in-out infinite" }}
            />
          )}
        </div>
      )}

      <div className="absolute left-0 top-0 z-[2002] flex w-full items-center justify-between bg-gradient-to-b from-black/75 to-transparent p-3">
        <span className="text-sm font-semibold text-white">
          {status === "starting"
            ? "Đang mở camera..."
            : "Đưa mã vạch vào khung · chạm để lấy nét"}
        </span>
        <Button type="button" variant="destructive" size="sm" className="font-bold" onClick={onClose}>
          <X className="mr-1 h-4 w-4" />
          Đóng
        </Button>
      </div>

      {status === "error" && (
        <div className="absolute left-1/2 top-1/2 z-[2002] w-[min(94vw,460px)] -translate-x-1/2 -translate-y-1/2 space-y-3 text-center text-white">
          <div className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-3 text-left text-sm font-semibold text-amber-950">
            {error}
          </div>
          <div className="grid gap-2">
            <Button type="button" size="lg" className="font-bold" onClick={() => setAttempt((n) => n + 1)}>
              <RefreshCw className="mr-2 h-4 w-4" />
              Thử lại
            </Button>
            <label
              className={cn(
                "inline-flex h-11 cursor-pointer items-center justify-center rounded-md bg-emerald-600 px-4 text-sm font-bold text-white hover:bg-emerald-700",
                photoBusy && "pointer-events-none opacity-60",
              )}
            >
              <Camera className="mr-2 h-4 w-4" />
              {photoBusy ? "Đang đọc ảnh..." : "Chụp ảnh mã vạch"}
              <input type="file" accept="image/*" capture="environment" hidden onChange={onPhoto} />
            </label>
            <Button type="button" size="lg" variant="secondary" className="font-bold" onClick={goManual}>
              <Keyboard className="mr-2 h-4 w-4" />
              Nhập mã bằng tay
            </Button>
          </div>
          {photoMsg && (
            <div className="rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-left text-sm font-semibold text-red-800">
              {photoMsg}
            </div>
          )}
        </div>
      )}

      {status !== "error" && (
        <div
          className="absolute bottom-0 left-0 z-[2002] w-full bg-gradient-to-t from-black/80 to-transparent p-3"
          style={{ paddingBottom: "max(1rem, env(safe-area-inset-bottom))" }}
        >
          {photoMsg && (
            <div className="mb-2 rounded-md border border-red-300 bg-red-50 px-3 py-2 text-sm font-semibold text-red-800">
              {photoMsg}
            </div>
          )}
          {zoom && (
            <div className="mb-2 flex items-center gap-2 px-1">
              <span className="flex min-w-[4.5rem] items-center gap-1 text-sm font-semibold text-white">
                <ZoomIn className="h-4 w-4" />
                {zoomValue.toFixed(1)}x
              </span>
              <input
                type="range"
                className="h-2 flex-1 accent-white"
                min={zoom.min}
                max={zoom.max}
                step={zoom.step}
                value={zoomValue}
                onChange={(e) => changeZoom(Number(e.target.value))}
                aria-label="Zoom"
              />
            </div>
          )}
          <div className="flex flex-wrap justify-center gap-2">
            {torchSupported && (
              <Button
                type="button"
                variant={torchOn ? "default" : "outline"}
                className={cn("font-bold", !torchOn && "border-white/60 bg-transparent text-white hover:bg-white/10")}
                onClick={toggleTorch}
              >
                <Flashlight className="mr-1 h-4 w-4" />
                {torchOn ? "Tắt đèn" : "Bật đèn"}
              </Button>
            )}
            <label
              className={cn(
                "inline-flex h-10 cursor-pointer items-center justify-center rounded-md border border-white/60 bg-transparent px-4 text-sm font-bold text-white hover:bg-white/10",
                photoBusy && "pointer-events-none opacity-60",
              )}
            >
              <Camera className="mr-1 h-4 w-4" />
              {photoBusy ? "Đang đọc..." : "Chụp ảnh"}
              <input type="file" accept="image/*" capture="environment" hidden onChange={onPhoto} />
            </label>
            <Button type="button" variant="secondary" className="font-bold" onClick={goManual}>
              <Keyboard className="mr-1 h-4 w-4" />
              Nhập tay
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
