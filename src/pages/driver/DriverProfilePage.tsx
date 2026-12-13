import React, { useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Car, LogOut, ScanFace, ShieldCheck, Sparkles, Upload } from 'lucide-react';
import { DriverShell } from '../../components/shared/BottomNav';
import { useParkViewStore } from '../../store/useParkViewStore';
import { getAuthToken, parkViewApi } from '../../lib/api';

export const DriverProfilePage: React.FC = () => {
  const navigate = useNavigate();
  const userName = useParkViewStore((s) => s.userName);
  const userIdentifier = useParkViewStore((s) => s.userIdentifier);
  const faceEnrolled = useParkViewStore((s) => s.faceEnrolled);
  const setFaceEnrolled = useParkViewStore((s) => s.setFaceEnrolled);
  const pushToast = useParkViewStore((s) => s.pushToast);
  const logout = useParkViewStore((s) => s.logout);

  const [enrolling, setEnrolling] = useState(false);
  const [previewB64, setPreviewB64] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const enrollImage = async (b64: string) => {
    if (!getAuthToken()) {
      pushToast({
        title: 'Sign in required',
        description: 'Sign in first to save your Face ID profile.',
        tone: 'warning',
      });
      return;
    }
    setEnrolling(true);
    try {
      const res = await parkViewApi.enrollFace(b64);
      setFaceEnrolled(res.user.face_enrolled);
      setPreviewB64(res.cv_verification.annotated_preview_b64 ?? null);
      pushToast({
        title: 'Face ID Enrolled',
        description: `Saved biometric profile for ${res.user.full_name}.`,
        tone: 'success',
      });
    } catch (err) {
      pushToast({
        title: 'Enrollment failed',
        description: err instanceof Error ? err.message : 'No face detected',
        tone: 'error',
      });
    } finally {
      setEnrolling(false);
    }
  };

  return (
    <DriverShell>
      <div className="mx-auto max-w-3xl px-4 py-6 sm:px-6">
        <h1 className="font-display text-2xl font-extrabold text-slate-900 sm:text-3xl">
          User Profile
        </h1>

        <div className="mt-6 rounded-3xl border border-emerald-900/10 bg-white p-6 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="font-display text-xl font-bold text-slate-900">
                {userName}
              </h2>
              <p className="text-xs text-slate-600">
                {userIdentifier} • Kolkata, WB
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-bold text-emerald-800">
                <ShieldCheck className="h-4 w-4 text-emerald-700" /> Verified User
              </span>
              {faceEnrolled && (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-700 px-3 py-1 text-xs font-bold text-white">
                  <ScanFace className="h-4 w-4" /> Face Enrolled
                </span>
              )}
            </div>
          </div>

          {/* Biometric Face ID Enrollment */}
          <div className="mt-6 rounded-2xl border border-emerald-200 bg-[#F4FBF7] p-4 dark:border-emerald-500/25 dark:bg-[#0B130F]">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-900 dark:text-emerald-200">
                  <ScanFace className="h-4 w-4 text-emerald-700 dark:text-emerald-400" />
                  Biometric Face ID Profile
                </p>
                <p className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-400">
                  {faceEnrolled
                    ? 'Your Face ID profile is saved for 1-click sign-in.'
                    : 'Enroll a frontal face photo for instant biometric login.'}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={enrolling}
                  onClick={() => fileRef.current?.click()}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-900/15 bg-white px-3 py-1.5 text-xs font-bold text-slate-800 hover:border-emerald-600 hover:bg-emerald-50 disabled:opacity-60"
                >
                  <Upload className="h-3.5 w-3.5 text-emerald-700" />
                  Upload Face
                </button>
                <button
                  type="button"
                  disabled={enrolling}
                  onClick={async () => {
                    const { face_image_b64 } = await parkViewApi.getDemoFace(
                      `driver:${userIdentifier}`
                    );
                    await enrollImage(face_image_b64);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-800 disabled:opacity-60"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  {enrolling ? 'Enrolling...' : 'Enroll Demo Face'}
                </button>
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    const reader = new FileReader();
                    reader.onload = () => {
                      if (typeof reader.result === 'string') {
                        void enrollImage(reader.result);
                      }
                    };
                    reader.readAsDataURL(file);
                  }}
                />
              </div>
            </div>
            {previewB64 && (
              <img
                src={previewB64}
                alt="Enrolled Face ID preview"
                className="mt-3 h-20 w-20 rounded-xl border border-emerald-300 object-cover"
              />
            )}
          </div>

          <div className="mt-6 border-t border-emerald-900/10 pt-5">
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Saved Vehicles
            </p>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <div className="flex items-center gap-3 rounded-2xl border border-emerald-900/10 bg-[#F7FAF8] p-4">
                <Car className="h-5 w-5 text-emerald-700" />
                <div>
                  <p className="font-mono-tabular text-sm font-bold text-slate-900">
                    WB 02 AN 4821
                  </p>
                  <p className="text-xs text-slate-600">Hyundai Creta • Primary</p>
                </div>
              </div>
              <div className="flex items-center gap-3 rounded-2xl border border-emerald-900/10 bg-[#F7FAF8] p-4">
                <Car className="h-5 w-5 text-slate-500" />
                <div>
                  <p className="font-mono-tabular text-sm font-bold text-slate-900">
                    WB 06 K 1904
                  </p>
                  <p className="text-xs text-slate-600">Tata Nexon EV</p>
                </div>
              </div>
            </div>
          </div>

          <div className="mt-6 flex flex-wrap items-center justify-end gap-4 border-t border-emerald-900/10 pt-5">
            <button
              type="button"
              onClick={() => {
                logout();
                navigate('/login');
              }}
              className="inline-flex items-center gap-2 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-bold text-rose-700 hover:bg-rose-100"
            >
              <LogOut className="h-4 w-4" /> Sign Out
            </button>
          </div>
        </div>
      </div>
    </DriverShell>
  );
};
