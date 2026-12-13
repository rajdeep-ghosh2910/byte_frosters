import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  Car,
  Cctv,
  CheckCircle2,
  Clock,
  IndianRupee,
  LayoutGrid,
  PlusCircle,
  RefreshCw,
  Search,
} from 'lucide-react';
import { PortalNavItem, RolePortalShell } from '../../components/shared/RolePortalShell';
import { SlotMap } from '../../components/shared/SlotMap';
import {
  AIParkingStatusResponse,
  useParkViewStore,
} from '../../store/useParkViewStore';

export const MALL_NAV: PortalNavItem[] = [
  { to: '/mall', label: 'Occupancy & Overstay', icon: LayoutGrid, end: true },
  { to: '/mall/cameras', label: 'CCTV & Mapping', icon: Cctv },
];

/**
 * 5c. MALL OPERATOR CONSOLE & REAL-TIME VEHICLE OVERSTAY MANAGEMENT
 *
 * Rules:
 *  - ZERO "held" options or statuses. Slots are strictly Available (empty) or Occupied/Booked.
 *  - Advance booking: drivers book earlier and adjust duration manually.
 *  - Mall console shows the SAME live vehicle duration & overtime window for ALL parked vehicles.
 *  - Live elapsed timer showing for how long each vehicle has been kept.
 *  - If time exceeds booked duration, extra money is charged dynamically according to time kept.
 *  - When a vehicle departs / leaves, that bay is immediately freed and shown EMPTY/AVAILABLE.
 */
export const MallDashboardPage: React.FC = () => {
  const locations = useParkViewStore((s) => s.locations);
  const updateMallPricing = useParkViewStore((s) => s.updateMallPricing);

  // AI Zustand state
  const aiStatus = useParkViewStore((s) => s.aiParkingStatus);
  const aiConnectionStatus = useParkViewStore((s) => s.aiConnectionStatus);
  const setAiParkingStatus = useParkViewStore((s) => s.setAiParkingStatus);
  const setAiConnectionStatus = useParkViewStore((s) => s.setAiConnectionStatus);

  // Fetch AI predictions from FastAPI backend on port 8000
  useEffect(() => {
    let cancelled = false;
    let timeoutId: ReturnType<typeof setTimeout>;

    const fetchParkingStatus = async () => {
      try {
        const response = await fetch('/parking-status');
        if (!response.ok) {
          throw new Error('Backend returned an error');
        }
        const data: AIParkingStatusResponse = await response.json();
        if (!Array.isArray(data?.slots)) {
          throw new Error('Invalid AI prediction payload');
        }
        if (!cancelled) {
          setAiParkingStatus(data);
        }
      } catch (error) {
        if (!cancelled) {
          setAiConnectionStatus('error');
        }
      } finally {
        if (!cancelled) {
          timeoutId = setTimeout(fetchParkingStatus, 2000);
        }
      }
    };

    setAiConnectionStatus('disconnected');
    fetchParkingStatus();

    return () => {
      cancelled = true;
      clearTimeout(timeoutId);
    };
  }, [setAiParkingStatus, setAiConnectionStatus]);

  const connectionLabel =
    aiConnectionStatus === 'connected'
      ? 'Connected'
      : aiConnectionStatus === 'error'
        ? 'Connection Error'
        : 'Connecting';

  const mallParkedVehicles = useParkViewStore((s) => s.mallParkedVehicles);
  const checkoutMallVehicle = useParkViewStore((s) => s.checkoutMallVehicle);
  const advanceMallSimulationMinutes = useParkViewStore(
    (s) => s.advanceMallSimulationMinutes
  );
  const resetMallSimulationTime = useParkViewStore(
    (s) => s.resetMallSimulationTime
  );
  const addManualMallParkedVehicle = useParkViewStore(
    (s) => s.addManualMallParkedVehicle
  );

  // Mall facilities only
  const mallLocations = locations.filter((l) => l.category === 'mall');
  const [selectedMallId, setSelectedMallId] = useState(
    mallLocations[0]?.id ?? 'quest-mall'
  );
  const currentMall =
    mallLocations.find((m) => m.id === selectedMallId) ?? mallLocations[0];

  const [activeZoneId, setActiveZoneId] = useState(
    currentMall?.zones[0]?.id ?? ''
  );
  const [baseRate, setBaseRate] = useState(currentMall?.pricePerHour ?? 60);
  const [peakMult, setPeakMult] = useState(currentMall?.peakMultiplier ?? 1.25);

  // Filter for parked vehicles window: 'all' | 'overstay' | 'within'
  const [vehicleFilter, setVehicleFilter] = useState<'all' | 'overstay' | 'within'>('all');
  const [vehicleSearch, setVehicleSearch] = useState('');

  // Manual Add Vehicle form modal state
  const [showAddModal, setShowAddModal] = useState(false);
  const [newVehicleReg, setNewVehicleReg] = useState('WB-08-CC-1940');
  const [newVehicleType, setNewVehicleType] = useState<'Car' | 'SUV' | 'EV'>('Car');
  const [newDurationHours, setNewDurationHours] = useState(2);
  const [newSlotId, setNewSlotId] = useState('');

  // Live timer tick every second for real-time elapsed vehicle kept clock
  const [currentTimeMs, setCurrentTimeMs] = useState(Date.now());
  useEffect(() => {
    const timer = setInterval(() => setCurrentTimeMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  if (!currentMall) return null;

  const activeZone =
    currentMall.zones.find((z) => z.id === activeZoneId) ??
    currentMall.zones[0];
  const occupiedCount = currentMall.totalSpots - currentMall.availableSpots;
  const occupancyPct = Math.round(
    (occupiedCount / Math.max(1, currentMall.totalSpots)) * 100
  );

  // Filter vehicles belonging to the selected mall
  const facilityVehicles = mallParkedVehicles.filter(
    (v) => v.locationId === currentMall.id
  );

  // Format digital clock HH:MM:SS
  const formatTimeKept = (checkInMs: number, extraMinutes = 0) => {
    const elapsedTotalSec = Math.max(
      0,
      Math.floor((currentTimeMs - checkInMs) / 1000) + extraMinutes * 60
    );
    const h = Math.floor(elapsedTotalSec / 3600);
    const m = Math.floor((elapsedTotalSec % 3600) / 60);
    const s = elapsedTotalSec % 60;
    return `${h.toString().padStart(2, '0')}:${m
      .toString()
      .padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  };

  // Compute stats for all vehicles in this mall
  const vehicleStats = facilityVehicles.map((v) => {
    const extraM = v.demoExtraMinutes || 0;
    const elapsedSec = Math.max(
      0,
      Math.floor((currentTimeMs - v.checkInTimeMs) / 1000) + extraM * 60
    );
    const elapsedMinutes = Math.floor(elapsedSec / 60);
    const bookedMinutes = v.bookedDurationHours * 60;
    const isOverstay = elapsedMinutes > bookedMinutes;
    const overstayMinutes = Math.max(0, elapsedMinutes - bookedMinutes);
    const extraHoursCharged = Math.ceil(overstayMinutes / 60);
    const overtimeFee = extraHoursCharged * v.ratePerHour;
    const totalAmount = v.prepaidAmount + overtimeFee;

    return {
      vehicle: v,
      elapsedSec,
      elapsedMinutes,
      bookedMinutes,
      isOverstay,
      overstayMinutes,
      overtimeFee,
      totalAmount,
    };
  });

  const overstayCount = vehicleStats.filter((s) => s.isOverstay).length;
  const totalOvertimeRevenue = vehicleStats.reduce(
    (acc, curr) => acc + curr.overtimeFee,
    0
  );

  // Filtered list
  const filteredVehicles = vehicleStats.filter((item) => {
    if (vehicleFilter === 'overstay' && !item.isOverstay) return false;
    if (vehicleFilter === 'within' && item.isOverstay) return false;
    if (vehicleSearch.trim()) {
      const q = vehicleSearch.toLowerCase();
      const matchPlate = item.vehicle.vehicleNumber.toLowerCase().includes(q);
      const matchSlot = item.vehicle.slotId.toLowerCase().includes(q);
      const matchDriver = item.vehicle.driverName.toLowerCase().includes(q);
      return matchPlate || matchSlot || matchDriver;
    }
    return true;
  });

  const handleSaveRates = (e: React.FormEvent) => {
    e.preventDefault();
    updateMallPricing(currentMall.id, baseRate, peakMult);
  };

  const handleAddVehicle = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSlotId) return;
    addManualMallParkedVehicle({
      locationId: currentMall.id,
      zoneId: activeZone.id,
      slotId: newSlotId,
      vehicleNumber: newVehicleReg,
      vehicleType: newVehicleType,
      bookedDurationHours: newDurationHours,
    });
    setShowAddModal(false);
    setNewSlotId('');
  };

  // Find empty slots for manual parking option
  const availableSlotsInActiveZone = activeZone.slots.filter(
    (s) => s.status === 'available'
  );

  return (
    <RolePortalShell
      roleLabel="Mall / Facility"
      accentClass="bg-blue-100 text-[#1D4ED8]"
      navItems={MALL_NAV}
    >
      <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 lg:px-8 space-y-6">
        {/* Header & Facility Selector */}
        <header className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="font-mono-tabular text-xs font-bold uppercase tracking-[0.16em] text-[#2563EB]">
              Facility Operations • Real-Time Overstay Enforcement
            </p>
            <h1 className="mt-1 font-display text-2xl font-extrabold text-[#111318] sm:text-3xl">
              {currentMall.name}
            </h1>
          </div>

          <div className="flex items-center gap-3">
            <select
              value={currentMall.id}
              onChange={(e) => {
                const next = mallLocations.find((m) => m.id === e.target.value);
                setSelectedMallId(e.target.value);
                if (next) {
                  setActiveZoneId(next.zones[0]?.id ?? '');
                  setBaseRate(next.pricePerHour);
                  setPeakMult(next.peakMultiplier ?? 1.25);
                }
              }}
              className="rounded-xl border border-black/15 bg-white px-3.5 py-2 text-xs font-bold shadow-xs hover:border-[#2563EB]"
            >
              {mallLocations.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          </div>
        </header>

        {/* Data-Dense Bento Tiles (NO 'HELD' OPTION) */}
        <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          <div className="rounded-2xl border border-black/8 bg-white p-5 shadow-xs">
            <span className="text-xs font-semibold text-[#717889]">
              Live Occupancy
            </span>
            <p className="mt-2 font-mono-tabular text-3xl font-bold text-[#111318]">
              {occupancyPct}%
            </p>
            <p className="mt-1 text-xs text-[#4B5262]">
              {occupiedCount} of {currentMall.totalSpots} bays occupied
            </p>
          </div>

          <div className="rounded-2xl border border-emerald-500/20 bg-emerald-50/50 p-5 shadow-xs">
            <span className="text-xs font-semibold text-emerald-800">
              Available Bays (Empty)
            </span>
            <p className="mt-2 font-mono-tabular text-3xl font-bold text-emerald-700">
              {currentMall.availableSpots}
            </p>
            <p className="mt-1 text-xs text-emerald-800/80">
              Ready for advance booking
            </p>
          </div>

          <div className="rounded-2xl border border-black/8 bg-white p-5 shadow-xs">
            <span className="text-xs font-semibold text-[#717889]">
              Parked Vehicles Monitored
            </span>
            <p className="mt-2 font-mono-tabular text-3xl font-bold text-[#2563EB]">
              {facilityVehicles.length}
            </p>
            <p className="mt-1 text-xs text-[#4B5262]">Live elapsed stay timer</p>
          </div>

          <div
            className={`rounded-2xl p-5 shadow-xs border ${
              overstayCount > 0
                ? 'border-red-400 bg-red-50/70 text-red-950'
                : 'border-black/8 bg-white'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#717889]">
                Overstay Exceeded
              </span>
              {overstayCount > 0 && (
                <span className="h-2.5 w-2.5 rounded-full bg-red-600 animate-ping" />
              )}
            </div>
            <p
              className={`mt-2 font-mono-tabular text-3xl font-bold ${
                overstayCount > 0 ? 'text-red-700' : 'text-[#111318]'
              }`}
            >
              {overstayCount}
            </p>
            <p className="mt-1 text-xs text-[#4B5262]">
              {overstayCount > 0
                ? `Extra overtime billed at ₹${currentMall.pricePerHour}/hr`
                : 'All vehicles within time'}
            </p>
          </div>

          <div className="rounded-2xl border border-black/8 bg-white p-5 shadow-xs">
            <span className="text-xs font-semibold text-[#717889]">
              Overtime Revenue Due
            </span>
            <p className="mt-2 font-mono-tabular text-3xl font-bold text-amber-700">
              ₹{totalOvertimeRevenue}
            </p>
            <p className="mt-1 text-xs text-[#4B5262]">
              Auto-added at gate departure
            </p>
          </div>
        </section>

                {/* AI Sample Video Monitor */}
        <section className="rounded-3xl border border-black/8 bg-white p-5 sm:p-6 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <Cctv className="h-5 w-5 text-[#2563EB]" />
                <h2 className="font-display text-lg font-bold text-[#111318]">
                  AI Parking Monitor
                </h2>
              </div>
              <p className="mt-1 text-xs text-[#717889]">
                Python CNN • Live camera bay analysis • 20 monitored slots
              </p>
            </div>

            <span
              className={`rounded-full px-3 py-1.5 text-xs font-bold ${
                aiConnectionStatus === 'connected'
                  ? 'bg-emerald-100 text-emerald-700'
                  : aiConnectionStatus === 'error'
                    ? 'bg-red-100 text-red-700'
                    : 'bg-amber-100 text-amber-700'
              }`}
            >
              {connectionLabel}
            </span>
          </div>

          <p className="mt-4 rounded-xl bg-blue-50 p-3 text-xs leading-relaxed text-blue-800">
            Demonstration feed: the computer-vision pipeline estimates slot occupancy from camera frames.
          </p>

          {aiStatus ? (
            <>
              <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="rounded-xl bg-[#F6F5F1] p-4">
                  <p className="text-xs text-[#717889]">Total Slots</p>
                  <p className="mt-1 text-2xl font-bold text-[#111318]">
                    {aiStatus.total_slots}
                  </p>
                </div>

                <div className="rounded-xl bg-emerald-50 p-4">
                  <p className="text-xs text-emerald-700">FREE</p>
                  <p className="mt-1 text-2xl font-bold text-emerald-700">
                    {aiStatus.free_slots}
                  </p>
                </div>

                <div className="rounded-xl bg-red-50 p-4">
                  <p className="text-xs text-red-700">BUSY</p>
                  <p className="mt-1 text-2xl font-bold text-red-700">
                    {aiStatus.busy_slots}
                  </p>
                </div>

                <div className="rounded-xl bg-amber-50 p-4">
                  <p className="text-xs text-amber-700">UNCERTAIN</p>
                  <p className="mt-1 text-2xl font-bold text-amber-700">
                    {aiStatus.uncertain_slots}
                  </p>
                </div>
              </div>

              <div className="mt-5 flex flex-wrap justify-between gap-2 text-xs text-[#717889]">
                <span>Frame: {aiStatus.frame_number}</span>
                <span>Video time: {aiStatus.video_time_seconds.toFixed(1)}s</span>
                <span>Source: {aiStatus.source}</span>
              </div>

              <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-5">
                {aiStatus.slots.map((slot) => (
                  <div
                    key={slot.id}
                    className={`rounded-xl border p-3 ${
                      slot.status === 'FREE'
                        ? 'border-emerald-200 bg-emerald-50'
                        : slot.status === 'BUSY'
                          ? 'border-red-200 bg-red-50'
                          : 'border-amber-200 bg-amber-50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono-tabular text-sm font-bold text-[#111318]">
                        {slot.id}
                      </span>
                      <span
                        className={`h-2.5 w-2.5 rounded-full ${
                          slot.status === 'FREE'
                            ? 'bg-emerald-500'
                            : slot.status === 'BUSY'
                              ? 'bg-red-500'
                              : 'bg-amber-500'
                        }`}
                      />
                    </div>

                    <p className="mt-2 text-xs font-bold text-[#4B5262]">
                      {slot.status}
                    </p>

                    <p className="mt-1 text-[11px] text-[#717889]">
                      Confidence: {slot.confidence.toFixed(1)}%
                    </p>
                  </div>
                ))}
              </div>
            </>
          ) : (
            <div className="mt-5 rounded-xl bg-[#F6F5F1] p-6 text-center">
              <p className="text-sm font-semibold text-[#4B5262]">
                Waiting for AI predictions...
              </p>
              <p className="mt-1 text-xs text-[#717889]">
                Make sure your FastAPI backend is running on port 8000.
              </p>
            </div>
          )}
        </section>


        {/* =========================================================================
            THE LIVE VEHICLE TIME & OVERSTAY WINDOW (SAME AS DRIVER PASS)
            ========================================================================= */}
        <section className="rounded-3xl border border-black/10 bg-white p-6 shadow-sm space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-black/8 pb-4">
            <div>
              <div className="flex items-center gap-2">
                <span className="h-2.5 w-2.5 rounded-full bg-emerald-500 animate-pulse" />
                <h2 className="font-display text-xl font-extrabold text-[#111318]">
                  Live Parked Vehicles &amp; Overstay Console
                </h2>
              </div>
              <p className="mt-1 text-xs text-[#4B5262]">
                Monitor all vehicles currently kept in {currentMall.name}. Time kept ticks live; overtime is billed automatically when stay exceeds booked duration. Releasing a vehicle frees the bay immediately as empty.
              </p>
            </div>

            {/* Simulation controls to test & demonstrate overstay billing */}
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#717889]">
                Simulation:
              </span>
              <button
                type="button"
                onClick={() => advanceMallSimulationMinutes(30)}
                className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-bold text-amber-800 transition hover:bg-amber-100"
                title="Simulate all vehicles staying +30 minutes longer"
              >
                +30m Stays
              </button>
              <button
                type="button"
                onClick={() => advanceMallSimulationMinutes(60)}
                className="rounded-xl border border-amber-400 bg-amber-100 px-3 py-1.5 text-xs font-bold text-amber-900 transition hover:bg-amber-200"
                title="Simulate all vehicles staying +1 hour longer"
              >
                +1h Stays
              </button>
              <button
                type="button"
                onClick={resetMallSimulationTime}
                className="inline-flex items-center gap-1 rounded-xl border border-black/15 bg-white px-2.5 py-1.5 text-xs font-bold text-[#4B5262] hover:bg-[#F6F5F1]"
                title="Reset simulation time"
              >
                <RefreshCw className="h-3 w-3" /> Reset
              </button>
              <button
                type="button"
                onClick={() => setShowAddModal(true)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#2563EB] px-3.5 py-1.5 text-xs font-bold text-white shadow-xs hover:bg-[#1D4ED8]"
              >
                <PlusCircle className="h-3.5 w-3.5" /> Park Walk-In Car
              </button>
            </div>
          </div>

          {/* Search & Filter Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setVehicleFilter('all')}
                className={`rounded-xl px-3.5 py-1.5 text-xs font-bold transition ${
                  vehicleFilter === 'all'
                    ? 'bg-[#111318] text-white shadow-xs'
                    : 'border border-black/10 bg-[#F6F5F1] text-[#4B5262] hover:bg-slate-200'
                }`}
              >
                All Parked Vehicles ({facilityVehicles.length})
              </button>
              <button
                type="button"
                onClick={() => setVehicleFilter('overstay')}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-bold transition ${
                  vehicleFilter === 'overstay'
                    ? 'bg-red-700 text-white shadow-xs'
                    : 'border border-red-200 bg-red-50 text-red-800 hover:bg-red-100'
                }`}
              >
                <AlertTriangle className="h-3.5 w-3.5" />
                Overstaying / Overtime ({overstayCount})
              </button>
              <button
                type="button"
                onClick={() => setVehicleFilter('within')}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-bold transition ${
                  vehicleFilter === 'within'
                    ? 'bg-emerald-700 text-white shadow-xs'
                    : 'border border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                }`}
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                Within Prepaid Window ({facilityVehicles.length - overstayCount})
              </button>
            </div>

            <div className="relative">
              <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-[#717889]" />
              <input
                type="text"
                placeholder="Search plate, bay or driver..."
                value={vehicleSearch}
                onChange={(e) => setVehicleSearch(e.target.value)}
                className="w-56 rounded-xl border border-black/15 bg-[#F6F5F1] py-1.5 pl-8 pr-3 text-xs font-bold text-[#111318] placeholder:text-[#717889] focus:border-[#2563EB] focus:outline-hidden"
              />
            </div>
          </div>

          {/* Parked Vehicle Cards Grid (Matching Driver Window Style) */}
          {filteredVehicles.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-black/15 p-8 text-center text-[#717889]">
              <Car className="mx-auto h-10 w-10 text-slate-300" />
              <p className="mt-2 text-sm font-bold text-[#111318]">
                No vehicles matching filter
              </p>
              <p className="mt-0.5 text-xs">
                {facilityVehicles.length === 0
                  ? 'All parking bays in this mall facility are currently empty.'
                  : 'Try selecting another filter or clear search terms.'}
              </p>
            </div>
          ) : (
            <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
              {filteredVehicles.map(
                ({
                  vehicle,
                  isOverstay,
                  overstayMinutes,
                  overtimeFee,
                  totalAmount,
                }) => {
                  const checkInFormatted = new Date(
                    vehicle.checkInTimeMs
                  ).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                  });
                  const timeKeptClock = formatTimeKept(
                    vehicle.checkInTimeMs,
                    vehicle.demoExtraMinutes
                  );

                  return (
                    <div
                      key={vehicle.id}
                      className={`relative flex flex-col justify-between rounded-2xl border p-4 shadow-sm transition hover:shadow-md ${
                        isOverstay
                          ? 'border-red-300 bg-red-50/30'
                          : 'border-black/10 bg-white'
                      }`}
                    >
                      {/* Top Bay & Plate Row */}
                      <div>
                        <div className="flex items-center justify-between">
                          <span className="inline-flex items-center gap-1.5 rounded-xl bg-[#111318] px-2.5 py-1 font-mono-tabular text-xs font-extrabold text-white">
                            Bay {vehicle.slotId}
                          </span>
                          <span className="rounded-lg bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-[#4B5262]">
                            {vehicle.zoneLabel}
                          </span>
                        </div>

                        <div className="mt-3 flex items-baseline justify-between">
                          <div>
                            <span className="text-[10px] font-bold uppercase tracking-wider text-[#717889]">
                              Vehicle Plate
                            </span>
                            <p className="font-mono-tabular text-lg font-black tracking-wide text-[#111318]">
                              {vehicle.vehicleNumber}
                            </p>
                          </div>
                          <span className="rounded-lg border border-black/10 bg-[#F6F5F1] px-2 py-0.5 text-[11px] font-bold text-[#4B5262]">
                            {vehicle.vehicleType}
                          </span>
                        </div>

                        <div className="mt-1 flex items-center justify-between text-[11px] text-[#4B5262]">
                          <span>
                            Driver: <strong>{vehicle.driverName}</strong>
                          </span>
                          <span className="font-mono-tabular font-medium text-[#717889]">
                            {vehicle.bookingCode}
                          </span>
                        </div>

                        {/* LIVE DIGITAL ELAPSED TIME WINDOW (Matching Driver screen) */}
                        <div className="mt-3.5 rounded-xl bg-[#111318] p-3 text-center text-white">
                          <div className="flex items-center justify-between text-[10px] uppercase tracking-wider text-slate-400">
                            <span>Checked In: {checkInFormatted}</span>
                            <span>Prepaid: {vehicle.bookedDurationHours}h</span>
                          </div>

                          <div className="mt-1.5 flex items-baseline justify-center gap-2">
                            <Clock className="h-4 w-4 text-emerald-400" />
                            <span className="font-mono-tabular text-2xl font-black tracking-wider text-white">
                              {timeKeptClock}
                            </span>
                          </div>
                          <span className="text-[10px] text-slate-300">
                            Total Vehicle Kept Duration
                          </span>
                        </div>

                        {/* OVERSTAY STATUS BADGE */}
                        <div className="mt-3">
                          {isOverstay ? (
                            <div className="flex items-start gap-2 rounded-xl border border-red-300 bg-red-100/70 p-2.5 text-xs text-red-950">
                              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
                              <div>
                                <p className="font-extrabold text-red-900">
                                  TIME EXCEEDED BY {overstayMinutes}m
                                </p>
                                <p className="text-[11px] text-red-800">
                                  Prepaid {vehicle.bookedDurationHours}h limit passed. Overtime charge: +₹{overtimeFee}.00 (charged at ₹{vehicle.ratePerHour}/hr).
                                </p>
                              </div>
                            </div>
                          ) : (
                            <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-2 text-xs text-emerald-900">
                              <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                              <span className="font-semibold">
                                Within Prepaid Window (Duration {vehicle.bookedDurationHours}h)
                              </span>
                            </div>
                          )}
                        </div>

                        {/* FINANCIALS BREAKDOWN */}
                        <div className="mt-3 space-y-1 rounded-xl bg-[#F6F5F1] p-2.5 text-xs">
                          <div className="flex justify-between text-[#4B5262]">
                            <span>Prepaid ({vehicle.bookedDurationHours} hrs):</span>
                            <span className="font-mono-tabular font-bold text-[#111318]">
                              ₹{vehicle.prepaidAmount}.00 (Paid)
                            </span>
                          </div>
                          <div className="flex justify-between text-[#4B5262]">
                            <span>Overtime Charge:</span>
                            <span
                              className={`font-mono-tabular font-bold ${
                                overtimeFee > 0 ? 'text-red-700' : 'text-emerald-700'
                              }`}
                            >
                              {overtimeFee > 0 ? `+₹${overtimeFee}.00` : '₹0.00'}
                            </span>
                          </div>
                          <div className="flex justify-between border-t border-black/10 pt-1 font-bold text-[#111318]">
                            <span>Total Settle at Exit:</span>
                            <span className="font-mono-tabular text-sm text-[#2563EB]">
                              ₹{totalAmount}.00
                            </span>
                          </div>
                        </div>
                      </div>

                      {/* DEPARTURE ACTION BUTTON (FREES SLOT IMMEDIATELY) */}
                      <button
                        type="button"
                        onClick={() => checkoutMallVehicle(vehicle.id)}
                        className={`mt-4 flex w-full items-center justify-center gap-2 rounded-xl py-2.5 text-xs font-bold text-white shadow-xs transition ${
                          isOverstay
                            ? 'bg-red-700 hover:bg-red-800'
                            : 'bg-[#111318] hover:bg-emerald-700'
                        }`}
                      >
                        <Car className="h-3.5 w-3.5" />
                        {overtimeFee > 0
                          ? `Charge ₹${totalAmount} & Free Bay ${vehicle.slotId}`
                          : `Mark Departed & Free Bay ${vehicle.slotId}`}
                      </button>
                    </div>
                  );
                }
              )}
            </div>
          )}
        </section>

        {/* =========================================================================
            PRICING SETUP & REUSABLE SLOT MAP (ZERO 'HELD' OPTIONS)
            ========================================================================= */}
        <section className="grid gap-6 lg:grid-cols-12">
          {/* Pricing Setup */}
          <form
            onSubmit={handleSaveRates}
            className="min-w-0 rounded-3xl border border-black/8 bg-white p-6 lg:col-span-4 shadow-sm"
          >
            <div className="flex items-center gap-2 border-b border-black/8 pb-3">
              <IndianRupee className="h-4 w-4 text-[#2563EB]" />
              <h2 className="font-display text-lg font-bold text-[#111318]">
                Pricing Setup &amp; Rules
              </h2>
            </div>

            <div className="mt-4 space-y-4">
              <div>
                <label className="text-xs font-semibold text-[#4B5262]">
                  Base Hourly Rate (₹/hr)
                </label>
                <input
                  type="number"
                  min={20}
                  max={300}
                  value={baseRate}
                  onChange={(e) => setBaseRate(Number(e.target.value))}
                  className="font-mono-tabular mt-1.5 w-full rounded-xl border border-black/15 bg-[#F6F5F1] px-3.5 py-2.5 text-sm font-bold"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-[#4B5262]">
                  Advance Booking Minimum
                </label>
                <div className="mt-1.5 flex items-center justify-between rounded-xl bg-[#F6F5F1] px-3.5 py-2.5 text-xs font-semibold text-[#4B5262]">
                  <span>1 Hour Rule</span>
                  <span className="font-mono-tabular font-bold text-[#111318]">
                    ₹{baseRate}.00
                  </span>
                </div>
              </div>

              <div>
                <div className="flex justify-between text-xs font-semibold text-[#4B5262]">
                  <span>Weekend / Peak Multiplier</span>
                  <span className="font-mono-tabular text-[#2563EB]">
                    {peakMult}x
                  </span>
                </div>
                <input
                  type="range"
                  min={1}
                  max={2}
                  step={0.05}
                  value={peakMult}
                  onChange={(e) => setPeakMult(Number(e.target.value))}
                  className="mt-2 w-full accent-[#2563EB]"
                />
              </div>

              <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-3 text-xs text-[#1D4ED8]">
                <p className="font-bold">Overtime Billing Policy:</p>
                <p className="mt-0.5 text-blue-900">
                  Drivers input their parking duration manually. If they stay beyond prepaid hours, overtime is charged automatically at ₹{baseRate}/hr on vehicle exit.
                </p>
              </div>

              <button
                type="submit"
                className="inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-[#2563EB] py-3 text-sm font-bold text-white shadow-sm hover:bg-[#1D4ED8]"
              >
                <Building2 className="h-4 w-4" /> Apply Rate Card
              </button>
            </div>
          </form>

          {/* Reusable SlotMap displaying empty vs occupied bays (Zero 'Held') */}
          <div className="min-w-0 lg:col-span-8">
            <div className="rounded-3xl border border-black/8 bg-white p-6 shadow-sm">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-black/8 pb-3">
                <div>
                  <h3 className="font-display text-lg font-bold text-[#111318]">
                    Interactive Bay Map • {activeZone.label}
                  </h3>
                  <p className="text-xs text-[#4B5262]">
                    Green bays are available for new bookings; slate bays are occupied/booked. Departed vehicles immediately show empty.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <span className="rounded-xl bg-emerald-50 px-2.5 py-1 text-xs font-bold text-emerald-800 border border-emerald-200">
                    {activeZone.slots.filter((s) => s.status === 'available').length} Empty Bays
                  </span>
                </div>
              </div>

              <SlotMap
                zones={currentMall.zones}
                activeZoneId={activeZone.id}
                onZoneChange={setActiveZoneId}
                selectedSlotId={null}
                mode="mall"
                readOnly
              />
            </div>
          </div>
        </section>

        {/* Modal: Park Walk-in Vehicle into an empty bay */}
        {showAddModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
            <div className="w-full max-w-md rounded-3xl bg-white p-6 shadow-2xl space-y-4">
              <div className="flex items-center justify-between border-b border-black/8 pb-3">
                <h3 className="font-display text-lg font-extrabold text-[#111318]">
                  Park Walk-in Car in {currentMall.name}
                </h3>
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="rounded-xl p-1 text-[#717889] hover:bg-[#F6F5F1]"
                >
                  ✕
                </button>
              </div>

              <form onSubmit={handleAddVehicle} className="space-y-3.5 text-xs">
                <div>
                  <label className="font-semibold text-[#4B5262]">
                    Select Empty Bay ({activeZone.shortLabel})
                  </label>
                  <select
                    value={newSlotId}
                    onChange={(e) => setNewSlotId(e.target.value)}
                    required
                    className="mt-1 w-full rounded-xl border border-black/15 bg-[#F6F5F1] p-2.5 font-bold"
                  >
                    <option value="">-- Choose empty bay --</option>
                    {availableSlotsInActiveZone.map((s) => (
                      <option key={s.id} value={s.id}>
                        Bay {s.id} ({s.size} bay)
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="font-semibold text-[#4B5262]">
                    Vehicle License Plate
                  </label>
                  <input
                    type="text"
                    value={newVehicleReg}
                    onChange={(e) => setNewVehicleReg(e.target.value)}
                    required
                    className="mt-1 w-full rounded-xl border border-black/15 bg-[#F6F5F1] p-2.5 font-mono-tabular font-bold uppercase"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="font-semibold text-[#4B5262]">
                      Vehicle Type
                    </label>
                    <select
                      value={newVehicleType}
                      onChange={(e) =>
                        setNewVehicleType(e.target.value as 'Car' | 'SUV' | 'EV')
                      }
                      className="mt-1 w-full rounded-xl border border-black/15 bg-[#F6F5F1] p-2.5 font-bold"
                    >
                      <option value="Car">Sedan / Hatchback</option>
                      <option value="SUV">SUV / MUV</option>
                      <option value="EV">Electric Vehicle (EV)</option>
                    </select>
                  </div>

                  <div>
                    <label className="font-semibold text-[#4B5262]">
                      Duration (Hours)
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={24}
                      value={newDurationHours}
                      onChange={(e) =>
                        setNewDurationHours(Math.max(1, Number(e.target.value)))
                      }
                      className="mt-1 w-full rounded-xl border border-black/15 bg-[#F6F5F1] p-2.5 font-bold font-mono-tabular"
                    />
                  </div>
                </div>

                <div className="rounded-xl bg-[#F6F5F1] p-3 text-xs">
                  <div className="flex justify-between font-medium text-[#4B5262]">
                    <span>Prepayment:</span>
                    <span className="font-mono-tabular font-bold text-[#111318]">
                      ₹{newDurationHours * currentMall.pricePerHour}.00
                    </span>
                  </div>
                </div>

                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setShowAddModal(false)}
                    className="rounded-xl border border-black/15 px-4 py-2 font-bold text-[#4B5262] hover:bg-[#F6F5F1]"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={!newSlotId}
                    className="rounded-xl bg-[#2563EB] px-4 py-2 font-bold text-white shadow-xs hover:bg-[#1D4ED8] disabled:opacity-50"
                  >
                    Confirm &amp; Park Car
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
      </div>
    </RolePortalShell>
  );
};
