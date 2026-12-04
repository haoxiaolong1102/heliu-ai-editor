import { http } from './request';
import type { CapturedUserScope } from '@/lib/user-scope-guard';

export type CreativeShot = {
    id: string;
    description: string;
    duration: number;
    shooting: string;
    fallback: string;
};

export type CreativeReference = {
    url: string;
    title: string;
    observation: string;
    access: 'metadata' | 'article' | 'video';
    observedAt?: string;
    publishedAt?: string;
    platform?: 'youtube' | 'bilibili' | 'douyin';
    discovery?: 'platform_search' | 'public_web_index' | 'direct_crawl' | 'official_embed';
    creator?: string;
    durationSeconds?: number;
    viewCount?: number;
    likeCount?: number;
};

export type CreativeBrief = {
    title: string;
    audience: string;
    platform: string;
    hook: string;
    script: string;
    shots: CreativeShot[];
    references: CreativeReference[];
    researchNote?: string;
};

export type CreativeBriefState = {
    revision: number;
    brief: CreativeBrief | null;
    confirmedRevision: number;
    confirmedBrief: CreativeBrief | null;
};

const briefPath = (projectId: string) => `/editing-projects/${encodeURIComponent(projectId)}/creative-brief`;

export function getCreativeBrief(projectId: string, expectedScope: CapturedUserScope, signal?: AbortSignal) {
    return http.get<CreativeBriefState>(briefPath(projectId), { expectedScope, signal });
}

export function updateCreativeBrief(projectId: string, expectedRevision: number, change: { brief: CreativeBrief } | { confirm: true }, expectedScope: CapturedUserScope) {
    return http.put<CreativeBriefState>(briefPath(projectId), { expectedRevision, ...change }, { expectedScope });
}
