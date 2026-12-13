import { create } from 'zustand';
import {
  ActiveBooking,
  Concert,
  ConcertCoordinationPayment,
  ConcertWorkflowRequest,
  EventBookingContext,
  LocationCategory,
  ParkingLocation,
  ParkingZoneFloor,
  ToastMessage,
  UserRole,
} from '../types/parking';
import { KOLKATA_LOCATIONS } from '../mock/kolkataLocations';
import {
  AppNotification,
  INITIAL_MALL_CAMERAS,
  INITIAL_NOTIFICATIONS,
  INITIAL_ORGANIZER_EVENTS,
  INITIAL_TRAFFIC_CAMS,
  INITIAL_WALLET_TXNS,
  MallCamera,
  OrganizerEvent,
  TrafficSignalCam,
  WalletTransaction,
} from '../mock/operationsData';
import {
  getAuthToken,
  parkViewApi,
  concertOrganizerApi,
  setAuthToken,
  SlotLockRecord,
} from '../lib/api';
import { privateNetworkApi } from '../lib/privateApi';
import { parkViewWs, SlotWsEvent } from '../lib/ws';

export interface AIParkingSlotPrediction {
  id: string;
  status: 'FREE' | 'BUSY' | 'UNCERTAIN';
  confidence: number;
}

export interface ParkedVehicleSession {
  id: string;
  locationId: string;
  locationName: string;
  zoneId: string;
  zoneLabel: string;
  slotId: string;
  vehicleNumber: string;
  vehicleType: 'Car' | 'SUV' | 'EV';
  driverName: string;
  driverPhone: string;
  bookingCode: string;
  checkInTimeMs: number;
  bookedDurationHours: number;
  ratePerHour: number;
  prepaidAmount: number;
  status: 'parked' | 'departed';
  demoExtraMinutes?: number;
}

export interface AIParkingStatusResponse {
  source: string;
  frame_number: number;
  video_time_seconds: number;
  total_slots: number;
  free_slots: number;
  busy_slots: number;
  uncertain_slots: number;
  slots: AIParkingSlotPrediction[];
}

interface ParkViewState {
  // Theme (Light / Night Mode)
  theme: 'light' | 'dark';
  toggleTheme: () => void;
  setTheme: (theme: 'light' | 'dark') => void;

  // Navigation & Auth state
  hasSeenSplash: boolean;
  setHasSeenSplash: (seen: boolean) => void;
  role: UserRole | null;
  userId: string | null;
  userName: string;
  userIdentifier: string;
  faceEnrolled: boolean;
  backendConnected: boolean;
  wsConnected: boolean;
  setSession: (
    role: UserRole,
    userName: string,
    userId?: string | null,
    identifier?: string,
    faceEnrolled?: boolean
  ) => void;
  setFaceEnrolled: (enrolled: boolean) => void;
  logout: () => void;

  // Realtime sync & DB/Redis hydration
  initRealtimeSync: () => void;
  refreshLocationsFromBackend: () => Promise<void>;
  hydrateRoleData: (role: UserRole | null) => Promise<void>;

  // Driver Discover + Live GPS state
  locations: ParkingLocation[];
  userLocation: { lat: number; lng: number };
  locationSource: 'gps' | 'default';
  setUserLocation: (coords: { lat: number; lng: number }, source: 'gps' | 'default') => void;
  searchQuery: string;
  setSearchQuery: (q: string) => void;
  activeCategory: LocationCategory | 'all';
  setActiveCategory: (c: LocationCategory | 'all') => void;

  // Slot Selection & Temporary Checkout Lock state
  selectedLocationId: string | null;
  selectedZoneId: string | null;
  selectedSlotId: string | null;
  activeCheckoutLock: SlotLockRecord | null;
  selectSlot: (locationId: string, zoneId: string, slotId: string | null) => void;
  releaseCheckoutLock: () => Promise<void>;

  // Booking & Hold Countdown
  activeBooking: ActiveBooking | null;
  bookingHistory: ActiveBooking[];
  /** Dev toggle: 1x (real 15:00) or 30x (fast demo expiry in ~30s) */
  holdSpeedMultiplier: 1 | 30;
  setHoldSpeedMultiplier: (m: 1 | 30) => void;

  startBookingPayment: (
    locationId: string,
    zoneId: string,
    slotId: string,
    eventContext?: EventBookingContext
  ) => void;
  confirmMockPayment: (
    method: 'upi' | 'card' | 'wallet',
    advanceDetails?: {
      bookingDate?: string;
      timeSlot?: string;
      durationHours?: number;
      vehicleNumber?: string;
      vehicleCategory?: 'two_wheeler' | 'four_wheeler';
      totalAmount?: number;
      paymentAuthId?: string;
    }
  ) => Promise<void>;
  markDriverArrived: () => Promise<void>;
  expireCurrentHold: () => Promise<void>;
  completeParkingSession: (extraDemoMinutes?: number) => Promise<void>;
  cancelAdvanceBooking: (
    bookingId?: string,
    reason?: string
  ) => Promise<{ cancellationFee: number; refundAmount: number }>;
  clearActiveBooking: () => void;

  // Live slot status simulation fallback when backend WS is offline
  tickSimulatedLotActivity: () => void;

  // Driver Wallet & Alerts
  walletBalance: number;
  walletTxns: WalletTransaction[];
  topUpWallet: (amount: number) => void;
  notifications: AppNotification[];
  markAllNotificationsRead: () => void;

  // Organizer Operations
  organiserConcerts: Concert[];
  organiserConcertsLoading: boolean;
  organiserConcertsError: string | null;
  getOrganiserConcerts: () => Promise<void>;
  createConcert: (payload: Parameters<typeof concertOrganizerApi.create>[0]) => Promise<Concert>;
  updateConcert: (
    concertId: string,
    payload: Parameters<typeof concertOrganizerApi.update>[1]
  ) => Promise<Concert>;
  submitConcertForApproval: (concertId: string) => Promise<Concert>;
  calculateCoordinationFee: (confirmedCapacity: number) => number;
  initiateOrganiserPayment: (
    concertId: string,
    paymentMethod: 'upi' | 'card' | 'netbanking'
  ) => Promise<{ payment: ConcertCoordinationPayment; concert: Concert; sandbox: boolean }>;
  requestAdditionalCapacity: (
    concertId: string,
    additionalCapacity: number,
    reason: string
  ) => Promise<ConcertWorkflowRequest>;
  requestConcertCancellation: (
    concertId: string,
    reason: string
  ) => Promise<ConcertWorkflowRequest>;
  updateProviderAllocation: (
    concertId: string,
    allocations: Array<{ provider_id: string; confirmed_capacity: number }>
  ) => Promise<Concert>;
  organizerEvents: OrganizerEvent[];
  createOrganizerEvent: (input: {
    name: string;
    date: string;
    time: string;
    locationName: string;
    pricePerHour: number;
  }) => string;
  saveCapturedZoneToEvent: (locationId: string, zone: ParkingZoneFloor) => void;
  toggleSlotBlocked: (locationId: string, zoneId: string, slotId: string) => void;

  // Mall Operations
  mallCameras: MallCamera[];
  addMallCamera: (cam: Omit<MallCamera, 'id' | 'lastPing' | 'detectedCars'>) => void;
  updateMallPricing: (locationId: string, pricePerHour: number, peakMultiplier: number) => void;

  // Mall Live Vehicle Overstay Console
  mallParkedVehicles: ParkedVehicleSession[];
  checkoutMallVehicle: (vehicleId: string) => void;
  advanceMallSimulationMinutes: (minutes: number) => void;
  resetMallSimulationTime: () => void;
  addManualMallParkedVehicle: (input: {
    locationId: string;
    zoneId: string;
    slotId: string;
    vehicleNumber: string;
    vehicleType?: 'Car' | 'SUV' | 'EV';
    driverName?: string;
    driverPhone?: string;
    bookedDurationHours: number;
  }) => void;


  // AI Backend Predictions
  aiParkingStatus: AIParkingStatusResponse | null;
  aiConnectionStatus: 'connected' | 'disconnected' | 'error';
  aiLastUpdated: number | null;
  setAiParkingStatus: (data: AIParkingStatusResponse) => void;
  setAiConnectionStatus: (status: 'connected' | 'disconnected' | 'error') => void;

  // Government Operations (Driver-only visibility rule)
  trafficCams: TrafficSignalCam[];
  publishGovtZone: (input: {
    name: string;
    neighborhood: string;
    capacity: number;
    pricePerHour: number;
    openHours: string;
    coordinates: { x: number; y: number; lat: number; lng: number };
  }) => void;

  // Toasts
  toasts: ToastMessage[];
  pushToast: (toast: Omit<ToastMessage, 'id'>) => void;
  dismissToast: (id: string) => void;
}

const HOLD_DURATION_MS = 15 * 60 * 1000;
let wsInitialized = false;

function getInitialTheme(): 'light' | 'dark' {
  try {
    const saved = localStorage.getItem('parkview_theme');
    if (saved === 'dark' || saved === 'light') return saved;
  } catch {
    // ignore storage error
  }
  return 'light';
}

function applyThemeClass(theme: 'light' | 'dark'): void {
  try {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    localStorage.setItem('parkview_theme', theme);
  } catch {
    // ignore
  }
}

const SEED_COORDS_MAP = new Map(
  KOLKATA_LOCATIONS.map((l) => [l.id, l.coordinates])
);

function withEnsuredGpsCoords(loc: ParkingLocation): ParkingLocation {
  const seed = SEED_COORDS_MAP.get(loc.id);
  const lat =
    typeof loc.coordinates?.lat === 'number'
      ? loc.coordinates.lat
      : seed?.lat ?? 22.5515;
  const lng =
    typeof loc.coordinates?.lng === 'number'
      ? loc.coordinates.lng
      : seed?.lng ?? 88.3532;
  return {
    ...loc,
    coordinates: {
      x: loc.coordinates?.x ?? 50,
      y: loc.coordinates?.y ?? 50,
      lat,
      lng,
    },
  };
}

function recomputeAvailability(loc: ParkingLocation): ParkingLocation {
  let total = 0;
  let available = 0;
  for (const z of loc.zones) {
    total += z.slots.length;
    available += z.slots.filter((s) => s.status === 'available').length;
  }
  return withEnsuredGpsCoords({ ...loc, totalSpots: total, availableSpots: available });
}

function patchSlotInLocations(
  locations: ParkingLocation[],
  locationId: string,
  zoneId: string,
  slotId: string,
  status: 'available' | 'held' | 'taken' | 'blocked',
  heldUntil?: number
): ParkingLocation[] {
  return locations.map((loc) => {
    if (loc.id !== locationId) return loc;
    const zones = loc.zones.map((z) => {
      if (z.id !== zoneId) return z;
      return {
        ...z,
        slots: z.slots.map((s) =>
          s.id === slotId ? { ...s, status, heldUntil } : s
        ),
      };
    });
    return recomputeAvailability({ ...loc, zones });
  });
}

const INITIAL_MALL_PARKED_VEHICLES: ParkedVehicleSession[] = [
  {
    id: 'SESS-QM-001',
    locationId: 'quest-mall',
    locationName: 'Quest Mall Multi-Level',
    zoneId: 'zone-g',
    zoneLabel: 'Ground Floor (North Concourse)',
    slotId: 'QM-A01',
    vehicleNumber: 'WB-02-AK-9142',
    vehicleType: 'SUV',
    driverName: 'Aarav Sen',
    driverPhone: '+91 98300 41290',
    bookingCode: 'BMS-PV-882103',
    checkInTimeMs: Date.now() - (2 * 3600 * 1000 + 45 * 60 * 1000), // 2h 45m ago (45m overtime)
    bookedDurationHours: 2,
    ratePerHour: 60,
    prepaidAmount: 120,
    status: 'parked',
  },
  {
    id: 'SESS-QM-002',
    locationId: 'quest-mall',
    locationName: 'Quest Mall Multi-Level',
    zoneId: 'zone-g',
    zoneLabel: 'Ground Floor (North Concourse)',
    slotId: 'QM-A04',
    vehicleNumber: 'DL-01-TC-4521',
    vehicleType: 'Car',
    driverName: 'Priyanka Mukherjee',
    driverPhone: '+91 98741 22301',
    bookingCode: 'BMS-PV-742119',
    checkInTimeMs: Date.now() - (3 * 3600 * 1000 + 15 * 60 * 1000), // 3h 15m ago (1h 15m overtime)
    bookedDurationHours: 2,
    ratePerHour: 60,
    prepaidAmount: 120,
    status: 'parked',
  },
  {
    id: 'SESS-QM-003',
    locationId: 'quest-mall',
    locationName: 'Quest Mall Multi-Level',
    zoneId: 'zone-g',
    zoneLabel: 'Ground Floor (North Concourse)',
    slotId: 'QM-B02',
    vehicleNumber: 'WB-06-B-8902',
    vehicleType: 'Car',
    driverName: 'Debanjan Das',
    driverPhone: '+91 91234 56780',
    bookingCode: 'BMS-PV-910245',
    checkInTimeMs: Date.now() - (45 * 60 * 1000), // 45m ago (Within window)
    bookedDurationHours: 3,
    ratePerHour: 60,
    prepaidAmount: 180,
    status: 'parked',
  },
  {
    id: 'SESS-QM-004',
    locationId: 'quest-mall',
    locationName: 'Quest Mall Multi-Level',
    zoneId: 'zone-g',
    zoneLabel: 'Ground Floor (North Concourse)',
    slotId: 'QM-B05',
    vehicleNumber: 'HR-26-DK-7811',
    vehicleType: 'EV',
    driverName: 'Tanmoy Chatterjee',
    driverPhone: '+91 98311 99002',
    bookingCode: 'BMS-PV-612984',
    checkInTimeMs: Date.now() - (1 * 3600 * 1000 + 10 * 60 * 1000), // 1h 10m ago (Within window)
    bookedDurationHours: 2,
    ratePerHour: 60,
    prepaidAmount: 120,
    status: 'parked',
  },
  {
    id: 'SESS-QM-005',
    locationId: 'quest-mall',
    locationName: 'Quest Mall Multi-Level',
    zoneId: 'zone-g',
    zoneLabel: 'Ground Floor (North Concourse)',
    slotId: 'QM-C03',
    vehicleNumber: 'MH-04-ER-3390',
    vehicleType: 'SUV',
    driverName: 'Rohit Singhania',
    driverPhone: '+91 99002 44100',
    bookingCode: 'BMS-PV-530192',
    checkInTimeMs: Date.now() - (4 * 3600 * 1000 + 30 * 60 * 1000), // 4h 30m ago (1h 30m overtime)
    bookedDurationHours: 3,
    ratePerHour: 60,
    prepaidAmount: 180,
    status: 'parked',
  },
  {
    id: 'SESS-SCM-001',
    locationId: 'south-city-mall',
    locationName: 'South City Mall Plaza',
    zoneId: 'scm-deck-a',
    zoneLabel: 'Deck A (Plaza Front)',
    slotId: 'SC-A02',
    vehicleNumber: 'WB-04-E-7721',
    vehicleType: 'Car',
    driverName: 'Sanjay Roy',
    driverPhone: '+91 98301 23456',
    bookingCode: 'BMS-PV-401922',
    checkInTimeMs: Date.now() - (2 * 3600 * 1000 + 20 * 60 * 1000),
    bookedDurationHours: 2,
    ratePerHour: 50,
    prepaidAmount: 100,
    status: 'parked',
  },
];

export const useParkViewStore = create<ParkViewState>((set, get) => ({
  theme: getInitialTheme(),
  setTheme: (theme) => {
    applyThemeClass(theme);
    set({ theme });
  },
  toggleTheme: () => {
    const next = get().theme === 'dark' ? 'light' : 'dark';
    applyThemeClass(next);
    set({ theme: next });
  },

  hasSeenSplash: false,
  setHasSeenSplash: (seen) => set({ hasSeenSplash: seen }),

  role: null,
  userId: null,
  userName: 'Aarav Sen',
  userIdentifier: '+91 98300 41290',
  faceEnrolled: false,
  backendConnected: false,
  wsConnected: false,

  setSession: (
    role,
    userName,
    userId = null,
    identifier = '+91 98300 41290',
    faceEnrolled = false
  ) => {
    set({
      role,
      userName,
      userId,
      userIdentifier: identifier,
      faceEnrolled,
    });
    void get().hydrateRoleData(role);
  },

  setFaceEnrolled: (faceEnrolled) => set({ faceEnrolled }),

  logout: () => {
    void get().releaseCheckoutLock();
    setAuthToken(null);
    set({
      role: null,
      userId: null,
      faceEnrolled: false,
      selectedSlotId: null,
      activeCheckoutLock: null,
      activeBooking: null,
      bookingHistory: [],
      organiserConcerts: [],
      organiserConcertsLoading: false,
      organiserConcertsError: null,
    });
  },

  refreshLocationsFromBackend: async () => {
    try {
      const role = get().role;
      const [locRes, availRes, privRes] = await Promise.all([
        parkViewApi.fetchLocations(role),
        parkViewApi.fetchAvailability(role).catch(() => null),
        privateNetworkApi.searchPrivateParking().catch(() => null),
      ]);
      const availMap = new Map(
        (availRes?.availability ?? []).map((a) => [a.locationId, a])
      );
      const privCoordsMap = new Map(
        (privRes?.properties ?? []).map((p) => [
          p.linkedLocationId || p.id,
          { lat: p.lat, lng: p.lng },
        ])
      );
      const hydrated = locRes.locations
        .filter((loc) => loc.category !== 'govt')
        .map((loc) => {
        const privCoords = privCoordsMap.get(loc.id);
        const withPriv = privCoords
          ? {
              ...loc,
              coordinates: {
                ...loc.coordinates,
                lat: privCoords.lat,
                lng: privCoords.lng,
              },
            }
          : loc;
        const base = recomputeAvailability(withPriv);
        const live = availMap.get(loc.id);
        return live
          ? {
              ...base,
              availableSpots: live.availableSpots,
              pricePerHour: live.pricePerHour || base.pricePerHour,
              peakMultiplier: live.peakMultiplier ?? base.peakMultiplier,
            }
          : base;
      });
      set({
        locations: hydrated,
        backendConnected: true,
      });
    } catch {
      set({ backendConnected: false });
    }
  },

  hydrateRoleData: async (role) => {
    await get().refreshLocationsFromBackend();
    try {
      if (role === 'organizer') {
        const evRes = await parkViewApi.fetchOrganizerEvents();
        set({ organizerEvents: evRes.events });
        await get().getOrganiserConcerts();
      } else if (role === 'mall') {
        const camRes = await parkViewApi.fetchMallCameras();
        set({ mallCameras: camRes.cameras });
      } else if (role === 'government') {
        const govtRes = await parkViewApi.fetchGovtCameras();
        set({ trafficCams: govtRes.cameras });
      }

      if (getAuthToken()) {
        const [activeRes, histRes, walletRes] = await Promise.all([
          parkViewApi.fetchActiveBooking().catch(() => null),
          parkViewApi.fetchBookingHistory().catch(() => null),
          parkViewApi.fetchWallet().catch(() => null),
        ]);
        set((s) => ({
          activeBooking: activeRes ? activeRes.booking : s.activeBooking,
          bookingHistory: histRes ? histRes.history : s.bookingHistory,
          walletBalance: walletRes ? walletRes.balance : s.walletBalance,
          walletTxns:
            walletRes && walletRes.transactions.length > 0
              ? walletRes.transactions
              : s.walletTxns,
        }));
      }
    } catch {
      // Keep local fallback if endpoint is unavailable
    }
  },

  initRealtimeSync: () => {
    if (wsInitialized) return;
    wsInitialized = true;

    if (getAuthToken()) {
      void parkViewApi
        .getMe()
        .then(({ user }) => {
          set({
            role: user.role,
            userId: user.id,
            userName: user.full_name,
            userIdentifier: user.identifier,
            faceEnrolled: user.face_enrolled,
          });
          return get().hydrateRoleData(user.role);
        })
        .catch(() => {
          setAuthToken(null);
          return get().refreshLocationsFromBackend();
        });
    } else {
      void get().refreshLocationsFromBackend();
    }

    parkViewWs.subscribe((evt: SlotWsEvent) => {
      set({ wsConnected: true, backendConnected: true });
      const data = evt.data as Record<string, unknown>;

      if (evt.event === 'slot_locked') {
        const locationId = String(data.locationId ?? '');
        const zoneId = String(data.zoneId ?? '');
        const slotId = String(data.slotId ?? '');
        const heldUntil =
          typeof data.heldUntil === 'number' ? data.heldUntil : undefined;
        set((s) => ({
          locations: patchSlotInLocations(
            s.locations,
            locationId,
            zoneId,
            slotId,
            'held',
            heldUntil
          ),
        }));
      } else if (evt.event === 'slot_unlocked' || evt.event === 'lock_expired') {
        const locationId = String(data.locationId ?? '');
        const zoneId = String(data.zoneId ?? '');
        const slotId = String(data.slotId ?? '');
        const currentCheckout = get().activeCheckoutLock;
        const currentBooking = get().activeBooking;
        set((s) => ({
          locations: patchSlotInLocations(
            s.locations,
            locationId,
            zoneId,
            slotId,
            'available',
            undefined
          ),
          activeCheckoutLock:
            currentCheckout &&
            currentCheckout.locationId === locationId &&
            currentCheckout.slotId === slotId
              ? null
              : s.activeCheckoutLock,
          activeBooking:
            evt.event === 'lock_expired' &&
            currentBooking &&
            currentBooking.phase === 'holding' &&
            currentBooking.locationId === locationId &&
            currentBooking.slotId === slotId
              ? { ...currentBooking, phase: 'expired' }
              : s.activeBooking,
        }));
      } else if (evt.event === 'slot_updated') {
        const locationId = String(data.locationId ?? '');
        const zoneId = String(data.zoneId ?? '');
        const slotId = String(data.slotId ?? '');
        const status = String(data.status ?? 'available') as
          | 'available'
          | 'held'
          | 'taken'
          | 'blocked';
        set((s) => ({
          locations: patchSlotInLocations(
            s.locations,
            locationId,
            zoneId,
            slotId,
            status
          ),
        }));
      } else if (evt.event === 'location_added') {
        const newLoc = data.location as ParkingLocation | undefined;
        if (newLoc) {
          set((s) => {
            if (
              s.role &&
              s.role !== 'driver' &&
              newLoc.visibleTo === 'drivers_only'
            ) {
              return s;
            }
            const exists = s.locations.some((l) => l.id === newLoc.id);
            return exists
              ? s
              : { locations: [recomputeAvailability(newLoc), ...s.locations] };
          });
        }
      } else if (
        evt.event === 'location_updated' ||
        evt.event === 'vision_update'
      ) {
        const updated = data.location as ParkingLocation | undefined;
        if (updated) {
          set((s) => ({
            locations: s.locations.map((l) =>
              l.id === updated.id ? recomputeAvailability(updated) : l
            ),
          }));
        }
      } else if (evt.event === 'pricing_updated') {
        const locationId = String(data.locationId ?? '');
        const pricePerHour = Number(data.pricePerHour ?? 0);
        const peakMultiplier = Number(data.peakMultiplier ?? 1);
        set((s) => ({
          locations: s.locations.map((l) =>
            l.id === locationId ? { ...l, pricePerHour, peakMultiplier } : l
          ),
        }));
      }
    });
  },

  locations: KOLKATA_LOCATIONS.filter((l) => l.category !== 'govt').map(recomputeAvailability),
  userLocation: { lat: 22.5515, lng: 88.3532 },
  locationSource: 'default',
  setUserLocation: (userLocation, locationSource) =>
    set({ userLocation, locationSource }),
  searchQuery: '',
  setSearchQuery: (searchQuery) => set({ searchQuery }),
  activeCategory: 'all',
  setActiveCategory: (activeCategory) => set({ activeCategory }),

  selectedLocationId: null,
  selectedZoneId: null,
  selectedSlotId: null,
  activeCheckoutLock: null,

  releaseCheckoutLock: async () => {
    const lock = get().activeCheckoutLock;
    if (!lock) return;
    set({ activeCheckoutLock: null });
    if (getAuthToken()) {
      try {
        await parkViewApi.releaseLock(lock.lockId);
      } catch {
        // ignore if already expired
      }
    }
  },

  selectSlot: (locationId, zoneId, slotId) => {
    const prevLock = get().activeCheckoutLock;
    set({
      selectedLocationId: locationId,
      selectedZoneId: zoneId,
      selectedSlotId: slotId,
    });

    if (
      prevLock &&
      (prevLock.slotId !== slotId ||
        prevLock.zoneId !== zoneId ||
        prevLock.locationId !== locationId)
    ) {
      set({ activeCheckoutLock: null });
      if (getAuthToken()) {
        void parkViewApi.releaseLock(prevLock.lockId).catch(() => {});
      }
    }

    if (slotId && getAuthToken()) {
      void parkViewApi
        .acquireLock({
          location_id: locationId,
          zone_id: zoneId,
          slot_id: slotId,
          ttl_seconds: 120,
        })
        .then((res) => {
          set({ activeCheckoutLock: res.lock });
        })
        .catch((err: Error) => {
          set({ selectedSlotId: null, activeCheckoutLock: null });
          void get().refreshLocationsFromBackend();
          get().pushToast({
            title: `${slotId} is no longer available`,
            description: err.message,
            tone: 'warning',
          });
        });
    }
  },

  activeBooking: null,
  bookingHistory: [],
  holdSpeedMultiplier: 1,
  setHoldSpeedMultiplier: (holdSpeedMultiplier) => set({ holdSpeedMultiplier }),

  startBookingPayment: (locationId, zoneId, slotId, eventContext) => {
    const loc = get().locations.find((l) => l.id === locationId);
    const zone = loc?.zones.find((z) => z.id === zoneId);
    if (!loc || !zone) return;

    const slot = zone.slots.find((s) => s.id === slotId);
    const rate = slot?.pricePerHour ?? loc.pricePerHour;

    const booking: ActiveBooking = {
      id: `PV-${Math.floor(100000 + Math.random() * 900000)}`,
      locationId: loc.id,
      locationName: loc.name,
      eventId: eventContext?.id,
      eventName: eventContext?.name,
      eventVenue: eventContext?.venue,
      eventDate: eventContext?.date,
      eventTime: eventContext?.time,
      zoneId: zone.id,
      zoneLabel: zone.label,
      slotId,
      ratePerHour: rate,
      minPrepaidAmount: rate * loc.minHours,
      paymentMethod: 'upi',
      phase: 'payment',
      createdAt: Date.now(),
      holdExpiresAt: Date.now() + HOLD_DURATION_MS,
    };

    set({ activeBooking: booking });
  },

  confirmMockPayment: async (method, advanceDetails) => {
    const {
      activeBooking,
      locations,
      holdSpeedMultiplier,
      activeCheckoutLock,
      pushToast,
    } = get();
    if (!activeBooking) return;

    if (getAuthToken()) {
      try {
        const res = await parkViewApi.createBooking({
          location_id: activeBooking.locationId,
          zone_id: activeBooking.zoneId,
          slot_id: activeBooking.slotId,
          payment_method: method,
          hold_speed_multiplier: holdSpeedMultiplier,
          lock_id: activeCheckoutLock?.lockId,
          booking_date: advanceDetails?.bookingDate,
          time_slot: advanceDetails?.timeSlot,
          duration_hours: advanceDetails?.durationHours,
          vehicle_number: advanceDetails?.vehicleNumber,
          vehicle_category: advanceDetails?.vehicleCategory,
          total_amount: advanceDetails?.totalAmount,
          payment_auth_id: advanceDetails?.paymentAuthId,
          event_id: activeBooking.eventId,
          event_name: activeBooking.eventName,
          event_venue: activeBooking.eventVenue,
          event_date: activeBooking.eventDate,
          event_time: activeBooking.eventTime,
        });
        const mergedBooking: ActiveBooking = {
          ...res.booking,
          eventId: res.booking.eventId ?? activeBooking.eventId,
          eventName: res.booking.eventName ?? activeBooking.eventName,
          eventVenue: res.booking.eventVenue ?? activeBooking.eventVenue,
          eventDate: res.booking.eventDate ?? activeBooking.eventDate,
          eventTime: res.booking.eventTime ?? activeBooking.eventTime,
          bookingCode:
            res.booking.bookingCode ??
            `BMS-PV-${res.booking.id.replace('PV-', '')}`,
          bookingDate:
            advanceDetails?.bookingDate ?? res.booking.bookingDate ?? 'Today, 28 Nov',
          timeSlot:
            advanceDetails?.timeSlot ?? res.booking.timeSlot ?? '06:00 PM – 2 hrs',
          durationHours:
            advanceDetails?.durationHours ?? res.booking.durationHours ?? 2,
          vehicleCategory:
            advanceDetails?.vehicleCategory ??
            res.booking.vehicleCategory ??
            'four_wheeler',
          vehicleNumber:
            advanceDetails?.vehicleNumber ?? res.booking.vehicleNumber ?? 'WB-02-AK-9142',
          totalAmount:
            advanceDetails?.totalAmount ??
            res.booking.totalAmount ??
            res.booking.minPrepaidAmount,
        };
        // If this location belongs to ParkView Private Parking Network, also sync a PrivateBooking record (PIN/QR + Partner watch)
        const bookedLoc = locations.find((l) => l.id === activeBooking.locationId);
        if (bookedLoc?.category === 'PRIVATE_PROPERTY') {
          try {
            const privList = await privateNetworkApi.searchPrivateParking();
            const matchProp = privList.properties.find(
              (p) => p.linkedLocationId === bookedLoc.id || p.id === bookedLoc.id
            );
            if (matchProp) {
              const nowMs = Date.now();
              const hrs = advanceDetails?.durationHours ?? 2;
              await privateNetworkApi.createPrivateBooking({
                property_id: matchProp.id,
                slot_id: activeBooking.slotId,
                vehicle_reg: advanceDetails?.vehicleNumber || 'WB-02-AK-9142',
                vehicle_type: 'Cars',
                booking_mode: 'hourly',
                start_time_ms: nowMs + 60_000,
                end_time_ms: nowMs + hrs * 60 * 60 * 1000,
              });
            }
          } catch {
            // non-blocking if user role is non-customer during simulation
          }
        }
        set({
          activeCheckoutLock: null,
          activeBooking: mergedBooking,
          locations: patchSlotInLocations(
            locations,
            mergedBooking.locationId,
            mergedBooking.zoneId,
            mergedBooking.slotId,
            'held',
            mergedBooking.holdExpiresAt
          ),
        });
        if (method === 'wallet') {
          void parkViewApi
            .fetchWallet()
            .then((w) => set({ walletBalance: w.balance, walletTxns: w.transactions }))
            .catch(() => {});
        }
        pushToast({
          title: `Payment Authorised • Bay ${mergedBooking.slotId}`,
          description: `M-Ticket & Entry QR generated (${mergedBooking.bookingCode}).`,
          tone: 'success',
        });
        return;
      } catch (err) {
        pushToast({
          title: 'Payment / Lock failed',
          description:
            err instanceof Error ? err.message : 'Unable to lock slot',
          tone: 'error',
        });
        throw err;
      }
    }

    const now = Date.now();
    const durationHours = advanceDetails?.durationHours ?? 2;
    const totalAmount =
      advanceDetails?.totalAmount ?? durationHours * activeBooking.ratePerHour;
    const bookingCode = `BMS-PV-${Math.floor(100000 + Math.random() * 900000)}`;
    const qrPayload = `PARKVIEW:MTICKET:${activeBooking.id}:${activeBooking.locationId}:${activeBooking.slotId}`;

    const confirmedBooking: ActiveBooking = {
      ...activeBooking,
      bookingCode,
      qrPayload,
      bookingDate: advanceDetails?.bookingDate ?? 'Today, 28 Nov',
      timeSlot: advanceDetails?.timeSlot ?? '06:00 PM – 08:00 PM',
      durationHours,
      vehicleNumber: advanceDetails?.vehicleNumber ?? 'WB-02-AK-9142',
      vehicleCategory: advanceDetails?.vehicleCategory ?? 'four_wheeler',
      totalAmount,
      minPrepaidAmount: totalAmount,
      paymentMethod: method,
      phase: 'confirmed',
      createdAt: now,
      holdExpiresAt: now + 24 * 60 * 60 * 1000,
    };

    set({
      locations: patchSlotInLocations(
        locations,
        activeBooking.locationId,
        activeBooking.zoneId,
        activeBooking.slotId,
        'held'
      ),
      activeBooking: confirmedBooking,
      activeCheckoutLock: null,
    });

    pushToast({
      title: `🎟️ Ticket Confirmed: Bay ${activeBooking.slotId}`,
      description: `Reserved at ${activeBooking.locationName} for ${confirmedBooking.bookingDate} (${confirmedBooking.timeSlot})`,
      tone: 'success',
    });
  },

  markDriverArrived: async () => {
    const { activeBooking, locations, pushToast } = get();
    if (!activeBooking) return;

    if (getAuthToken()) {
      try {
        const res = await parkViewApi.arriveBooking(activeBooking.id);
        set({
          locations: patchSlotInLocations(
            locations,
            res.booking.locationId,
            res.booking.zoneId,
            res.booking.slotId,
            'taken'
          ),
          activeBooking: res.booking,
        });
        pushToast({
          title: 'Check-in confirmed',
          description: `Barrier raised for ${res.booking.slotId}. Minimum 1 hr already covered.`,
          tone: 'info',
        });
        return;
      } catch {
        // fallback below if booking was local
      }
    }

    set({
      locations: patchSlotInLocations(
        locations,
        activeBooking.locationId,
        activeBooking.zoneId,
        activeBooking.slotId,
        'taken'
      ),
      activeBooking: {
        ...activeBooking,
        phase: 'active',
        arrivedAt: Date.now(),
      },
    });

    pushToast({
      title: 'Check-in confirmed',
      description: `Barrier raised for ${activeBooking.slotId}. Minimum 1 hr already covered.`,
      tone: 'info',
    });
  },

  expireCurrentHold: async () => {
    const { activeBooking, locations, pushToast } = get();
    if (!activeBooking || activeBooking.phase !== 'holding') return;

    if (getAuthToken()) {
      try {
        await parkViewApi.expireBooking(activeBooking.id);
      } catch {
        // ignore if already expired by backend reaper
      }
    }

    set({
      locations: patchSlotInLocations(
        locations,
        activeBooking.locationId,
        activeBooking.zoneId,
        activeBooking.slotId,
        'available'
      ),
      activeBooking: {
        ...activeBooking,
        phase: 'expired',
      },
    });

    pushToast({
      title: `Hold expired for ${activeBooking.slotId}`,
      description: 'The spot has been released back to nearby drivers.',
      tone: 'warning',
    });
  },

  completeParkingSession: async (extraDemoMinutes = 0) => {
    const { activeBooking, locations, bookingHistory, pushToast } = get();
    if (!activeBooking) return;

    if (getAuthToken()) {
      try {
        const res = await parkViewApi.exitBooking(
          activeBooking.id,
          extraDemoMinutes
        );
        set({
          locations: patchSlotInLocations(
            locations,
            res.booking.locationId,
            res.booking.zoneId,
            res.booking.slotId,
            'available'
          ),
          activeBooking: res.booking,
          bookingHistory: [res.booking, ...bookingHistory],
        });
        void parkViewApi
          .fetchWallet()
          .then((w) =>
            set({
              walletBalance: w.balance,
              walletTxns:
                w.transactions.length > 0 ? w.transactions : get().walletTxns,
            })
          )
          .catch(() => {});
        pushToast({
          title: 'Exit complete — Spot released',
          description: `Thank you for parking at ${res.booking.locationName}.`,
          tone: 'success',
        });
        return;
      } catch {
        // fallback below
      }
    }

    const completed: ActiveBooking = {
      ...activeBooking,
      phase: 'completed',
      exitedAt: Date.now(),
    };

    set({
      locations: patchSlotInLocations(
        locations,
        activeBooking.locationId,
        activeBooking.zoneId,
        activeBooking.slotId,
        'available'
      ),
      activeBooking: completed,
      bookingHistory: [completed, ...bookingHistory],
    });

    pushToast({
      title: 'Exit complete — Spot released',
      description: `Thank you for parking at ${activeBooking.locationName}.`,
      tone: 'success',
    });
  },

  cancelAdvanceBooking: async (bookingId?: string, reason?: string) => {
    const { activeBooking, locations, bookingHistory, walletBalance, walletTxns, pushToast } =
      get();
    const target =
      bookingId && activeBooking?.id !== bookingId
        ? bookingHistory.find((b) => b.id === bookingId) ?? activeBooking
        : activeBooking;

    if (!target) return { cancellationFee: 0, refundAmount: 0 };

    const totalAmount =
      target.totalAmount ??
      target.minPrepaidAmount ??
      target.ratePerHour * (target.durationHours ?? 2);
    // 25% cancellation fee, 75% refund to wallet
    const cancellationFee = Math.round(totalAmount * 0.25);
    const refundAmount = Math.max(0, totalAmount - cancellationFee);

    if (getAuthToken()) {
      try {
        const res = await parkViewApi.cancelBooking(target.id, reason);
        set({
          locations: patchSlotInLocations(
            locations,
            res.booking.locationId,
            res.booking.zoneId,
            res.booking.slotId,
            'available'
          ),
          activeBooking: null,
          selectedSlotId: null,
          bookingHistory: [
            { ...res.booking, phase: 'cancelled' },
            ...bookingHistory.filter((b) => b.id !== target.id),
          ],
        });
        void parkViewApi
          .fetchWallet()
          .then((w) =>
            set({
              walletBalance: w.balance,
              walletTxns:
                w.transactions.length > 0 ? w.transactions : get().walletTxns,
            })
          )
          .catch(() => {});
        pushToast({
          title: `Booking Cancelled (₹${res.cancellationFee} fee charged)`,
          description: `₹${res.refundAmount} has been refunded to your wallet. Slot ${target.slotId} is now available.`,
          tone: 'info',
        });
        return {
          cancellationFee: res.cancellationFee,
          refundAmount: res.refundAmount,
        };
      } catch {
        // fallback to offline mode below
      }
    }

    const cancelled: ActiveBooking = {
      ...target,
      phase: 'cancelled' as any,
      exitedAt: Date.now(),
    };

    const newTxn: WalletTransaction = {
      id: `txn-cancel-${Date.now()}`,
      title: `Cancellation Refund • ${target.locationName}`,
      subtitle: `Bay ${target.slotId} • 25% fee (₹${cancellationFee}) deducted`,
      amount: refundAmount,
      type: 'credit',
      timestamp: 'Just now',
    };

    set({
      locations: patchSlotInLocations(
        locations,
        target.locationId,
        target.zoneId,
        target.slotId,
        'available'
      ),
      activeBooking: null,
      selectedSlotId: null,
      walletBalance: walletBalance + refundAmount,
      walletTxns: [newTxn, ...walletTxns],
      bookingHistory: [
        cancelled,
        ...bookingHistory.filter((b) => b.id !== target.id),
      ],
    });

    pushToast({
      title: `Advance Booking Cancelled (₹${cancellationFee} fee)`,
      description: `₹${refundAmount} refunded to your wallet. Bay ${target.slotId} released.`,
      tone: 'info',
    });

    return { cancellationFee, refundAmount };
  },

  clearActiveBooking: () => set({ activeBooking: null, selectedSlotId: null }),

  tickSimulatedLotActivity: () => {
    if (get().wsConnected || get().backendConnected) return;
    const { locations, activeBooking } = get();
    const locIdx = Math.floor(Math.random() * locations.length);
    const updated = locations.map((loc, idx) => {
      if (idx !== locIdx) return loc;
      const zoneIdx = Math.floor(Math.random() * loc.zones.length);
      const zones = loc.zones.map((z, zIdx) => {
        if (zIdx !== zoneIdx) return z;
        const candidates = z.slots.filter(
          (s) =>
            s.status !== 'blocked' &&
            !(
              activeBooking &&
              activeBooking.locationId === loc.id &&
              activeBooking.slotId === s.id
            )
        );
        if (candidates.length === 0) return z;
        const pick = candidates[Math.floor(Math.random() * candidates.length)];
        const nextStatus: 'available' | 'held' | 'taken' =
          pick.status === 'available'
            ? Math.random() > 0.4
              ? 'held'
              : 'taken'
            : 'available';

        return {
          ...z,
          slots: z.slots.map((s) =>
            s.id === pick.id ? { ...s, status: nextStatus } : s
          ),
        };
      });
      return recomputeAvailability({ ...loc, zones });
    });

    set({ locations: updated });
  },

  walletBalance: 840,
  walletTxns: INITIAL_WALLET_TXNS,
  topUpWallet: (amount) => {
    const { pushToast } = get();
    if (getAuthToken()) {
      void parkViewApi
        .topUpWallet(amount)
        .then(() => parkViewApi.fetchWallet())
        .then((w) =>
          set({
            walletBalance: w.balance,
            walletTxns: w.transactions,
          })
        )
        .catch(() => {});
    } else {
      set((s) => ({
        walletBalance: s.walletBalance + amount,
        walletTxns: [
          {
            id: `txn-${Date.now()}`,
            title: 'UPI Wallet Top-up',
            subtitle: 'Instant Simulated Credit',
            amount,
            type: 'credit',
            timestamp: 'Just now',
          },
          ...s.walletTxns,
        ],
      }));
    }
    pushToast({
      title: `Added ₹${amount} to Wallet`,
      tone: 'success',
    });
  },

  notifications: INITIAL_NOTIFICATIONS,
  markAllNotificationsRead: () =>
    set((s) => ({
      notifications: s.notifications.map((n) => ({ ...n, unread: false })),
    })),

  organiserConcerts: [],
  organiserConcertsLoading: false,
  organiserConcertsError: null,
  getOrganiserConcerts: async () => {
    set({ organiserConcertsLoading: true, organiserConcertsError: null });
    try {
      const result = await concertOrganizerApi.list();
      set({ organiserConcerts: result.concerts });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Concerts could not be loaded.';
      set({ organiserConcertsError: message });
      throw error;
    } finally {
      set({ organiserConcertsLoading: false });
    }
  },
  createConcert: async (payload) => {
    const result = await concertOrganizerApi.create(payload);
    set((state) => ({
      organiserConcerts: [result.concert, ...state.organiserConcerts],
    }));
    return result.concert;
  },
  updateConcert: async (concertId, payload) => {
    const result = await concertOrganizerApi.update(concertId, payload);
    set((state) => ({
      organiserConcerts: state.organiserConcerts.map((concert) =>
        concert.id === concertId ? result.concert : concert
      ),
    }));
    return result.concert;
  },
  submitConcertForApproval: async (concertId) => {
    const result = await concertOrganizerApi.submitForApproval(concertId);
    set((state) => ({
      organiserConcerts: state.organiserConcerts.map((concert) =>
        concert.id === concertId ? result.concert : concert
      ),
    }));
    return result.concert;
  },
  calculateCoordinationFee: (confirmedCapacity) =>
    Math.max(0, Math.trunc(confirmedCapacity)) * 10,
  initiateOrganiserPayment: async (concertId, paymentMethod) => {
    const result = await concertOrganizerApi.initiatePayment(
      concertId,
      paymentMethod
    );
    set((state) => ({
      organiserConcerts: state.organiserConcerts.map((concert) =>
        concert.id === concertId ? result.concert : concert
      ),
    }));
    return result;
  },
  requestAdditionalCapacity: async (
    concertId,
    additionalCapacity,
    reason
  ) => {
    const result = await concertOrganizerApi.requestAdditionalCapacity(
      concertId,
      additionalCapacity,
      reason
    );
    await get().getOrganiserConcerts();
    return result.request;
  },
  requestConcertCancellation: async (concertId, reason) => {
    const result = await concertOrganizerApi.requestCancellation(
      concertId,
      reason
    );
    await get().getOrganiserConcerts();
    return result.request;
  },
  updateProviderAllocation: async (concertId, allocations) => {
    const result = await concertOrganizerApi.updateProviderAllocation(
      concertId,
      allocations
    );
    set((state) => ({
      organiserConcerts: state.organiserConcerts.map((concert) =>
        concert.id === concertId ? result.concert : concert
      ),
    }));
    return result.concert;
  },

  organizerEvents: INITIAL_ORGANIZER_EVENTS,
  createOrganizerEvent: ({ name, date, time, locationName, pricePerHour }) => {
    const locId = `evt-loc-${Date.now().toString().slice(-5)}`;
    const newLoc: ParkingLocation = recomputeAvailability({
      id: locId,
      name,
      subtitle: 'Organizer Pop-up Event Lot',
      category: 'event',
      neighborhood: locationName,
      address: `${locationName}, Kolkata`,
      distanceKm: 3.1,
      walkMinutes: 3,
      walkDestination: `${name} Main Gate`,
      pricePerHour,
      minHours: 1,
      rating: 4.7,
      totalSpots: 24,
      availableSpots: 24,
      visibleTo: 'all',
      coordinates: { x: 64, y: 62, lat: 22.565, lng: 88.412 },
      openHours: time,
      eventDate: `${date} • ${time}`,
      features: ['Pop-up Event Grid', 'Marshals On-Site'],
      imageGradient: 'from-orange-950 via-amber-900 to-stone-900',
      zones: [
        {
          id: `${locId}-z1`,
          label: 'Captured Turf — Zone A',
          shortLabel: 'Zone A',
          rows: 4,
          cols: 6,
          aisleAfterRows: [1],
          entryLabel: 'Event Gate 1 IN',
          exitLabel: 'Service Exit OUT',
          slots: Array.from({ length: 24 }, (_, idx) => {
            const r = Math.floor(idx / 6);
            const c = idx % 6;
            return {
              id: `${String.fromCharCode(65 + r)}${(c + 1)
                .toString()
                .padStart(2, '0')}`,
              zoneId: `${locId}-z1`,
              row: r,
              col: c,
              status: 'available' as const,
              size: 'standard' as const,
            };
          }),
        },
      ],
    });

    const newEvent: OrganizerEvent = {
      id: `evt-${Date.now().toString().slice(-5)}`,
      name,
      date,
      time,
      locationName,
      locationId: locId,
      pricePerHour,
      spotsCreated: 24,
      bookedCount: 0,
      earningsToday: 0,
      status: 'upcoming',
    };

    if (getAuthToken()) {
      void parkViewApi
        .createOrganizerEvent({
          name,
          date,
          time,
          location_name: locationName,
          price_per_hour: pricePerHour,
        })
        .catch(() => {});
    }

    set((s) => ({
      locations: [newLoc, ...s.locations],
      organizerEvents: [newEvent, ...s.organizerEvents],
    }));

    get().pushToast({
      title: `Event "${name}" created`,
      description: 'Now capture your parking area to customize the slot grid.',
      tone: 'success',
    });

    return locId;
  },

  saveCapturedZoneToEvent: (locationId, zone) => {
    if (getAuthToken()) {
      void parkViewApi.saveCapturedZone(locationId, zone).catch(() => {});
    }
    set((s) => ({
      locations: s.locations.map((loc) =>
        loc.id === locationId
          ? recomputeAvailability({ ...loc, zones: [zone] })
          : loc
      ),
      organizerEvents: s.organizerEvents.map((ev) =>
        ev.locationId === locationId
          ? { ...ev, spotsCreated: zone.slots.length }
          : ev
      ),
    }));
    get().pushToast({
      title: 'Space Capture Layout Saved',
      description: `${zone.slots.length} bays published to the Driver SlotMap.`,
      tone: 'success',
    });
  },

  toggleSlotBlocked: (locationId, zoneId, slotId) => {
    if (getAuthToken()) {
      void parkViewApi
        .toggleSlotBlocked(locationId, zoneId, slotId)
        .catch(() => {});
    }
    set((s) => ({
      locations: s.locations.map((loc) => {
        if (loc.id !== locationId) return loc;
        const zones = loc.zones.map((z) => {
          if (z.id !== zoneId) return z;
          return {
            ...z,
            slots: z.slots.map((slot) =>
              slot.id === slotId
                ? {
                    ...slot,
                    status:
                      slot.status === 'blocked'
                        ? ('available' as const)
                        : ('blocked' as const),
                  }
                : slot
            ),
          };
        });
        return recomputeAvailability({ ...loc, zones });
      }),
    }));
  },

  mallCameras: INITIAL_MALL_CAMERAS,
  addMallCamera: (cam) => {
    if (getAuthToken()) {
      void parkViewApi
        .addMallCamera({
          name: cam.name,
          zone_label: cam.zoneLabel,
          rtsp_url: cam.rtspUrl,
          status: cam.status,
          total_bays: cam.totalBays,
        })
        .catch(() => {});
    }
    set((s) => ({
      mallCameras: [
        {
          ...cam,
          id: `cam-${Date.now().toString().slice(-4)}`,
          detectedCars: Math.floor(Math.random() * cam.totalBays * 0.6),
          lastPing: 'Just connected',
        },
        ...s.mallCameras,
      ],
    }));
    get().pushToast({
      title: `Camera "${cam.name}" connected`,
      description: 'Smart camera feed synced with live bay detection.',
      tone: 'success',
    });
  },

  updateMallPricing: (locationId, pricePerHour, peakMultiplier) => {
    if (getAuthToken()) {
      void parkViewApi
        .updateMallPricing({
          location_id: locationId,
          price_per_hour: pricePerHour,
          peak_multiplier: peakMultiplier,
        })
        .catch(() => {});
    }
    set((s) => ({
      locations: s.locations.map((l) =>
        l.id === locationId ? { ...l, pricePerHour, peakMultiplier } : l
      ),
    }));
    get().pushToast({
      title: 'Mall pricing updated',
      description: `Base ₹${pricePerHour}/hr • Peak ${peakMultiplier}x applied.`,
      tone: 'success',
    });
  },

  aiParkingStatus: null,
  aiConnectionStatus: 'disconnected',
  aiLastUpdated: null,
  setAiParkingStatus: (data) =>
    set({
      aiParkingStatus: data,
      aiConnectionStatus: 'connected',
      aiLastUpdated: Date.now(),
    }),
  setAiConnectionStatus: (status) => set({ aiConnectionStatus: status }),

  mallParkedVehicles: INITIAL_MALL_PARKED_VEHICLES,

  checkoutMallVehicle: (vehicleId: string) => {
    const { mallParkedVehicles, locations, activeBooking, pushToast } = get();
    const target = mallParkedVehicles.find((v) => v.id === vehicleId);
    if (!target) return;

    const now = Date.now();
    const elapsedMinutes =
      Math.floor((now - target.checkInTimeMs) / 60000) +
      (target.demoExtraMinutes || 0);
    const bookedMinutes = target.bookedDurationHours * 60;
    const overstayMinutes = Math.max(0, elapsedMinutes - bookedMinutes);
    const extraHours = Math.ceil(overstayMinutes / 60);
    const overtimeFee = extraHours * target.ratePerHour;
    const totalAmount = target.prepaidAmount + overtimeFee;

    const updatedLocations = patchSlotInLocations(
      locations,
      target.locationId,
      target.zoneId,
      target.slotId,
      'available'
    );

    let updatedBooking = activeBooking;
    if (
      activeBooking &&
      activeBooking.locationId === target.locationId &&
      activeBooking.slotId === target.slotId
    ) {
      updatedBooking = {
        ...activeBooking,
        phase: 'completed',
        exitedAt: now,
        finalExtraCharged: overtimeFee,
      };
    }

    set({
      locations: updatedLocations,
      activeBooking: updatedBooking,
      mallParkedVehicles: mallParkedVehicles.filter((v) => v.id !== vehicleId),
    });

    pushToast({
      title: `🚗 Bay ${target.slotId} Freed & Available`,
      description: `Vehicle ${target.vehicleNumber} departed. Settle amount: ₹${totalAmount}${overtimeFee > 0 ? ` (includes ₹${overtimeFee} for ${overstayMinutes}m overstay)` : ''}. Slot is now completely EMPTY.`,
      tone: 'success',
    });
  },

  advanceMallSimulationMinutes: (minutes: number) => {
    set((s) => ({
      mallParkedVehicles: s.mallParkedVehicles.map((v) => ({
        ...v,
        demoExtraMinutes: (v.demoExtraMinutes || 0) + minutes,
      })),
    }));
    get().pushToast({
      title: `Advanced Mall Simulation (+${minutes}m)`,
      description: `Stay durations increased. Check for vehicles exceeding prepaid booking time.`,
      tone: 'info',
    });
  },

  resetMallSimulationTime: () => {
    set((s) => ({
      mallParkedVehicles: s.mallParkedVehicles.map((v) => ({
        ...v,
        demoExtraMinutes: 0,
      })),
    }));
    get().pushToast({
      title: `Simulation time reset`,
      description: `All parked vehicle timers reset to actual elapsed time.`,
      tone: 'info',
    });
  },

  addManualMallParkedVehicle: ({
    locationId,
    zoneId,
    slotId,
    vehicleNumber,
    vehicleType = 'Car',
    driverName = 'Walk-in Driver',
    driverPhone = '+91 98000 00000',
    bookedDurationHours,
  }) => {
    const { locations, pushToast } = get();
    const loc = locations.find((l) => l.id === locationId);
    const zone = loc?.zones.find((z) => z.id === zoneId);
    const rate = loc?.pricePerHour ?? 60;
    const prepaid = bookedDurationHours * rate;
    const newSession: ParkedVehicleSession = {
      id: `SESS-MANUAL-${Date.now().toString().slice(-6)}`,
      locationId,
      locationName: loc?.name ?? 'Mall Facility',
      zoneId,
      zoneLabel: zone?.label ?? zoneId,
      slotId,
      vehicleNumber: vehicleNumber.toUpperCase().trim(),
      vehicleType,
      driverName,
      driverPhone,
      bookingCode: `BMS-PV-${Math.floor(100000 + Math.random() * 900000)}`,
      checkInTimeMs: Date.now(),
      bookedDurationHours,
      ratePerHour: rate,
      prepaidAmount: prepaid,
      status: 'parked',
    };

    set((s) => ({
      locations: patchSlotInLocations(locations, locationId, zoneId, slotId, 'taken'),
      mallParkedVehicles: [newSession, ...s.mallParkedVehicles],
    }));

    pushToast({
      title: `Parked in Bay ${slotId}`,
      description: `Vehicle ${newSession.vehicleNumber} booked for ${bookedDurationHours}h (Prepaid ₹${prepaid}).`,
      tone: 'success',
    });
  },

  trafficCams: INITIAL_TRAFFIC_CAMS,
  publishGovtZone: ({
    name,
    neighborhood,
    capacity,
    pricePerHour,
    openHours,
    coordinates,
  }) => {
    if (getAuthToken()) {
      void parkViewApi
        .publishGovtZone({
          name,
          neighborhood,
          capacity,
          price_per_hour: pricePerHour,
          open_hours: openHours,
          coordinates,
        })
        .catch(() => {});
    }
    const id = `govt-${Date.now().toString().slice(-5)}`;
    const cols = Math.min(8, Math.max(4, Math.ceil(capacity / 2)));
    const rows = Math.ceil(capacity / cols);
    const slots = Array.from({ length: capacity }, (_, idx) => {
      const r = Math.floor(idx / cols);
      const c = idx % cols;
      return {
        id: `G-${String.fromCharCode(65 + r)}${(c + 1)
          .toString()
          .padStart(2, '0')}`,
        zoneId: `${id}-z1`,
        row: r,
        col: c,
        status: 'available' as const,
        size: 'standard' as const,
      };
    });

    const newGovtLoc: ParkingLocation = recomputeAvailability({
      id,
      name,
      subtitle: 'Kolkata Traffic Authority Regulated Zone',
      category: 'govt',
      neighborhood,
      address: `${neighborhood}, Kolkata`,
      distanceKm: 1.5,
      walkMinutes: 2,
      walkDestination: neighborhood,
      pricePerHour,
      minHours: 1,
      rating: 4.5,
      totalSpots: capacity,
      availableSpots: capacity,
      visibleTo: 'drivers_only',
      coordinates,
      openHours,
      features: [
        'Traffic Authority Verified',
        'Signal CCTV Monitored',
        'Drivers Only',
      ],
      imageGradient: 'from-slate-900 via-slate-800 to-amber-950',
      zones: [
        {
          id: `${id}-z1`,
          label: `${neighborhood} — Roadside Curb Strip`,
          shortLabel: 'Curb A',
          rows,
          cols,
          aisleAfterRows: [0],
          entryLabel: 'Main Approach',
          exitLabel: 'Signal Exit',
          slots,
        },
      ],
    });

    set((s) => ({
      locations: [newGovtLoc, ...s.locations],
    }));

    get().pushToast({
      title: `Published Govt Zone: ${name}`,
      description: 'Rule enforced: Visible to Drivers only.',
      tone: 'success',
    });
  },

  toasts: [],
  pushToast: (toast) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    set((s) => ({ toasts: [...s.toasts, { ...toast, id }] }));
    setTimeout(() => {
      get().dismissToast(id);
    }, 4200);
  },
  dismissToast: (id) =>
    set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
}));
