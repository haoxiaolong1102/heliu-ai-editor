import { configureApiRuntime } from "@/services/api/request";

export type DesktopRuntimeConfig = {
    baseURL: string;
    launchToken: string;
    uiBootstrapToken?: string;
};

export const DESKTOP_UPDATE_STATUSES = ["disabled", "idle", "checking", "available", "downloading", "ready", "installing", "error"] as const;

export type DesktopUpdateStatus = (typeof DESKTOP_UPDATE_STATUSES)[number];

export type DesktopUpdateState = {
	phase?: "downloading" | "verifying" | "extracting" | "preparing" | "restarting";
	completedFiles?: number;
	totalFiles?: number;
    installPrepared?: boolean;
    status: DesktopUpdateStatus;
    currentVersion: string;
    latestVersion: string;
    releaseNotes: string;
    downloadedBytes: number;
    totalBytes: number;
    bytesPerSecond: number;
    reconnecting: boolean;
    error: string;
};

export type DesktopImportedResource = {
    id: string;
    kind: string;
    mimeType: string;
    size: number;
    width?: number;
    height?: number;
    durationMs?: number;
    publicUrl: string;
    fileName: string;
};

export type DesktopRuntimeBinding = {
    RuntimeConfig: () => Promise<DesktopRuntimeConfig>;
    SaveOwnedMedia?: (fileName: string, resourceID: string) => Promise<boolean>;
    SaveOwnedArtifact?: (fileName: string, data: string) => Promise<boolean>;
    ChooseEditMediaFiles?: () => Promise<string[]>;
    ChooseExportDirectory?: () => Promise<string>;
    ImportDroppedLocalFile?: (localPath: string, kind: string, idempotencyKey: string) => Promise<DesktopImportedResource>;
    UpdateStatus?: () => Promise<DesktopUpdateState>;
    CheckForUpdate?: () => Promise<DesktopUpdateState>;
    DownloadUpdate?: () => Promise<DesktopUpdateState>;
    InstallUpdate?: () => Promise<void>;
    ConfirmUpdateStartup?: () => Promise<void>;
    ReportRemoteWorkbenchState?: (stateJSON: string) => Promise<void>;
    OpenExternalURL?: (rawURL: string) => Promise<void>;
};

declare global {
    interface Window {
        go?: {
            main?: {
                DesktopApp?: DesktopRuntimeBinding;
            };
        };
        runtime?: {
            EventsOn?: (eventName: string, callback: (...data: unknown[]) => void) => () => void;
            EventsOff?: (eventName: string) => void;
            BrowserOpenURL?: (url: string) => void;
        };
    }
}

export function getDesktopAppBinding(): DesktopRuntimeBinding | undefined {
    return window.go?.main?.DesktopApp;
}

export function openExternalUrl(rawUrl: string): boolean {
    const trimmed = String(rawUrl || "").trim();
    if (!/^https?:\/\//i.test(trimmed)) return false;
    const binding = getDesktopAppBinding();
    if (binding?.OpenExternalURL) {
        void binding.OpenExternalURL(trimmed).catch(() => {
            try {
                window.runtime?.BrowserOpenURL?.(trimmed);
            } catch {
                window.open(trimmed, "_blank", "noopener,noreferrer");
            }
        });
        return true;
    }
    if (window.runtime?.BrowserOpenURL) {
        window.runtime.BrowserOpenURL(trimmed);
        return true;
    }
    window.open(trimmed, "_blank", "noopener,noreferrer");
    return true;
}

let externalLinkInterceptorInstalled = false;

function installDesktopExternalLinkInterceptor() {
    if (externalLinkInterceptorInstalled || typeof document === "undefined") return;
    externalLinkInterceptorInstalled = true;
    document.addEventListener(
        "click",
        event => {
            if (event.defaultPrevented || event.button !== 0) return;
            const target = event.target instanceof Element ? event.target.closest("a[href]") : null;
            if (!(target instanceof HTMLAnchorElement)) return;
            if (target.hasAttribute("download")) return;
            const rawHref = (target.getAttribute("href") || "").trim();
            if (!/^https?:\/\//i.test(rawHref)) return;
            let parsed: URL;
            try {
                parsed = new URL(rawHref);
            } catch {
                return;
            }
            // Do not hijack loopback backend downloads; open all external web links in macOS default browser!
            if (parsed.hostname === "127.0.0.1" || parsed.hostname === "localhost") return;
            const isBlank = target.target === "_blank" || parsed.origin !== window.location.origin;
            if (!isBlank) return;
            event.preventDefault();
            event.stopPropagation();
            openExternalUrl(parsed.href);
        },
        true,
    );
}

let nativeFetch: typeof fetch | undefined;

function isDesktopRuntimeConfig(value: unknown): value is DesktopRuntimeConfig {
    if (!value || typeof value !== "object") return false;
    const candidate = value as Partial<DesktopRuntimeConfig>;
    return /^http:\/\/127\.0\.0\.1:\d+\/api$/u.test(candidate.baseURL ?? "") && Boolean(candidate.launchToken);
}

export function configureDesktopRuntime(config: DesktopRuntimeConfig) {
    installDesktopExternalLinkInterceptor();
    const baseURL = config.baseURL.replace(/\/+$/u, "");
    configureApiRuntime(baseURL, config.launchToken, config.uiBootstrapToken);
    if (!nativeFetch) nativeFetch = globalThis.fetch.bind(globalThis);
    globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
        const request = new Request(input, init);
        if (request.url === baseURL || request.url.startsWith(`${baseURL}/`)) {
            const headers = new Headers(request.headers);
            headers.set("X-Desktop-Token", config.launchToken);
            return nativeFetch!(new Request(request, { headers }));
        }
        return nativeFetch!(request);
    }) as typeof fetch;
}

export async function bootstrapDesktopRuntime() {
    const binding = window.go?.main?.DesktopApp;
    let config: DesktopRuntimeConfig | undefined;
    if (binding) {
        try {
            const candidate = await binding.RuntimeConfig();
            if (isDesktopRuntimeConfig(candidate)) config = candidate;
        } catch {
            // Wails can expose the WebView before generated bindings settle.
        }
    }
    if (!config && window.location?.protocol === "wails:") {
        const response = await fetch("/__desktop/runtime-config", { cache: "no-store" });
        if (!response.ok) throw new Error(`Desktop runtime bootstrap failed: ${response.status}`);
        const candidate = await response.json();
        if (isDesktopRuntimeConfig(candidate)) config = candidate;
    }
    if (!config) return false;
    configureDesktopRuntime(config);
    return true;
}
