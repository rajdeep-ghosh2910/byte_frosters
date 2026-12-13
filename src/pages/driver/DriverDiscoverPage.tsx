import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  ArrowRight,
  Calendar,
  Footprints,
  MapPin,
  Navigation,
  Search,
  Sparkles,
  Star,
  Zap,
} from 'lucide-react';
import { DriverShell } from '../../components/shared/BottomNav';
import { GoogleParkingMap } from '../../components/shared/GoogleParkingMap';
import { StatusBadge } from '../../components/shared/StatusBadge';
import { useParkViewStore } from '../../store/useParkViewStore';
import { LocationCategory } from '../../types/parking';
import {
  formatDistanceKm,
  haversineKm,
} from '../../lib/geo';
import {
  runUberH3ShortestMatchAlgorithm,
  UberH3Match,
} from '../../lib/uberH3Algorithm';
import { privateNetworkApi } from '../../lib/privateApi';

const FILTERS: { id: LocationCategory | 'all'; label: string }[] = [
  { id: 'all', label: 'All Zones' },
  { id: 'mall', label: 'Malls' },
  { id: 'event', label: 'Events' },
  { id: 'PRIVATE_PROPERTY', label: 'Private Network' },
];

/**
 * 3a. DRIVER HOME / DISCOVER (Powered by Uber H3 Hexagonal Spatial Index Algorithm)
 * Uses Uber H3 algorithm to:
 * - Map driver GPS to home H3 hexagon cell (Resolution 8)
 * - Map parking locations to concentric H3 k-rings (Ring 0, Ring 1, Ring 2...)
 * - Select the shortest optimal parking spot via concentric hex ring expansion & dispatch cost
 * - Enforce Tatkal booking to Ring 0 & Ring 1 (<= 1.0 km)
 */
export const DriverDiscoverPage: React.FC = () => {
  const navigate = useNavigate();
  const locations = useParkViewStore((s) => s.locations);
  const userLocation = useParkViewStore((s) => s.userLocation);
  const locationSource = useParkViewStore((s) => s.locationSource);
  const setUserLocation = useParkViewStore((s) => s.setUserLocation);
  const searchQuery = useParkViewStore((s) => s.searchQuery);
  const setSearchQuery = useParkViewStore((s) => s.setSearchQuery);
  const activeCategory = useParkViewStore((s) => s.activeCategory);
  const setActiveCategory = useParkViewStore((s) => s.setActiveCategory);
  const activeBooking = useParkViewStore((s) => s.activeBooking);
  const pushToast = useParkViewStore((s) => s.pushToast);
  const tickSimulatedLotActivity = useParkViewStore(
    (s) => s.tickSimulatedLotActivity
  );

  const [focusedPinId, setFocusedPinId] = useState<string | null>(null);
  const [gpsLoading, setGpsLoading] = useState(false);
  const [vehicleFilter, setVehicleFilter] = useState<string>('All');
  const [bookingModeFilter, setBookingModeFilter] = useState<'hourly' | 'daily' | 'monthly'>('hourly');
  const [coveredOnly, setCoveredOnly] = useState(false);
  const [securedOnly, setSecuredOnly] = useState(false);
  const [matchingPrivateLocIds, setMatchingPrivateLocIds] = useState<Set<string> | null>(null);
  const [bookingCategoryMode, setBookingCategoryMode] = useState<'all' | 'tatkal' | 'advance'>('all');

  const requestExactGps = useCallback(
    (silent = false) => {
      if (!('geolocation' in navigator)) {
        if (!silent) {
          pushToast({
            title: 'Geolocation unavailable',
            description: 'Using Park Street, Kolkata as your reference point.',
            tone: 'warning',
          });
        }
        return;
      }
      setGpsLoading(true);
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          setUserLocation(
            { lat: pos.coords.latitude, lng: pos.coords.longitude },
            'gps'
          );
          setGpsLoading(false);
          if (!silent) {
            pushToast({
              title: 'Exact GPS locked — Uber H3 Grid Calculated',
              description: 'Mapped to your nearest Uber hexagonal cell.',
              tone: 'success',
            });
          }
        },
        () => {
          setGpsLoading(false);
          if (!silent) {
            pushToast({
              title: 'Location permission declined',
              description:
                'Showing distances from Park Street Center, Kolkata.',
              tone: 'info',
            });
          }
        },
        { enableHighAccuracy: true, timeout: 6000 }
      );
    },
    [setUserLocation, pushToast]
  );

  useEffect(() => {
    requestExactGps(true);
  }, [requestExactGps]);

  useEffect(() => {
    const interval = setInterval(() => {
      tickSimulatedLotActivity();
    }, 4500);
    return () => clearInterval(interval);
  }, [tickSimulatedLotActivity]);

  useEffect(() => {
    const needsPrivateQuery =
      activeCategory === 'PRIVATE_PROPERTY' ||
      vehicleFilter !== 'All' ||
      coveredOnly ||
      securedOnly;
    if (!needsPrivateQuery) {
      setMatchingPrivateLocIds(null);
      return;
    }
    const params: Record<string, string> = {};
    if (vehicleFilter !== 'All') params.vehicle_type = vehicleFilter;
    if (coveredOnly) params.covered = 'true';
    if (securedOnly) params.security = 'true';
    if (searchQuery.trim()) params.q = searchQuery.trim();
    void privateNetworkApi
      .searchPrivateParking(params)
      .then((res) => {
        setMatchingPrivateLocIds(
          new Set(
            res.properties
              .map((p) => p.linkedLocationId || p.id)
              .filter(Boolean)
          )
        );
      })
      .catch(() => setMatchingPrivateLocIds(null));
  }, [activeCategory, vehicleFilter, coveredOnly, securedOnly, searchQuery]);

  // Execute Uber H3 Hexagonal Spatial Indexing Algorithm
  const uberH3Result = useMemo(() => {
    return runUberH3ShortestMatchAlgorithm(userLocation, locations, bookingCategoryMode);
  }, [userLocation, locations, bookingCategoryMode]);

  // Filter ranked H3 matches by search query and category filters
  const filteredH3Matches = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return uberH3Result.rankedLocations.filter((m) => {
      const loc = m.location;
      const matchesCat =
        activeCategory === 'all' || loc.category === activeCategory;
      const matchesPrivateAttrs =
        loc.category !== 'PRIVATE_PROPERTY' ||
        !matchingPrivateLocIds ||
        matchingPrivateLocIds.has(loc.id);
      const matchesQuery =
        !q ||
        loc.name.toLowerCase().includes(q) ||
        loc.neighborhood.toLowerCase().includes(q) ||
        loc.address.toLowerCase().includes(q);
      return matchesCat && matchesPrivateAttrs && matchesQuery;
    });
  }, [uberH3Result, activeCategory, matchingPrivateLocIds, searchQuery]);

  // Nearest match according to Uber H3 algorithm
  const nearestH3Match: UberH3Match | null = filteredH3Matches[0] ?? null;
  const nearestLocation = nearestH3Match?.location ?? null;
  const openParkingBooking = (
    locationId: string,
    mode?: 'tatkal'
  ) => {
    const target = locations.find((location) => location.id === locationId);
    if (!target) return;
    if (target.category === 'event') {
      navigate(
        `/driver/event/${target.id}/parking${mode ? `?mode=${mode}` : ''}`
      );
      return;
    }
    navigate(
      `/driver/location/${target.id}/slots${mode ? `?mode=${mode}` : ''}`
    );
  };

  // Filtered raw locations for GoogleParkingMap
  const locationsForMap = useMemo(() => {
    return filteredH3Matches.map((m) => m.location);
  }, [filteredH3Matches]);

  const tatkalCount = uberH3Result.rankedLocations.filter((m) => m.isTatkalEligible).length;

  const handleSimulateNearGps = () => {
    // 450m from Quest Mall
    setUserLocation({ lat: 22.542, lng: 88.363 }, 'gps');
    pushToast({
      title: 'Simulated 1km Vicinity Active',
      description: 'User in Quest Mall H3 cell (Ring 0). ⚡ Tatkal unlocked!',
      tone: 'success',
    });
  };

  return (
    <DriverShell>
      <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 lg:px-8">
        {/* Top Greeting & Active Hold Banner */}
        <header className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <span className="font-mono text-xs font-bold uppercase tracking-wider text-emerald-700 flex items-center gap-1">
                <Zap className="h-3.5 w-3.5 text-amber-500 fill-amber-500" />
                Smart Proximity Dispatch
              </span>
              <span className="text-slate-300">•</span>
              <span className="text-xs text-slate-500 font-semibold">
                {locationSource === 'gps' ? 'Exact GPS' : 'Kolkata Grid'}
              </span>
            </div>
            <h1 className="mt-1 font-display text-2xl font-extrabold tracking-tight text-[#111318] sm:text-3xl">
              Where are you going?
            </h1>
          </div>

          {activeBooking &&
            (activeBooking.phase === 'confirmed' ||
              activeBooking.phase === 'holding' ||
              activeBooking.phase === 'active') && (
              <button
                type="button"
                onClick={() => navigate(`/driver/hold/${activeBooking.id}`)}
                className="inline-flex items-center gap-2 rounded-2xl bg-emerald-700 px-4 py-2.5 text-xs font-bold text-white shadow-md transition hover:bg-emerald-800"
              >
                <span className="h-2 w-2 rounded-full bg-amber-300 animate-ping" />
                <span>
                  {activeBooking.phase === 'active'
                    ? `Parked at ${activeBooking.slotId}`
                    : `🎟️ Ticket: Bay ${activeBooking.slotId} • View Pass`}
                </span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            )}
        </header>

        {/* Tatkal vs Advance Booking Mode Switcher */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-black/8 bg-white p-2.5 shadow-sm">
          <div className="flex items-center gap-2">
            <button
              type="button"
              aria-pressed={bookingCategoryMode === 'all'}
              onClick={() => setBookingCategoryMode('all')}
              className={`rounded-xl px-3.5 py-1.5 text-xs font-bold transition ${
                bookingCategoryMode === 'all'
                  ? 'bg-slate-900 text-white shadow-sm'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              All Zones
            </button>
            <button
              type="button"
              aria-pressed={bookingCategoryMode === 'tatkal'}
              onClick={() => setBookingCategoryMode('tatkal')}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-extrabold transition ${
                bookingCategoryMode === 'tatkal'
                  ? 'bg-amber-500 text-slate-950 shadow-md ring-2 ring-amber-400'
                  : 'bg-amber-50 text-amber-900 border border-amber-200 hover:bg-amber-100'
              }`}
            >
              <Zap className="h-3.5 w-3.5 fill-amber-950" />
              <span>⚡ Tatkal (≤1km Vicinity)</span>
              {tatkalCount > 0 && (
                <span className="rounded-full bg-amber-950 px-1.5 py-0.2 text-[10px] font-bold text-amber-200">
                  {tatkalCount}
                </span>
              )}
            </button>
            <button
              type="button"
              aria-pressed={bookingCategoryMode === 'advance'}
              onClick={() => setBookingCategoryMode('advance')}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-bold transition ${
                bookingCategoryMode === 'advance'
                  ? 'bg-emerald-700 text-white shadow-sm'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <Calendar className="h-3.5 w-3.5" />
              <span>📅 Advance Booking</span>
            </button>
          </div>

          <div className="flex items-center gap-2 text-xs">
            <span className="text-slate-500 hidden sm:inline">
              Auto-dispatches nearest parking based on your location
            </span>
            <button
              type="button"
              onClick={handleSimulateNearGps}
              className="inline-flex items-center gap-1 rounded-xl bg-amber-100 px-2.5 py-1 text-xs font-bold text-amber-900 hover:bg-amber-200"
            >
              <Zap className="h-3 w-3 fill-amber-700" />
              Simulate ≤1km
            </button>
          </div>
        </div>

        {/* Search + Filter Chips */}
        <div className="mt-4 space-y-3">
          <div className="liquid-glass flex items-center gap-3 rounded-2xl px-4 py-3">
            <Search className="h-5 w-5 shrink-0 text-emerald-700" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search Park Street, Quest Mall, Navratri, Salt Lake..."
              aria-label="Where are you going?"
              className="w-full bg-transparent text-sm font-medium text-[#111318] placeholder:text-[#717889] focus:outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="text-xs font-semibold text-[#717889] hover:text-[#111318]"
              >
                Clear
              </button>
            )}
          </div>

          <div
            className="flex flex-wrap items-center gap-2"
            role="group"
            aria-label="Filter parking types"
          >
            {FILTERS.map((f) => {
              const active = activeCategory === f.id;
              return (
                <button
                  key={f.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setActiveCategory(f.id)}
                  className={`rounded-full px-4 py-1.5 text-xs font-bold transition-all ${
                    active
                      ? 'bg-emerald-700 text-white shadow-sm'
                      : 'bg-white text-[#4B5262] border border-black/10 hover:bg-[#ECEAE3]'
                  }`}
                >
                  {f.label}
                </button>
              );
            })}
          </div>

          {/* Vehicle Type, Mode, Covered & Security Filters */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={vehicleFilter}
                onChange={(e) => setVehicleFilter(e.target.value)}
                aria-label="Vehicle type filter"
                className="rounded-full border border-black/10 bg-white px-3 py-1 font-semibold text-[#4B5262]"
              >
                <option value="All">All Vehicles</option>
                <option value="Cars">Cars</option>
                <option value="Two-wheelers">Two-wheelers</option>
                <option value="SUVs">SUVs</option>
              </select>
              <select
                value={bookingModeFilter}
                onChange={(e) => {
                  const val = e.target.value as 'hourly' | 'daily' | 'monthly';
                  setBookingModeFilter(val);
                  if (val === 'monthly') navigate('/driver/monthly');
                }}
                aria-label="Booking duration filter"
                className="rounded-full border border-black/10 bg-white px-3 py-1 font-semibold text-[#4B5262]"
              >
                <option value="hourly">Hourly</option>
                <option value="daily">Daily</option>
                <option value="monthly">Monthly Pass →</option>
              </select>
              <button
                type="button"
                aria-pressed={coveredOnly}
                onClick={() => setCoveredOnly((v) => !v)}
                className={`rounded-full border px-3 py-1 font-semibold ${
                  coveredOnly
                    ? 'border-emerald-700 bg-emerald-50 text-emerald-800'
                    : 'border-black/10 bg-white text-[#4B5262]'
                }`}
              >
                Covered Parking
              </button>
              <button
                type="button"
                aria-pressed={securedOnly}
                onClick={() => setSecuredOnly((v) => !v)}
                className={`rounded-full border px-3 py-1 font-semibold ${
                  securedOnly
                    ? 'border-emerald-700 bg-emerald-50 text-emerald-800'
                    : 'border-black/10 bg-white text-[#4B5262]'
                }`}
              >
                CCTV &amp; Gate Security
              </button>
            </div>
            <button
              type="button"
              onClick={() => navigate('/driver/monthly')}
              className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-3 py-1 font-bold text-emerald-800 hover:bg-emerald-100"
            >
              <Sparkles className="h-3.5 w-3.5" /> ParkView Monthly &amp; AutoCare →
            </button>
          </div>
        </div>

        {/* Bento Grid: Live Google Map + Uber Hexagons + Tatkal Spotlight */}
        <section className="mt-6 grid gap-5 lg:grid-cols-12">
          <div className="lg:col-span-7">
            <GoogleParkingMap
              locations={locationsForMap}
              userLocation={userLocation}
              locationSource={locationSource}
              selectedLocationId={focusedPinId ?? nearestLocation?.id ?? null}
              nearestLocationId={nearestLocation?.id ?? null}
              onSelectLocation={(id) => setFocusedPinId(id)}
              onViewLocation={(id) => navigate(`/driver/location/${id}`)}
              onInstantTatkalBook={(id) => openParkingBooking(id, 'tatkal')}
              onSimulateNearGps={handleSimulateNearGps}
              onRequestGps={() => requestExactGps(false)}
              onDestinationPicked={({ name, coords }) => {
                const sorted = [...locations].sort(
                  (a, b) =>
                    haversineKm(coords, a.coordinates) -
                    haversineKm(coords, b.coordinates)
                );
                if (sorted[0]) {
                  setFocusedPinId(sorted[0].id);
                  pushToast({
                    title: `Nearest bay to ${name}`,
                    description: `${sorted[0].name} (${formatDistanceKm(
                      haversineKm(coords, sorted[0].coordinates)
                    )} away)`,
                    tone: 'info',
                  });
                }
              }}
              gpsLoading={gpsLoading}
            />
          </div>

          {/* Right Bento Column: Uber H3 Shortest Spot Card + Algorithm Specs */}
          <div className="flex flex-col justify-between gap-4 lg:col-span-5">
            {nearestH3Match && nearestLocation ? (
              <div className="rounded-3xl bg-[#111318] p-6 text-white shadow-lg relative overflow-hidden">
                {nearestH3Match.isTatkalEligible && (
                  <div className="absolute right-0 top-0 rounded-bl-2xl bg-amber-500 px-3 py-1 text-[11px] font-black text-slate-950 uppercase tracking-tight shadow-md flex items-center gap-1">
                    <Zap className="h-3.5 w-3.5 fill-slate-950" />
                    ⚡ 1km Tatkal Active
                  </div>
                )}

                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/20 px-3 py-1 text-xs font-bold text-emerald-300">
                    <Sparkles className="h-3.5 w-3.5 text-amber-300" /> Shortest Match
                  </span>
                  <span className="font-mono text-xs font-bold text-teal-300">
                    {nearestH3Match.distanceText}
                  </span>
                </div>

                <h2 className="mt-2 font-display text-2xl font-bold leading-snug">
                  {nearestLocation.name}
                </h2>
                <p className="mt-1 text-xs text-slate-300">
                  {nearestLocation.neighborhood} •{' '}
                  {nearestLocation.availableSpots} of{' '}
                  {nearestLocation.totalSpots} bays open • ₹
                  {nearestLocation.pricePerHour}/hr
                </p>

                <div className="mt-5 flex flex-wrap gap-2.5">
                  <button
                    type="button"
                    onClick={() =>
                      openParkingBooking(nearestLocation.id, 'tatkal')
                    }
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-2xl bg-amber-500 px-4 py-3 text-xs font-black text-slate-950 shadow-md transition hover:bg-amber-400"
                  >
                    <Zap className="h-3.5 w-3.5 fill-slate-950" />
                    ⚡ Tatkal Book
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      openParkingBooking(nearestLocation.id)
                    }
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-2xl bg-emerald-700 px-4 py-3 text-xs font-bold text-white transition hover:bg-emerald-800"
                  >
                    Advance Book <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                  <a
                    href={`https://www.google.com/maps/dir/?api=1&origin=${userLocation.lat},${userLocation.lng}&destination=${nearestLocation.coordinates.lat},${nearestLocation.coordinates.lng}&travelmode=driving`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center justify-center gap-1.5 rounded-2xl border border-white/20 bg-white/10 px-4 py-3 text-xs font-bold text-white transition hover:bg-white/20"
                  >
                    <Navigation className="h-3.5 w-3.5 text-teal-300" />{' '}
                    Route ({nearestH3Match.drivingMinutes}m)
                  </a>
                </div>
              </div>
            ) : null}

            <div className="rounded-3xl border border-black/8 bg-white p-5">
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold uppercase tracking-wider text-[#717889]">
                  Smart Proximity Dispatch
                </p>
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                  <Zap className="h-3 w-3 text-emerald-600 fill-emerald-600" />
                  Active Dispatch
                </span>
              </div>
              <p className="mt-1.5 font-display text-base font-bold text-[#111318]">
                Shortest Route &amp; Tatkal Vicinity
              </p>
              <p className="mt-0.5 text-xs text-[#4B5262]">
                Automatically matches you to the closest available parking within 1km driving vicinity for Tatkal, and optimizes the shortest driving route for Advance bookings.
              </p>
              <div className="mt-3 flex items-center justify-between">
                <span className="text-[11px] font-bold text-emerald-700">
                  ⚡ 15-min arrival hold on Tatkal
                </span>
                <button
                  type="button"
                  onClick={() => navigate('/driver/location/quest-mall/slots?mode=tatkal')}
                  className="inline-flex items-center gap-1 text-xs font-bold text-amber-700 hover:underline"
                >
                  Try Tatkal Bay <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </div>
        </section>

        {/* Nearby Spots Feed */}
        <section className="mt-8" aria-label="Nearby parking spots">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="font-display text-xl font-bold text-[#111318]">
                {bookingCategoryMode === 'tatkal'
                  ? `⚡ Tatkal Spots within 1km (${filteredH3Matches.length})`
                  : `Ranked Parking Zones (${filteredH3Matches.length})`}
              </h2>
              <p className="text-xs text-[#717889]">
                Ranked by shortest driving distance &amp; travel time
              </p>
            </div>
            {bookingCategoryMode === 'tatkal' && (
              <span className="rounded-full bg-amber-100 px-3 py-1 text-xs font-bold text-amber-900 border border-amber-300">
                ⚡ Within 1km Vicinity
              </span>
            )}
          </div>

          {filteredH3Matches.length === 0 ? (
            <div className="mt-4 rounded-3xl border border-dashed border-amber-300 bg-amber-50/50 p-10 text-center">
              <Zap className="mx-auto h-8 w-8 text-amber-500 animate-pulse" />
              <p className="mt-2 font-display text-base font-bold text-[#111318]">
                {bookingCategoryMode === 'tatkal'
                  ? 'No parking spaces within 1.0 km vicinity'
                  : `No parking zones match "${searchQuery}"`}
              </p>
              <p className="mt-1 text-xs text-[#4B5262]">
                {bookingCategoryMode === 'tatkal'
                  ? 'Click "Simulate ≤ 1km" to test proximity to Quest Mall.'
                  : 'Try clearing filters or searching for Park Street or Quest Mall.'}
              </p>
              {bookingCategoryMode === 'tatkal' && (
                <div className="mt-4 flex items-center justify-center gap-3">
                  <button
                    type="button"
                    onClick={handleSimulateNearGps}
                    className="rounded-xl bg-amber-500 px-4 py-2 text-xs font-bold text-slate-950 shadow hover:bg-amber-400"
                  >
                    Simulate 1km Vicinity
                  </button>
                  <button
                    type="button"
                    onClick={() => setBookingCategoryMode('all')}
                    className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
                  >
                    Show All Zones
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {filteredH3Matches.map((match, idx) => {
                const loc = match.location;
                const isShortestMatch = idx === 0;

                return (
                  <motion.article
                    key={loc.id}
                    initial={{ opacity: 0, y: 12 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: idx * 0.04 }}
                    className={`group flex flex-col justify-between rounded-3xl border bg-white p-5 shadow-xs transition hover:-translate-y-0.5 hover:shadow-md ${
                      match.isTatkalEligible
                        ? 'border-amber-400/80 ring-2 ring-amber-400/20'
                        : isShortestMatch
                        ? 'border-emerald-600/40 ring-1 ring-emerald-600/20'
                        : 'border-black/8'
                    }`}
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <StatusBadge variant={loc.category} />
                          {isShortestMatch && (
                            <span className="rounded-full bg-emerald-600 px-2 py-0.5 text-[10px] font-bold text-white">
                              Uber Shortest
                            </span>
                          )}
                          {match.isTatkalEligible && (
                            <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-400 px-2 py-0.5 text-[10px] font-black uppercase text-amber-950 shadow-xs">
                              <Zap className="h-2.5 w-2.5 fill-amber-950" />
                              ≤1km Tatkal
                            </span>
                          )}
                        </div>
                        <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#4B5262]">
                          <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
                          {loc.rating}
                        </span>
                      </div>

                      <h3 className="mt-2 font-display text-lg font-bold text-[#111318]">
                        {loc.name}
                      </h3>
                      <p className="mt-0.5 flex items-center gap-1 text-xs text-[#717889]">
                        <MapPin className="h-3.5 w-3.5 shrink-0" />
                        {loc.neighborhood} •{' '}
                        <strong className="font-mono-tabular text-[#111318]">
                          {match.distanceText}
                        </strong>{' '}
                        ({match.drivingMinutes} min)
                      </p>

                      <div className="mt-4 flex items-center justify-between rounded-2xl bg-[#F6F5F1] px-3.5 py-2.5">
                        <div>
                          <span className="font-mono-tabular text-lg font-bold text-[#111318]">
                            ₹{loc.pricePerHour}
                          </span>
                          <span className="text-xs text-[#717889]">/hr</span>
                        </div>
                        <div className="text-right">
                          <span className="font-mono-tabular text-sm font-bold text-emerald-700">
                            {loc.availableSpots} open
                          </span>
                          <span className="block text-[11px] text-[#717889]">
                            of {loc.totalSpots} bays
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="mt-4 flex items-center justify-between border-t border-black/6 pt-3.5">
                      <span className="inline-flex items-center gap-1 text-xs font-medium text-[#4B5262]">
                        <Footprints className="h-3.5 w-3.5 text-[#0D9488]" />
                        {loc.walkMinutes} min walk
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setFocusedPinId(loc.id)}
                          className="rounded-xl border border-black/10 px-2.5 py-2 text-xs font-bold text-[#4B5262] hover:bg-[#F6F5F1]"
                        >
                          Map
                        </button>

                        {/* Tatkal Booking Button with Icon */}
                        <button
                          type="button"
                          onClick={() =>
                            openParkingBooking(loc.id, 'tatkal')
                          }
                          title={match.isTatkalEligible ? 'Instant Tatkal Booking (Within 1km)' : 'Tatkal Booking'}
                          className={`inline-flex items-center gap-1 rounded-xl px-2.5 py-2 text-xs font-black transition ${
                            match.isTatkalEligible
                              ? 'bg-amber-500 text-slate-950 shadow-xs hover:bg-amber-400 ring-1 ring-amber-400'
                              : 'border border-amber-400/80 bg-amber-50 text-amber-900 hover:bg-amber-100'
                          }`}
                        >
                          <Zap className="h-3.5 w-3.5 fill-current text-amber-600" />
                          <span>Tatkal</span>
                        </button>

                        {/* Advance Booking Button */}
                        <button
                          type="button"
                          onClick={() => openParkingBooking(loc.id)}
                          className="inline-flex items-center gap-1 rounded-xl bg-emerald-700 px-3 py-2 text-xs font-bold text-white transition hover:bg-emerald-800"
                        >
                          <span>{loc.category === 'event' ? 'Book Parking' : 'Advance'}</span>
                          <ArrowRight className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  </motion.article>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </DriverShell>
  );
};
