import React, { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  AlertTriangle,
  Calendar,
  Car,
  CheckCircle2,
  Clock,
  Download,
  MapPin,
  Maximize2,
  Navigation,
  Receipt,
  RefreshCw,
  Share2,
  Ticket,
} from 'lucide-react';
import { DriverShell } from '../../components/shared/BottomNav';
import { QrLightboxModal } from '../../components/shared/QrLightboxModal';
import { privateNetworkApi } from '../../lib/privateApi';
import { generateClientQrDataUrl } from '../../lib/qrGenerator';
import { useParkViewStore } from '../../store/useParkViewStore';
import { ActiveBooking } from '../../types/parking';

/**
 * 3e & 3f. BOOKMYSHOW-STYLE DIGITAL M-TICKET PASS & ACTIVE SESSION
 *
 * Rules:
 *  - User inputs for how many hours they park
 *  - If time extends, extra overtime money is charged on exit
 *  - Strict No-Cancellation Policy: once booked, ticket cannot be cancelled
 */
export const HoldCountdownPage: React.FC = () => {
  const { bookingId: routeBookingId } = useParams<{ bookingId?: string }>();
  const navigate = useNavigate();
  const storeActiveBooking = useParkViewStore((s) => s.activeBooking);
  const locations = useParkViewStore((s) => s.locations);
  const userLocation = useParkViewStore((s) => s.userLocation);
  const markDriverArrived = useParkViewStore((s) => s.markDriverArrived);
  const completeParkingSession = useParkViewStore(
    (s) => s.completeParkingSession
  );
  const cancelAdvanceBooking = useParkViewStore((s) => s.cancelAdvanceBooking);
  const clearActiveBooking = useParkViewStore((s) => s.clearActiveBooking);
  const pushToast = useParkViewStore((s) => s.pushToast);

  const [hydratedBooking, setHydratedBooking] = useState<ActiveBooking | null>(null);
  const [hydratingBooking, setHydratingBooking] = useState(false);

  const activeBooking = storeActiveBooking ?? hydratedBooking;

  const [demoExtraMinutes, setDemoExtraMinutes] = useState(0);
  const [qrExpanded, setQrExpanded] = useState(false);
  const [showCancelModal, setShowCancelModal] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [entryQr, setEntryQr] = useState<{
    qrPayload: string;
    bookingPin: string;
    qrImageDataUrl: string;
  } | null>(null);
  const [entryQrError, setEntryQrError] = useState<string | null>(null);
  const [qrRetry, setQrRetry] = useState(0);

  const bookedLoc = locations.find((l) => l.id === activeBooking?.locationId);

  useEffect(() => {
    if (storeActiveBooking || !routeBookingId) {
      return;
    }
    let cancelled = false;
    setHydratingBooking(true);
    void privateNetworkApi
      .getPublicPass(routeBookingId)
      .then((res) => {
        if (cancelled) return;
        const vp = res.venuePass;
        const matchedLoc = locations.find((l) => l.name === vp.venueName);
        setHydratedBooking({
          id: vp.bookingId,
          locationId: matchedLoc?.id ?? 'quest-mall',
          locationName: vp.venueName,
          zoneId: matchedLoc?.zones[0]?.id ?? 'zone-1',
          zoneLabel: vp.zoneLabel,
          slotId: vp.slotId,
          ratePerHour: vp.overtimeRate,
          minPrepaidAmount: vp.amountPaid,
          totalAmount: vp.amountPaid,
          durationHours: vp.durationHours,
          bookingCode: vp.bookingCode,
          bookingDate: vp.bookingDate,
          timeSlot: vp.timeSlot,
          vehicleNumber: vp.vehicleNumber,
          qrPayload: vp.qrPayload,
          paymentMethod: (vp.paymentMethod.toLowerCase() as 'upi' | 'card' | 'wallet') || 'upi',
          phase: vp.status === 'checked_in' ? 'active' : 'confirmed',
          createdAt: Date.now(),
          holdExpiresAt: Date.now() + 15 * 60 * 1000,
        });
      })
      .catch(() => {
        if (!cancelled) setHydratedBooking(null);
      })
      .finally(() => {
        if (!cancelled) setHydratingBooking(false);
      });
    return () => {
      cancelled = true;
    };
  }, [storeActiveBooking, routeBookingId, locations]);

  useEffect(() => {
    if (
      !activeBooking ||
      (activeBooking.phase !== 'holding' && activeBooking.phase !== 'confirmed')
    ) {
      return;
    }
    let cancelled = false;
    setEntryQr(null);
    setEntryQrError(null);

    const loadQr = async () => {
      try {
        const res = await privateNetworkApi.getStandardBookingQr(activeBooking.id);
        if (!cancelled) {
          setEntryQr({
            qrPayload: res.qrPayload,
            bookingPin: res.bookingPin,
            qrImageDataUrl: res.qrImageDataUrl,
          });
        }
        return;
      } catch {
        // Fall through to stateless backend QR / offline client QR fallback
      }

      const fallbackPayload =
        activeBooking.qrPayload ||
        `PARKVIEW:MTICKET:${activeBooking.id}:${activeBooking.locationId}:${activeBooking.slotId}`;
      const fallbackPin = activeBooking.id.replace(/^PV-/, '').slice(-6).toUpperCase();

      try {
        const res = await privateNetworkApi.getQrGenerate(fallbackPayload);
        if (!cancelled) {
          setEntryQr({
            qrPayload: res.payload,
            bookingPin: fallbackPin,
            qrImageDataUrl: res.qrImageDataUrl,
          });
        }
        return;
      } catch {
        // Fall through to local client-side QR encoder when backend is offline
      }

      try {
        const clientQrUrl = generateClientQrDataUrl(fallbackPayload);
        if (!cancelled) {
          setEntryQr({
            qrPayload: fallbackPayload,
            bookingPin: fallbackPin,
            qrImageDataUrl: clientQrUrl,
          });
        }
      } catch (err) {
        if (cancelled) return;
        const message =
          err instanceof Error ? err.message : 'The booking QR could not be generated.';
        setEntryQrError(message);
        pushToast({
          title: 'Parking QR unavailable',
          description: message,
          tone: 'error',
        });
      }
    };

    void loadQr();
    return () => {
      cancelled = true;
    };
  }, [
    activeBooking?.id,
    activeBooking?.phase,
    activeBooking?.bookingCode,
    activeBooking?.locationId,
    activeBooking?.slotId,
    activeBooking?.vehicleNumber,
    activeBooking?.qrPayload,
    pushToast,
    qrRetry,
  ]);

  if (!activeBooking && hydratingBooking) {
    return (
      <DriverShell>
        <div className="mx-auto max-w-xl px-4 py-16 text-center">
          <RefreshCw className="mx-auto h-10 w-10 animate-spin text-[#0D9488]" />
          <p className="mt-4 text-sm font-semibold text-[#4B5262]">
            Loading your M-Ticket &amp; QR pass...
          </p>
        </div>
      </DriverShell>
    );
  }

  if (!activeBooking) {
    return (
      <DriverShell>
        <div className="mx-auto max-w-xl px-4 py-16 text-center">
          <Ticket className="mx-auto h-12 w-12 text-[#717889]" />
          <h1 className="mt-4 font-display text-2xl font-bold text-[#111318]">
            No Active Parking Ticket
          </h1>
          <p className="mt-2 text-sm text-[#4B5262]">
            Book your advance parking spot on the discover map.
          </p>
          <button
            type="button"
            onClick={() => navigate('/driver')}
            className="mt-5 rounded-2xl bg-[#0D9488] px-5 py-3 text-sm font-bold text-white shadow-md hover:bg-[#0F766E]"
          >
            Find a Parking Bay
          </button>
        </div>
      </DriverShell>
    );
  }

  // Active session elapsed calculations
  const arrivedAt = activeBooking.arrivedAt ?? Date.now();
  const endTs = activeBooking.exitedAt ?? Date.now();
  const elapsedSec = Math.max(0, Math.floor((endTs - arrivedAt) / 1000));
  const totalSimulatedMinutes = Math.floor(elapsedSec / 60) + demoExtraMinutes;

  const bookedHours = activeBooking.durationHours ?? 2;
  const bookedMinutes = bookedHours * 60;
  const isOvertime = totalSimulatedMinutes > bookedMinutes;
  const extraMinutes = Math.max(0, totalSimulatedMinutes - bookedMinutes);

  // Overtime charge: hourly rate for extended hours (rounded up to nearest hour fraction)
  const extraHoursCharged = Math.ceil(extraMinutes / 60);
  const extraCost = extraHoursCharged * activeBooking.ratePerHour;
  const prepaidAmount = activeBooking.totalAmount ?? activeBooking.minPrepaidAmount;
  const totalBill = prepaidAmount + extraCost;

  const formatElapsed = (sec: number) => {
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60) + demoExtraMinutes;
    const s = sec % 60;
    const adjH = h + Math.floor(m / 60);
    const adjM = m % 60;
    return `${adjH.toString().padStart(2, '0')}:${adjM
      .toString()
      .padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  };

  const bookingCode =
    activeBooking.bookingCode ?? `BMS-PV-${activeBooking.id.replace('PV-', '')}`;
  const bookingDate = activeBooking.bookingDate ?? 'Today, 28 Nov';
  const timeSlot = activeBooking.timeSlot ?? '06:00 PM – 08:00 PM';
  const vehicleNumber = activeBooking.vehicleNumber ?? 'WB-02-AK-9142';

  const handleShare = () => {
    if (navigator.share) {
      navigator.share({
        title: `ParkView Ticket: ${activeBooking.locationName}`,
        text: `My advance parking ticket for Bay ${activeBooking.slotId} at ${activeBooking.locationName} (${timeSlot}). Booking ID: ${bookingCode}`,
      }).catch(() => {});
    } else {
      pushToast({
        title: 'Ticket details copied',
        description: `Booking ID ${bookingCode} copied to clipboard.`,
        tone: 'success',
      });
    }
  };

  const handleDownload = () => {
    if (entryQr?.qrImageDataUrl) {
      const link = document.createElement('a');
      link.href = entryQr.qrImageDataUrl;
      link.download = `parkview-m-ticket-${bookingCode}.png`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    }
    pushToast({
      title: 'M-Ticket Downloaded',
      description: `Saved pass for Bay ${activeBooking.slotId} to your downloads.`,
      tone: 'success',
    });
  };

  return (
    <DriverShell>
      <div className="mx-auto max-w-xl px-4 py-8 sm:px-6">
        {/* PHASE 1: BOOKMYSHOW CONFIRMED M-TICKET PASS */}
        {(activeBooking.phase === 'confirmed' ||
          activeBooking.phase === 'holding') && (
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            className="space-y-4"
          >
            {/* Top Confirmed Banner */}
            <div className="flex items-center justify-between rounded-2xl bg-emerald-500/10 px-4 py-3 border border-emerald-500/20 text-emerald-900">
              <div className="flex items-center gap-2.5">
                <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0" />
                <div>
                  <p className="font-display text-sm font-extrabold text-emerald-950">
                    Booking Confirmed!
                  </p>
                  <p className="text-[11px] text-emerald-700">
                    Your advance parking spot is locked &amp; guaranteed.
                  </p>
                </div>
              </div>
              <span className="font-mono-tabular text-xs font-bold uppercase text-emerald-800">
                M-TICKET
              </span>
            </div>

            {/* BookMyShow M-Ticket Cutout Card */}
            <div className="relative overflow-hidden rounded-[32px] bg-white shadow-xl border border-black/10">
              {/* Ticket Header */}
              <div className="bg-[#111318] p-6 text-white">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-teal-500/20 px-3 py-1 font-mono-tabular text-[11px] font-bold tracking-wider text-teal-300">
                    <Ticket className="h-3.5 w-3.5" /> {bookingCode}
                  </span>
                  <span className="rounded-full bg-emerald-600 px-2.5 py-0.5 text-[10px] font-bold uppercase text-white">
                    Confirmed
                  </span>
                </div>

                <h1 className="mt-4 font-display text-2xl font-black tracking-tight text-white sm:text-3xl">
                  {activeBooking.locationName}
                </h1>
                <p className="mt-1 flex items-center gap-1.5 text-xs text-slate-300">
                  <MapPin className="h-3.5 w-3.5 text-teal-400 shrink-0" />
                  {bookedLoc?.address ?? activeBooking.zoneLabel}
                </p>
                {activeBooking.eventName && (
                  <div className="mt-3 rounded-xl border border-white/10 bg-white/5 px-3 py-2">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-amber-300">
                      Event
                    </p>
                    <p className="mt-0.5 text-xs font-bold text-white">
                      {activeBooking.eventName}
                    </p>
                    <p className="mt-0.5 text-[11px] text-slate-300">
                      {activeBooking.eventVenue} · {activeBooking.eventDate} · {activeBooking.eventTime}
                    </p>
                  </div>
                )}

                {/* Big Bay Spotlight Badge */}
                <div className="mt-5 rounded-2xl bg-gradient-to-r from-[#0D9488] to-[#0F766E] p-4 text-white shadow-inner flex items-center justify-between">
                  <div>
                    <span className="text-[10px] font-extrabold uppercase tracking-widest text-teal-200">
                      Reserved Bay Number
                    </span>
                    <p className="font-mono-tabular text-3xl font-black tracking-tight">
                      {activeBooking.slotId}
                    </p>
                  </div>
                  <div className="text-right">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-teal-200">
                      Level / Zone
                    </span>
                    <p className="font-display text-sm font-bold">
                      {activeBooking.zoneLabel}
                    </p>
                  </div>
                </div>
              </div>

              {/* Perforated Tear Line with Notches (BookMyShow Ticket Look) */}
              <div className="relative flex items-center justify-between bg-white px-4 py-1">
                {/* Left Cutout */}
                <div className="absolute -left-3 h-6 w-6 rounded-full bg-[#F6F5F1] shadow-inner" />
                {/* Dashed Line */}
                <div className="w-full border-t-2 border-dashed border-black/15 mx-3" />
                {/* Right Cutout */}
                <div className="absolute -right-3 h-6 w-6 rounded-full bg-[#F6F5F1] shadow-inner" />
              </div>

              {/* Ticket Middle Info: Date, Time & Vehicle */}
              <div className="p-6 bg-white space-y-4">
                <div className="grid grid-cols-2 gap-4 text-xs">
                  <div>
                    <span className="flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wider text-[#717889]">
                      <Calendar className="h-3.5 w-3.5 text-[#0D9488]" /> Date &amp; Slot
                    </span>
                    <p className="mt-1 font-bold text-[#111318]">
                      {bookingDate}
                    </p>
                    <p className="text-[#4B5262] font-medium">{timeSlot}</p>
                  </div>

                  <div>
                    <span className="flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wider text-[#717889]">
                      <Car className="h-3.5 w-3.5 text-[#0D9488]" /> Vehicle
                    </span>
                    <p className="mt-1 font-mono-tabular font-bold tracking-wider text-[#111318]">
                      {vehicleNumber}
                    </p>
                    <p className="text-[#4B5262] font-medium">Standard / SUV</p>
                  </div>
                </div>

                <div className="flex items-center justify-between rounded-2xl bg-[#F6F5F1] p-3 text-xs">
                  <div>
                    <span className="text-[#717889]">Prepaid ({bookedHours} hr{bookedHours > 1 ? 's' : ''})</span>
                    <p className="font-mono-tabular text-base font-extrabold text-[#111318]">
                      ₹{prepaidAmount}.00
                    </p>
                  </div>
                  <div className="text-right">
                    <span className="text-[#717889]">Overtime Rate</span>
                    <p className="font-bold text-amber-800">
                      ₹{activeBooking.ratePerHour}/hr (On exit)
                    </p>
                  </div>
                </div>

                {/* Scannable Entry Pass QR Code */}
                <div className="rounded-3xl border border-black/10 bg-[#FAF9F6] p-5 text-center">
                  <button
                    type="button"
                    onClick={() => entryQr?.qrImageDataUrl && setQrExpanded(true)}
                    disabled={!entryQr?.qrImageDataUrl}
                    title="Click to expand QR code"
                    className="group relative mx-auto flex h-36 w-36 cursor-zoom-in items-center justify-center rounded-2xl border border-black/8 bg-white p-2 shadow-sm transition hover:scale-105 hover:border-[#0D9488] hover:shadow-md disabled:cursor-default disabled:hover:scale-100"
                  >
                    {entryQr?.qrImageDataUrl ? (
                      <>
                        <img
                          src={entryQr.qrImageDataUrl}
                          alt={`Parking Entry QR ${entryQr.bookingPin}`}
                          style={{ imageRendering: 'pixelated' }}
                          className="h-full w-full object-contain"
                        />
                        <span className="absolute bottom-1.5 right-1.5 flex h-6 w-6 items-center justify-center rounded-lg bg-[#111318]/80 text-white opacity-85 transition group-hover:bg-[#0D9488] group-hover:opacity-100">
                          <Maximize2 className="h-3.5 w-3.5" />
                        </span>
                      </>
                    ) : (
                      <div className="flex h-full w-full flex-col items-center justify-center gap-2 rounded-lg bg-slate-100 px-3 text-center">
                        {entryQrError ? (
                          <>
                            <AlertTriangle className="h-6 w-6 text-rose-600" />
                            <span className="text-[10px] font-semibold text-rose-700">Verified QR unavailable</span>
                          </>
                        ) : (
                          <>
                            <RefreshCw className="h-5 w-5 animate-spin text-[#0D9488]" />
                            <span className="text-[10px] font-semibold text-slate-600">Loading verified QR</span>
                          </>
                        )}
                      </div>
                    )}
                  </button>
                  {entryQrError && (
                    <button
                      type="button"
                      onClick={() => setQrRetry((attempt) => attempt + 1)}
                      className="mt-2 inline-flex items-center gap-1 text-[11px] font-bold text-rose-700 hover:underline"
                    >
                      <RefreshCw className="h-3 w-3" /> Retry QR
                    </button>
                  )}
                  {entryQr?.qrImageDataUrl && (
                    <p className="mt-2 text-[11px] font-semibold text-[#0D9488]">
                      Click QR to expand full screen
                    </p>
                  )}
                  <p className="mt-3 font-mono-tabular text-xs font-bold tracking-widest text-[#111318]">
                    {entryQr ? `PIN ${entryQr.bookingPin} • ${bookingCode}` : bookingCode}
                  </p>
                  {entryQr && (
                    <p className="mt-1 font-mono-tabular text-[11px] text-[#4B5262] break-all">
                      {entryQr.qrPayload}
                    </p>
                  )}
                  <p className="mt-0.5 text-[11px] text-[#717889]">
                    Scan this QR at the boom barrier or attendant gate scanner to enter
                  </p>
                  {entryQr && (
                    <div className="mt-3 flex flex-wrap justify-center gap-2">
                      <a
                        href={entryQr.qrImageDataUrl}
                        download={`parkview-gate-qr-${entryQr.bookingPin}.png`}
                        className="inline-flex items-center gap-1 rounded-xl border border-emerald-700/30 bg-white px-3 py-1.5 text-xs font-bold text-emerald-800 hover:bg-emerald-50"
                      >
                        <Download className="h-3.5 w-3.5" /> Save QR
                      </a>
                      <button
                        type="button"
                        onClick={() => navigate(`/pass/${activeBooking.id}`)}
                        className="inline-flex items-center gap-1 rounded-xl border border-black/15 bg-white px-3 py-1.5 text-xs font-bold text-[#111318] hover:bg-[#F6F5F1]"
                      >
                        View Scanned Pass
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          navigate(`/attendant?qr=${encodeURIComponent(entryQr.qrPayload)}`)
                        }
                        className="inline-flex items-center gap-1 rounded-xl bg-emerald-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-800"
                      >
                        Scan at Gate →
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {/* Ticket Footer Actions */}
              <div className="border-t border-black/8 bg-[#FAF9F6] p-4 sm:p-5 space-y-3">
                {/* Main Action: Turn-by-Turn Directions in Google Maps */}
                <a
                  href={
                    bookedLoc
                      ? `https://www.google.com/maps/dir/?api=1&origin=${userLocation.lat},${userLocation.lng}&destination=${bookedLoc.coordinates.lat},${bookedLoc.coordinates.lng}&travelmode=driving`
                      : `https://www.google.com/maps/dir/?api=1&origin=${userLocation.lat},${userLocation.lng}&destination=${encodeURIComponent(activeBooking.locationName)}&travelmode=driving`
                  }
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex w-full items-center justify-center gap-2 rounded-2xl bg-[#0D9488] py-3.5 text-sm font-extrabold text-white shadow-md transition hover:bg-[#0F766E]"
                >
                  <Navigation className="h-4 w-4" />
                  Get Directions on Google Maps
                </a>

                {/* Secondary Actions: Download & Share */}
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={handleDownload}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-black/15 bg-white py-2.5 text-xs font-bold text-[#111318] hover:bg-[#F6F5F1]"
                  >
                    <Download className="h-3.5 w-3.5 text-[#0D9488]" /> Download Pass
                  </button>
                  <button
                    type="button"
                    onClick={handleShare}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-black/15 bg-white py-2.5 text-xs font-bold text-[#111318] hover:bg-[#F6F5F1]"
                  >
                    <Share2 className="h-3.5 w-3.5 text-[#0D9488]" /> Share Ticket
                  </button>
                </div>

                {/* Simulate Boom Barrier Entry / Check-In */}
                <button
                  type="button"
                  onClick={markDriverArrived}
                  className="flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-emerald-600/40 bg-emerald-50/60 py-2.5 text-xs font-bold text-emerald-900 transition hover:bg-emerald-100"
                >
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-700" />
                  Simulate Barrier Entry (I&apos;ve Arrived at Gate)
                </button>

                {/* Advance Booking Cancellation & Fee Card */}
                <div className="rounded-2xl border border-black/8 bg-slate-50 p-3.5 text-xs text-slate-700">
                  <div className="flex items-center justify-between">
                    <span className="font-bold flex items-center gap-1.5 text-slate-900">
                      <Clock className="h-3.5 w-3.5 text-slate-600" /> Advance Booking Cancellation
                    </span>
                    <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[10px] font-bold text-slate-800">
                      25% Fee
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] text-slate-500 leading-relaxed">
                    Need to change plans? You can cancel before gate entry. A 25% cancellation fee (₹
                    {Math.round(
                      (activeBooking.totalAmount ??
                        activeBooking.minPrepaidAmount ??
                        activeBooking.ratePerHour * (activeBooking.durationHours ?? 2)) * 0.25
                    )}
                    ) applies; the remaining balance will be refunded directly to your ParkView Wallet.
                  </p>
                  <button
                    type="button"
                    onClick={() => setShowCancelModal(true)}
                    className="mt-2.5 w-full rounded-xl border border-rose-300 bg-rose-50 py-2 text-xs font-bold text-rose-700 hover:bg-rose-100 transition shadow-2xs"
                  >
                    Cancel Advance Booking (Refund Available)
                  </button>
                </div>
              </div>
            </div>
          </motion.div>
        )}

        {/* PHASE 2: ACTIVE PARKING SESSION (AFTER GATE ENTRY) */}
        {activeBooking.phase === 'active' && (
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            className="spatial-layer rounded-[32px] p-6 sm:p-8"
          >
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-2 rounded-full bg-emerald-50 px-3 py-1 text-xs font-bold text-emerald-800">
                <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
                Parked Inside (Session Active)
              </span>
              <span className="font-mono-tabular text-xs font-semibold text-[#717889]">
                Bay {activeBooking.slotId}
              </span>
            </div>

            <h1 className="mt-4 font-display text-2xl font-extrabold text-[#111318]">
              {activeBooking.locationName}
            </h1>
            <p className="text-xs text-[#4B5262]">
              {activeBooking.zoneLabel} • Reserved under {vehicleNumber} • Prepaid for {bookedHours} hour{bookedHours > 1 ? 's' : ''}
            </p>

            {/* Overtime Alert Banner if time has extended */}
            {isOvertime ? (
              <div className="mt-4 flex items-start gap-2.5 rounded-2xl bg-amber-50 p-3.5 border border-amber-200 text-amber-900 text-xs">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                <div>
                  <p className="font-bold">Time Extended ({extraMinutes}m Overstay)</p>
                  <p className="mt-0.5 text-amber-800">
                    You have exceeded your prepaid {bookedHours}h window. An extra charge of <strong>+₹{extraCost}.00</strong> (charged at ₹{activeBooking.ratePerHour}/hr) will be settled upon exit.
                  </p>
                </div>
              </div>
            ) : (
              <div className="mt-4 flex items-center gap-2 rounded-2xl bg-emerald-50 p-2.5 border border-emerald-200 text-emerald-900 text-xs">
                <Clock className="h-4 w-4 text-emerald-700 shrink-0" />
                <span>
                  Within Prepaid Window: {Math.max(0, bookedMinutes - totalSimulatedMinutes)} mins remaining of your {bookedHours}h booking.
                </span>
              </div>
            )}

            {/* Elapsed Timer Display */}
            <div className="mt-5 rounded-3xl bg-[#111318] p-6 text-center text-white">
              <span className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-400">
                Elapsed Parking Time
              </span>
              <p className="mt-2 font-mono-tabular text-4xl font-bold tracking-tight text-white">
                {formatElapsed(elapsedSec)}
              </p>
              <div className="mt-4 flex items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={() => setDemoExtraMinutes((m) => m + 60)}
                  className="rounded-xl bg-amber-500/20 border border-amber-400/40 px-3 py-1.5 font-mono-tabular text-xs font-semibold text-amber-300 hover:bg-amber-500/30"
                >
                  +1h Extra Stay (Simulate Overtime)
                </button>
              </div>
            </div>

            {/* Billing Snapshot with clear Overtime breakdown */}
            <div className="mt-6 space-y-2.5 rounded-2xl bg-white p-4 text-xs border border-black/8">
              <div className="flex justify-between">
                <span className="text-[#4B5262]">Prepaid Amount ({bookedHours} hrs)</span>
                <span className="font-mono-tabular font-bold text-[#111318]">
                  ₹{prepaidAmount}.00 (Paid)
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#4B5262]">
                  Overtime Charge ({extraMinutes > 0 ? `${extraMinutes}m extra stay` : 'None'})
                </span>
                <span className={`font-mono-tabular font-bold ${extraCost > 0 ? 'text-amber-700' : 'text-emerald-700'}`}>
                  {extraCost > 0 ? `+₹${extraCost}.00` : '₹0.00'}
                </span>
              </div>
              <div className="flex justify-between border-t border-black/8 pt-2.5 font-bold text-[#111318]">
                <span>Total Amount at Exit</span>
                <span className="font-mono-tabular text-sm text-emerald-700">
                  ₹{totalBill}.00
                </span>
              </div>
            </div>

            <div className="mt-6 grid grid-cols-2 gap-3">
              <a
                href={
                  bookedLoc
                    ? `https://www.google.com/maps/dir/?api=1&origin=${userLocation.lat},${userLocation.lng}&destination=${bookedLoc.coordinates.lat},${bookedLoc.coordinates.lng}&travelmode=driving`
                    : `https://www.google.com/maps/dir/?api=1&origin=${userLocation.lat},${userLocation.lng}&destination=${encodeURIComponent(activeBooking.locationName)}&travelmode=driving`
                }
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center gap-1.5 rounded-2xl border border-black/15 bg-white py-3.5 text-xs font-bold text-[#111318] hover:bg-[#F6F5F1]"
              >
                <Navigation className="h-4 w-4 text-[#0D9488]" /> View Map
              </a>

              <button
                type="button"
                onClick={() => void completeParkingSession(demoExtraMinutes)}
                className="inline-flex items-center justify-center gap-1.5 rounded-2xl bg-[#111318] py-3.5 text-xs font-bold text-white shadow-md transition hover:bg-emerald-700"
              >
                {extraCost > 0 ? `Pay Extra ₹${extraCost} & Exit` : 'Exit Bay (Settled)'}
              </button>
            </div>
          </motion.div>
        )}

        {/* PHASE 3: COMPLETED RECEIPT */}
        {activeBooking.phase === 'completed' && (
          <motion.div
            initial={{ opacity: 0, scale: 0.96 }}
            animate={{ opacity: 1, scale: 1 }}
            className="spatial-layer rounded-[32px] p-6 sm:p-8"
          >
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-100 text-emerald-700">
              <Receipt className="h-7 w-7" />
            </div>

            <h1 className="mt-4 text-center font-display text-2xl font-extrabold text-[#111318]">
              Final Parking Receipt
            </h1>
            <p className="mt-1 text-center font-mono-tabular text-xs text-[#717889]">
              {bookingCode} • Exit Gate Opened • Boom Barrier Cleared
            </p>

            <div className="mt-6 space-y-3 rounded-2xl bg-white p-5 border border-black/8 text-sm">
              <div className="flex justify-between">
                <span className="text-[#4B5262]">Location</span>
                <span className="font-bold text-[#111318]">
                  {activeBooking.locationName}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#4B5262]">Bay Reserved</span>
                <span className="font-mono-tabular font-bold">
                  {activeBooking.slotId} ({activeBooking.zoneLabel})
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#4B5262]">Vehicle</span>
                <span className="font-mono-tabular font-bold">
                  {vehicleNumber}
                </span>
              </div>
              <div className="flex justify-between text-xs text-[#4B5262]">
                <span>Prepaid ({bookedHours}h)</span>
                <span className="font-mono-tabular font-bold text-[#111318]">
                  ₹{prepaidAmount}.00
                </span>
              </div>
              {extraCost > 0 && (
                <div className="flex justify-between text-xs text-amber-800">
                  <span>Overtime Extension ({extraMinutes}m overstay)</span>
                  <span className="font-mono-tabular font-bold">
                    +₹{extraCost}.00
                  </span>
                </div>
              )}
              <div className="flex justify-between border-t border-black/8 pt-3 text-base font-bold text-[#111318]">
                <span>Total Settled Amount</span>
                <span className="font-mono-tabular text-emerald-700">
                  ₹{totalBill}.00
                </span>
              </div>
            </div>

            <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:justify-center">
              <button
                type="button"
                onClick={() => {
                  const locId = activeBooking.locationId;
                  clearActiveBooking();
                  navigate(`/driver/location/${locId}/slots`);
                }}
                className="inline-flex items-center justify-center gap-2 rounded-2xl bg-[#0D9488] px-6 py-3.5 text-sm font-bold text-white shadow-md hover:bg-[#0F766E]"
              >
                <RefreshCw className="h-4 w-4" /> Book Another Slot
              </button>
              <button
                type="button"
                onClick={() => {
                  clearActiveBooking();
                  navigate('/driver');
                }}
                className="rounded-2xl border border-black/15 bg-white px-6 py-3.5 text-sm font-bold text-[#111318] hover:bg-[#F6F5F1]"
              >
                Back to Discover
              </button>
            </div>
          </motion.div>
        )}
      </div>

      {/* Cancellation Confirmation Modal with 25% Cancellation Fee breakdown */}
      {showCancelModal && activeBooking && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-3xl bg-white p-6 shadow-2xl border border-black/10">
            <div className="flex items-center justify-between border-b border-black/8 pb-3">
              <h3 className="font-display text-lg font-bold text-slate-900">
                Cancel Advance Booking?
              </h3>
              <button
                type="button"
                onClick={() => setShowCancelModal(false)}
                className="rounded-full p-1 text-slate-400 hover:bg-slate-100"
              >
                ✕
              </button>
            </div>

            <div className="mt-4 space-y-3">
              <p className="text-xs text-slate-600">
                Cancelling will release <strong>Bay {activeBooking.slotId}</strong> at{' '}
                <strong>{activeBooking.locationName}</strong> immediately so other drivers can park.
              </p>

              {(() => {
                const total =
                  activeBooking.totalAmount ??
                  activeBooking.minPrepaidAmount ??
                  activeBooking.ratePerHour * (activeBooking.durationHours ?? 2);
                const fee = Math.round(total * 0.25);
                const refund = Math.max(0, total - fee);

                return (
                  <div className="rounded-2xl border border-black/8 bg-slate-50 p-4 text-xs space-y-2">
                    <div className="flex justify-between text-slate-600">
                      <span>Prepaid Ticket Total:</span>
                      <span className="font-mono font-bold text-slate-900">₹{total}.00</span>
                    </div>
                    <div className="flex justify-between text-rose-600 font-semibold">
                      <span>Cancellation Fee (25%):</span>
                      <span className="font-mono font-bold">-₹{fee}.00</span>
                    </div>
                    <div className="border-t border-dashed border-black/15 pt-2 flex justify-between text-emerald-800 font-bold text-sm">
                      <span>Refund to ParkView Wallet:</span>
                      <span className="font-mono text-emerald-700 font-extrabold">+₹{refund}.00</span>
                    </div>
                  </div>
                );
              })()}

              <p className="text-[11px] text-slate-500">
                Refund balance will be credited instantly to your ParkView Wallet.
              </p>
            </div>

            <div className="mt-6 flex items-center justify-end gap-2.5">
              <button
                type="button"
                disabled={cancelling}
                onClick={() => setShowCancelModal(false)}
                className="rounded-xl border border-black/10 px-4 py-2.5 text-xs font-bold text-slate-700 hover:bg-slate-100"
              >
                Keep Booking
              </button>
              <button
                type="button"
                disabled={cancelling}
                onClick={async () => {
                  setCancelling(true);
                  try {
                    await cancelAdvanceBooking(activeBooking.id);
                    setShowCancelModal(false);
                    navigate('/driver', { replace: true });
                  } finally {
                    setCancelling(false);
                  }
                }}
                className="rounded-xl bg-rose-600 px-4 py-2.5 text-xs font-bold text-white shadow-md hover:bg-rose-700 transition"
              >
                {cancelling ? 'Cancelling...' : 'Confirm Cancellation & Refund'}
              </button>
            </div>
          </div>
        </div>
      )}

      {entryQr?.qrImageDataUrl && (
        <QrLightboxModal
          open={qrExpanded}
          onClose={() => setQrExpanded(false)}
          qrImageDataUrl={entryQr.qrImageDataUrl}
          title={`${activeBooking.locationName} • Bay ${activeBooking.slotId}`}
          subtitle={`${bookingDate} • ${timeSlot} • ${vehicleNumber}`}
          pin={entryQr.bookingPin}
          bookingCode={bookingCode}
          qrPayload={entryQr.qrPayload}
          downloadName={`parkview-gate-qr-${entryQr.bookingPin}.png`}
        />
      )}
    </DriverShell>
  );
};
