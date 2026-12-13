import React, { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  CalendarCheck,
  Clock,
  Copy,
  Download,
  Footprints,
  MapPin,
  Maximize2,
  Navigation,
  QrCode,
  ShieldCheck,
  Star,
  Zap,
} from 'lucide-react';
import { DriverShell } from '../../components/shared/BottomNav';
import { InAppRouteModal } from '../../components/shared/InAppRouteModal';
import { QrLightboxModal } from '../../components/shared/QrLightboxModal';
import { StatusBadge } from '../../components/shared/StatusBadge';
import { useParkViewStore } from '../../store/useParkViewStore';
import {
  buildGoogleMapsDirectionsUrl,
  formatDistanceKm,
  haversineKm,
} from '../../lib/geo';
import { getAuthToken, parkViewApi, setAuthToken } from '../../lib/api';
import { getH3Cell, getH3Distance } from '../../lib/uberH3Algorithm';
import { PrivateBookingItem, PrivatePropertyItem, privateNetworkApi } from '../../lib/privateApi';
import { generateClientQrDataUrl } from '../../lib/qrGenerator';

/**
 * 3b. LOCATION DETAIL
 * Shows photos/visual header, rate card, availability summary, and walking distance.
 */
export const LocationDetailPage: React.FC = () => {
  const { locationId } = useParams<{ locationId: string }>();
  const navigate = useNavigate();
  const userLocation = useParkViewStore((s) => s.userLocation);
  const locationSource = useParkViewStore((s) => s.locationSource);
  const setUserLocation = useParkViewStore((s) => s.setUserLocation);
  const currentRole = useParkViewStore((s) => s.role);
  const setSession = useParkViewStore((s) => s.setSession);
  const refreshLocationsFromBackend = useParkViewStore((s) => s.refreshLocationsFromBackend);
  const pushToast = useParkViewStore((s) => s.pushToast);
  const location = useParkViewStore((s) =>
    s.locations.find((l) => l.id === locationId)
  );
  const [routeOpen, setRouteOpen] = useState(false);

  const distKm = location ? haversineKm(userLocation, location.coordinates) : 999;
  const driverH3 = getH3Cell(userLocation);
  const locH3 = location ? getH3Cell(location.coordinates) : '';
  const h3Ring = location ? getH3Distance(driverH3, locH3) : 99;
  const isTatkalEligible = h3Ring <= 1 && distKm <= 1.0;
  const parkingSearchPath = location?.category === 'event'
    ? `/driver/event/${location.id}/parking`
    : location
      ? `/driver/location/${location.id}/slots`
      : '/driver';

  const [privateProp, setPrivateProp] = useState<PrivatePropertyItem | null>(null);
  const [vehicleReg, setVehicleReg] = useState('WB-02-AB-4321');
  const [vehicleType, setVehicleType] = useState('Cars');
  const [bookingMode, setBookingMode] = useState<'hourly' | 'daily'>('hourly');
  const [hoursCount, setHoursCount] = useState(2);
  const [confirmedBooking, setConfirmedBooking] = useState<PrivateBookingItem | null>(null);
  const [confirmedQrUrl, setConfirmedQrUrl] = useState<string | null>(null);
  const [qrExpanded, setQrExpanded] = useState(false);
  const [myPrivateBookings, setMyPrivateBookings] = useState<PrivateBookingItem[]>([]);
  const [bookingBusy, setBookingBusy] = useState(false);

  const loadQrForBooking = async (booking: PrivateBookingItem) => {
    setConfirmedBooking(booking);
    try {
      const qrRes = await privateNetworkApi.getPrivateBookingQr(booking.id);
      setConfirmedQrUrl(qrRes.qrImageDataUrl);
    } catch {
      try {
        const fb = await privateNetworkApi.getQrGenerate(booking.qrPayload);
        setConfirmedQrUrl(fb.qrImageDataUrl);
      } catch {
        try {
          setConfirmedQrUrl(generateClientQrDataUrl(booking.qrPayload));
        } catch {
          setConfirmedQrUrl(null);
        }
      }
    }
  };

  useEffect(() => {
    if (!location || location.category !== 'PRIVATE_PROPERTY') return;
    void privateNetworkApi
      .searchPrivateParking()
      .then((res) => {
        const match = res.properties.find(
          (p) => p.linkedLocationId === location.id || p.id === location.id
        );
        if (match) setPrivateProp(match);
      })
      .catch(() => {});
    void privateNetworkApi
      .getMyPrivateBookings()
      .then((res) => setMyPrivateBookings(res.bookings))
      .catch(() => {});
  }, [location]);

  const handleDirectPrivateBook = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!privateProp) return;
    setBookingBusy(true);
    try {
      if (!getAuthToken() || (currentRole !== 'driver' && currentRole !== 'operations_manager')) {
        const authRes = await parkViewApi.login({
          role: 'driver',
          identifier: '+91 98300 41290',
          secret: '482910',
          use_otp: true,
        });
        setAuthToken(authRes.access_token);
        setSession(
          authRes.user.role,
          authRes.user.full_name,
          authRes.user.id,
          authRes.user.identifier,
          authRes.user.face_enrolled
        );
      }
      const now = Date.now();
      const durationMs =
        bookingMode === 'daily' ? 24 * 60 * 60 * 1000 : hoursCount * 60 * 60 * 1000;
      const res = await privateNetworkApi.createPrivateBooking({
        property_id: privateProp.id,
        vehicle_reg: vehicleReg.trim().toUpperCase(),
        vehicle_type: vehicleType,
        booking_mode: bookingMode,
        start_time_ms: now + 60_000,
        end_time_ms: now + durationMs,
      });
      setConfirmedBooking(res.booking);
      setMyPrivateBookings((prev) => [res.booking, ...prev]);
      await loadQrForBooking(res.booking);
      await refreshLocationsFromBackend();
      pushToast({
        title: 'Private Parking Confirmed!',
        description: `PIN ${res.booking.bookingPin} • Slot ${res.booking.slotId}`,
        tone: 'success',
      });
    } catch (err) {
      pushToast({
        title: 'Booking failed',
        description: err instanceof Error ? err.message : 'Please sign in or try another slot.',
        tone: 'error',
      });
    } finally {
      setBookingBusy(false);
    }
  };

  if (!location) {
    return (
      <DriverShell>
        <div className="mx-auto max-w-2xl px-4 py-16 text-center">
          <h1 className="font-display text-2xl font-bold">Location not found</h1>
          <button
            type="button"
            onClick={() => navigate('/driver')}
            className="mt-4 rounded-xl bg-emerald-700 px-4 py-2 text-sm font-bold text-white"
          >
            Back to Discover
          </button>
        </div>
      </DriverShell>
    );
  }

  return (
    <DriverShell>
      <div className="mx-auto max-w-4xl px-4 py-6 sm:px-6">
        <button
          type="button"
          onClick={() => navigate('/driver')}
          className="inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold text-[#4B5262] hover:bg-black/5 hover:text-[#111318]"
        >
          <ArrowLeft className="h-4 w-4" /> Back to Discover
        </button>

        {/* Architectural Visual Header */}
        <div
          className={`relative mt-4 overflow-hidden rounded-3xl bg-gradient-to-br ${location.imageGradient} p-6 text-white shadow-xl sm:p-8`}
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <StatusBadge
              variant={location.category}
            />
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 rounded-full bg-white/15 px-3 py-1 text-xs font-semibold backdrop-blur-md">
                <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
                {location.rating} •{' '}
                {formatDistanceKm(haversineKm(userLocation, location.coordinates))}{' '}
                from you
              </span>
            </div>
          </div>

          <h1 className="mt-5 font-display text-3xl font-extrabold tracking-tight sm:text-4xl">
            {location.name}
          </h1>
          <p className="mt-1 text-sm text-white/80">{location.subtitle}</p>
          <p className="mt-2 flex items-center gap-1.5 text-xs text-white/75">
            <MapPin className="h-4 w-4 shrink-0 text-emerald-300" />
            {location.address}
          </p>
        </div>

        {/* 1km Tatkal Zone Banner (If within 1km vicinity) */}
        {isTatkalEligible && (
          <div className="mt-5 rounded-3xl border-2 border-amber-400 bg-amber-50 p-5 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-amber-500 text-slate-950 shadow-md">
                  <Zap className="h-7 w-7 fill-slate-950" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <span className="rounded-full bg-amber-400 px-2.5 py-0.5 text-xs font-black uppercase text-amber-950">
                      ⚡ 1km Tatkal Active
                    </span>
                    <span className="text-xs font-bold text-slate-700">
                      {formatDistanceKm(distKm)} away
                    </span>
                  </div>
                  <h2 className="mt-1 font-display text-base font-bold text-slate-900">
                    Immediate Bay Reservation Available
                  </h2>
                  <p className="text-xs text-slate-600">
                    You are within the 1km vicinity of this facility. Reserve an open bay now with guaranteed 15-minute arrival hold without roaming.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => navigate(`${parkingSearchPath}?mode=tatkal`)}
                className="inline-flex items-center gap-2 rounded-2xl bg-amber-500 px-6 py-3.5 text-sm font-black text-slate-950 shadow-lg transition hover:bg-amber-400"
              >
                <Zap className="h-4 w-4 fill-slate-950" />
                {location.category === 'event' ? 'Find Event Parking' : '⚡ Instant Tatkal Book'}
              </button>
            </div>
          </div>
        )}

        {/* Key Metrics Bento */}
        <div className="mt-5 grid gap-4 sm:grid-cols-3">
          <div className="rounded-3xl border border-black/8 bg-white p-5">
            <span className="text-xs font-semibold uppercase tracking-wider text-[#717889]">
              Hourly Rate
            </span>
            <p className="mt-1 font-mono-tabular text-3xl font-bold text-[#111318]">
              ₹{location.pricePerHour}
              <span className="text-sm font-medium text-[#717889]">/hr</span>
            </p>
            <p className="mt-1 text-xs text-emerald-800">
              1 hr minimum • No max stay
            </p>
          </div>

          <div className="rounded-3xl border border-black/8 bg-white p-5">
            <span className="text-xs font-semibold uppercase tracking-wider text-[#717889]">
              Live Availability
            </span>
            <p className="mt-1 font-mono-tabular text-3xl font-bold text-emerald-700">
              {location.availableSpots}
              <span className="text-sm font-medium text-[#717889]">
                /{location.totalSpots}
              </span>
            </p>
            <p className="mt-1 text-xs text-[#4B5262]">
              Across {location.zones.length} parking{' '}
              {location.zones.length === 1 ? 'zone' : 'levels'}
            </p>
          </div>

          <div className="rounded-3xl border border-black/8 bg-white p-5">
            <span className="text-xs font-semibold uppercase tracking-wider text-[#717889]">
              Walk to Destination
            </span>
            <p className="mt-1 flex items-center gap-2 font-mono-tabular text-3xl font-bold text-[#111318]">
              <Footprints className="h-6 w-6 text-emerald-700" />
              {location.walkMinutes} min
            </p>
            <p className="mt-1 truncate text-xs text-[#4B5262]">
              to {location.walkDestination}
            </p>
          </div>
        </div>

        {/* Hours & Features */}
        <div className="mt-5 rounded-3xl border border-black/8 bg-white p-6">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-black/8 pb-4">
            <div className="flex items-center gap-2 text-sm font-semibold text-[#111318]">
              <Clock className="h-4 w-4 text-emerald-700" />
              <span>Open: {location.openHours}</span>
            </div>
            {location.eventDate && (
              <span className="rounded-full bg-orange-50 px-3 py-1 text-xs font-bold text-[#EA580C]">
                {location.eventDate}
              </span>
            )}
          </div>

          <div className="mt-4 flex flex-wrap gap-2">
            {location.features.map((feat) => (
              <span
                key={feat}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#F6F5F1] px-3 py-1.5 text-xs font-semibold text-[#4B5262]"
              >
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-700" />
                {feat}
              </span>
            ))}
          </div>

          <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <a
              href={buildGoogleMapsDirectionsUrl(userLocation, {
                lat: location.coordinates.lat,
                lng: location.coordinates.lng,
              })}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-2 rounded-2xl border border-black/15 bg-white px-4 py-3 text-xs font-bold text-[#111318] transition hover:bg-[#F6F5F1]"
            >
              <Navigation className="h-4 w-4 text-[#2563EB]" />
              Get Directions on Google Maps
            </a>
            <div className="flex items-center gap-2">
              {isTatkalEligible && (
                <button
                  type="button"
                  onClick={() => navigate(`${parkingSearchPath}?mode=tatkal`)}
                  className="inline-flex items-center justify-center gap-1.5 rounded-2xl bg-amber-500 px-5 py-3.5 text-xs font-black text-slate-950 shadow-md transition hover:bg-amber-400"
                >
                  <Zap className="h-4 w-4 fill-slate-950" />
                  {location.category === 'event' ? 'Find Event Parking' : '⚡ Tatkal Instant'}
                </button>
              )}
              <button
                type="button"
                onClick={() => navigate(parkingSearchPath)}
                className="inline-flex items-center justify-center gap-2 rounded-2xl bg-emerald-700 px-6 py-3.5 text-sm font-bold text-white shadow-lg transition hover:bg-emerald-800"
              >
                {location.category === 'event' ? 'Book Parking' : 'Advance Booking'} <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>

        {/* Private Parking Network Direct Online Booking + QR / PIN + Monthly Link */}
        {location.category === 'PRIVATE_PROPERTY' && privateProp && (
          <div className="mt-5 rounded-3xl border border-emerald-200 dark:border-emerald-800/60 bg-white dark:bg-slate-900 p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-emerald-700">
                  Verified Partner Property • {privateProp.propertyCode}
                </p>
                <h2 className="font-display text-lg font-bold">
                  Instant Hourly / Daily Online Booking (Centralized by ParkView)
                </h2>
              </div>
              <button
                type="button"
                onClick={() => navigate('/driver/monthly')}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 px-3 py-1.5 text-xs font-bold text-emerald-700 dark:text-emerald-300"
              >
                <CalendarCheck className="h-3.5 w-3.5" /> Monthly Pass &amp; AutoCare
              </button>
            </div>

            <form onSubmit={handleDirectPrivateBook} className="grid gap-3 sm:grid-cols-4 text-xs">
              <input
                type="text"
                required
                value={vehicleReg}
                onChange={(e) => setVehicleReg(e.target.value)}
                placeholder="WB-02-AB-1234"
                className="rounded-xl border border-black/15 dark:border-white/15 bg-transparent px-3 py-2 font-mono-tabular uppercase"
              />
              <select
                value={vehicleType}
                onChange={(e) => setVehicleType(e.target.value)}
                className="rounded-xl border border-black/15 dark:border-white/15 bg-transparent px-3 py-2"
              >
                {privateProp.vehicleTypes.map((vt) => (
                  <option key={vt} value={vt}>
                    {vt}
                  </option>
                ))}
              </select>
              <div className="flex gap-1.5">
                <select
                  value={bookingMode}
                  onChange={(e) => setBookingMode(e.target.value as 'hourly' | 'daily')}
                  className="flex-1 rounded-xl border border-black/15 dark:border-white/15 bg-transparent px-2.5 py-2"
                >
                  <option value="hourly">Hourly (₹{privateProp.hourlyRate}/hr)</option>
                  <option value="daily">Daily (₹{privateProp.dailyRate}/day)</option>
                </select>
                {bookingMode === 'hourly' && (
                  <input
                    type="number"
                    min={1}
                    max={12}
                    value={hoursCount}
                    onChange={(e) => setHoursCount(Number(e.target.value) || 1)}
                    className="w-16 rounded-xl border border-black/15 dark:border-white/15 bg-transparent px-2 py-2"
                  />
                )}
              </div>
              <button
                type="submit"
                disabled={bookingBusy}
                className="rounded-xl bg-emerald-700 px-4 py-2 font-bold text-white hover:bg-emerald-800 disabled:opacity-50"
              >
                {bookingBusy ? 'Booking...' : 'Pay & Confirm Slot'}
              </button>
            </form>

            {confirmedBooking && (
              <div className="rounded-2xl border border-emerald-300 bg-emerald-50/80 dark:bg-emerald-950/40 p-4 text-xs flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex flex-wrap items-center gap-4">
                  {confirmedQrUrl ? (
                    <button
                      type="button"
                      onClick={() => setQrExpanded(true)}
                      title="Click to expand QR code"
                      className="group relative h-28 w-28 shrink-0 cursor-zoom-in rounded-xl border border-emerald-200 bg-white p-1.5 shadow-sm transition hover:scale-105 hover:border-emerald-600"
                    >
                      <img
                        src={confirmedQrUrl}
                        alt={`Entry QR Pass ${confirmedBooking.bookingPin}`}
                        style={{ imageRendering: 'pixelated' }}
                        className="h-full w-full object-contain"
                      />
                      <span className="absolute bottom-1 right-1 flex h-5 w-5 items-center justify-center rounded-md bg-black/75 text-white">
                        <Maximize2 className="h-3 w-3" />
                      </span>
                    </button>
                  ) : (
                    <div className="flex h-28 w-28 items-center justify-center rounded-xl border border-emerald-200 bg-white">
                      <QrCode className="h-10 w-10 text-emerald-700" />
                    </div>
                  )}
                  <div className="space-y-1">
                    <p className="font-bold text-sm text-emerald-900 dark:text-emerald-200">
                      Booking Confirmed • Entry PIN:{' '}
                      <span className="font-mono-tabular">{confirmedBooking.bookingPin}</span>
                    </p>
                    <p className="text-[#4B5262] dark:text-slate-300">
                      Bay <strong>{confirmedBooking.slotId}</strong> • Vehicle{' '}
                      <strong>{confirmedBooking.vehicleReg}</strong> • Paid ₹{confirmedBooking.amountPaid}
                    </p>
                    <p className="font-mono-tabular text-[11px] text-emerald-800 dark:text-emerald-300">
                      QR Token: {confirmedBooking.qrPayload}
                    </p>
                    <p className="text-[11px] text-[#717889]">
                      Show this QR at the parking entry gate for instant attendant check-in.
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  {confirmedQrUrl && (
                    <a
                      href={confirmedQrUrl}
                      download={`parkview-entry-${confirmedBooking.bookingPin}.png`}
                      className="inline-flex items-center gap-1 rounded-xl border border-emerald-600/40 bg-white dark:bg-slate-900 px-3 py-1.5 font-bold text-emerald-800 dark:text-emerald-300"
                    >
                      <Download className="h-3.5 w-3.5" /> Save QR
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard?.writeText(confirmedBooking.qrPayload);
                      pushToast({ title: 'QR token copied', tone: 'info' });
                    }}
                    className="inline-flex items-center gap-1 rounded-xl border border-black/15 dark:border-white/15 bg-white dark:bg-slate-900 px-3 py-1.5 font-bold"
                  >
                    <Copy className="h-3.5 w-3.5" /> Copy Token
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      navigate(`/attendant?qr=${encodeURIComponent(confirmedBooking.qrPayload)}`)
                    }
                    className="inline-flex items-center gap-1 rounded-xl bg-emerald-700 px-3 py-1.5 font-bold text-white hover:bg-emerald-800"
                  >
                    Scan at Entry Gate →
                  </button>
                  {confirmedBooking.status === 'confirmed' && (
                    <button
                      type="button"
                      onClick={() =>
                        void privateNetworkApi
                          .cancelPrivateBooking(confirmedBooking.id)
                          .then((r) => setConfirmedBooking(r.booking))
                      }
                      className="rounded-xl border border-rose-500/40 px-3 py-1.5 font-bold text-rose-600"
                    >
                      Cancel Booking
                    </button>
                  )}
                </div>
              </div>
            )}

            {myPrivateBookings.length > 0 && (
              <div className="pt-2 border-t border-black/8 dark:border-white/10">
                <p className="text-xs font-bold text-[#717889]">Your Private Network Bookings</p>
                <div className="mt-2 space-y-1.5 text-xs">
                  {myPrivateBookings.slice(0, 4).map((b) => (
                    <div key={b.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#F6F5F1] dark:bg-slate-800/60 px-3 py-2">
                      <span>
                        PIN <strong>{b.bookingPin}</strong> • {b.vehicleReg} • {b.slotId}
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => void loadQrForBooking(b)}
                          className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 px-2.5 py-1 font-bold text-emerald-700 dark:text-emerald-300"
                        >
                          <QrCode className="h-3 w-3" /> Entry QR
                        </button>
                        <span className="capitalize font-semibold">{b.status}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      <InAppRouteModal
        open={routeOpen}
        onClose={() => setRouteOpen(false)}
        location={location}
        userLocation={userLocation}
        locationSource={locationSource}
        onRequestGps={() => {
          navigator.geolocation?.getCurrentPosition((pos) => {
            setUserLocation(
              { lat: pos.coords.latitude, lng: pos.coords.longitude },
              'gps'
            );
          });
        }}
      />

      {confirmedBooking && confirmedQrUrl && (
        <QrLightboxModal
          open={qrExpanded}
          onClose={() => setQrExpanded(false)}
          qrImageDataUrl={confirmedQrUrl}
          title={`${location.name} • Bay ${confirmedBooking.slotId}`}
          subtitle={`${confirmedBooking.vehicleReg} • Paid ₹${confirmedBooking.amountPaid}`}
          pin={confirmedBooking.bookingPin}
          bookingCode={privateProp?.propertyCode || confirmedBooking.id}
          qrPayload={confirmedBooking.qrPayload}
          downloadName={`parkview-entry-${confirmedBooking.bookingPin}.png`}
        />
      )}
    </DriverShell>
  );
};
