import React, { useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  Calendar,
  Car,
  CheckCircle2,
  Clock,
  CreditCard,
  KeyRound,
  Lock,
  Minus,
  Plus,
  ShieldCheck,
  Smartphone,
  Wallet,
  X,
  Zap,
} from 'lucide-react';
import { DriverShell } from '../../components/shared/BottomNav';
import { PricingBreakdown } from '../../components/shared/PricingBreakdown';
import { getAuthToken, parkViewApi, setAuthToken } from '../../lib/api';
import { useParkViewStore } from '../../store/useParkViewStore';

const DATES = [
  { id: 'today', label: 'Today', sub: '28 Nov' },
  { id: 'tomorrow', label: 'Tomorrow', sub: '29 Nov' },
  { id: 'sun', label: 'Sun', sub: '30 Nov' },
  { id: 'mon', label: 'Mon', sub: '01 Dec' },
];

const TIME_SLOTS = [
  '10:00 AM',
  '12:00 PM',
  '02:00 PM',
  '04:00 PM',
  '06:00 PM',
  '08:00 PM',
  '10:00 PM',
];

/**
 * BookMyShow-Style Advance Parking Ticket Booking & Checkout
 */
export const BookingPaymentPage: React.FC = () => {
  const { locationId } = useParams<{ locationId: string }>();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();

  const activeBooking = useParkViewStore((s) => s.activeBooking);
  const confirmMockPayment = useParkViewStore((s) => s.confirmMockPayment);
  const setSession = useParkViewStore((s) => s.setSession);
  const walletBalance = useParkViewStore((s) => s.walletBalance);
  const topUpWallet = useParkViewStore((s) => s.topUpWallet);

  // Booking mode: Advance vs Tatkal (Nearby <= 1km)
  const [isTatkalMode, setIsTatkalMode] = useState(
    searchParams.get('mode') === 'tatkal'
  );

  // Advance booking state
  const [selectedDate, setSelectedDate] = useState(DATES[0]);
  const [selectedSlotTime, setSelectedSlotTime] = useState('06:00 PM');
  const [durationHours, setDurationHours] = useState(2);
  const [vehicleNumber, setVehicleNumber] = useState('WB-02-AK-9142');
  const [vehicleCategory, setVehicleCategory] = useState<
    'two_wheeler' | 'four_wheeler'
  >('four_wheeler');
  const [vehicleType, setVehicleType] = useState<
    'car' | 'suv' | 'ev' | 'scooter' | 'motorcycle'
  >('car');

  // Payment & Authorisation state
  const [method, setMethod] = useState<'upi' | 'card' | 'wallet'>('upi');
  const [upiId, setUpiId] = useState('aarav.sen@okaxis');
  const [cardLast4] = useState('4821');
  const [processing, setProcessing] = useState(false);

  const [showAuthModal, setShowAuthModal] = useState(false);
  const [upiPin, setUpiPin] = useState('');
  const [cardCvv, setCardCvv] = useState('');
  const [cardOtp, setCardOtp] = useState('');
  const [walletConfirm, setWalletConfirm] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authVerifiedRef, setAuthVerifiedRef] = useState<string | null>(null);

  if (!activeBooking) {
    return (
      <DriverShell hideBottomNav>
        <div className="mx-auto max-w-xl px-4 py-16 text-center">
          <h1 className="font-display text-2xl font-bold text-[#111318]">
            No slot selected yet
          </h1>
          <p className="mt-2 text-sm text-[#4B5262]">
            Pick an open parking bay on the map first.
          </p>
          <button
            type="button"
            onClick={() =>
              navigate(
                locationId
                  ? `/driver/location/${locationId}/slots`
                  : '/driver'
              )
            }
            className="mt-5 rounded-2xl bg-emerald-700 px-5 py-3 text-sm font-bold text-white shadow-md hover:bg-emerald-800"
          >
            Choose a Slot
          </button>
        </div>
      </DriverShell>
    );
  }

  const totalAmount = durationHours * activeBooking.ratePerHour;

  const openAuthorisationStep = (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthVerifiedRef(null);
    if (!vehicleNumber.trim()) {
      setAuthError('Enter your vehicle plate number before payment.');
    }
    setShowAuthModal(true);
  };

  const handleAuthoriseAndConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setProcessing(true);
    try {
      let paymentAuthId: string | undefined;

      // Ensure a backend JWT session exists when the API is reachable so bookings & QRs persist
      if (!getAuthToken()) {
        try {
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
        } catch {
          // Backend offline -> proceed with local demo validation & fallback QR below
        }
      }

      if (getAuthToken()) {
        try {
          const authRes = await parkViewApi.authorisePayment({
            location_id: activeBooking.locationId,
            zone_id: activeBooking.zoneId,
            slot_id: activeBooking.slotId,
            payment_method: method,
            amount: totalAmount,
            upi_id: method === 'upi' ? upiId.trim() : undefined,
            upi_pin: method === 'upi' ? upiPin.trim() : undefined,
            card_last4: method === 'card' ? cardLast4 : undefined,
            card_cvv: method === 'card' ? cardCvv.trim() : undefined,
            card_otp: method === 'card' ? cardOtp.trim() : undefined,
            wallet_confirm: method === 'wallet' ? walletConfirm : false,
          });
          paymentAuthId = authRes.authorisation.paymentAuthId;
          setAuthVerifiedRef(
            `${authRes.authorisation.authCode} • ${authRes.authorisation.maskedInstrument}`
          );
        } catch (authErr) {
          const msg = authErr instanceof Error ? authErr.message : '';
          const isOfflineOrAuth =
            /unreachable|failed to fetch|network|401|expired|invalid token/i.test(msg);
          if (!isOfflineOrAuth) {
            throw authErr;
          }
          setAuthToken(null);
        }
      }

      if (!paymentAuthId) {
        // Offline / demo validation mirror
        if (method === 'upi') {
          if (!upiId.includes('@')) {
            throw new Error('Enter a valid UPI ID (e.g. name@okaxis).');
          }
          if (!/^\d{4}$|^\d{6}$/.test(upiPin.trim()) || /^0+$/.test(upiPin.trim())) {
            throw new Error('Enter a valid 4 or 6 digit UPI PIN (try 4829).');
          }
        } else if (method === 'card') {
          if (!/^\d{3}$/.test(cardCvv.trim())) {
            throw new Error('Enter a valid 3-digit card CVV.');
          }
          if (!/^\d{6}$/.test(cardOtp.trim()) || cardOtp.trim() === '000000') {
            throw new Error('Enter a valid 6-digit 3D-Secure OTP (try 482910).');
          }
        } else {
          if (!walletConfirm) {
            throw new Error('Confirm ParkView Wallet debit to continue.');
          }
          if (walletBalance < totalAmount) {
            throw new Error(
              `Insufficient wallet balance (₹${walletBalance} available, ₹${totalAmount} required).`
            );
          }
        }
        paymentAuthId = `PAY-AUTH-LOCAL-${Date.now().toString().slice(-6)}`;
        setAuthVerifiedRef(paymentAuthId);
      }

      await confirmMockPayment(method, {
        bookingDate: isTatkalMode
          ? 'Today (⚡ Tatkal Instant)'
          : `${selectedDate.label}, ${selectedDate.sub}`,
        timeSlot: isTatkalMode
          ? `Immediate Arrival • 15m Grace (${durationHours} hrs)`
          : `${selectedSlotTime} – ${durationHours} hrs`,
        durationHours,
        vehicleNumber: vehicleNumber.toUpperCase().trim(),
        vehicleCategory,
        totalAmount,
        paymentAuthId,
      });
      const latestId =
        useParkViewStore.getState().activeBooking?.id ?? activeBooking.id;
      setShowAuthModal(false);
      navigate(`/driver/hold/${latestId}`, { replace: true });
    } catch (err) {
      setAuthError(
        err instanceof Error ? err.message : 'Payment authorisation failed. Please retry.'
      );
    } finally {
      setProcessing(false);
    }
  };

  return (
    <DriverShell hideBottomNav>
      <div className="mx-auto max-w-4xl px-4 py-6 sm:px-6">
        <button
          type="button"
          onClick={() =>
            navigate(`/driver/location/${activeBooking.locationId}/slots`)
          }
          className="inline-flex items-center gap-1.5 text-xs font-bold text-[#4B5262] hover:text-[#111318]"
        >
          <ArrowLeft className="h-4 w-4" /> Change Bay
        </button>

        <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <span className="font-mono-tabular text-xs font-bold uppercase tracking-wider text-[#0D9488]">
                {isTatkalMode ? '⚡ Tatkal Instant Allocation' : '📅 Advance Ticket Booking'}
              </span>
              {isTatkalMode && (
                <span className="rounded-full bg-amber-400 px-2 py-0.2 text-[10px] font-black uppercase text-amber-950">
                  ≤1km Vicinity
                </span>
              )}
            </div>
            <h1 className="mt-1 font-display text-2xl font-extrabold tracking-tight text-[#111318] sm:text-3xl">
              {isTatkalMode ? 'Tatkal Instant Parking Checkout' : 'Book Your Parking Ticket'}
            </h1>
          </div>
          <div className="flex items-center gap-2">
            <div className="rounded-2xl bg-teal-50 px-3.5 py-1.5 text-xs font-bold text-[#0D9488]">
              Bay {activeBooking.slotId} • {activeBooking.locationName}
            </div>
          </div>
        </div>

        {activeBooking.eventName && (
          <div className="mt-4 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3">
            <p className="text-[10px] font-black uppercase tracking-wider text-amber-800">
              Parking for your event
            </p>
            <p className="mt-1 text-sm font-bold text-slate-900">
              {activeBooking.eventName}
            </p>
            <p className="mt-0.5 text-xs text-slate-700">
              {activeBooking.eventVenue} · {activeBooking.eventDate} · {activeBooking.eventTime}
            </p>
          </div>
        )}

        {/* Tatkal vs Advance Switcher Bar */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-black/8 bg-white p-2 shadow-xs">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setIsTatkalMode(false)}
              className={`rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                !isTatkalMode
                  ? 'bg-slate-900 text-white shadow-sm'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              📅 Advance Booking
            </button>
            <button
              type="button"
              onClick={() => setIsTatkalMode(true)}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-extrabold transition ${
                isTatkalMode
                  ? 'bg-amber-500 text-slate-950 shadow-md ring-2 ring-amber-400'
                  : 'bg-amber-50 text-amber-900 border border-amber-200 hover:bg-amber-100'
              }`}
            >
              <Zap className="h-3.5 w-3.5 fill-slate-950" />
              <span>⚡ Tatkal (Nearby ≤1km)</span>
            </button>
          </div>
          <span className="text-[11px] text-slate-500 font-medium">
            {isTatkalMode
              ? '⚡ Immediate 15-minute entry hold for drivers within 1km'
              : '📅 Reserve your spot hours or days in advance'}
          </span>
        </div>

        <div className="mt-6 grid gap-6 lg:grid-cols-12">
          {/* Left Column: Date, Time & Vehicle Selection */}
          <div className="space-y-5 lg:col-span-7">
            {isTatkalMode ? (
              /* ── Tatkal Instant Arrival Card ── */
              <div className="spatial-layer rounded-3xl p-5 border-2 border-amber-400 bg-amber-50/60">
                <div className="flex items-start gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-amber-500 text-slate-950">
                    <Zap className="h-6 w-6 fill-slate-950" />
                  </div>
                  <div>
                    <span className="rounded-full bg-amber-400 px-2 py-0.5 text-[10px] font-black uppercase text-amber-950">
                      ⚡ 1km Vicinity Tatkal Confirmed
                    </span>
                    <h3 className="mt-1 font-display text-base font-bold text-slate-900">
                      Immediate Arrival • 15-Min Entry Grace
                    </h3>
                    <p className="mt-1 text-xs text-slate-600 leading-relaxed">
                      You are within 1km of {activeBooking.locationName}. Bay{' '}
                      <strong>{activeBooking.slotId}</strong> is allocated immediately so you don&apos;t have to roam around.
                      Just drive to the entry gate and scan your ticket.
                    </p>
                  </div>
                </div>
              </div>
            ) : (
              <>
                {/* 1. Date Selection */}
                <div className="spatial-layer rounded-3xl p-5">
                  <label className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#717889]">
                    <Calendar className="h-4 w-4 text-[#0D9488]" />
                    1. Select Booking Date
                  </label>
                  <div className="mt-3 grid grid-cols-4 gap-2">
                    {DATES.map((d) => {
                      const isSelected = selectedDate.id === d.id;
                      return (
                        <button
                          key={d.id}
                          type="button"
                          onClick={() => setSelectedDate(d)}
                          className={`flex flex-col items-center justify-center rounded-2xl p-2.5 text-center transition ${
                            isSelected
                              ? 'bg-[#111318] text-white shadow-md'
                              : 'border border-black/10 bg-white text-[#4B5262] hover:bg-[#ECEAE3]'
                          }`}
                        >
                          <span className="text-xs font-bold">{d.label}</span>
                          <span
                            className={`text-[11px] ${
                              isSelected ? 'text-teal-300' : 'text-[#717889]'
                            }`}
                          >
                            {d.sub}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 2. Arrival Time Slot */}
                <div className="spatial-layer rounded-3xl p-5">
                  <label className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#717889]">
                    <Clock className="h-4 w-4 text-[#0D9488]" />
                    2. Select Arrival Time
                  </label>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {TIME_SLOTS.map((t) => {
                      const isSelected = selectedSlotTime === t;
                      return (
                        <button
                          key={t}
                          type="button"
                          onClick={() => setSelectedSlotTime(t)}
                          className={`rounded-xl px-3.5 py-2 text-xs font-bold transition ${
                            isSelected
                              ? 'bg-[#0D9488] text-white shadow-sm'
                              : 'border border-black/10 bg-white text-[#4B5262] hover:bg-[#F6F5F1]'
                          }`}
                        >
                          {t}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </>
            )}

            {/* 3. Duration Input & Overtime Extension */}
            <div className="spatial-layer rounded-3xl p-5">
              <div className="flex items-center justify-between">
                <label className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#717889]">
                  <Clock className="h-4 w-4 text-[#0D9488]" />
                  3. How many hours will you park?
                </label>
                <span className="font-mono-tabular text-xs font-bold text-emerald-700">
                  ₹{activeBooking.ratePerHour}/hr
                </span>
              </div>

              {/* Direct Number Input + Stepper */}
              <div className="mt-3 flex items-center justify-between gap-3 rounded-2xl border border-black/15 bg-white p-3">
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setDurationHours((h) => Math.max(1, h - 1))}
                    disabled={durationHours <= 1}
                    className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#F6F5F1] text-base font-bold text-[#111318] transition hover:bg-slate-200 disabled:opacity-30"
                    aria-label="Decrease hours"
                  >
                    <Minus className="h-4 w-4" />
                  </button>

                  <div className="flex items-baseline gap-1">
                    <input
                      type="number"
                      min="1"
                      max="72"
                      value={durationHours}
                      onChange={(e) => {
                        const val = parseInt(e.target.value, 10);
                        if (!isNaN(val) && val >= 1) {
                          setDurationHours(Math.min(72, val));
                        } else if (e.target.value === '') {
                          setDurationHours(1);
                        }
                      }}
                      className="font-mono-tabular w-16 rounded-xl border border-black/15 bg-[#F6F5F1] px-2 py-1 text-center font-display text-2xl font-black text-[#111318] focus:bg-white focus:outline-none"
                    />
                    <span className="font-bold text-sm text-[#4B5262]">
                      Hour{durationHours > 1 ? 's' : ''}
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() => setDurationHours((h) => Math.min(72, h + 1))}
                    disabled={durationHours >= 72}
                    className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#0D9488] text-base font-bold text-white transition hover:bg-[#0F766E] disabled:opacity-30"
                    aria-label="Increase hours"
                  >
                    <Plus className="h-4 w-4" />
                  </button>
                </div>

                <div className="text-right">
                  <span className="block text-[11px] text-[#717889]">Prepaid Total</span>
                  <span className="font-mono-tabular text-xl font-extrabold text-[#111318]">
                    ₹{durationHours * activeBooking.ratePerHour}
                  </span>
                </div>
              </div>

              {/* Quick Select Preset Pills */}
              <div className="mt-3 flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] font-semibold text-[#717889]">Quick Select:</span>
                {[1, 2, 3, 4, 6, 8, 12, 24].map((hrs) => (
                  <button
                    key={hrs}
                    type="button"
                    onClick={() => setDurationHours(hrs)}
                    className={`rounded-lg px-2.5 py-1 text-xs font-bold transition ${
                      durationHours === hrs
                        ? 'bg-[#111318] text-white shadow-xs'
                        : 'border border-black/10 bg-white text-[#4B5262] hover:bg-[#F6F5F1]'
                    }`}
                  >
                    {hrs}h
                  </button>
                ))}
              </div>

              {/* Overtime Policy Callout */}
              <div className="mt-3 rounded-2xl bg-amber-50 p-3 text-xs border border-amber-200/80 text-amber-900">
                <p className="font-bold">⏱️ Overtime Stay Policy:</p>
                <p className="mt-0.5 leading-relaxed">
                  You are prepaying for <strong>{durationHours} hour{durationHours > 1 ? 's' : ''}</strong>. If your parking time extends, extra stay will be charged automatically at <strong>₹{activeBooking.ratePerHour}/hour</strong> when you exit.
                </p>
              </div>

              {/* Advance Booking Cancellation Policy Callout */}
              <div className="mt-2 rounded-2xl bg-slate-100 p-3 text-xs border border-black/10 text-slate-800">
                <p className="font-bold flex items-center gap-1">
                  <Clock className="h-3.5 w-3.5 text-slate-700" /> Advance Booking Cancellation Fee Policy:
                </p>
                <p className="mt-0.5 leading-relaxed">
                  You can cancel your advance booking anytime before entry. A <strong>25% cancellation fee</strong> applies, and the remaining <strong>75% balance is refunded instantly</strong> to your ParkView Wallet.
                </p>
              </div>
            </div>

            {/* 4. Vehicle Details */}
            <div className="spatial-layer rounded-3xl p-5">
              <label className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#717889]">
                <Car className="h-4 w-4 text-[#0D9488]" />
                4. Vehicle Details
              </label>
              <div className="mt-3 flex flex-wrap gap-2.5">
                <input
                  type="text"
                  value={vehicleNumber}
                  onChange={(e) => setVehicleNumber(e.target.value.toUpperCase())}
                  placeholder="WB-02-AK-9142"
                  className="font-mono-tabular w-full rounded-2xl border border-black/15 bg-white px-4 py-3 text-sm font-bold tracking-wider text-[#111318] focus:border-[#0D9488] focus:outline-none"
                />
              </div>
              <div className="mt-3 flex gap-2">
                {(['two_wheeler', 'four_wheeler'] as const).map((category) => (
                  <button
                    key={category}
                    type="button"
                    onClick={() => {
                      setVehicleCategory(category);
                      setVehicleType(category === 'two_wheeler' ? 'motorcycle' : 'car');
                    }}
                    className={`rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                      vehicleCategory === category
                        ? 'bg-[#0D9488] text-white'
                        : 'bg-[#F6F5F1] text-[#717889] hover:bg-slate-200'
                    }`}
                  >
                    {category === 'two_wheeler' ? 'Two-wheeler' : 'Four-wheeler'}
                  </button>
                ))}
              </div>
              <div className="mt-2 flex gap-2">
                {(vehicleCategory === 'two_wheeler'
                  ? (['scooter', 'motorcycle'] as const)
                  : (['car', 'suv', 'ev'] as const)
                ).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setVehicleType(t)}
                    className={`rounded-xl px-3 py-1.5 text-xs font-bold uppercase transition ${
                      vehicleType === t
                        ? 'bg-[#111318] text-white'
                        : 'bg-[#F6F5F1] text-[#717889] hover:bg-slate-200'
                    }`}
                  >
                    {t === 'ev'
                      ? '⚡ EV Car'
                      : t === 'suv'
                      ? '🚙 SUV'
                      : t === 'scooter'
                      ? '🛵 Scooter'
                      : t === 'motorcycle'
                      ? '🏍 Motorcycle'
                      : '🚗 Sedan/Hatch'}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Right Column: Pricing Breakdown & Payment Form */}
          <div className="space-y-5 lg:col-span-5">
            <PricingBreakdown
              ratePerHour={activeBooking.ratePerHour}
              slotId={activeBooking.slotId}
              locationName={activeBooking.locationName}
              durationHours={durationHours}
              bookingDate={
                isTatkalMode
                  ? 'Today (⚡ Tatkal Instant)'
                  : `${selectedDate.label}, ${selectedDate.sub}`
              }
              timeSlot={
                isTatkalMode
                  ? `Immediate Arrival (${durationHours}h)`
                  : `${selectedSlotTime} (${durationHours}h)`
              }
            />

            {/* Payment Method & Checkout */}
            <form
              onSubmit={openAuthorisationStep}
              className="spatial-layer rounded-3xl p-5"
            >
              <h2 className="font-display text-base font-bold text-[#111318]">
                Payment Method
              </h2>

              <div className="mt-3 grid grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => setMethod('upi')}
                  className={`flex flex-col items-center justify-center gap-1 rounded-2xl border p-2.5 text-xs font-bold transition ${
                    method === 'upi'
                      ? 'border-[#0D9488] bg-teal-50 text-[#0F766E]'
                      : 'border-black/10 bg-white text-[#4B5262]'
                  }`}
                >
                  <Smartphone className="h-4 w-4" />
                  <span>UPI</span>
                </button>
                <button
                  type="button"
                  onClick={() => setMethod('card')}
                  className={`flex flex-col items-center justify-center gap-1 rounded-2xl border p-2.5 text-xs font-bold transition ${
                    method === 'card'
                      ? 'border-[#0D9488] bg-teal-50 text-[#0F766E]'
                      : 'border-black/10 bg-white text-[#4B5262]'
                  }`}
                >
                  <CreditCard className="h-4 w-4" />
                  <span>Card</span>
                </button>
                <button
                  type="button"
                  onClick={() => setMethod('wallet')}
                  className={`flex flex-col items-center justify-center gap-1 rounded-2xl border p-2.5 text-xs font-bold transition ${
                    method === 'wallet'
                      ? 'border-[#0D9488] bg-teal-50 text-[#0F766E]'
                      : 'border-black/10 bg-white text-[#4B5262]'
                  }`}
                >
                  <Wallet className="h-4 w-4" />
                  <span>Wallet</span>
                </button>
              </div>

              {method === 'upi' && (
                <div className="mt-3">
                  <input
                    type="text"
                    value={upiId}
                    onChange={(e) => setUpiId(e.target.value)}
                    placeholder="name@okaxis"
                    className="font-mono-tabular w-full rounded-xl border border-black/15 bg-[#F6F5F1] px-3.5 py-2 text-xs text-[#111318] focus:bg-white focus:outline-none"
                  />
                  <p className="mt-1 text-[11px] text-[#717889]">
                    GPay, PhonePe, Paytm, or BHIM UPI
                  </p>
                </div>
              )}

              {method === 'card' && (
                <div className="mt-3 rounded-xl border border-black/10 bg-[#F6F5F1] p-2.5 text-xs">
                  <p className="font-mono-tabular font-bold text-[#111318]">
                    •••• •••• •••• {cardLast4}
                  </p>
                  <p className="text-[11px] text-[#717889]">Visa / Mastercard</p>
                </div>
              )}

              {method === 'wallet' && (
                <div className="mt-3 flex items-center justify-between rounded-xl bg-teal-50 p-2.5 text-xs text-[#0F766E]">
                  <span>ParkView Balance:</span>
                  <span className="font-bold">₹{walletBalance}</span>
                </div>
              )}

              {/* Submit CTA */}
              <button
                type="submit"
                disabled={processing}
                className="mt-5 flex w-full items-center justify-center gap-2 rounded-2xl bg-[#0D9488] py-3.5 text-sm font-extrabold text-white shadow-lg transition hover:bg-[#0F766E] disabled:opacity-60"
              >
                <KeyRound className="h-4 w-4" />
                {processing
                  ? 'Authorising Payment...'
                  : `Authorise Payment (₹${totalAmount})`}
              </button>

              <div className="mt-3 space-y-1 text-center text-[11px] text-[#717889]">
                <div className="flex items-center justify-center gap-1.5">
                  <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
                  <span>2-Step Payment Authorisation • Instant QR M-Ticket</span>
                </div>
                <p className="text-[10px] text-[#717889]">
                  Overtime stay charged automatically at ₹{activeBooking.ratePerHour}/hr upon exit
                </p>
              </div>
            </form>
          </div>
        </div>
      </div>

      {/* Payment Authorisation Gateway Modal */}
      {showAuthModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="auth-modal-title"
        >
          <div className="w-full max-w-md overflow-hidden rounded-3xl border border-black/10 bg-white shadow-2xl">
            <div className="flex items-center justify-between bg-[#111318] px-5 py-4 text-white">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-5 w-5 text-emerald-400" />
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-300">
                    ParkView Secure Pay
                  </p>
                  <h3 id="auth-modal-title" className="font-display text-base font-bold">
                    Authorise Payment • ₹{totalAmount}
                  </h3>
                </div>
              </div>
              <button
                type="button"
                onClick={() => !processing && setShowAuthModal(false)}
                className="rounded-xl p-1.5 text-slate-300 hover:bg-white/10 hover:text-white"
                aria-label="Close payment authorisation"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleAuthoriseAndConfirm} className="space-y-4 p-5">
              {/* Order Summary Strip */}
              <div className="rounded-2xl border border-black/10 bg-[#F6F5F1] p-3 text-xs">
                <div className="flex items-center justify-between font-bold text-[#111318]">
                  <span>
                    {activeBooking.locationName} • Bay {activeBooking.slotId}
                  </span>
                  <span className="font-mono-tabular text-sm text-emerald-700">
                    ₹{totalAmount}
                  </span>
                </div>
                <p className="mt-1 text-[11px] text-[#4B5262]">
                  {selectedDate.label}, {selectedDate.sub} • {selectedSlotTime} ({durationHours}h) •{' '}
                  <span className="font-mono-tabular font-semibold">
                    {vehicleNumber.toUpperCase()}
                  </span>
                </p>
              </div>

              {method === 'upi' && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between rounded-xl bg-teal-50 px-3 py-2 text-xs text-[#0F766E]">
                    <span className="font-semibold">UPI Handle</span>
                    <span className="font-mono-tabular font-bold">{upiId}</span>
                  </div>
                  <div>
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-bold text-[#111318]">
                        Enter 4 or 6-Digit UPI PIN
                      </label>
                      <button
                        type="button"
                        onClick={() => {
                          setUpiPin('4829');
                          setAuthError(null);
                        }}
                        className="text-[11px] font-bold text-[#0D9488] hover:underline"
                      >
                        Use Demo PIN (4829)
                      </button>
                    </div>
                    <input
                      type="password"
                      inputMode="numeric"
                      maxLength={6}
                      value={upiPin}
                      onChange={(e) => setUpiPin(e.target.value.replace(/\D/g, ''))}
                      placeholder="••••"
                      autoFocus
                      className="font-mono-tabular mt-1.5 w-full rounded-xl border border-black/15 bg-[#F6F5F1] px-4 py-2.5 text-center text-lg font-bold tracking-[0.4em] text-[#111318] focus:border-[#0D9488] focus:bg-white focus:outline-none"
                    />
                  </div>
                </div>
              )}

              {method === 'card' && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between rounded-xl bg-slate-100 px-3 py-2 text-xs text-[#111318]">
                    <span className="font-semibold">Card Selected</span>
                    <span className="font-mono-tabular font-bold">•••• •••• •••• {cardLast4}</span>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="text-xs font-bold text-[#111318]">CVV</label>
                      <input
                        type="password"
                        inputMode="numeric"
                        maxLength={3}
                        value={cardCvv}
                        onChange={(e) => setCardCvv(e.target.value.replace(/\D/g, ''))}
                        placeholder="123"
                        autoFocus
                        className="font-mono-tabular mt-1 w-full rounded-xl border border-black/15 bg-[#F6F5F1] px-3 py-2 text-center text-sm font-bold tracking-widest text-[#111318] focus:border-[#0D9488] focus:bg-white focus:outline-none"
                      />
                    </div>
                    <div>
                      <div className="flex items-center justify-between">
                        <label className="text-xs font-bold text-[#111318]">3DS OTP</label>
                        <button
                          type="button"
                          onClick={() => {
                            setCardCvv((prev) => prev || '742');
                            setCardOtp('482910');
                            setAuthError(null);
                          }}
                          className="text-[10px] font-bold text-[#0D9488] hover:underline"
                        >
                          Demo OTP
                        </button>
                      </div>
                      <input
                        type="text"
                        inputMode="numeric"
                        maxLength={6}
                        value={cardOtp}
                        onChange={(e) => setCardOtp(e.target.value.replace(/\D/g, ''))}
                        placeholder="482910"
                        className="font-mono-tabular mt-1 w-full rounded-xl border border-black/15 bg-[#F6F5F1] px-3 py-2 text-center text-sm font-bold tracking-widest text-[#111318] focus:border-[#0D9488] focus:bg-white focus:outline-none"
                      />
                    </div>
                  </div>
                </div>
              )}

              {method === 'wallet' && (
                <div className="space-y-3">
                  <div className="rounded-2xl border border-teal-200 bg-teal-50/80 p-3 text-xs text-[#0F766E]">
                    <div className="flex items-center justify-between">
                      <span>Available ParkView Wallet</span>
                      <span className="font-mono-tabular font-bold">₹{walletBalance}</span>
                    </div>
                    <div className="mt-1 flex items-center justify-between border-t border-teal-200/70 pt-1">
                      <span>Balance After Debit</span>
                      <span
                        className={`font-mono-tabular font-bold ${
                          walletBalance < totalAmount ? 'text-rose-700' : 'text-emerald-700'
                        }`}
                      >
                        {walletBalance >= totalAmount
                          ? `₹${walletBalance - totalAmount}`
                          : `Short by ₹${totalAmount - walletBalance}`}
                      </span>
                    </div>
                  </div>

                  {walletBalance < totalAmount && (
                    <button
                      type="button"
                      onClick={() => {
                        topUpWallet(500);
                        setAuthError(null);
                      }}
                      className="w-full rounded-xl border border-emerald-600/40 bg-emerald-50 py-2 text-xs font-bold text-emerald-800 hover:bg-emerald-100"
                    >
                      + Instant Top-Up ₹500 to Wallet
                    </button>
                  )}

                  <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-black/10 p-2.5 text-xs text-[#111318]">
                    <input
                      type="checkbox"
                      checked={walletConfirm}
                      onChange={(e) => setWalletConfirm(e.target.checked)}
                      className="h-4 w-4 accent-[#0D9488]"
                    />
                    <span>
                      Authorise debit of <strong>₹{totalAmount}</strong> from my ParkView Wallet
                    </span>
                  </label>
                </div>
              )}

              {authError && (
                <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs text-rose-800">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
                  <span>{authError}</span>
                </div>
              )}

              {authVerifiedRef && (
                <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                  <span>Payment Authorised ({authVerifiedRef})</span>
                </div>
              )}

              <div className="flex gap-2 pt-1">
                <button
                  type="button"
                  disabled={processing}
                  onClick={() => setShowAuthModal(false)}
                  className="flex-1 rounded-2xl border border-black/15 py-3 text-xs font-bold text-[#4B5262] hover:bg-[#F6F5F1] disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={processing}
                  className="flex-[2] flex items-center justify-center gap-2 rounded-2xl bg-[#0D9488] py-3 text-xs font-extrabold text-white shadow-md hover:bg-[#0F766E] disabled:opacity-60"
                >
                  <Lock className="h-3.5 w-3.5" />
                  {processing
                    ? 'Verifying & Issuing QR...'
                    : `Authorise ₹${totalAmount} & Issue M-Ticket`}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </DriverShell>
  );
};
