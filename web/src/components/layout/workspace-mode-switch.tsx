import { Link, useLocation } from "react-router";

export function getLastEditingProjectId(): string | null {
    try {
        return sessionStorage.getItem('mengyang:last-editing-project-id') || localStorage.getItem('mengyang:last-editing-project-id') || null;
    } catch {
        return null;
    }
}

export function clearLastEditingProjectId(deletedId?: string) {
    try {
        const current = getLastEditingProjectId();
        if (!deletedId || current === deletedId) {
            sessionStorage.removeItem('mengyang:last-editing-project-id');
            localStorage.removeItem('mengyang:last-editing-project-id');
            sessionStorage.removeItem('mengyang:last-editing-project-title');
            localStorage.removeItem('mengyang:last-editing-project-title');
        }
    } catch {
        // ignore
    }
}

export function WorkspaceModeSwitch({ compact = false, onNavigate }: { compact?: boolean; onNavigate?: () => void }) {
    const { pathname } = useLocation();
    const canvas = /^\/(canvas|project|projects)(\/|$)/.test(pathname);
    const inEditing = pathname.startsWith('/editing');
    const lastProjectId = getLastEditingProjectId();
    const editingTarget = !inEditing && lastProjectId ? `/editing/${encodeURIComponent(lastProjectId)}` : "/editing";
    return <nav className={`mengyang-mode-switch${compact ? " is-compact" : ""}`} aria-label="工作台模式">
        <Link to={editingTarget} onClick={onNavigate} aria-current={inEditing ? 'page' : undefined} className={inEditing ? 'is-active' : ''} title={!inEditing && lastProjectId ? '返回正在剪辑的工作台' : '进入剪辑工作台'}>
            <strong>剪辑</strong>
        </Link>
        <Link to="/canvas" onClick={onNavigate} aria-current={canvas ? 'page' : undefined} className={canvas ? 'is-active' : ''} title="画布模式">
            <strong>画布</strong>
        </Link>
    </nav>;
}
