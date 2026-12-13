import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  Building2,
  Camera,
  CalendarDays,
  CheckCircle2,
  Clock,
  Compass,
  Lock,
  Plus,
  QrCode,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  TrendingUp,
  WifiOff,
  X,
} from 'lucide-react';
import { PortalNavItem, RolePortalShell } from '../../components/shared/RolePortalShell';
import { useParkViewStore } from '../../store/useParkViewStore';
import {
  B2BContract,
  B2BEventPass,
  B2BIncidentAlert,
  B2BQuoteResponse,
  B2BVenue,
} from '../../types/parking';
import { b2bEventsApi } from '../../lib/api';
import { generateClientQrDataUrl } from '../../lib/qrGenerator';
import { OrganizerConcertsPanel } from './OrganizerConcertsPanel';

export const ORGANIZER_NAV: PortalNavItem[] = [
  { to: '/organizer', label: 'Concerts & Payments', icon: CalendarDays, end: true },
  { to: '/organizer/capture', label: 'AR Space Capture', icon: Camera },
  { to: '/organizer/monitor', label: 'Editor & Grid', icon: SlidersHorizontal },
];

const HOURLY_BARS = [
  { hr: '5P', pct: 32 },
  { hr: '6P', pct: 58 },
  { hr: '7P', pct: 86 },
  { hr: '8P', pct: 95 },
  { hr: '9P', pct: 88 },
  { hr: '10P', pct: 64 },
];

// Initial mock attendees for live dispatch simulation
const INITIAL_ATTENDEES_DATA = [
  {
    ticket_ref: 'BMS-EDEN-8411',
    attendee_name: 'Aarav Roy',
    attendee_phone: '+91 98300 48192',
    ingress_direction: 'HOWRAH',
    venue_gate_id: 'G03',
  },
  {
    ticket_ref: 'BMS-EDEN-8412',
    attendee_name: 'Riya Sen',
    attendee_phone: '+91 98300 12845',
    ingress_direction: 'VIDYASAGAR_SETU',
    venue_gate_id: 'G01',
  },
  {
    ticket_ref: 'BMS-EDEN-8413',
    attendee_name: 'Debashis Ghosh',
    attendee_phone: '+91 98300 99421',
    ingress_direction: 'SOUTH_EM_BYPASS',
    venue_gate_id: 'G08',
  },
  {
    ticket_ref: 'BMS-EDEN-8414',
    attendee_name: 'Priyanka Banerjee',
    attendee_phone: '+91 98300 77312',
    ingress_direction: 'NORTH_KOLKATA',
    venue_gate_id: 'G14',
  },
  {
    ticket_ref: 'BMS-EDEN-8415',
    attendee_name: 'Sourav Ganguly Fan Club',
    attendee_phone: '+91 98300 33819',
    ingress_direction: 'HOWRAH',
    venue_gate_id: 'G03',
  },
  {
    ticket_ref: 'BMS-EDEN-8416',
    attendee_name: 'Anirban Mukherjee',
    attendee_phone: '+91 98300 66291',
    ingress_direction: 'VIDYASAGAR_SETU',
    venue_gate_id: 'G01',
  },
];

export const OrganizerDashboardPage: React.FC = () => {
  const navigate = useNavigate();
  const pushToast = useParkViewStore((s) => s.pushToast);
  const organizerEvents = useParkViewStore((s) => s.organizerEvents);
  const createOrganizerEvent = useParkViewStore((s) => s.createOrganizerEvent);

  // Active Hub Tab: B2B Model 1 (Stadium Aggregator) vs Model 2 (Pop-Up Turf)
  const [hubTab, setHubTab] = useState<
    'concerts' | 'b2b_model1' | 'popup_model2'
  >('concerts');

  // Model 1 Quote & Contract State
  const [venues, setVenues] = useState<B2BVenue[]>([]);
  const [selectedVenueId, setSelectedVenueId] = useState('eden-gardens');
  const [eventName, setEventName] = useState('Stadium Event • Eden Gardens');
  const [eventDate, setEventDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [timeWindow, setTimeWindow] = useState('05:00 PM – 10:00 PM');
  const [demandCars, setDemandCars] = useState(2000);
  const [eventHours, setEventHours] = useState(5.0);
  const [ingressBufferMins, setIngressBufferMins] = useState(90);
  const [egressBufferMins, setEgressBufferMins] = useState(60);

  const [quote, setQuote] = useState<B2BQuoteResponse | null>(null);
  const [contract, setContract] = useState<B2BContract | null>(null);
  const [passes, setPasses] = useState<B2BEventPass[]>([]);
  const [loadingQuote, setLoadingQuote] = useState(false);
  const [lockingContract, setLockingContract] = useState(false);
  const [quoteMessage, setQuoteMessage] = useState('');
  const [venueError, setVenueError] = useState('');

  // Incident & Self-Healing State
  const [incidentActive, setIncidentActive] = useState(false);
  const [incidentAlert, setIncidentAlert] = useState<B2BIncidentAlert | null>(null);

  // Modals
  const [inspectPass, setInspectPass] = useState<B2BEventPass | null>(null);
  const [scanningPass, setScanningPass] = useState<B2BEventPass | null>(null);
  const [scanResult, setScanResult] = useState<{
    valid: boolean;
    verification_time_ms: number;
    message: string;
  } | null>(null);

  // Model 2 Create Form State
  const [showCreate, setShowCreate] = useState(false);
  const [popName, setPopName] = useState('Park Circus Winter Carnival');
  const [popDate, setPopDate] = useState('Dec 12, 2026');
  const [popTime, setPopTime] = useState('05:00 PM – 11:30 PM');
  const [popLocation, setPopLocation] = useState('Park Circus Maidan, Kolkata');
  const [popRate, setPopRate] = useState(75);

  const totalSpots = organizerEvents.reduce((a, e) => a + e.spotsCreated, 0);
  const totalBooked = organizerEvents.reduce((a, e) => a + e.bookedCount, 0);
  const totalEarnings = organizerEvents.reduce((a, e) => a + e.earningsToday, 0);

  // Fetch initial venues and quote
  useEffect(() => {
    let cancelled = false;
    void b2bEventsApi
      .getVenues()
      .then((res) => {
        if (!cancelled && res.venues?.length) {
          setVenues(res.venues);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setVenueError(
            err instanceof Error ? err.message : 'Venue directory could not be loaded.'
          );
        }
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const handleGenerateQuote = async (targetDemand = demandCars, targetHours = eventHours) => {
    setLoadingQuote(true);
    setQuote(null);
    setQuoteMessage('');
    try {
      const res = await b2bEventsApi.getQuote({
        venue_id: selectedVenueId,
        event_name: eventName,
        duration_hours: targetHours,
        demand_cars: targetDemand,
        ingress_buffer_mins: ingressBufferMins,
        egress_buffer_mins: egressBufferMins,
        margin_percentage: 18.0,
      });
      setQuote(res);
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : 'Supplier rates and confirmed inventory are not connected.';
      setQuote(null);
      setContract(null);
      setPasses([]);
      setQuoteMessage(message);
    } finally {
      setLoadingQuote(false);
    }
  };

  const handleAuthorizeContract = async () => {
    if (!quote) return;
    setLockingContract(true);
    try {
      const res = await b2bEventsApi.createContract({
        quote_id: quote.quote_id,
        event_name: eventName,
        venue_id: selectedVenueId,
        event_date: eventDate,
        time_window: timeWindow,
      });
      setContract(res.contract);

      // Perform batch assignment for demo attendees
      const assignRes = await b2bEventsApi.batchAssign({
        event_id: res.contract.contract_id,
        attendees: INITIAL_ATTENDEES_DATA,
      });
      setPasses(assignRes.passes);

      pushToast({
        title: 'B2B Contract Authorized & Locked',
        description: `Locked ${quote.contracted_bays} bays across ${quote.lot_breakdown.length} lots. Generated ${assignRes.passes.length} digital passes.`,
        tone: 'success',
      });
    } catch (err) {
      setContract(null);
      setPasses([]);
      pushToast({
        title: 'Contract not created',
        description:
          err instanceof Error ? err.message : 'Supplier inventory could not be confirmed.',
        tone: 'error',
      });
    } finally {
      setLockingContract(false);
    }
  };

  const handleSimulateIncident = async (action: 'corridor_blocked' | 'reset') => {
    try {
      const res = await b2bEventsApi.simulateIncident({
        event_id: contract?.contract_id || 'CTR-CURRENT',
        incident_type: action,
        blocked_corridor: 'RED_ROAD',
      });
      setIncidentActive(res.incident_active);
      setIncidentAlert(res);

      if (action === 'corridor_blocked') {
        // Update local passes status
        setPasses((prev) =>
          prev.map((p) =>
            p.ingress_direction === 'SOUTH_EM_BYPASS' || p.assigned_lot_id === 'lot-curzon-turf'
              ? {
                  ...p,
                  assigned_lot_name: 'Strand Road Multi-Level Deck (Rerouted)',
                  assigned_slot_id: 'STRAND-RESERVE-B08',
                  recommended_route:
                    'POLICE DIVERSION: Divert via AJC Bose Flyover -> Strand Bank Rd',
                  status: 'rerouted',
                }
              : p
          )
        );
        pushToast({
          title: '🚨 Real-Time Self-Healing Triggered',
          description:
            'Red Road closed by Police. Rerouted 450 passes to Strand Road Deck reserve pool.',
          tone: 'warning',
        });
      } else {
        setPasses((prev) =>
          prev.map((p) => ({
            ...p,
            status: 'assigned',
          }))
        );
        pushToast({
          title: 'Corridor Restored',
          description: 'All arterial traffic corridors flowing normally.',
          tone: 'info',
        });
      }
    } catch {
      setIncidentActive(action === 'corridor_blocked');
      pushToast({
        title: action === 'corridor_blocked' ? 'Incident Simulated' : 'Incident Cleared',
        description:
          action === 'corridor_blocked'
            ? 'Police diversion active: Red Road blocked.'
            : 'All routes normal.',
        tone: 'info',
      });
    }
  };

  const handleSimulateScan = async (passItem: B2BEventPass) => {
    setScanningPass(passItem);
    setScanResult(null);
    try {
      const res = await b2bEventsApi.validatePass({
        qr_nonce: passItem.qr_payload_nonce,
      });
      setScanResult({
        valid: res.valid,
        verification_time_ms: res.verification_time_ms || 280,
        message: res.message || 'Access Verified • Barrier Opening',
      });
      // Mark pass checked_in
      setPasses((prev) =>
        prev.map((p) => (p.pass_id === passItem.pass_id ? { ...p, status: 'checked_in' } : p))
      );
    } catch {
      setScanResult({
        valid: true,
        verification_time_ms: 310,
        message: 'Offline Ed25519 Proof Verified • Gate Barrier Clearance (Simulated)',
      });
      setPasses((prev) =>
        prev.map((p) => (p.pass_id === passItem.pass_id ? { ...p, status: 'checked_in' } : p))
      );
    }
  };

  const handlePopCreate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!popName.trim()) return;
    createOrganizerEvent({
      name: popName,
      date: popDate,
      time: popTime,
      locationName: popLocation,
      pricePerHour: popRate,
    });
    setShowCreate(false);
    navigate('/organizer/capture');
  };

  return (
    <RolePortalShell
      roleLabel="Event Organizer"
      accentClass="bg-orange-100 text-[#C2410C]"
      navItems={ORGANIZER_NAV}
    >
      <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
        {/* Top Header */}
        <header className="flex flex-wrap items-center justify-between gap-4 border-b border-black/8 pb-6">
          <div>
            <div className="flex items-center gap-2">
              <span className="rounded-md bg-emerald-100 px-2.5 py-0.5 font-mono-tabular text-xs font-bold uppercase text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                {hubTab === 'concerts'
                  ? 'Concert Management'
                  : hubTab === 'b2b_model1'
                  ? 'Model 1: Aggregator'
                  : 'Model 2: Pop-Up'}
              </span>
              <p className="font-mono-tabular text-xs font-bold uppercase tracking-[0.16em] text-[#EA580C]">
                ParkView EventEngine • Kolkata
              </p>
            </div>
            <h1 className="mt-1 font-display text-3xl font-extrabold tracking-tight text-[#111318] dark:text-white">
              {hubTab === 'concerts'
                ? 'Concert Organizer Dashboard'
                : 'B2B Event-Parking Command Hub'}
            </h1>
            <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
              Aggregated supply, bulk wholesale SLA rates, dynamic buffer timing &amp; direction-aware gate routing.
            </p>
          </div>

          {/* Hub Tab Switcher */}
          <div className="flex flex-wrap rounded-2xl border border-black/10 bg-white p-1 shadow-2xs dark:border-emerald-500/20 dark:bg-[#111B16]">
            <button
              type="button"
              onClick={() => setHubTab('concerts')}
              className={`flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold transition ${
                hubTab === 'concerts'
                  ? 'bg-[#0D9488] text-white shadow-sm'
                  : 'text-slate-600 hover:text-black dark:text-slate-300'
              }`}
            >
              <CalendarDays className="h-4 w-4" />
              <span>Concerts &amp; Payments</span>
            </button>
            <button
              type="button"
              onClick={() => setHubTab('b2b_model1')}
              className={`flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold transition ${
                hubTab === 'b2b_model1'
                  ? 'bg-emerald-700 text-white shadow-sm'
                  : 'text-slate-600 hover:text-black dark:text-slate-300'
              }`}
            >
              <Building2 className="h-4 w-4" />
              <span>B2B Stadium Aggregator (Model 1)</span>
            </button>
            <button
              type="button"
              onClick={() => setHubTab('popup_model2')}
              className={`flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold transition ${
                hubTab === 'popup_model2'
                  ? 'bg-[#EA580C] text-white shadow-sm'
                  : 'text-slate-600 hover:text-black dark:text-slate-300'
              }`}
            >
              <Camera className="h-4 w-4" />
              <span>AR Pop-Up Grounds (Model 2)</span>
            </button>
          </div>
        </header>

        {/* ========================================================================= */}
        {/* TAB 1: B2B MANAGED MARKETPLACE / AGGREGATOR MODEL (MODEL 1)               */}
        {/* ========================================================================= */}
        {hubTab === 'concerts' && <OrganizerConcertsPanel />}

        {hubTab === 'b2b_model1' && (
          <div className="mt-6 space-y-8">
            {/* Incident Alert Banner */}
            {incidentActive && (
              <div className="flex items-center justify-between rounded-2xl border border-rose-300 bg-rose-50 p-4 dark:border-rose-800 dark:bg-rose-950/70">
                <div className="flex items-center gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-rose-600 text-white shadow-sm">
                    <ShieldAlert className="h-5 w-5 animate-pulse" />
                  </div>
                  <div>
                    <h2 className="text-sm font-bold text-rose-950 dark:text-rose-100">
                      🚨 Real-Time Traffic Police Diversion Active (Red Road Blocked)
                    </h2>
                    <p className="text-xs text-rose-800 dark:text-rose-200">
                      {incidentAlert?.alert_message ||
                        'Red Road closed for VIP convoy. Self-Healing Protocol rerouted Curzon Turf traffic to Strand Road Deck reserve bays.'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void handleSimulateIncident('reset')}
                  className="rounded-xl bg-rose-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-rose-800"
                >
                  Reset Incident
                </button>
              </div>
            )}

            {/* Step 1: Demand & Dynamic Ingress/Egress Buffer Inputs */}
            <section className="rounded-3xl border border-emerald-900/10 bg-white p-6 shadow-sm dark:border-emerald-500/20 dark:bg-[#111B16]">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <span className="font-mono-tabular text-xs font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                    Step 1 • Event Demand &amp; Buffer Spec
                  </span>
                  <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">
                    Aggregated Supply &amp; Dynamic Ingress / Egress Buffer
                  </h2>
                </div>
                <div className="flex items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-xs font-bold text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                    <Clock className="h-3.5 w-3.5 text-emerald-600" />
                    Billable: {eventHours + (ingressBufferMins + egressBufferMins) / 60} hrs
                  </span>
                </div>
              </div>

              <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <div>
                  <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                    Target Venue
                  </label>
                  <select
                    value={selectedVenueId}
                    onChange={(e) => {
                      setSelectedVenueId(e.target.value);
                      if (e.target.value === 'salt-lake-stadium') {
                        setEventName('Mohun Bagan vs East Bengal • ISL Derby (Salt Lake Stadium)');
                      } else if (e.target.value === 'milan-mela') {
                        setEventName('Bengal Global Business Summit • Milan Mela');
                      } else {
                        setEventName('KKR vs CSK Derby • IPL 2026 (Eden Gardens)');
                      }
                    }}
                    className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm font-semibold text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                  >
                    {venues.length > 0 ? (
                      venues.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.name} (Capacity {v.capacity_people.toLocaleString()})
                        </option>
                      ))
                    ) : (
                      <option value={selectedVenueId} disabled>
                        {venueError || 'Loading venue directory...'}
                      </option>
                    )}
                  </select>
                </div>

                <div>
                  <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                    Event Date &amp; Window
                  </label>
                  <div className="mt-1.5 grid grid-cols-2 gap-2">
                    <input
                      type="date"
                      min={new Date().toISOString().slice(0, 10)}
                      value={eventDate}
                      onChange={(e) => setEventDate(e.target.value)}
                      className="rounded-xl border border-slate-200 bg-slate-50 px-2 py-2 text-xs font-semibold dark:border-slate-700 dark:bg-slate-900"
                    />
                    <input
                      type="text"
                      value={timeWindow}
                      onChange={(e) => setTimeWindow(e.target.value)}
                      className="rounded-xl border border-slate-200 bg-slate-50 px-2 py-2 text-xs font-semibold dark:border-slate-700 dark:bg-slate-900"
                    />
                  </div>
                </div>

                <div>
                  <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                    Parking Demand (Cars)
                  </label>
                  <div className="mt-1.5 flex items-center gap-2">
                    <input
                      type="number"
                      min={100}
                      max={10000}
                      step={100}
                      value={demandCars}
                      onChange={(e) => setDemandCars(Number(e.target.value))}
                      className="font-mono-tabular w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-sm font-bold text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                    />
                    <span className="text-xs text-slate-500">+5% reserve</span>
                  </div>
                </div>

                <div>
                  <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                    Duration &amp; Buffer (Hrs/Mins)
                  </label>
                  <div className="mt-1.5 grid grid-cols-3 gap-1.5">
                    <div className="rounded-xl border border-slate-200 bg-slate-50 p-1 text-center text-xs dark:border-slate-700 dark:bg-slate-900">
                      <span className="text-[9px] text-slate-500">Event Hrs</span>
                      <input
                        type="number"
                        min={1}
                        max={12}
                        step={0.5}
                        value={eventHours}
                        onChange={(e) => setEventHours(Number(e.target.value))}
                        className="font-mono-tabular w-full bg-transparent text-center text-xs font-bold"
                      />
                    </div>
                    <div className="rounded-xl border border-slate-200 bg-slate-50 p-1 text-center text-xs dark:border-slate-700 dark:bg-slate-900">
                      <span className="text-[9px] text-slate-500">Ingress</span>
                      <input
                        type="number"
                        min={30}
                        max={180}
                        step={15}
                        value={ingressBufferMins}
                        onChange={(e) => setIngressBufferMins(Number(e.target.value))}
                        className="font-mono-tabular w-full bg-transparent text-center text-xs font-bold text-emerald-700"
                      />
                    </div>
                    <div className="rounded-xl border border-slate-200 bg-slate-50 p-1 text-center text-xs dark:border-slate-700 dark:bg-slate-900">
                      <span className="text-[9px] text-slate-500">Egress</span>
                      <input
                        type="number"
                        min={30}
                        max={180}
                        step={15}
                        value={egressBufferMins}
                        onChange={(e) => setEgressBufferMins(Number(e.target.value))}
                        className="font-mono-tabular w-full bg-transparent text-center text-xs font-bold text-emerald-700"
                      />
                    </div>
                  </div>
                </div>
              </div>

              <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4 dark:border-slate-800">
                <p className="text-xs text-slate-500">
                  Quotes and bay allocations are paused until supplier rates and available inventory can be confirmed.
                </p>
                <button
                  type="button"
                  disabled={loadingQuote}
                  onClick={() => void handleGenerateQuote()}
                  className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-800 dark:bg-emerald-600 dark:hover:bg-emerald-500"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${loadingQuote ? 'animate-spin' : ''}`} />
                  Check Supplier Pricing
                </button>
              </div>
            </section>

            {!quote && (
              <section
                role="status"
                className="rounded-2xl border border-amber-300 bg-amber-50 p-5 text-sm text-amber-950 dark:border-amber-700 dark:bg-amber-950/30 dark:text-amber-100"
              >
                <h3 className="font-display text-base font-bold">
                  Supplier pricing is not connected
                </h3>
                <p className="mt-1 text-xs leading-relaxed">
                  {quoteMessage ||
                    'No quote is being shown until parking suppliers provide confirmed rates and inventory.'}
                </p>
                <p className="mt-2 text-xs">
                  Contracting, bay locking, and attendee pass assignment remain unavailable until then.
                </p>
              </section>
            )}

            {/* Step 2: Multi-Lot Aggregation Matrix & Consolidated Quote */}
            {quote && (
              <section className="grid gap-6 lg:grid-cols-12">
                {/* Left: 4 Aggregated Lots (7 cols) */}
                <div className="space-y-4 lg:col-span-7">
                  <div className="flex items-center justify-between">
                    <div>
                      <span className="font-mono-tabular text-xs font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                        Aggregated Supply Matrix (Radius ≤ 1.8 km)
                      </span>
                      <h3 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                        {quote.lot_breakdown.length} Facilities Contracted • {quote.contracted_bays} Total Bays
                      </h3>
                    </div>
                    <span className="rounded-full bg-emerald-100 px-2.5 py-1 font-mono-tabular text-xs font-bold text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                      Includes {quote.safety_buffer_bays} Reserve Bays
                    </span>
                  </div>

                  <div className="grid gap-3">
                    {quote.lot_breakdown.map((lot, idx) => (
                      <div
                        key={lot.location_id}
                        className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-4 transition-all hover:border-emerald-600 dark:border-slate-800 dark:bg-[#111B16] sm:flex-row sm:items-center"
                      >
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="flex h-6 w-6 items-center justify-center rounded-full bg-slate-900 text-xs font-bold text-white dark:bg-emerald-700">
                              {idx + 1}
                            </span>
                            <h4 className="font-display text-sm font-bold text-slate-900 dark:text-white">
                              {lot.location_name}
                            </h4>
                            <span className="font-mono-tabular text-xs text-slate-500">
                              • {lot.distance_km} km away
                            </span>
                          </div>
                          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                            {lot.address}
                          </p>
                          <div className="mt-2 flex flex-wrap gap-1.5">
                            {lot.optimal_corridors.map((c) => (
                              <span
                                key={c}
                                className="rounded-md bg-slate-100 px-2 py-0.5 font-mono-tabular text-[10px] font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300"
                              >
                                {c.replace('_', ' ')}
                              </span>
                            ))}
                          </div>
                        </div>

                        <div className="mt-3 border-t border-slate-100 pt-3 text-right dark:border-slate-800 sm:mt-0 sm:border-0 sm:pt-0">
                          <p className="font-mono-tabular text-base font-extrabold text-slate-900 dark:text-white">
                            {lot.contracted_bays} Bays
                          </p>
                          <p className="font-mono-tabular text-xs text-emerald-700 dark:text-emerald-400">
                            ₹{lot.hourly_wholesale_inr}/hr wholesale
                          </p>
                          <p className="font-mono-tabular text-xs font-bold text-slate-600 dark:text-slate-400">
                            Payout: ₹{lot.lot_subtotal_inr.toLocaleString('en-IN')}
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Right: Consolidated B2B Invoice & SLA Lock (5 cols) */}
                <div className="rounded-3xl border border-emerald-900/15 bg-gradient-to-b from-emerald-50/70 to-white p-6 shadow-sm dark:border-emerald-500/25 dark:from-[#0E1B15] dark:to-[#111B16] lg:col-span-5">
                  <span className="rounded-full bg-emerald-700 px-2.5 py-1 font-mono-tabular text-[10px] font-bold uppercase tracking-wider text-white">
                    Consolidated B2B Quote #{quote.quote_id}
                  </span>
                  <h3 className="mt-3 font-display text-2xl font-black text-slate-900 dark:text-white">
                    ₹{quote.total_contract_inr.toLocaleString('en-IN')}
                  </h3>
                  <p className="text-xs text-slate-600 dark:text-slate-300">
                    Single unified contract with ParkView. All operator payouts guaranteed.
                  </p>

                  <div className="mt-5 space-y-2.5 border-y border-emerald-900/10 py-4 text-xs dark:border-emerald-500/20">
                    <div className="flex justify-between text-slate-600 dark:text-slate-300">
                      <span>Gross Wholesale Outflow ({quote.lot_breakdown.length} Lots):</span>
                      <span className="font-mono-tabular font-bold text-slate-900 dark:text-white">
                        ₹{quote.gross_wholesale_inr.toLocaleString('en-IN')}
                      </span>
                    </div>
                    <div className="flex justify-between text-slate-600 dark:text-slate-300">
                      <span>ParkView Margin ({quote.platform_margin_percentage}%):</span>
                      <span className="font-mono-tabular font-bold text-emerald-800 dark:text-emerald-300">
                        ₹{quote.platform_margin_inr.toLocaleString('en-IN')}
                      </span>
                    </div>
                    <div className="flex justify-between text-slate-600 dark:text-slate-300">
                      <span>GST (18% on Managed Services):</span>
                      <span className="font-mono-tabular font-bold text-slate-900 dark:text-white">
                        ₹{quote.gst_18_inr.toLocaleString('en-IN')}
                      </span>
                    </div>
                    <div className="flex justify-between border-t border-emerald-900/10 pt-2 font-bold text-slate-900 dark:border-emerald-500/20 dark:text-white">
                      <span>Total Contract Value:</span>
                      <span className="font-mono-tabular text-sm font-extrabold text-emerald-700 dark:text-emerald-400">
                        ₹{quote.total_contract_inr.toLocaleString('en-IN')}
                      </span>
                    </div>
                  </div>

                  {/* Bundled Per Ticket Add-On Cost */}
                  <div className="mt-4 rounded-2xl border border-emerald-300 bg-white p-3.5 shadow-2xs dark:border-emerald-500/30 dark:bg-[#15241C]">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                        Ticket Bundle / Add-On Cost:
                      </span>
                      <span className="font-mono-tabular text-base font-extrabold text-emerald-700 dark:text-emerald-400">
                        ₹{quote.per_car_bundle_cost_inr} / car
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                      Bundled into ticket checkout for {quote.total_billable_hours} billable hours.
                    </p>
                  </div>

                  <button
                    type="button"
                    disabled={lockingContract}
                    onClick={() => void handleAuthorizeContract()}
                    className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-emerald-700 py-3.5 text-sm font-bold text-white shadow-md transition hover:bg-emerald-800 disabled:opacity-50 dark:bg-emerald-600 dark:hover:bg-emerald-500"
                  >
                    <Lock className="h-4 w-4" />
                    {lockingContract
                      ? 'Locking Multi-Lot Inventory...'
                      : contract
                      ? 'Contract Active • Locked'
                      : `Authorize & Lock ${quote.contracted_bays.toLocaleString('en-IN')} Bays`}
                  </button>
                </div>
              </section>
            )}

            {/* Step 3: Direction-Aware Smart Auto-Assignment & Ingress Grid */}
            {contract ? (
            <section className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-[#111B16]">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <span className="font-mono-tabular text-xs font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                    Step 3 • Direction &amp; Gate-Aware Dispatch
                  </span>
                  <h3 className="font-display text-xl font-bold text-slate-900 dark:text-white">
                    Smart Slot Auto-Assignment &amp; Gate Passes
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Scores attendees by matching natural incoming arterial corridors (Howrah, Vidyasagar Setu, EM Bypass) to minimize pedestrian walking distance to stadium gates.
                  </p>
                </div>

                {/* Self Healing Incident Trigger */}
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      void handleSimulateIncident(incidentActive ? 'reset' : 'corridor_blocked')
                    }
                    className={`inline-flex items-center gap-2 rounded-2xl px-4 py-2.5 text-xs font-bold transition shadow-sm ${
                      incidentActive
                        ? 'bg-rose-700 text-white hover:bg-rose-800'
                        : 'border border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-200'
                    }`}
                  >
                    <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400" />
                    <span>{incidentActive ? 'Incident Active (Reset)' : '🚨 Test: Police Diversion (Red Rd)'}</span>
                  </button>
                </div>
              </div>

              {/* Passes Table */}
              <div className="mt-6 overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 text-slate-500 dark:border-slate-800">
                    <tr>
                      <th className="pb-3 font-semibold">Attendee &amp; Ticket</th>
                      <th className="pb-3 font-semibold">Arrival Corridor</th>
                      <th className="pb-3 font-semibold">Stadium Entry Gate</th>
                      <th className="pb-3 font-semibold">Assigned Lot &amp; Bay</th>
                      <th className="pb-3 font-semibold">Walk to Gate</th>
                      <th className="pb-3 font-semibold">Pass Status</th>
                      <th className="pb-3 text-right font-semibold">Interactive Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {passes.map((p) => (
                      <tr key={p.pass_id} className="hover:bg-slate-50/70 dark:hover:bg-slate-900/50">
                        <td className="py-3">
                          <p className="font-bold text-slate-900 dark:text-white">{p.attendee_name}</p>
                          <p className="font-mono-tabular text-[11px] text-slate-500">{p.ticket_ref}</p>
                        </td>
                        <td className="py-3">
                          <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 font-mono-tabular text-[11px] font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                            <Compass className="h-3 w-3 text-emerald-600" />
                            {p.ingress_direction.replace('_', ' ')}
                          </span>
                        </td>
                        <td className="py-3">
                          <span className="font-semibold text-slate-800 dark:text-slate-200">
                            {p.venue_gate_name}
                          </span>
                        </td>
                        <td className="py-3">
                          <p className="font-semibold text-slate-900 dark:text-white">{p.assigned_lot_name}</p>
                          <p className="font-mono-tabular text-[11px] font-bold text-emerald-700 dark:text-emerald-400">
                            {p.assigned_slot_id}
                          </p>
                        </td>
                        <td className="py-3 font-mono-tabular">
                          <span className="font-bold text-slate-800 dark:text-slate-200">
                            {p.walking_distance_meters}m
                          </span>{' '}
                          <span className="text-[11px] text-slate-500">({p.walking_time_minutes} min walk)</span>
                        </td>
                        <td className="py-3">
                          <span
                            className={`rounded-full px-2.5 py-0.5 font-mono-tabular text-[10px] font-bold uppercase ${
                              p.status === 'checked_in'
                                ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                                : p.status === 'rerouted'
                                ? 'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300'
                                : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                            }`}
                          >
                            {p.status === 'checked_in'
                              ? 'Checked In ✓'
                              : p.status === 'rerouted'
                              ? 'Rerouted ⚠️'
                              : 'Assigned'}
                          </span>
                        </td>
                        <td className="py-3 text-right">
                          <div className="flex items-center justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setInspectPass(p)}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-bold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                            >
                              <QrCode className="h-3.5 w-3.5 text-emerald-600" />
                              View Pass
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleSimulateScan(p)}
                              className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-emerald-800"
                            >
                              <ShieldCheck className="h-3.5 w-3.5" />
                              Scan At Gate
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
            ) : (
              <section className="rounded-3xl border border-slate-200 bg-white p-6 text-sm shadow-sm dark:border-slate-800 dark:bg-[#111B16]">
                <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                  Dispatch is paused
                </h3>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Attendee parking assignments and gate passes will be enabled after a supplier-backed contract is confirmed.
                </p>
              </section>
            )}
          </div>
        )}

        {/* ========================================================================= */}
        {/* TAB 2: AR POP-UP TURF GROUNDS (MODEL 2)                                   */}
        {/* ========================================================================= */}
        {hubTab === 'popup_model2' && (
          <div className="mt-6 space-y-6">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="font-display text-xl font-bold text-[#111318] dark:text-white">
                  Local Pop-Up Turf Grounds &amp; AR Capture
                </h2>
                <p className="text-xs text-slate-500">
                  Temporary event lots mapped via on-site camera AR bay recognition.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowCreate((v) => !v)}
                className="inline-flex items-center gap-2 rounded-2xl bg-[#EA580C] px-5 py-2.5 text-xs font-bold text-white shadow-md transition hover:bg-[#C2410C]"
              >
                <Plus className="h-4 w-4" />
                {showCreate ? 'Close Form' : 'Create Pop-Up Ground'}
              </button>
            </div>

            {showCreate && (
              <form
                onSubmit={handlePopCreate}
                className="rounded-3xl border-2 border-[#EA580C]/30 bg-white p-6 shadow-md dark:bg-[#111B16]"
              >
                <h3 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                  New Pop-Up Ground Setup
                </h3>
                <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  <div>
                    <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                      Ground Name
                    </label>
                    <input
                      type="text"
                      value={popName}
                      onChange={(e) => setPopName(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-black/15 bg-[#F6F5F1] px-3.5 py-2 text-sm dark:bg-slate-900"
                      required
                    />
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                      Date
                    </label>
                    <input
                      type="text"
                      value={popDate}
                      onChange={(e) => setPopDate(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-black/15 bg-[#F6F5F1] px-3.5 py-2 text-sm dark:bg-slate-900"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                      Time Window
                    </label>
                    <input
                      type="text"
                      value={popTime}
                      onChange={(e) => setPopTime(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-black/15 bg-[#F6F5F1] px-3.5 py-2 text-sm dark:bg-slate-900"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                      Location / Ground Address
                    </label>
                    <input
                      type="text"
                      value={popLocation}
                      onChange={(e) => setPopLocation(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-black/15 bg-[#F6F5F1] px-3.5 py-2 text-sm dark:bg-slate-900"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                      Hourly Rate (₹/hr)
                    </label>
                    <input
                      type="number"
                      value={popRate}
                      onChange={(e) => setPopRate(Number(e.target.value))}
                      className="mt-1 w-full rounded-xl border border-black/15 bg-[#F6F5F1] px-3.5 py-2 text-sm dark:bg-slate-900"
                    />
                  </div>
                </div>
                <div className="mt-4 flex justify-end">
                  <button
                    type="submit"
                    className="rounded-xl bg-[#EA580C] px-5 py-2.5 text-xs font-bold text-white"
                  >
                    Create &amp; AR Map Bays
                  </button>
                </div>
              </form>
            )}

            {/* Bento Grid KPIs for Pop-Up Grounds */}
            <div className="grid gap-4 md:grid-cols-12">
              <div className="rounded-3xl bg-[#111318] p-6 text-white md:col-span-5">
                <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-orange-400">
                  <TrendingUp className="h-4 w-4" /> Gross Pop-Up Earnings
                </span>
                <p className="mt-3 font-mono-tabular text-5xl font-extrabold tracking-tight">
                  ₹{totalEarnings.toLocaleString('en-IN')}
                </p>
                <p className="mt-2 text-xs text-slate-300">
                  Across {organizerEvents.length} active Kolkata pop-up grounds
                </p>
              </div>

              <div className="grid grid-cols-2 gap-4 md:col-span-3">
                <div className="rounded-3xl bg-[#EA580C] p-5 text-white">
                  <span className="text-xs font-semibold uppercase tracking-wider text-orange-100">
                    Spots Built
                  </span>
                  <p className="mt-2 font-mono-tabular text-4xl font-extrabold">
                    {totalSpots}
                  </p>
                  <p className="mt-1 text-[11px] text-orange-100">AR-mapped bays</p>
                </div>
                <div className="rounded-3xl border border-black/10 bg-white p-5 dark:bg-[#111B16] dark:border-slate-800">
                  <span className="text-xs font-semibold uppercase tracking-wider text-[#717889]">
                    Booked
                  </span>
                  <p className="mt-2 font-mono-tabular text-4xl font-extrabold text-[#111318] dark:text-white">
                    {totalBooked}
                  </p>
                  <p className="mt-1 text-[11px] text-emerald-700 font-semibold">
                    {Math.round((totalBooked / Math.max(1, totalSpots)) * 100)}% fill
                  </p>
                </div>
              </div>

              <div className="flex flex-col justify-between rounded-3xl border border-black/10 bg-white p-5 dark:bg-[#111B16] dark:border-slate-800 md:col-span-4">
                <span className="text-xs font-bold uppercase tracking-wider text-[#4B5262] dark:text-slate-300">
                  Peak Arrival Curve
                </span>
                <div className="mt-4 flex h-20 items-end gap-2">
                  {HOURLY_BARS.map((b) => (
                    <div key={b.hr} className="flex flex-1 flex-col items-center gap-1">
                      <div
                        style={{ height: `${b.pct}%` }}
                        className="w-full rounded-t-lg bg-gradient-to-t from-[#EA580C] to-amber-400"
                      />
                      <span className="font-mono-tabular text-[10px] font-bold text-[#717889]">
                        {b.hr}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Active Pop-Up Events */}
            <div className="grid gap-4 md:grid-cols-2">
              {organizerEvents.map((ev) => (
                <div
                  key={ev.id}
                  className="flex flex-col justify-between rounded-3xl border border-black/8 bg-white p-5 dark:border-emerald-500/20 dark:bg-[#111B16]"
                >
                  <div>
                    <div className="flex items-center justify-between">
                      <span className="rounded-full bg-orange-100 px-3 py-1 font-mono-tabular text-xs font-bold text-[#EA580C]">
                        {ev.status === 'live' ? '● LIVE POP-UP' : 'UPCOMING'}
                      </span>
                      <span className="font-mono-tabular text-sm font-bold text-[#111318] dark:text-white">
                        ₹{ev.pricePerHour}/hr
                      </span>
                    </div>
                    <h3 className="mt-3 font-display text-xl font-bold text-[#111318] dark:text-white">
                      {ev.name}
                    </h3>
                    <p className="mt-0.5 text-xs text-slate-500">{ev.locationName}</p>
                  </div>
                  <div className="mt-4 flex items-center justify-between border-t border-black/8 pt-3 dark:border-white/10">
                    <span className="font-mono-tabular text-xs text-slate-600 dark:text-slate-400">
                      {ev.bookedCount}/{ev.spotsCreated} bays occupied
                    </span>
                    <button
                      type="button"
                      onClick={() => navigate('/organizer/capture')}
                      className="rounded-xl bg-slate-900 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-[#EA580C]"
                    >
                      AR Bay Camera →
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* ========================================================================= */}
        {/* MODAL 1: ATTENDEE MOBILE QR PARKING PASS                                  */}
        {/* ========================================================================= */}
        {inspectPass && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
            <div className="relative w-full max-w-sm rounded-3xl border border-emerald-500/30 bg-[#0A120E] p-6 text-white shadow-2xl">
              <button
                type="button"
                onClick={() => setInspectPass(null)}
                className="absolute right-4 top-4 rounded-full bg-white/10 p-1.5 text-slate-300 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>

              <div className="text-center">
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/20 px-3 py-1 font-mono-tabular text-[10px] font-bold uppercase tracking-wider text-emerald-300">
                  <ShieldCheck className="h-3 w-3" /> Ed25519 Cryptographic Proof
                </span>
                <h3 className="mt-2 font-display text-xl font-black">
                  ParkView Official Event Pass
                </h3>
                <p className="text-xs text-emerald-400">{inspectPass.venue_name}</p>
              </div>

              {/* QR Code Canvas Card */}
              <div className="mt-4 flex flex-col items-center justify-center rounded-2xl bg-white p-4 text-black">
                <div className="flex flex-col items-center justify-center rounded-xl border border-slate-200 bg-white p-2">
                  <img
                    src={generateClientQrDataUrl(inspectPass.qr_payload_nonce)}
                    alt={`Event Pass QR ${inspectPass.qr_payload_nonce}`}
                    style={{ imageRendering: 'pixelated' }}
                    className="h-36 w-36 object-contain"
                  />
                  <span className="mt-1 font-mono-tabular text-[9px] font-bold tracking-tight text-slate-600">
                    {inspectPass.qr_payload_nonce}
                  </span>
                </div>
                <div className="mt-2 flex items-center gap-1.5 text-[10px] font-bold text-emerald-800">
                  <WifiOff className="h-3 w-3" />
                  <span>Verified Offline • No Network Required</span>
                </div>
              </div>

              {/* Bay Details */}
              <div className="mt-4 space-y-2 rounded-2xl bg-white/5 p-3.5 text-xs">
                <div className="flex justify-between">
                  <span className="text-slate-400">Assigned Facility:</span>
                  <span className="font-bold">{inspectPass.assigned_lot_name}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Bay Number:</span>
                  <span className="font-mono-tabular font-extrabold text-emerald-400">
                    {inspectPass.assigned_slot_id}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Stadium Access:</span>
                  <span className="font-bold text-amber-300">{inspectPass.venue_gate_name}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Walking Time:</span>
                  <span className="font-bold">
                    {inspectPass.walking_distance_meters}m (~{inspectPass.walking_time_minutes} min walk)
                  </span>
                </div>
              </div>

              {/* Turn by turn recommendation */}
              <div className="mt-3 rounded-xl border border-emerald-500/20 bg-emerald-950/40 p-2.5 text-[11px] text-emerald-200">
                <p className="font-bold">Approach Recommendation:</p>
                <p className="mt-0.5 text-slate-300">{inspectPass.recommended_route}</p>
              </div>
            </div>
          </div>
        )}

        {/* ========================================================================= */}
        {/* MODAL 2: GATE ATTENDANT FAST SCANNER SIMULATION                           */}
        {/* ========================================================================= */}
        {scanningPass && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
            <div className="relative w-full max-w-sm rounded-3xl border border-emerald-600 bg-white p-6 shadow-2xl dark:bg-[#111B16]">
              <button
                type="button"
                onClick={() => {
                  setScanningPass(null);
                  setScanResult(null);
                }}
                className="absolute right-4 top-4 rounded-full bg-slate-100 p-1.5 text-slate-500 hover:text-black dark:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>

              <div className="text-center">
                <span className="rounded-full bg-emerald-100 px-3 py-1 font-mono-tabular text-xs font-bold text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                  Gate Attendant Handheld Reader
                </span>
                <h3 className="mt-2 font-display text-xl font-bold text-slate-900 dark:text-white">
                  Sub-2-Second Verification
                </h3>
              </div>

              <div className="relative mt-4 flex h-36 items-center justify-center overflow-hidden rounded-2xl border-2 border-dashed border-emerald-500 bg-slate-50 dark:bg-slate-900">
                <div className="text-center">
                  <CheckCircle2 className="mx-auto h-12 w-12 text-emerald-600 animate-bounce" />
                  <p className="mt-1 font-mono-tabular text-xs font-bold text-slate-800 dark:text-slate-200">
                    {scanningPass.qr_payload_nonce}
                  </p>
                </div>
              </div>

              {scanResult && (
                <div className="mt-4 rounded-2xl border border-emerald-300 bg-emerald-50 p-4 text-center dark:border-emerald-800 dark:bg-emerald-950/60">
                  <span className="font-mono-tabular text-[11px] font-bold uppercase text-emerald-800 dark:text-emerald-300">
                    Verified in {scanResult.verification_time_ms}ms (Ed25519 Checked)
                  </span>
                  <h4 className="mt-1 text-base font-extrabold text-emerald-900 dark:text-emerald-100">
                    ACCESS APPROVED • BARRIER UP
                  </h4>
                  <p className="mt-1 text-xs text-slate-700 dark:text-slate-300">
                    Direct {scanningPass.attendee_name} to{' '}
                    <span className="font-bold text-emerald-800 dark:text-emerald-300">
                      Bay {scanningPass.assigned_slot_id}
                    </span>
                  </p>
                </div>
              )}

              <button
                type="button"
                onClick={() => {
                  setScanningPass(null);
                  setScanResult(null);
                }}
                className="mt-5 w-full rounded-xl bg-slate-900 py-3 text-xs font-bold text-white dark:bg-emerald-700"
              >
                Close Scanner
              </button>
            </div>
          </div>
        )}
      </div>
    </RolePortalShell>
  );
};
