import { useId } from "react";
import { Cloud } from "lucide-react";
import type { Provider } from "@/lib/cloud/providers";

// Icons beside the Google Drive and OneDrive names. Decorative: the service's name always sits beside them.
//
// Google Drive: Google's 2026 colour logo, which Google lets apps that work with Drive show on Drive buttons without asking first
// (https://developers.google.com/drive/branding: resize only, no other changes, full name "Google Drive" beside it).
// OneDrive: Microsoft does not allow its logos or product icons in other apps without a licence, so OneDrive gets a plain cloud.

/** Google Drive's logo. Gradient ids are made unique per use, so the logo can show several times on a page. */
export function GoogleDriveIcon({ size = 16, className = "" }: { size?: number; className?: string }) {
  const u = `gd${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  return (
    <svg width={size} height={size} viewBox="0 0 256 238" aria-hidden="true" focusable="false" className={`flex-none ${className}`}>
      <defs>
        <linearGradient id={`${u}3`} x1="86.924%" x2="7.63%" y1="94.294%" y2="45.952%">
          <stop offset="9%" stopColor="#ffe921" />
          <stop offset="100%" stopColor="#fec700" />
        </linearGradient>
        <linearGradient id={`${u}2`} x1="99.538%" x2="23.437%" y1="93.901%" y2="54.033%">
          <stop offset="15%" stopColor="#a9a8ff" />
          <stop offset="33%" stopColor="#6d97ff" />
          <stop offset="48%" stopColor="#3186ff" />
        </linearGradient>
        <linearGradient id={`${u}4`} x1="87.128%" x2="-.639%" y1="51.518%" y2="93.078%">
          <stop offset="55%" stopColor="#0ebc5f" />
          <stop offset="85%" stopColor="#78c9ff" />
        </linearGradient>
        <path id={`${u}1`} d="M77.303 29.27c22.531-39.026 78.863-39.027 101.394 0l69.373 120.158c22.531 39.027-5.633 87.81-50.698 87.81H58.628c-45.065 0-73.23-48.783-50.698-87.81z" />
      </defs>
      <mask id={`${u}0`} fill="#fff">
        <use href={`#${u}1`} />
      </mask>
      <g mask={`url(#${u}0)`}>
        <path fill={`url(#${u}3)`} d="M341.719 295.937H200.166l-29.293-50.735l70.777-122.589z" transform="translate(-42.87 -58.67)" />
        <path fill={`url(#${u}2)`} d="m0 295.916l100.069-173.325v.003l-29.282 50.723h58.57l70.783 122.596l-200.138.001z" transform="translate(-42.87 -58.67)" />
        <path fill={`url(#${u}4)`} d="m170.881 0l70.781 122.6l-29.286 50.726H70.812z" transform="translate(-42.87 -58.67)" />
      </g>
    </svg>
  );
}

/** A plain cloud for OneDrive (no Microsoft logo; see above). */
export function OneDriveIcon({ size = 16, className = "" }: { size?: number; className?: string }) {
  return <Cloud width={size} height={size} aria-hidden="true" focusable="false" className={`flex-none text-navy/60 ${className}`} />;
}

/** The icon for a provider. */
export function ProviderIcon({ provider, size = 16, className = "" }: { provider: Provider; size?: number; className?: string }) {
  return provider === "google" ? <GoogleDriveIcon size={size} className={className} /> : <OneDriveIcon size={size} className={className} />;
}
