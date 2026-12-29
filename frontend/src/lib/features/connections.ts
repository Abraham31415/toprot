import { PROVIDERS, PROVIDER_NAME, providerConfigured } from "@/lib/cloud/providers";
import { secretsConfigured } from "@/lib/crypto/secrets";

// Connections that work only once their server settings exist (docs/LAUNCH_CHECKLIST.md). The public pages name one only while it is
// switched on, so they never offer one that is not. Server only. The pages are built with the site, so a change shows after a deploy.

export type Connections = {
  /** Two-way Zotero sync. Importing from Zotero needs no setting and always works. */
  zoteroSync: boolean;
  /** Names of the cloud drives a person can connect. */
  drives: string[];
};

/** Google Drive also needs its file picker: without these, the app shows no Google Drive button (cloudAvailable in lib/cloud/actions.ts). */
const googlePicker = () => !!process.env.GOOGLE_PICKER_API_KEY && !!process.env.GOOGLE_CLOUD_PROJECT_NUMBER;

export function connectionsOn(): Connections {
  // Both keep a sealed key or token for the person, so neither works without the key that seals them.
  if (!secretsConfigured()) return { zoteroSync: false, drives: [] };
  return { zoteroSync: true, drives: PROVIDERS.filter((p) => providerConfigured(p) && (p !== "google" || googlePicker())).map((p) => PROVIDER_NAME[p]) };
}
