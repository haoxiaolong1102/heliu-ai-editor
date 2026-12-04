import { useEffect, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { createEditingProject } from '@/services/api/edit-projects';
import { stageEditOpeningFiles } from '@/lib/edit-opening-files';
import { captureUserScope } from '@/lib/user-scope-guard';
import { getDesktopAppBinding } from '@/services/desktop-runtime';

export function reportRemoteWorkbenchState(patch: Record<string, unknown>) {
    try {
        const fn = getDesktopAppBinding()?.ReportRemoteWorkbenchState;
        if (typeof fn !== 'function') return;
        void fn(JSON.stringify({ ...patch, reportedAt: new Date().toISOString() }));
    } catch {
        // Ignore telemetry write errors outside desktop runtime.
    }
}

export function DesktopRemoteBridge() {
    const navigate = useNavigate();
    const location = useLocation();
    const busyRef = useRef(false);

    useEffect(() => {
        reportRemoteWorkbenchState({ route: location.pathname });
    }, [location.pathname]);

    useEffect(() => {
        const eventsOn = window.runtime?.EventsOn;
        if (typeof eventsOn !== 'function') return;

        const offLaunch = eventsOn('heliu:remote-launch-edit', async (payload: unknown) => {
            if (busyRef.current || !payload || typeof payload !== 'object') return;
            busyRef.current = true;
            try {
                const req = payload as {
                    requestId?: string;
                    title?: string;
                    localPaths?: string[];
                    prompt?: string;
                    autoRun?: boolean;
                };
                const scope = captureUserScope();
                const title = (req.title || '').trim() || '剪辑导演实测工程';
                const localPaths = Array.isArray(req.localPaths)
                    ? req.localPaths.filter((p): p is string => typeof p === 'string' && p.trim().length > 0)
                    : [];
                reportRemoteWorkbenchState({
                    phase: 'creating_project',
                    requestId: req.requestId || '',
                    title,
                    localPathsCount: localPaths.length,
                });
                const project = await createEditingProject(title, crypto.randomUUID(), scope);
                if (localPaths.length || (req.prompt && req.prompt.trim())) {
                    stageEditOpeningFiles(project.id, [], scope, {
                        localPaths,
                        prompt: req.prompt?.trim() || undefined,
                        autoRun: Boolean(req.autoRun),
                    });
                }
                reportRemoteWorkbenchState({
                    phase: 'navigating_to_project',
                    requestId: req.requestId || '',
                    projectId: project.id,
                    title: project.title,
                });
                navigate(`/editing/${encodeURIComponent(project.id)}`);
            } catch (error) {
                reportRemoteWorkbenchState({
                    phase: 'launch_error',
                    error: error instanceof Error ? error.message : String(error),
                });
            } finally {
                busyRef.current = false;
            }
        });

        const offNav = eventsOn('heliu:remote-navigate', (payload: unknown) => {
            if (!payload || typeof payload !== 'object') return;
            const target = (payload as { path?: unknown }).path;
            if (typeof target === 'string' && target.startsWith('/')) {
                navigate(target);
            }
        });

        return () => {
            if (typeof offLaunch === 'function') offLaunch();
            else window.runtime?.EventsOff?.('heliu:remote-launch-edit');
            if (typeof offNav === 'function') offNav();
            else window.runtime?.EventsOff?.('heliu:remote-navigate');
        };
    }, [navigate]);

    return null;
}
