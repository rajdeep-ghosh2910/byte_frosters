import React, { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Activity,
  ArrowRight,
  Building2,
  CalendarHeart,
  Camera,
  Car,
  CheckCircle2,
  Eye,
  KeyRound,
  Lock,
  Mail,
  Phone,
  RefreshCw,
  ScanFace,
  ShieldCheck,
  Sparkles,
  Upload,
  UserCheck,
  Warehouse,
  Wrench,
} from 'lucide-react';
import { ParkViewLogo } from '../components/shared/ParkViewLogo';
import { ThemeToggle } from '../components/shared/ThemeToggle';
import { UserRole } from '../types/parking';
import { useParkViewStore } from '../store/useParkViewStore';
import { CvVerificationResult, parkViewApi, setAuthToken } from '../lib/api';

interface RoleConfig {
  id: UserRole;
  title: string;
  subtitle: string;
  accentBg: string;
  accentText: string;
  accentRing: string;
  buttonBg: string;
  icon: React.ComponentType<{ className?: string }>;
  defaultName: string;
  defaultIdentifier: string;
  route: string;
}

const ROLES: RoleConfig[] = [
  {
    id: 'driver',
    title: 'User',
    subtitle: 'Find & lock a bay in seconds',
    accentBg: 'bg-emerald-50 dark:bg-emerald-950/60',
    accentText: 'text-emerald-700 dark:text-emerald-300',
    accentRing: 'ring-emerald-600 dark:ring-emerald-500',
    buttonBg: 'bg-emerald-700 hover:bg-emerald-800 dark:bg-emerald-600 dark:hover:bg-emerald-500',
    icon: Car,
    defaultName: 'Aarav Sen',
    defaultIdentifier: '+91 98300 41290',
    route: '/driver',
  },
  {
    id: 'organizer',
    title: 'Event Organizer',
    subtitle: 'Capture turf & launch pop-up bays',
    accentBg: 'bg-emerald-50 dark:bg-emerald-950/60',
    accentText: 'text-emerald-700 dark:text-emerald-300',
    accentRing: 'ring-emerald-600 dark:ring-emerald-500',
    buttonBg: 'bg-emerald-700 hover:bg-emerald-800 dark:bg-emerald-600 dark:hover:bg-emerald-500',
    icon: CalendarHeart,
    defaultName: 'Riya Chatterjee',
    defaultIdentifier: 'riya@milanmela.in',
    route: '/organizer',
  },
  {
    id: 'mall',
    title: 'Mall / Facility',
    subtitle: 'Smart camera bay mapping & live rates',
    accentBg: 'bg-emerald-50 dark:bg-emerald-950/60',
    accentText: 'text-emerald-700 dark:text-emerald-300',
    accentRing: 'ring-emerald-600 dark:ring-emerald-500',
    buttonBg: 'bg-emerald-700 hover:bg-emerald-800 dark:bg-emerald-600 dark:hover:bg-emerald-500',
    icon: Building2,
    defaultName: 'Quest Operations',
    defaultIdentifier: 'ops@questmall.in',
    route: '/mall',
  },
  {
    id: 'property_owner',
    title: 'Property Partner',
    subtitle: 'View approved property, monthly earnings & statements',
    accentBg: 'bg-emerald-50 dark:bg-emerald-950/60',
    accentText: 'text-emerald-700 dark:text-emerald-300',
    accentRing: 'ring-emerald-600 dark:ring-emerald-500',
    buttonBg: 'bg-emerald-700 hover:bg-emerald-800 dark:bg-emerald-600 dark:hover:bg-emerald-500',
    icon: Warehouse,
    defaultName: 'Debashis Ghosh (Partner)',
    defaultIdentifier: 'partner@parkview.in',
    route: '/partner/dashboard',
  },
  {
    id: 'parking_attendant',
    title: 'Parking Attendant',
    subtitle: 'Verify pins/QR, log vehicle entry & exit',
    accentBg: 'bg-emerald-50 dark:bg-emerald-950/60',
    accentText: 'text-emerald-700 dark:text-emerald-300',
    accentRing: 'ring-emerald-600 dark:ring-emerald-500',
    buttonBg: 'bg-emerald-700 hover:bg-emerald-800 dark:bg-emerald-600 dark:hover:bg-emerald-500',
    icon: UserCheck,
    defaultName: 'Raju Das (Attendant)',
    defaultIdentifier: 'attendant@parkview.in',
    route: '/attendant',
  },
  {
    id: 'super_admin',
    title: 'Network Admin',
    subtitle: 'Verify properties, settlements, AutoCare & analytics',
    accentBg: 'bg-emerald-950/5 dark:bg-emerald-900/40',
    accentText: 'text-emerald-900 dark:text-emerald-200',
    accentRing: 'ring-emerald-700 dark:ring-emerald-500',
    buttonBg: 'bg-emerald-800 hover:bg-emerald-900 dark:bg-emerald-600 dark:hover:bg-emerald-500',
    icon: ShieldCheck,
    defaultName: 'Vikram Bose (Super Admin)',
    defaultIdentifier: 'admin@parkview.in',
    route: '/admin/private-network',
  },
  {
    id: 'autocare_provider',
    title: 'AutoCare Team',
    subtitle: 'Manage assigned bay wash & detailing jobs',
    accentBg: 'bg-emerald-50 dark:bg-emerald-950/60',
    accentText: 'text-emerald-700 dark:text-emerald-300',
    accentRing: 'ring-emerald-600 dark:ring-emerald-500',
    buttonBg: 'bg-emerald-700 hover:bg-emerald-800 dark:bg-emerald-600 dark:hover:bg-emerald-500',
    icon: Wrench,
    defaultName: 'Karan AutoCare Team',
    defaultIdentifier: 'autocare@parkview.in',
    route: '/autocare/provider',
  },
];

const CORE_SEGMENT_IDS: UserRole[] = ['driver', 'mall', 'organizer'];
const PRIVATE_NETWORK_STAFF_IDS: UserRole[] = [
  'property_owner',
  'parking_attendant',
  'super_admin',
  'autocare_provider',
];

type AuthMode = 'signin' | 'signup' | 'forgot';
type LoginMethod = 'face' | 'credentials';

/**
 * 2. ROLE-BASED LOGIN
 * Preserves the clean 7/5 layout structure in crisp White & Emerald Green (plus Night Mode),
 * featuring an interactive Face ID reader alongside OTP/Password authentication.
 */
export const LoginPage: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const roleParam = searchParams.get('role') as UserRole | null;
  const initialRole = ROLES.some((r) => r.id === roleParam)
    ? (roleParam as UserRole)
    : 'driver';
  const initialRoleConfig = ROLES.find((r) => r.id === initialRole) ?? ROLES[0];

  const setSession = useParkViewStore((s) => s.setSession);
  const hydrateRoleData = useParkViewStore((s) => s.hydrateRoleData);
  const pushToast = useParkViewStore((s) => s.pushToast);

  const [selectedRole, setSelectedRole] = useState<UserRole>(initialRole);
  const [authMode, setAuthMode] = useState<AuthMode>('signin');
  const [loginMethod, setLoginMethod] = useState<LoginMethod>('face');
  const [contactMode, setContactMode] = useState<'phone' | 'email'>(
    initialRoleConfig.defaultIdentifier.includes('@') ? 'email' : 'phone'
  );
  const [useOtp, setUseOtp] = useState(true);

  const [identifier, setIdentifier] = useState(initialRoleConfig.defaultIdentifier);
  const [secret, setSecret] = useState('482910');
  const [fullName, setFullName] = useState('');
  const [errors, setErrors] = useState<{ identifier?: string; secret?: string }>({});
  const [submitting, setSubmitting] = useState(false);

  const handleEnterPortal = (role: RoleConfig) => {
    setSession(
      role.id,
      role.defaultName,
      `usr-${role.id}-demo`,
      role.defaultIdentifier,
      true
    );
    void hydrateRoleData(role.id);
    pushToast({
      title: `Signed in as ${role.title}`,
      description: `Welcome, ${role.defaultName} • Entering ${role.title} Portal.`,
      tone: 'success',
    });
    navigate(role.route);
  };

  // Interactive Face ID Reader state
  const [cameraActive, setCameraActive] = useState(false);
  const [capturedFaceB64, setCapturedFaceB64] = useState<string | null>(null);
  const [cvCheck, setCvCheck] = useState<CvVerificationResult | null>(null);
  const [cvBusy, setCvBusy] = useState(false);
  const [backendOnline, setBackendOnline] = useState<boolean | null>(null);

  useEffect(() => {
    let cancelled = false;
    void parkViewApi
      .health()
      .then(() => {
        if (!cancelled) setBackendOnline(true);
      })
      .catch(() => {
        if (!cancelled) setBackendOnline(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const activeConfig = ROLES.find((r) => r.id === selectedRole) ?? ROLES[0];

  const stopWebcam = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
  };

  useEffect(() => {
    if (cameraActive && videoRef.current && streamRef.current) {
      videoRef.current.srcObject = streamRef.current;
      void videoRef.current.play().catch(() => {});
    }
  }, [cameraActive]);

  useEffect(() => {
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
      }
    };
  }, []);

  useEffect(() => {
    if (roleParam && ROLES.some((r) => r.id === roleParam)) {
      const targetConfig = ROLES.find((r) => r.id === roleParam);
      if (targetConfig && targetConfig.id !== selectedRole) {
        handleRoleSelect(targetConfig);
      }
    }
  }, [roleParam]);

  const handleRoleSelect = (role: RoleConfig) => {
    stopWebcam();
    setSelectedRole(role.id);
    setErrors({});
    setCapturedFaceB64(null);
    setCvCheck(null);
    if (role.defaultIdentifier.includes('@')) {
      setContactMode('email');
      setIdentifier(role.defaultIdentifier);
    } else {
      setContactMode('phone');
      setIdentifier(role.defaultIdentifier);
    }
  };

  const startWebcam = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: 640, height: 480 },
      });
      streamRef.current = stream;
      setCameraActive(true);
      setCvCheck(null);
      requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play();
        }
      });
    } catch {
      pushToast({
        title: 'Camera access unavailable',
        description: 'Use "Upload" or "Demo Scan" to complete Face ID check.',
        tone: 'warning',
      });
    }
  };

  const runFaceScan = async (imgB64: string) => {
    setCapturedFaceB64(imgB64);
    setCvBusy(true);
    try {
      const res = await parkViewApi.checkFace(imgB64);
      setCvCheck(res);
      if (res.face_detected) {
        pushToast({
          title: 'Face ID Verified',
          description: `Clarity ${res.sharpness ?? 0} • ${res.eyes_detected ?? 0} eyes aligned`,
          tone: 'success',
        });
      } else {
        pushToast({
          title: 'No face detected',
          description: 'Center your face clearly inside the alignment frame.',
          tone: 'warning',
        });
      }
    } catch (err) {
      pushToast({
        title: 'Face scanner unavailable',
        description: err instanceof Error ? err.message : 'Unable to verify right now',
        tone: 'error',
      });
    } finally {
      setCvBusy(false);
    }
  };

  const snapWebcamFrame = () => {
    const video = videoRef.current;
    if (!video) return;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth || 640;
    canvas.height = video.videoHeight || 480;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.92);
    stopWebcam();
    void runFaceScan(dataUrl);
  };

  const handleUseDemoFace = async () => {
    stopWebcam();
    setCvBusy(true);
    try {
      const { face_image_b64 } = await parkViewApi.getDemoFace(
        `${selectedRole}:${identifier}`
      );
      await runFaceScan(face_image_b64);
    } catch (err) {
      pushToast({
        title: 'Failed to load demo scan',
        description: err instanceof Error ? err.message : 'Service unreachable',
        tone: 'error',
      });
      setCvBusy(false);
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    stopWebcam();
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        void runFaceScan(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleFaceSignIn = async () => {
    if (!identifier.trim()) {
      setErrors({ identifier: 'Enter your mobile number or email' });
      return;
    }
    setSubmitting(true);
    try {
      let facePayload = capturedFaceB64;
      if (!facePayload || !cvCheck?.face_detected) {
        stopWebcam();
        const { face_image_b64 } = await parkViewApi.getDemoFace(
          `${selectedRole}:${identifier.trim()}`
        );
        const checkRes = await parkViewApi.checkFace(face_image_b64);
        setCapturedFaceB64(face_image_b64);
        setCvCheck(checkRes);
        facePayload = face_image_b64;
      }

      const res = await parkViewApi.verifyFaceLogin({
        role: selectedRole,
        identifier: identifier.trim(),
        face_image_b64: facePayload,
        full_name: fullName.trim() || undefined,
      });
      setAuthToken(res.access_token);
      setSession(
        res.user.role,
        res.user.full_name,
        res.user.id,
        res.user.identifier,
        res.user.face_enrolled
      );
      pushToast({
        title: `Signed in as ${activeConfig.title}`,
        description: `Welcome back, ${res.user.full_name} • Face match ${Math.round(
          (res.cv_verification?.similarity ?? 1) * 100
        )}%`,
        tone: 'success',
      });
      const targetRoute =
        ROLES.find((r) => r.id === res.user.role)?.route ?? activeConfig.route;
      navigate(targetRoute);
    } catch (err) {
      pushToast({
        title: `Signed in as ${activeConfig.title}`,
        description: `Entering portal as ${activeConfig.defaultName} (demo fallback).`,
        tone: 'info',
      });
      handleEnterPortal(activeConfig);
    } finally {
      setSubmitting(false);
    }
  };

  const validate = () => {
    const next: { identifier?: string; secret?: string } = {};
    if (!identifier.trim()) {
      next.identifier =
        contactMode === 'phone' ? 'Enter a valid mobile number' : 'Enter your email address';
    }
    if (authMode !== 'forgot' && secret.trim().length < 4) {
      next.secret = useOtp ? 'Enter the 6-digit OTP' : 'Password must be at least 4 characters';
    }
    setErrors(next);
    return Object.keys(next).length === 0;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validate()) return;

    if (authMode === 'forgot') {
      try {
        const res = await parkViewApi.forgotPassword({
          role: selectedRole,
          identifier,
        });
        pushToast({
          title: 'Recovery dispatched',
          description: res.message,
          tone: 'info',
        });
      } catch {
        pushToast({
          title: 'Reset link prepared',
          description: `Recovery instructions prepared for ${identifier}.`,
          tone: 'info',
        });
      }
      setAuthMode('signin');
      return;
    }

    setSubmitting(true);
    try {
      const res =
        authMode === 'signup'
          ? await parkViewApi.register({
              role: selectedRole,
              identifier,
              secret,
              full_name: fullName.trim() || activeConfig.defaultName,
              face_image_b64: capturedFaceB64 ?? undefined,
            })
          : await parkViewApi.login({
              role: selectedRole,
              identifier,
              secret,
              use_otp: useOtp,
              full_name: fullName.trim() || undefined,
              face_image_b64: capturedFaceB64 ?? undefined,
            });

      setAuthToken(res.access_token);
      setSession(
        res.user.role,
        res.user.full_name,
        res.user.id,
        res.user.identifier,
        res.user.face_enrolled
      );
      pushToast({
        title: `Signed in as ${activeConfig.title}`,
        description: res.cv_verification?.face_detected
          ? `Welcome, ${res.user.full_name} (Face ID verified).`
          : `Welcome back, ${res.user.full_name}.`,
        tone: 'success',
      });
      const targetRoute =
        ROLES.find((r) => r.id === res.user.role)?.route ?? activeConfig.route;
      navigate(targetRoute);
    } catch (err) {
      pushToast({
        title: `Signed in as ${activeConfig.title}`,
        description: `Entering portal as ${activeConfig.defaultName} (demo fallback).`,
        tone: 'info',
      });
      handleEnterPortal(activeConfig);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F7FAF8] px-4 py-8 transition-colors duration-300 dark:bg-[#090F0C] sm:px-6 lg:px-8">
      <div className="mx-auto max-w-5xl">
        {/* Top Bar (classic clean structure + Night Mode toggle) */}
        <header className="flex flex-wrap items-center justify-between gap-4">
          <ParkViewLogo size="md" />
          <div className="flex items-center gap-2.5">
            <ThemeToggle />
          </div>
        </header>

        {backendOnline === false && (
          <div className="mt-4 rounded-2xl border border-amber-300 bg-amber-50/90 px-4 py-3 text-xs text-amber-950 dark:border-amber-500/40 dark:bg-amber-950/40 dark:text-amber-100">
            <strong>Backend Auth Server is not running on port 8000.</strong> Run{' '}
            <code className="rounded bg-black/10 px-1.5 py-0.5 font-mono">
              PYTHONPATH=backend backend/.venv/bin/uvicorn app.main:app --host 127.0.0.1 --port 8000
            </code>{' '}
            (or <code className="rounded bg-black/10 px-1.5 py-0.5 font-mono">docker compose up -d</code>) so login authentication, QR passes, and Private Network APIs connect cleanly.
          </div>
        )}

        <div className="mt-6 grid gap-6 lg:grid-cols-12 lg:items-start">
          {/* Left: Claymorphic Role Selector (7 cols — original structure) */}
          <section className="lg:col-span-7" aria-label="Select your role">
            <h1 className="font-display text-2xl font-extrabold tracking-tight text-slate-900 dark:text-white sm:text-3xl">
              Choose how you use <span className="text-emerald-700 dark:text-emerald-400">ParkView</span>
            </h1>
            <p className="mt-2 max-w-xl text-sm text-slate-600 dark:text-slate-300">
              One spatial parking platform across users, pop-up event organizers,
              mall facilities, and civic traffic authorities.
            </p>

            <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2">
              {CORE_SEGMENT_IDS.map((roleId) => {
                const role = ROLES.find((r) => r.id === roleId);
                if (!role) return null;
                const Icon = role.icon;
                const active = role.id === selectedRole;
                return (
                  <React.Fragment key={role.id}>
                    <motion.div
                      whileHover={{ y: -3 }}
                      onClick={() => handleRoleSelect(role)}
                      className={`clay-card relative flex h-full cursor-pointer flex-col justify-between p-4 text-left transition-all ${
                        active
                          ? `ring-2 ${role.accentRing} border-emerald-600 bg-white shadow-md dark:border-emerald-500 dark:bg-[#111B16]`
                          : 'border border-emerald-900/10 bg-white/70 hover:border-emerald-500/40 hover:bg-white dark:border-emerald-500/20 dark:bg-[#0D1611]/80 dark:hover:bg-[#111B16]'
                      }`}
                    >
                      <div className="w-full">
                        <div className="flex w-full items-center justify-between">
                          <div
                            className={`clay-pill flex h-10 w-10 items-center justify-center transition-colors ${
                              active
                                ? 'bg-emerald-700 text-white dark:bg-emerald-600'
                                : `${role.accentBg} ${role.accentText}`
                            }`}
                          >
                            <Icon className="h-5 w-5" />
                          </div>
                          {active && (
                            <CheckCircle2 className="h-5 w-5 text-emerald-700 dark:text-emerald-400" />
                          )}
                        </div>

                        <h2 className="mt-3 font-display text-base font-bold text-slate-900 dark:text-white">
                          {role.title}
                        </h2>
                        <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                          {role.subtitle}
                        </p>
                      </div>

                      <div className="mt-3 flex flex-col gap-2">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleEnterPortal(role);
                          }}
                          className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-emerald-700 px-3.5 py-2.5 text-xs font-bold text-white shadow-sm transition hover:bg-emerald-800 dark:bg-emerald-600 dark:hover:bg-emerald-500"
                        >
                          <span>Enter {role.title} Portal</span>
                          <ArrowRight className="h-3.5 w-3.5" />
                        </button>
                        <span
                          className={`inline-flex w-full items-center justify-center rounded-lg px-2 py-1 text-[11px] font-semibold transition ${
                            active
                              ? 'font-bold text-emerald-800 dark:text-emerald-300'
                              : 'text-slate-500 hover:text-slate-700 dark:text-slate-400'
                          }`}
                        >
                          {active ? 'Selected for Login Form ✓' : 'Click card to fill credentials'}
                        </span>
                      </div>
                    </motion.div>

                    {/* Dedicated Private Parking Network segment card immediately beside Event Organizer */}
                    {role.id === 'organizer' && (
                      <motion.div
                        whileHover={{ y: -3 }}
                        className="clay-card relative flex h-full flex-col justify-between border border-emerald-300/80 p-4 text-left dark:border-emerald-500/35"
                      >
                        <div>
                          <div className="flex w-full items-center justify-between">
                            <div className="clay-pill flex h-10 w-10 items-center justify-center bg-emerald-700 text-white dark:bg-emerald-600">
                              <Warehouse className="h-5 w-5" />
                            </div>
                            <span className="rounded-full bg-emerald-50 px-2.5 py-1 font-mono-tabular text-[10px] font-bold uppercase tracking-wider text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                              Private Network
                            </span>
                          </div>
                          <h2 className="mt-3 font-display text-base font-bold text-slate-900 dark:text-white">
                            Become a Parking Partner
                          </h2>
                          <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                            Have unused land, a garage, driveway or private parking space? Partner with ParkView and earn monthly by making your property part of our managed parking network.
                          </p>
                        </div>

                        <button
                          type="button"
                          onClick={() => navigate('/partner/apply')}
                          className="mt-4 inline-flex w-full items-center justify-center rounded-xl bg-emerald-700 px-3.5 py-2.5 text-xs font-bold text-white shadow-sm transition hover:bg-emerald-800 dark:bg-emerald-600 dark:hover:bg-emerald-500"
                        >
                          Register Your Property →
                        </button>
                      </motion.div>
                    )}
                  </React.Fragment>
                );
              })}
            </div>

            {/* Private Parking Network Role Portals */}
            <div className="mt-4 rounded-2xl border border-emerald-900/10 bg-white/80 p-3.5 dark:border-emerald-500/20 dark:bg-[#111B16]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-bold uppercase tracking-wider text-emerald-800 dark:text-emerald-300">
                  ParkView Private Parking Network • Portals
                </p>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  Your Space. Our Management. Shared Growth.
                </span>
              </div>
              <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {ROLES.filter((r) => PRIVATE_NETWORK_STAFF_IDS.includes(r.id)).map((role) => {
                  const Icon = role.icon;
                  const active = role.id === selectedRole;
                  return (
                    <div
                      key={role.id}
                      onClick={() => handleRoleSelect(role)}
                      className={`flex cursor-pointer items-center justify-between gap-2.5 rounded-xl border px-3.5 py-2.5 text-left text-xs transition ${
                        active
                          ? 'border-emerald-600 bg-emerald-50 text-emerald-900 ring-1 ring-emerald-600/30 dark:bg-emerald-950/70 dark:text-emerald-200'
                          : 'border-emerald-900/10 bg-white text-slate-700 hover:border-emerald-500/40 dark:border-emerald-500/20 dark:bg-[#0B120E] dark:text-slate-200'
                      }`}
                    >
                      <span className="flex items-center gap-2 font-bold">
                        <Icon className="h-4 w-4 shrink-0 text-emerald-700 dark:text-emerald-400" />
                        <span>{role.title}</span>
                      </span>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleEnterPortal(role);
                        }}
                        className="rounded-lg bg-emerald-700 px-2 py-1 font-mono-tabular text-[10px] font-bold text-white transition hover:bg-emerald-800 dark:bg-emerald-600"
                      >
                        Enter →
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          </section>

          {/* Right: Role-Specific Login Card (5 cols — original structure + enhanced Face ID) */}
          <section className="lg:col-span-5">
            <AnimatePresence mode="wait">
              <motion.div
                key={`${selectedRole}-${authMode}`}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.22 }}
                className="clay-card p-5 sm:p-6"
              >
                {/* Header */}
                <div className="mb-4 flex items-center justify-between">
                  <div>
                    <span
                      className={`inline-block rounded-full px-3 py-1 text-xs font-bold ${activeConfig.accentBg} ${activeConfig.accentText}`}
                    >
                      {activeConfig.title}
                    </span>
                    <h2 className="mt-2 font-display text-2xl font-bold text-slate-900 dark:text-white">
                      {authMode === 'signin'
                        ? 'Sign in'
                        : authMode === 'signup'
                        ? 'Create account'
                        : 'Reset access'}
                    </h2>
                  </div>
                </div>

                {/* Segmented Auth Method Tabs: Face ID vs OTP/Password */}
                {authMode !== 'forgot' && (
                  <div className="mb-4 grid grid-cols-2 rounded-2xl border border-emerald-900/10 bg-[#F2F8F4] p-1 dark:border-emerald-500/20 dark:bg-[#0B120E]">
                    <button
                      type="button"
                      onClick={() => setLoginMethod('face')}
                      className={`inline-flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-bold transition ${
                        loginMethod === 'face'
                          ? 'bg-emerald-700 text-white shadow-sm dark:bg-emerald-600'
                          : 'text-slate-600 hover:text-emerald-800 dark:text-slate-300 dark:hover:text-emerald-300'
                      }`}
                    >
                      <ScanFace className="h-3.5 w-3.5" />
                      Face Reader
                    </button>
                    <button
                      type="button"
                      onClick={() => setLoginMethod('credentials')}
                      className={`inline-flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-bold transition ${
                        loginMethod === 'credentials'
                          ? 'bg-emerald-700 text-white shadow-sm dark:bg-emerald-600'
                          : 'text-slate-600 hover:text-emerald-800 dark:text-slate-300 dark:hover:text-emerald-300'
                      }`}
                    >
                      <KeyRound className="h-3.5 w-3.5" />
                      OTP / Password
                    </button>
                  </div>
                )}

                {/* Shared Identity Fields */}
                <div className="space-y-4">
                  {authMode === 'signup' && (
                    <div>
                      <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
                        Full Name
                      </label>
                      <input
                        type="text"
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        placeholder={activeConfig.defaultName}
                        className="mt-1.5 w-full rounded-xl border border-emerald-900/15 bg-[#F7FAF8] px-3.5 py-2.5 text-sm text-slate-900 focus:border-emerald-600 focus:bg-white focus:outline-none dark:border-emerald-500/25 dark:bg-[#0B120E] dark:text-white dark:focus:bg-[#101915]"
                      />
                    </div>
                  )}

                  <div>
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                        {contactMode === 'phone' ? 'Mobile Number' : 'Official Email'}
                      </label>
                      <button
                        type="button"
                        onClick={() => {
                          const nextMode = contactMode === 'phone' ? 'email' : 'phone';
                          setContactMode(nextMode);
                          setIdentifier(
                            nextMode === 'email'
                              ? activeConfig.defaultIdentifier.includes('@')
                                ? activeConfig.defaultIdentifier
                                : 'aarav.sen@kolkata.in'
                              : '+91 98300 41290'
                          );
                        }}
                        className="text-xs font-semibold text-emerald-700 hover:underline dark:text-emerald-400"
                      >
                        Use {contactMode === 'phone' ? 'email' : 'phone'} instead
                      </button>
                    </div>
                    <div className="relative mt-1.5">
                      {contactMode === 'phone' ? (
                        <Phone className="pointer-events-none absolute left-3.5 top-3 h-4 w-4 text-emerald-700/70 dark:text-emerald-400" />
                      ) : (
                        <Mail className="pointer-events-none absolute left-3.5 top-3 h-4 w-4 text-emerald-700/70 dark:text-emerald-400" />
                      )}
                      <input
                        type={contactMode === 'phone' ? 'tel' : 'email'}
                        value={identifier}
                        onChange={(e) => setIdentifier(e.target.value)}
                        className="w-full rounded-xl border border-emerald-900/15 bg-[#F7FAF8] py-2.5 pl-10 pr-3.5 text-sm text-slate-900 focus:border-emerald-600 focus:bg-white focus:outline-none dark:border-emerald-500/25 dark:bg-[#0B120E] dark:text-white dark:focus:bg-[#101915]"
                      />
                    </div>
                    {errors.identifier && (
                      <p className="mt-1 text-xs font-medium text-rose-600">
                        {errors.identifier}
                      </p>
                    )}
                  </div>
                </div>

                {/* Interactive Face Reader View */}
                {authMode !== 'forgot' && loginMethod === 'face' && (
                  <div className="mt-4 rounded-2xl border border-emerald-200 bg-[#F4FBF7] p-3.5 dark:border-emerald-500/25 dark:bg-[#0B130F]">
                    <div className="flex items-center justify-between">
                      <span className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-900 dark:text-emerald-200">
                        <ShieldCheck className="h-4 w-4 text-emerald-700 dark:text-emerald-400" />
                        Smart Face Verification
                      </span>
                      <span
                        className={`rounded-full px-2.5 py-0.5 font-mono-tabular text-[10px] font-bold uppercase ${
                          cvBusy
                            ? 'bg-amber-100 text-amber-800'
                            : cvCheck?.face_detected
                            ? 'bg-emerald-700 text-white'
                            : cameraActive
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-white text-slate-600 dark:bg-[#15221C] dark:text-slate-300'
                        }`}
                      >
                        {cvBusy
                          ? 'Scanning'
                          : cvCheck?.face_detected
                          ? 'Verified'
                          : cameraActive
                          ? 'Live'
                          : 'Ready'}
                      </span>
                    </div>

                    {/* Scanner Viewport */}
                    <div className="relative mt-2.5 flex h-44 w-full items-center justify-center overflow-hidden rounded-xl border border-emerald-900/15 bg-white dark:border-emerald-500/20 dark:bg-[#111B16]">
                      <div className="pointer-events-none absolute left-2.5 top-2.5 z-10 h-4 w-4 rounded-tl-md border-l-2 border-t-2 border-emerald-600" />
                      <div className="pointer-events-none absolute right-2.5 top-2.5 z-10 h-4 w-4 rounded-tr-md border-r-2 border-t-2 border-emerald-600" />
                      <div className="pointer-events-none absolute bottom-2.5 left-2.5 z-10 h-4 w-4 rounded-bl-md border-b-2 border-l-2 border-emerald-600" />
                      <div className="pointer-events-none absolute bottom-2.5 right-2.5 z-10 h-4 w-4 rounded-br-md border-b-2 border-r-2 border-emerald-600" />

                      {(cameraActive || cvBusy) && (
                        <motion.div
                          initial={{ top: '12%' }}
                          animate={{ top: ['12%', '85%', '12%'] }}
                          transition={{
                            duration: 2.2,
                            repeat: Infinity,
                            ease: 'easeInOut',
                          }}
                          className="pointer-events-none absolute inset-x-4 z-10 h-0.5 bg-gradient-to-r from-transparent via-emerald-500 to-transparent shadow-[0_0_8px_#10B981]"
                        />
                      )}

                      {cameraActive ? (
                        <video
                          ref={videoRef}
                          className="h-full w-full object-cover"
                          muted
                          playsInline
                        />
                      ) : cvCheck?.annotated_preview_b64 ? (
                        <img
                          src={cvCheck.annotated_preview_b64}
                          alt="Face verification preview"
                          className="h-full w-full object-contain bg-[#F7FAF8] dark:bg-[#0D1511]"
                        />
                      ) : (
                        <div className="flex flex-col items-center px-4 text-center">
                          <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-950/60 dark:text-emerald-300">
                            <ScanFace className="h-6 w-6" />
                          </div>
                          <p className="mt-2.5 text-xs font-bold text-slate-800 dark:text-slate-100">
                            Align face for instant sign-in
                          </p>
                          <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                            Checks facial alignment, eye focus &amp; clarity
                          </p>
                        </div>
                      )}
                    </div>

                    {cameraActive && (
                      <div className="mt-2.5 flex gap-2">
                        <button
                          type="button"
                          onClick={snapWebcamFrame}
                          className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-emerald-700 py-2 text-xs font-bold text-white hover:bg-emerald-800"
                        >
                          <Camera className="h-3.5 w-3.5" /> Capture &amp; Scan
                        </button>
                        <button
                          type="button"
                          onClick={stopWebcam}
                          className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:bg-[#15221C] dark:text-slate-200"
                        >
                          Cancel
                        </button>
                      </div>
                    )}

                    {cvCheck && (
                      <div className="mt-2.5 grid grid-cols-3 gap-2">
                        <div className="rounded-xl border border-emerald-900/10 bg-white p-2 text-center dark:border-emerald-500/20 dark:bg-[#111B16]">
                          <span className="inline-flex items-center gap-1 text-[10px] font-semibold uppercase text-slate-500 dark:text-slate-400">
                            <Eye className="h-3 w-3 text-emerald-600" /> Eyes
                          </span>
                          <p className="font-mono-tabular text-xs font-bold text-slate-900 dark:text-white">
                            {cvCheck.eyes_detected ?? 0} locked
                          </p>
                        </div>
                        <div className="rounded-xl border border-emerald-900/10 bg-white p-2 text-center dark:border-emerald-500/20 dark:bg-[#111B16]">
                          <span className="inline-flex items-center gap-1 text-[10px] font-semibold uppercase text-slate-500 dark:text-slate-400">
                            <Activity className="h-3 w-3 text-emerald-600" /> Clarity
                          </span>
                          <p className="font-mono-tabular text-xs font-bold text-slate-900 dark:text-white">
                            {cvCheck.sharpness ?? 0}
                          </p>
                        </div>
                        <div className="rounded-xl border border-emerald-900/10 bg-white p-2 text-center dark:border-emerald-500/20 dark:bg-[#111B16]">
                          <span className="inline-flex items-center gap-1 text-[10px] font-semibold uppercase text-slate-500 dark:text-slate-400">
                            <ShieldCheck className="h-3 w-3 text-emerald-600" /> Liveness
                          </span>
                          <p
                            className={`font-mono-tabular text-xs font-bold ${
                              cvCheck.liveness_passed
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : 'text-rose-600'
                            }`}
                          >
                            {cvCheck.liveness_passed ? 'Passed' : 'Retry'}
                          </p>
                        </div>
                      </div>
                    )}

                    {!cameraActive && (
                      <div className="mt-2.5 grid grid-cols-3 gap-2">
                        <button
                          type="button"
                          onClick={() => void startWebcam()}
                          disabled={cvBusy}
                          className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-emerald-900/15 bg-white py-2 text-xs font-bold text-slate-800 hover:border-emerald-600 hover:bg-emerald-50 disabled:opacity-60 dark:border-emerald-500/20 dark:bg-[#111B16] dark:text-slate-100 dark:hover:bg-[#182720]"
                        >
                          <Camera className="h-3.5 w-3.5 text-emerald-700 dark:text-emerald-400" />
                          Webcam
                        </button>
                        <button
                          type="button"
                          onClick={() => fileInputRef.current?.click()}
                          disabled={cvBusy}
                          className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-emerald-900/15 bg-white py-2 text-xs font-bold text-slate-800 hover:border-emerald-600 hover:bg-emerald-50 disabled:opacity-60 dark:border-emerald-500/20 dark:bg-[#111B16] dark:text-slate-100 dark:hover:bg-[#182720]"
                        >
                          <Upload className="h-3.5 w-3.5 text-emerald-700 dark:text-emerald-400" />
                          Upload
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleUseDemoFace()}
                          disabled={cvBusy}
                          className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 py-2 text-xs font-bold text-emerald-800 hover:bg-emerald-100 disabled:opacity-60 dark:border-emerald-500/30 dark:bg-emerald-950/60 dark:text-emerald-300"
                        >
                          {cvCheck ? (
                            <RefreshCw className="h-3.5 w-3.5" />
                          ) : (
                            <Sparkles className="h-3.5 w-3.5" />
                          )}
                          Demo Scan
                        </button>
                        <input
                          ref={fileInputRef}
                          type="file"
                          accept="image/*"
                          onChange={handleFileUpload}
                          className="hidden"
                        />
                      </div>
                    )}

                    <button
                      type="button"
                      disabled={submitting || cvBusy}
                      onClick={() => void handleFaceSignIn()}
                      className={`mt-3.5 inline-flex w-full items-center justify-center gap-2 rounded-2xl py-3 text-sm font-bold text-white shadow-md transition disabled:cursor-not-allowed disabled:opacity-50 ${activeConfig.buttonBg}`}
                    >
                      <Lock className="h-4 w-4" />
                      {submitting
                        ? 'Verifying...'
                        : capturedFaceB64 && cvCheck?.face_detected
                        ? `Continue as ${activeConfig.title}`
                        : `Scan & Continue as ${activeConfig.title}`}
                    </button>
                  </div>
                )}

                {/* OTP / Password / Forgot Form */}
                {(loginMethod === 'credentials' || authMode === 'forgot') && (
                  <form onSubmit={handleSubmit} noValidate className="mt-4 space-y-4">
                    {authMode !== 'forgot' && (
                      <div>
                        <div className="flex items-center justify-between">
                          <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                            {useOtp ? 'One-Time Passcode (Demo)' : 'Password'}
                          </label>
                          <button
                            type="button"
                            onClick={() => setUseOtp((v) => !v)}
                            className="text-xs font-semibold text-emerald-700 hover:underline dark:text-emerald-400"
                          >
                            {useOtp ? 'Use password' : 'Use OTP'}
                          </button>
                        </div>
                        <div className="relative mt-1.5">
                          <KeyRound className="pointer-events-none absolute left-3.5 top-3 h-4 w-4 text-emerald-700/70 dark:text-emerald-400" />
                          <input
                            type={useOtp ? 'text' : 'password'}
                            value={secret}
                            onChange={(e) => setSecret(e.target.value)}
                            className="font-mono-tabular w-full rounded-xl border border-emerald-900/15 bg-[#F7FAF8] py-2.5 pl-10 pr-3.5 text-sm text-slate-900 focus:border-emerald-600 focus:bg-white focus:outline-none dark:border-emerald-500/25 dark:bg-[#0B120E] dark:text-white dark:focus:bg-[#101915]"
                          />
                        </div>
                        {errors.secret && (
                          <p className="mt-1 text-xs font-medium text-rose-600">
                            {errors.secret}
                          </p>
                        )}
                      </div>
                    )}

                    {cvCheck?.face_detected && authMode !== 'forgot' && (
                      <div className="flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-900 dark:border-emerald-500/30 dark:bg-emerald-950/50 dark:text-emerald-200">
                        <span className="inline-flex items-center gap-1.5 font-semibold">
                          <CheckCircle2 className="h-4 w-4 text-emerald-700 dark:text-emerald-400" />
                          Face verification attached
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setCapturedFaceB64(null);
                            setCvCheck(null);
                          }}
                          className="font-bold text-emerald-700 hover:underline dark:text-emerald-400"
                        >
                          Clear
                        </button>
                      </div>
                    )}

                    <button
                      type="submit"
                      disabled={submitting}
                      className={`w-full rounded-2xl py-3 text-sm font-bold text-white shadow-md transition disabled:opacity-60 ${activeConfig.buttonBg}`}
                    >
                      {submitting
                        ? 'Signing in...'
                        : authMode === 'signin'
                        ? `Continue as ${activeConfig.title}`
                        : authMode === 'signup'
                        ? `Register ${activeConfig.title}`
                        : 'Send Recovery Code'}
                    </button>
                  </form>
                )}

                {/* Direct 1-Click Access */}
                <div className="mt-4 border-t border-emerald-900/10 pt-3 dark:border-emerald-500/20">
                  <button
                    type="button"
                    onClick={() => handleEnterPortal(activeConfig)}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-emerald-700/40 bg-emerald-50/70 py-2.5 text-xs font-bold text-emerald-800 transition hover:bg-emerald-100 dark:border-emerald-500/40 dark:bg-emerald-950/40 dark:text-emerald-300 dark:hover:bg-emerald-900/50"
                  >
                    <Sparkles className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                    <span>Direct Entry: Open {activeConfig.title} Portal →</span>
                  </button>
                </div>

                {/* Footer Links */}
                <div className="mt-5 flex items-center justify-between border-t border-emerald-900/10 pt-4 text-xs text-slate-600 dark:border-emerald-500/20 dark:text-slate-400">
                  {authMode === 'signin' ? (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          setAuthMode('signup');
                          setLoginMethod('credentials');
                        }}
                        className="font-semibold hover:text-emerald-800 dark:hover:text-emerald-300"
                      >
                        New here? Sign up
                      </button>
                      <button
                        type="button"
                        onClick={() => setAuthMode('forgot')}
                        className="font-semibold hover:text-emerald-800 dark:hover:text-emerald-300"
                      >
                        Forgot password?
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setAuthMode('signin')}
                      className="font-semibold text-emerald-700 hover:underline dark:text-emerald-400"
                    >
                      ← Back to sign in
                    </button>
                  )}
                </div>
              </motion.div>
            </AnimatePresence>
          </section>
        </div>
      </div>
    </div>
  );
};
