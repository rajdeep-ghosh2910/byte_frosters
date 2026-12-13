import React, { useRef, useState } from 'react';
import {
  AlertCircle,
  Car,
  Cctv,
  CheckCircle2,
  Cpu,
  Image as ImageIcon,
  Plus,
  RefreshCw,
  Sparkles,
  Upload,
  Wifi,
  X,
} from 'lucide-react';
import { PortalNavItem, RolePortalShell } from '../../components/shared/RolePortalShell';
import { CameraOverlay, HudBox } from '../../components/shared/CameraOverlay';
import { MALL_NAV } from './MallDashboardPage';
import { useParkViewStore } from '../../store/useParkViewStore';

const INITIAL_MALL_HUD_BOXES: HudBox[] = [
  { id: 'A01', label: 'A01 • CAR 98%', x: 8, y: 16, w: 17, h: 24, status: 'occupied' },
  { id: 'A02', label: 'A02 • OPEN', x: 28, y: 16, w: 17, h: 24, status: 'free' },
  { id: 'A03', label: 'A03 • CAR 94%', x: 48, y: 16, w: 17, h: 24, status: 'occupied' },
  { id: 'A04', label: 'A04 • OPEN', x: 68, y: 16, w: 17, h: 24, status: 'free' },
  { id: 'B01', label: 'B01 • OPEN', x: 8, y: 54, w: 17, h: 24, status: 'free' },
  { id: 'B02', label: 'B02 • CAR 96%', x: 28, y: 54, w: 17, h: 24, status: 'occupied' },
  { id: 'B03', label: 'B03 • OPEN', x: 48, y: 54, w: 17, h: 24, status: 'free' },
  { id: 'B04', label: 'B04 • OPEN', x: 68, y: 54, w: 17, h: 24, status: 'free' },
];

/**
 * Creates an in-memory sample parking bay image (Free vs Occupied)
 * for instant one-click testing of the CNN neural model.
 */
function generateSampleBayFile(type: 'free' | 'busy'): Promise<File> {
  return new Promise((resolve) => {
    const canvas = document.createElement('canvas');
    canvas.width = 150;
    canvas.height = 150;
    const ctx = canvas.getContext('2d');

    if (!ctx) {
      const dummy = new File([''], `sample_${type}.jpg`, { type: 'image/jpeg' });
      resolve(dummy);
      return;
    }

    // Asphalt surface
    ctx.fillStyle = '#22262E';
    ctx.fillRect(0, 0, 150, 150);

    // Subtle asphalt noise
    ctx.fillStyle = '#2A2E38';
    for (let i = 0; i < 40; i++) {
      ctx.fillRect((i * 17) % 150, (i * 29) % 150, 2, 2);
    }

    // White parking bay demarcations
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 4;
    ctx.strokeRect(15, 10, 120, 130);

    if (type === 'free') {
      // Empty bay markings
      ctx.fillStyle = '#10B981';
      ctx.font = 'bold 16px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('BAY A-02', 75, 75);
      ctx.fillStyle = '#94A3B8';
      ctx.font = '11px sans-serif';
      ctx.fillText('VACANT', 75, 95);
    } else {
      // Car silhouette inside bay
      ctx.fillStyle = '#1E3A8A'; // Blue car body
      ctx.beginPath();
      ctx.roundRect(35, 25, 80, 100, 16);
      ctx.fill();

      // Windshield
      ctx.fillStyle = '#0F172A';
      ctx.beginPath();
      ctx.roundRect(42, 40, 66, 26, 8);
      ctx.fill();

      // Rear glass
      ctx.beginPath();
      ctx.roundRect(44, 90, 62, 20, 6);
      ctx.fill();

      // Car roof highlight
      ctx.fillStyle = '#2563EB';
      ctx.beginPath();
      ctx.roundRect(46, 68, 58, 20, 4);
      ctx.fill();
    }

    canvas.toBlob((blob) => {
      const file = new File(
        [blob ?? ''],
        type === 'free' ? 'sample_free_bay.jpg' : 'sample_occupied_bay.jpg',
        { type: 'image/jpeg' }
      );
      resolve(file);
    }, 'image/jpeg');
  });
}

/**
 * 5a & 5b. MALL CCTV ONBOARDING & FEED VIEWER + NEURAL AI VISION STUDIO
 * Design movement: Dark Neo-Brutalist HUD for camera feeds + Modern AI Vision Studio.
 */
export const MallCamerasPage: React.FC = () => {
  const mallCameras = useParkViewStore((s) => s.mallCameras);
  const addMallCamera = useParkViewStore((s) => s.addMallCamera);

  const [selectedCamId, setSelectedCamId] = useState(
    mallCameras[0]?.id ?? ''
  );
  const [boxes, setBoxes] = useState<HudBox[]>(INITIAL_MALL_HUD_BOXES);
  const [showAdd, setShowAdd] = useState(false);

  const [camName, setCamName] = useState('CAM-04 • B2 West Pillar');
  const [zoneLabel, setZoneLabel] = useState('Level B2 — Cineplex & Dining');
  const [rtspUrl, setRtspUrl] = useState('rtsp://192.168.14.115:554/stream1');

  // AI Inference State
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [filePreviewUrl, setFilePreviewUrl] = useState<string | null>(null);
  const [prediction, setPrediction] = useState<{
    prediction?: string;
    confidence?: number;
    error?: string;
  } | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [inferenceLatency, setInferenceLatency] = useState<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const activeCam =
    mallCameras.find((c) => c.id === selectedCamId) ?? mallCameras[0];

  const handleAddCamera = (e: React.FormEvent) => {
    e.preventDefault();
    if (!camName.trim() || !rtspUrl.trim()) return;
    addMallCamera({
      name: camName,
      zoneLabel,
      rtspUrl,
      status: 'online',
      totalBays: 12,
    });
    setShowAdd(false);
  };

  const handleFileChange = (file: File | null) => {
    setSelectedFile(file);
    setPrediction(null);
    setInferenceLatency(null);
    if (filePreviewUrl) {
      URL.revokeObjectURL(filePreviewUrl);
    }
    if (file) {
      setFilePreviewUrl(URL.createObjectURL(file));
    } else {
      setFilePreviewUrl(null);
    }
  };

  const handleLoadSample = async (type: 'free' | 'busy') => {
    const sample = await generateSampleBayFile(type);
    handleFileChange(sample);
  };

  const handleAnalyzeImage = async () => {
    if (!selectedFile) {
      alert('Please select a parking bay image first.');
      return;
    }

    setIsAnalyzing(true);
    setPrediction(null);
    const startMs = performance.now();

    try {
      const formData = new FormData();
      formData.append('file', selectedFile);

      const response = await fetch('/predict', {
        method: 'POST',
        body: formData,
      });

      const data = await response.json();
      const elapsed = Math.round(performance.now() - startMs);
      setInferenceLatency(elapsed);

      if (!response.ok) {
        throw new Error(data.detail || 'Prediction failed');
      }

      setPrediction(data);
    } catch (error) {
      setPrediction({
        error:
          error instanceof Error
            ? error.message
            : 'Could not connect to FastAPI AI server on port 8000',
      });
    } finally {
      setIsAnalyzing(false);
    }
  };

  const toggleMappedBox = (box: HudBox) => {
    setBoxes((prev) =>
      prev.map((b) =>
        b.id === box.id
          ? {
              ...b,
              status: b.status === 'free' ? 'occupied' : 'free',
              label:
                b.status === 'free' ? `${b.id} • MAPPED OCC` : `${b.id} • OPEN`,
            }
          : b
      )
    );
  };

  return (
    <RolePortalShell
      roleLabel="Mall / Facility"
      accentClass="bg-blue-100 text-[#1D4ED8]"
      navItems={MALL_NAV as PortalNavItem[]}
    >
      <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
        {/* Header */}
        <header className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="font-mono-tabular text-xs font-bold uppercase tracking-[0.16em] text-[#2563EB]">
              CCTV Vision &amp; Bay Mapping
            </p>
            <h1 className="mt-1 font-display text-2xl font-extrabold text-[#111318] dark:text-white sm:text-3xl">
              CCTV Feeds &amp; AI Bay Calibration
            </h1>
          </div>
          <button
            type="button"
            onClick={() => setShowAdd((v) => !v)}
            className="inline-flex items-center gap-2 rounded-2xl bg-[#2563EB] px-4 py-2.5 text-xs font-bold text-white shadow-sm transition hover:bg-[#1D4ED8]"
          >
            <Plus className="h-4 w-4" /> Add RTSP / IP Camera
          </button>
        </header>

        {showAdd && (
          <form
            onSubmit={handleAddCamera}
            className="mt-5 grid gap-4 rounded-3xl border border-blue-200 bg-white p-5 dark:border-blue-900/50 dark:bg-[#0D1611] sm:grid-cols-4"
          >
            <div>
              <label className="text-xs font-semibold text-[#4B5262] dark:text-slate-300">
                Camera Label
              </label>
              <input
                type="text"
                value={camName}
                onChange={(e) => setCamName(e.target.value)}
                className="mt-1 w-full rounded-xl border border-black/15 bg-[#F6F5F1] px-3 py-2 text-xs dark:border-white/15 dark:bg-[#15201A] dark:text-white"
                required
              />
            </div>
            <div>
              <label className="text-xs font-semibold text-[#4B5262] dark:text-slate-300">
                Floor / Zone
              </label>
              <input
                type="text"
                value={zoneLabel}
                onChange={(e) => setZoneLabel(e.target.value)}
                className="mt-1 w-full rounded-xl border border-black/15 bg-[#F6F5F1] px-3 py-2 text-xs dark:border-white/15 dark:bg-[#15201A] dark:text-white"
              />
            </div>
            <div>
              <label className="text-xs font-semibold text-[#4B5262] dark:text-slate-300">
                RTSP / IP Stream URL
              </label>
              <input
                type="text"
                value={rtspUrl}
                onChange={(e) => setRtspUrl(e.target.value)}
                className="font-mono-tabular mt-1 w-full rounded-xl border border-black/15 bg-[#F6F5F1] px-3 py-2 text-xs dark:border-white/15 dark:bg-[#15201A] dark:text-white"
                required
              />
            </div>
            <div className="flex items-end">
              <button
                type="submit"
                className="w-full rounded-xl bg-[#111318] py-2.5 text-xs font-bold text-white transition hover:bg-[#2563EB]"
              >
                Connect Stream
              </button>
            </div>
          </form>
        )}

        {/* Top Section: Feeds List (Left) & Real-time HUD Viewer (Right) */}
        <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
          {/* Configured Feeds Selector */}
          <div className="space-y-3 lg:col-span-4">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-bold uppercase tracking-wider text-[#717889] dark:text-slate-400">
                Configured Feeds ({mallCameras.length})
              </h2>
              <span className="inline-flex items-center gap-1 font-mono-tabular text-[11px] font-bold text-emerald-600">
                <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
                Live 24 FPS
              </span>
            </div>

            <div className="space-y-2.5">
              {mallCameras.map((cam) => {
                const active = cam.id === activeCam?.id;
                return (
                  <button
                    key={cam.id}
                    type="button"
                    onClick={() => setSelectedCamId(cam.id)}
                    className={`w-full rounded-2xl border p-4 text-left transition ${
                      active
                        ? 'border-[#2563EB] bg-white shadow-md dark:border-blue-500 dark:bg-[#15201A]'
                        : 'border-black/8 bg-white/80 hover:bg-white dark:border-white/10 dark:bg-[#0D1611] dark:hover:bg-[#15201A]'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="inline-flex items-center gap-1.5 font-mono-tabular text-xs font-bold text-[#111318] dark:text-white">
                        <Cctv className="h-4 w-4 text-[#2563EB]" />
                        {cam.name}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-mono-tabular text-[10px] font-bold uppercase ${
                          cam.status === 'online'
                            ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300'
                            : 'bg-amber-50 text-amber-700 dark:bg-amber-950 dark:text-amber-300'
                        }`}
                      >
                        <Wifi className="h-3 w-3" /> {cam.status}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-[#4B5262] dark:text-slate-400">{cam.zoneLabel}</p>
                    <p className="mt-2 truncate font-mono-tabular text-[11px] text-[#717889] dark:text-slate-500">
                      {cam.rtspUrl}
                    </p>
                  </button>
                );
              })}
            </div>

            <div className="rounded-2xl border border-black/8 bg-white/80 p-4 dark:border-white/10 dark:bg-[#0D1611]">
              <div className="flex items-center gap-2">
                <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-blue-100 text-[#2563EB] dark:bg-blue-950 dark:text-blue-400">
                  <Cpu className="h-3.5 w-3.5" />
                </div>
                <div>
                  <h3 className="text-xs font-bold text-[#111318] dark:text-white">
                    Edge Inference Worker
                  </h3>
                  <p className="text-[11px] text-[#717889] dark:text-slate-400">
                    PyTorch CNN Classifier • Latency &lt;45ms
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* Neo-Brutalist HUD Feed Viewer & Slot Mapper */}
          <div className="lg:col-span-8 min-w-0">
            <CameraOverlay
              cameraLabel={activeCam?.name ?? 'CAM-01'}
              timestamp={`DETECTION SIM • ${activeCam?.lastPing ?? 'LIVE'}`}
              boxes={boxes}
              onBoxClick={toggleMappedBox}
              footerText="Click any bay polygon on the feed to calibrate and toggle free/occupied status."
            />
          </div>
        </div>

        {/* Dedicated Full-Width ParkView AI Vision Studio */}
        <section className="mt-8 rounded-3xl border border-blue-200/90 bg-white p-6 shadow-sm dark:border-blue-900/50 dark:bg-[#0D1611]">
          {/* Header */}
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-black/8 pb-4 dark:border-white/10">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-gradient-to-br from-blue-500 to-indigo-600 text-white shadow-sm">
                <Sparkles className="h-5 w-5" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-base font-extrabold text-[#111318] dark:text-white">
                    ParkView AI Vision Studio
                  </h2>
                  <span className="rounded-md bg-blue-100 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-blue-700 dark:bg-blue-950 dark:text-blue-300">
                    CNN Model
                  </span>
                </div>
                <p className="text-xs text-[#717889] dark:text-slate-400">
                  Deep Learning Inference for Live Parking Bay Occupancy Classification
                </p>
              </div>
            </div>

            <div className="inline-flex items-center gap-2 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-bold text-emerald-800 dark:border-emerald-800/40 dark:bg-emerald-950/60 dark:text-emerald-300">
              <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
              FastAPI Inference Server Connected (Port 8000)
            </div>
          </div>

          {/* 2-Column Responsive Studio Layout */}
          <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
            {/* Left: Input & Upload Controls (5 cols) */}
            <div className="space-y-4 lg:col-span-5 min-w-0">
              <div>
                <p className="text-xs font-bold text-[#111318] dark:text-white">
                  Step 1: Choose or Test a Bay Image
                </p>
                <p className="text-[11px] text-[#717889] dark:text-slate-400">
                  Upload a cropped parking bay camera snapshot, or select a preset sample.
                </p>
              </div>

              {/* Quick Sample Presets */}
              <div className="rounded-2xl border border-black/8 bg-[#F6F5F1] p-3.5 dark:border-white/10 dark:bg-[#15201A]">
                <p className="text-[11px] font-bold uppercase tracking-wider text-[#717889] dark:text-slate-400">
                  🧪 Instant 1-Click Test Presets
                </p>
                <div className="mt-2.5 grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => handleLoadSample('free')}
                    className="flex items-center justify-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50/80 px-3 py-2 text-xs font-bold text-emerald-800 transition hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                    Load Free Bay
                  </button>
                  <button
                    type="button"
                    onClick={() => handleLoadSample('busy')}
                    className="flex items-center justify-center gap-1.5 rounded-xl border border-rose-300 bg-rose-50/80 px-3 py-2 text-xs font-bold text-rose-800 transition hover:bg-rose-100 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-300"
                  >
                    <Car className="h-3.5 w-3.5 text-rose-600" />
                    Load Busy Bay
                  </button>
                </div>
              </div>

              {/* Upload Dropzone */}
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={(e) => handleFileChange(e.target.files?.[0] ?? null)}
                className="hidden"
              />

              <div
                onClick={() => fileInputRef.current?.click()}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  const dropped = e.dataTransfer.files?.[0] ?? null;
                  handleFileChange(dropped);
                }}
                className="group flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed border-blue-200 bg-blue-50/40 p-6 text-center transition hover:border-[#2563EB] hover:bg-blue-50/70 dark:border-blue-900/60 dark:bg-blue-950/20 dark:hover:bg-blue-950/40"
              >
                <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white text-[#2563EB] shadow-xs group-hover:scale-105 transition dark:bg-[#15201A]">
                  <Upload className="h-6 w-6" />
                </div>
                <p className="mt-3 text-xs font-bold text-[#111318] dark:text-white">
                  Drop parking bay photo here, or <span className="text-[#2563EB]">browse</span>
                </p>
                <p className="mt-1 text-[11px] text-[#717889] dark:text-slate-400">
                  Supports JPG, PNG, WEBP (Max 5MB)
                </p>
              </div>

              {/* Selected File Card */}
              {selectedFile && (
                <div className="flex items-center justify-between gap-3 rounded-2xl border border-blue-200 bg-blue-50/50 p-3 dark:border-blue-900/50 dark:bg-blue-950/30">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="h-12 w-12 shrink-0 overflow-hidden rounded-xl border border-black/10 bg-black/5 dark:border-white/10">
                      {filePreviewUrl ? (
                        <img
                          src={filePreviewUrl}
                          alt="Selected slot"
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center text-[#717889]">
                          <ImageIcon className="h-5 w-5" />
                        </div>
                      )}
                    </div>
                    <div className="min-w-0">
                      <p className="truncate text-xs font-bold text-[#111318] dark:text-white">
                        {selectedFile.name}
                      </p>
                      <p className="text-[11px] text-[#717889] dark:text-slate-400">
                        {Math.round(selectedFile.size / 1024)} KB · Ready for inference
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleFileChange(null)}
                    className="rounded-xl p-1.5 text-[#717889] hover:bg-black/5 dark:hover:bg-white/10"
                    title="Remove image"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              )}

              {/* Analyze Button */}
              <button
                type="button"
                onClick={handleAnalyzeImage}
                disabled={!selectedFile || isAnalyzing}
                className="flex w-full items-center justify-center gap-2 rounded-2xl bg-[#2563EB] py-3 text-xs font-bold text-white shadow-md transition hover:bg-[#1D4ED8] disabled:cursor-not-allowed disabled:opacity-50"
              >
                {isAnalyzing ? (
                  <>
                    <RefreshCw className="h-4 w-4 animate-spin" />
                    Running Neural Network Inference...
                  </>
                ) : (
                  <>
                    <Sparkles className="h-4 w-4" /> Run AI Bay Classification
                  </>
                )}
              </button>
            </div>

            {/* Right: Live AI Inference Output & Telemetry (7 cols) */}
            <div className="lg:col-span-7 min-w-0">
              <div className="rounded-2xl border border-black/8 bg-[#F6F5F1] p-5 dark:border-white/10 dark:bg-[#15201A]">
                <div className="flex items-center justify-between border-b border-black/8 pb-3 dark:border-white/10">
                  <span className="text-xs font-bold uppercase tracking-wider text-[#717889] dark:text-slate-400">
                    Live Inference Output
                  </span>
                  {inferenceLatency !== null && (
                    <span className="font-mono-tabular text-xs font-semibold text-[#717889] dark:text-slate-400">
                      ⚡ Latency: {inferenceLatency} ms
                    </span>
                  )}
                </div>

                {!prediction && !isAnalyzing && (
                  <div className="flex flex-col items-center justify-center py-10 text-center">
                    <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-blue-100 text-[#2563EB] dark:bg-blue-950 dark:text-blue-400">
                      <Sparkles className="h-7 w-7" />
                    </div>
                    <h3 className="mt-3 text-sm font-bold text-[#111318] dark:text-white">
                      Awaiting Parking Bay Image
                    </h3>
                    <p className="mt-1 max-w-sm text-xs text-[#717889] dark:text-slate-400">
                      Upload a bay image on the left or click a 1-click test preset to evaluate neural network prediction.
                    </p>
                  </div>
                )}

                {isAnalyzing && (
                  <div className="flex flex-col items-center justify-center py-12 text-center">
                    <div className="relative">
                      <div className="h-14 w-14 rounded-full border-4 border-blue-200 border-t-[#2563EB] animate-spin" />
                      <Sparkles className="absolute inset-0 m-auto h-5 w-5 text-[#2563EB]" />
                    </div>
                    <p className="mt-4 text-xs font-bold text-[#111318] dark:text-white">
                      Forward pass through Conv2D layers...
                    </p>
                    <p className="mt-1 text-[11px] text-[#717889] dark:text-slate-400">
                      Calculating softmax probability across FREE vs BUSY classes
                    </p>
                  </div>
                )}

                {prediction && (
                  <div className="mt-3.5 space-y-4">
                    {prediction.error ? (
                      <div className="rounded-2xl border border-red-200 bg-red-50 p-4 text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300">
                        <div className="flex items-start gap-2.5">
                          <AlertCircle className="h-5 w-5 shrink-0 mt-0.5" />
                          <div>
                            <p className="text-xs font-bold">Inference Error</p>
                            <p className="mt-0.5 text-xs text-red-600 dark:text-red-300">
                              {prediction.error}
                            </p>
                            <p className="mt-2 text-[11px] text-red-500">
                              Tip: Ensure FastAPI server is running with <code className="font-mono">uvicorn app.main:app --port 8000</code>
                            </p>
                          </div>
                        </div>
                      </div>
                    ) : (
                      <>
                        {/* Result Status Banner */}
                        <div
                          className={`rounded-2xl border p-5 ${
                            prediction.prediction === 'FREE'
                              ? 'border-emerald-300 bg-emerald-50 dark:border-emerald-800 dark:bg-emerald-950/50'
                              : prediction.prediction === 'BUSY'
                                ? 'border-rose-300 bg-rose-50 dark:border-rose-800 dark:bg-rose-950/50'
                                : 'border-amber-300 bg-amber-50 dark:border-amber-800 dark:bg-amber-950/50'
                          }`}
                        >
                          <div className="flex items-center justify-between">
                            <div className="flex items-center gap-2.5">
                              {prediction.prediction === 'FREE' ? (
                                <CheckCircle2 className="h-6 w-6 text-emerald-600 dark:text-emerald-400" />
                              ) : (
                                <Car className="h-6 w-6 text-rose-600 dark:text-rose-400" />
                              )}
                              <div>
                                <p
                                  className={`font-display text-lg font-black tracking-wide ${
                                    prediction.prediction === 'FREE'
                                      ? 'text-emerald-800 dark:text-emerald-300'
                                      : 'text-rose-800 dark:text-rose-300'
                                  }`}
                                >
                                  {prediction.prediction === 'FREE'
                                    ? 'BAY VACANT / AVAILABLE'
                                    : 'BAY OCCUPIED / BUSY'}
                                </p>
                                <p className="text-xs text-[#4B5262] dark:text-slate-300">
                                  {prediction.prediction === 'FREE'
                                    ? 'No vehicle obstruction detected. Ready for immediate Tatkal / Advance driver allocation.'
                                    : 'Vehicle detected inside slot bounds. Marked as occupied in real-time registry.'}
                                </p>
                              </div>
                            </div>

                            <span
                              className={`rounded-xl px-3 py-1 font-mono-tabular text-sm font-extrabold ${
                                prediction.prediction === 'FREE'
                                  ? 'bg-emerald-600 text-white'
                                  : 'bg-rose-600 text-white'
                              }`}
                            >
                              {prediction.confidence}%
                            </span>
                          </div>

                          {/* Confidence Gauge Bar */}
                          <div className="mt-4">
                            <div className="flex items-center justify-between text-[11px] font-bold text-[#717889] dark:text-slate-400">
                              <span>Softmax Confidence Score</span>
                              <span className="font-mono-tabular">{prediction.confidence}%</span>
                            </div>
                            <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-black/10 dark:bg-white/10">
                              <div
                                className={`h-full transition-all duration-700 ${
                                  prediction.prediction === 'FREE'
                                    ? 'bg-emerald-500'
                                    : 'bg-rose-500'
                                }`}
                                style={{ width: `${Math.min(100, prediction.confidence ?? 0)}%` }}
                              />
                            </div>
                          </div>
                        </div>

                        {/* Telemetry Grid */}
                        <div className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">
                          <div className="rounded-xl border border-black/8 bg-white p-3 dark:border-white/10 dark:bg-[#0D1611]">
                            <p className="text-[10px] font-bold uppercase text-[#717889] dark:text-slate-400">
                              Model Architecture
                            </p>
                            <p className="mt-1 font-bold text-[#111318] dark:text-white">
                              PyTorch CNN
                            </p>
                          </div>
                          <div className="rounded-xl border border-black/8 bg-white p-3 dark:border-white/10 dark:bg-[#0D1611]">
                            <p className="text-[10px] font-bold uppercase text-[#717889] dark:text-slate-400">
                              Input Size
                            </p>
                            <p className="mt-1 font-mono-tabular font-bold text-[#111318] dark:text-white">
                              150 × 150 RGB
                            </p>
                          </div>
                          <div className="rounded-xl border border-black/8 bg-white p-3 dark:border-white/10 dark:bg-[#0D1611]">
                            <p className="text-[10px] font-bold uppercase text-[#717889] dark:text-slate-400">
                              Inference Time
                            </p>
                            <p className="mt-1 font-mono-tabular font-bold text-[#111318] dark:text-white">
                              {inferenceLatency ? `${inferenceLatency} ms` : '&lt; 45 ms'}
                            </p>
                          </div>
                          <div className="rounded-xl border border-black/8 bg-white p-3 dark:border-white/10 dark:bg-[#0D1611]">
                            <p className="text-[10px] font-bold uppercase text-[#717889] dark:text-slate-400">
                              Sync Registry
                            </p>
                            <p className="mt-1 font-bold text-emerald-600">
                              Live Mapped
                            </p>
                          </div>
                        </div>
                      </>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        </section>
      </div>
    </RolePortalShell>
  );
};
