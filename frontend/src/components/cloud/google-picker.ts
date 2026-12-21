"use client";

import type { GoogleDoc } from "@/lib/cloud/files";

// Loading the Google Picker once per page (plan PRs 37 and 39).

type GoogleApi = {
  load: (lib: string, cb: () => void) => void;
};
type PickerNS = {
  DocsView: new (viewId?: unknown) => { setIncludeFolders: (v: boolean) => unknown; setSelectFolderEnabled: (v: boolean) => unknown; setMode: (m: unknown) => unknown; setMimeTypes: (m: string) => unknown };
  ViewId: { FOLDERS: unknown };
  DocsViewMode: { LIST: unknown };
  PickerBuilder: new () => PickerBuilder;
  Feature: { MULTISELECT_ENABLED: unknown; SUPPORT_DRIVES: unknown };
  Action: { PICKED: string; CANCEL: string };
};
type PickerBuilder = {
  addView: (v: unknown) => PickerBuilder; setOAuthToken: (t: string) => PickerBuilder; setDeveloperKey: (k: string) => PickerBuilder; setAppId: (a: string) => PickerBuilder;
  setCallback: (cb: (d: { action: string; docs?: GoogleDoc[] }) => void) => PickerBuilder; enableFeature: (f: unknown) => PickerBuilder; setOrigin: (o: string) => PickerBuilder;
  setTitle: (t: string) => PickerBuilder; build: () => { setVisible: (v: boolean) => void };
};
declare global { interface Window { gapi?: GoogleApi; google?: { picker?: PickerNS } } }

export type { PickerNS };
let pickerReady: Promise<void> | null = null;
export function loadPicker(): Promise<void> {
  pickerReady ??= new Promise<void>((resolve, reject) => {
    const done = () => window.gapi!.load("picker", () => resolve());
    if (window.gapi) return done();
    const s = document.createElement("script");
    s.src = "https://apis.google.com/js/api.js";
    s.async = true;
    s.onload = done;
    s.onerror = () => { pickerReady = null; reject(new Error("load")); };
    document.head.appendChild(s);
  });
  return pickerReady;
}

