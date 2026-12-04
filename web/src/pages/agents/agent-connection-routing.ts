export function agentEditorReturnPath(value: string | null) {
    return value && /^\/editing(?:\/[a-zA-Z0-9_-]+)?$/.test(value) ? value : "/editing";
}

export function agentConnectionsPath(returnTo: string) {
    return `/agents?${new URLSearchParams({ returnTo: agentEditorReturnPath(returnTo) })}`;
}
