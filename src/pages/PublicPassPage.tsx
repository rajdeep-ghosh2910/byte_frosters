import React, { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  Calendar,
  Car,
  CheckCircle2,
  Clock,
  CreditCard,
  KeyRound,
  MapPin,
  QrCode,
  ShieldCheck,
  Ticket,
  User,
} from 'lucide-react';
import { privateNetworkApi, VenuePassDetails } from '../lib/privateApi';
import { ParkViewLogo } from '../components/shared/ParkViewLogo';
import { ThemeToggle } from '../components/shared/ThemeToggle';

/**
 * Public / Mobile-Scannable Digital Entry Pass opened directly when a driver
 * or gate attendant scans a ParkView QR code on any phone camera.
 */
export const PublicPassPage: React.FC = () => {
  const { bookingId = '' } = useParams<{ bookingId: string }>();
  const navigate = useNavigate();

  const [pass, setPass] = useState<VenuePassDetails | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);

    void privateNetworkApi
      .getPublicPass(bookingId)
      .then((res) => {
        if (!cancelled) {
          setPass(res.venuePass);
          setLoading(false);
        }
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : 'Parking pass not found.');
        setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [bookingId]);

  return (
    <div className="min-h-screen bg-[#F6F5F1] px-4 py-6 text-[#111318] dark:bg-[#090F0C] dark:text-white">
      <div className="mx-auto max-w-md space-y-4">
        <div className="flex items-center justify-between gap-2">
          <ParkViewLogo />
          <div className="flex items-center gap-2">
            <ThemeToggle compact />
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-3 py-1 text-[11px] font-bold text-emerald-800">
              <QrCode className="h-3.5 w-3.5" /> Scanned Digital Pass
            </span>
          </div>
        </div>

        {loading && (
          <div className="rounded-3xl border border-black/10 bg-white p-8 text-center text-sm text-[#4B5262] shadow-sm">
            Loading verified pass details...
          </div>
        )}

        {!loading && error && (
          <div className="rounded-3xl border border-rose-200 bg-white p-6 text-center shadow-sm">
            <p className="font-display text-lg font-bold text-rose-700">Pass Not Found</p>
            <p className="mt-1 text-xs text-[#4B5262]">{error}</p>
            <button
              type="button"
              onClick={() => navigate('/driver')}
              className="mt-4 rounded-xl bg-[#111318] px-4 py-2 text-xs font-bold text-white"
            >
              Open ParkView App
            </button>
          </div>
        )}

        {!loading && pass && (
          <div className="overflow-hidden rounded-3xl border border-black/10 bg-white shadow-xl dark:border-emerald-500/20 dark:bg-[#111B16]">
            {/* Verified Header */}
            <div className="bg-gradient-to-r from-[#064E3B] to-[#0D9488] px-5 py-4 text-white">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="h-5 w-5 text-emerald-300" />
                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-wider text-teal-100">
                      {pass.bookingType}
                    </p>
                    <h1 className="font-display text-lg font-extrabold tracking-tight">
                      {pass.bookingCode}
                    </h1>
                  </div>
                </div>
                <span className="rounded-xl bg-white/15 px-3 py-1 text-xs font-bold uppercase tracking-wide text-white">
                  {pass.status.replace('_', ' ')}
                </span>
              </div>

              <div className="mt-4 flex items-center justify-between rounded-2xl bg-black/20 px-4 py-3">
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-wider text-teal-100">
                    Assigned Parking Spot
                  </p>
                  <p className="font-mono-tabular text-2xl font-black text-white">
                    Bay {pass.slotId}
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-teal-100">
                    Entry PIN
                  </p>
                  <p className="font-mono-tabular text-xl font-black tracking-widest text-emerald-200">
                    {pass.bookingPin}
                  </p>
                </div>
              </div>
            </div>

            {/* Complete Scanned Pass Details */}
            <div className="space-y-3 p-5 text-xs">
              {/* Driver / Guest Name */}
              <div className="flex items-start gap-3 rounded-2xl border border-black/8 bg-[#FAF9F6] p-3.5">
                <User className="mt-0.5 h-4 w-4 shrink-0 text-[#0D9488]" />
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-wider text-[#717889]">
                    User / Guest Name
                  </p>
                  <p className="text-sm font-extrabold text-[#111318]">{pass.driverName}</p>
                  {pass.driverContact && (
                    <p className="mt-0.5 font-mono-tabular text-[11px] text-[#4B5262]">
                      {pass.driverContact}
                    </p>
                  )}
                </div>
              </div>

              {/* Venue & Zone */}
              <div className="flex items-start gap-3 rounded-2xl border border-black/8 bg-[#FAF9F6] p-3.5">
                <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-[#0D9488]" />
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-wider text-[#717889]">
                    Parking Venue &amp; Zone
                  </p>
                  <p className="text-sm font-extrabold text-[#111318]">{pass.venueName}</p>
                  <p className="mt-0.5 font-semibold text-[#0F766E]">{pass.zoneLabel}</p>
                  <p className="mt-0.5 text-[11px] text-[#4B5262]">
                    {pass.venueAddress} ({pass.neighborhood})
                  </p>
                </div>
              </div>

              {/* Vehicle & Schedule Grid */}
              <div className="grid grid-cols-2 gap-2.5">
                <div className="rounded-2xl border border-black/8 bg-[#FAF9F6] p-3">
                  <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-[#717889]">
                    <Car className="h-3.5 w-3.5 text-[#0D9488]" /> Vehicle
                  </div>
                  <p className="font-mono-tabular mt-1 text-sm font-extrabold text-[#111318]">
                    {pass.vehicleNumber}
                  </p>
                  <p className="text-[11px] text-[#4B5262]">{pass.vehicleType}</p>
                </div>

                <div className="rounded-2xl border border-black/8 bg-[#FAF9F6] p-3">
                  <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-[#717889]">
                    <Calendar className="h-3.5 w-3.5 text-[#0D9488]" /> Date &amp; Slot
                  </div>
                  <p className="mt-1 font-bold text-[#111318]">{pass.bookingDate}</p>
                  <p className="text-[11px] text-[#4B5262]">
                    {pass.timeSlot} ({pass.durationHours}h)
                  </p>
                </div>

                <div className="rounded-2xl border border-black/8 bg-[#FAF9F6] p-3">
                  <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-[#717889]">
                    <CreditCard className="h-3.5 w-3.5 text-[#0D9488]" /> Payment
                  </div>
                  <p className="font-mono-tabular mt-1 text-sm font-extrabold text-emerald-700">
                    ₹{pass.amountPaid} Paid
                  </p>
                  <p className="text-[11px] text-[#4B5262]">Via {pass.paymentMethod}</p>
                </div>

                <div className="rounded-2xl border border-black/8 bg-[#FAF9F6] p-3">
                  <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-[#717889]">
                    <Clock className="h-3.5 w-3.5 text-[#0D9488]" /> Overtime Rate
                  </div>
                  <p className="font-mono-tabular mt-1 text-sm font-extrabold text-[#111318]">
                    ₹{pass.overtimeRate}/hr
                  </p>
                  <p className="text-[11px] text-[#4B5262]">If extended past stay</p>
                </div>
              </div>

              {/* Ticket Policy Strip */}
              <div className="flex items-center justify-between rounded-2xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-[11px] text-amber-900">
                <span className="inline-flex items-center gap-1.5 font-bold">
                  {pass.nonCancellable ? (
                    <>
                      <Clock className="h-3.5 w-3.5" /> Advance Pass (25% Cancellation Fee Policy)
                    </>
                  ) : (
                    <>
                      <ShieldCheck className="h-3.5 w-3.5" /> Verified ParkView Pass
                    </>
                  )}
                </span>
                <span className="font-mono-tabular inline-flex items-center gap-1 text-[10px] font-semibold">
                  <KeyRound className="h-3 w-3" /> {pass.bookingId}
                </span>
              </div>

              {/* Gate / App Actions */}
              <div className="grid grid-cols-2 gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => navigate('/driver')}
                  className="inline-flex items-center justify-center gap-1.5 rounded-2xl border border-black/15 py-3 text-xs font-bold text-[#111318] hover:bg-[#F6F5F1]"
                >
                  <Ticket className="h-3.5 w-3.5" /> User Portal
                </button>
                <button
                  type="button"
                  onClick={() =>
                    navigate(`/attendant?qr=${encodeURIComponent(pass.bookingId)}`)
                  }
                  className="inline-flex items-center justify-center gap-1.5 rounded-2xl bg-[#0D9488] py-3 text-xs font-bold text-white shadow-sm hover:bg-[#0F766E]"
                >
                  <ShieldCheck className="h-3.5 w-3.5" /> Gate Check-In →
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
